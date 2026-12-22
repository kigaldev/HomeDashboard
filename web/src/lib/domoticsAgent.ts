import "server-only";
import {
  getHomeAssistantSnapshot,
  setFerroliBoilerMode,
  setFerroliBoilerTemperature,
  setGoodWeOperationMode,
  setVerisureAlarmMode,
  toggleDomoticDevice,
} from "./homeAssistant";
import {
  createDomoticProposal,
  expireStaleDomoticProposals,
  getDomoticProposalById,
  getDomoticsAutomationConfig,
  getEnergyContracts,
  getEventsBetween,
  getSolarAutomationConfig,
  hasRecentSimilarProposal,
  updateDomoticProposal,
  type DomoticProposal,
  type DomoticProposalDomain,
} from "./repo";
import {
  describeDomoticAction,
  stripThinkingAndParseJson,
  validateProposalActions,
  type DomoticPlannedAction,
} from "./domoticsGuardrails";
import { getWeather } from "./weather";
import { getSolarForecast } from "./solarForecast";
import { isoDate } from "./dates";
import { getEffectiveConnectionsConfig } from "./connectionsConfig";

export type LocalQwenStatus = {
  configured: boolean;
  online: boolean;
  baseUrl: string | null;
  model: string;
  availableModels: string[];
  error?: string | null;
};

const QWEN_STATUS_CACHE_TTL_MS = 30_000;
const gQwen = globalThis as unknown as {
  __qwenStatusCache?: { at: number; status: LocalQwenStatus };
};

export function invalidateQwenStatusCache() {
  gQwen.__qwenStatusCache = undefined;
}

async function resolveLocalQwenConfig(): Promise<{ baseUrl: string; model: string; agentEnabled: boolean } | null> {
  const effective = await getEffectiveConnectionsConfig();
  const baseUrl = effective.values.domoticsLlmBaseUrl.trim().replace(/\/+$/, "");
  if (!baseUrl) return null;
  const model = (effective.values.domoticsLlmModel || "muse-glimmer-1.5").trim();
  return { baseUrl, model, agentEnabled: effective.values.domoticsAgentEnabled };
}

export async function getLocalQwenStatus(forceRefresh = false): Promise<LocalQwenStatus> {
  if (!forceRefresh && gQwen.__qwenStatusCache && Date.now() - gQwen.__qwenStatusCache.at < QWEN_STATUS_CACHE_TTL_MS) {
    return gQwen.__qwenStatusCache.status;
  }

  const cfg = await resolveLocalQwenConfig();
  if (!cfg) {
    const status: LocalQwenStatus = {
      configured: false,
      online: false,
      baseUrl: null,
      model: "muse-glimmer-1.5",
      availableModels: [],
      error: "Falta DOMOTICS_LLM_BASE_URL (o LLM_BASE_URL) apuntando al Mini PC.",
    };
    gQwen.__qwenStatusCache = { at: Date.now(), status };
    return status;
  }

  try {
    const res = await fetch(`${cfg.baseUrl}/models`, {
      signal: AbortSignal.timeout(1200),
      cache: "no-store",
    });
    if (!res.ok) {
      const status: LocalQwenStatus = {
        configured: true,
        online: false,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        availableModels: [],
        error: `HTTP ${res.status}`,
      };
      gQwen.__qwenStatusCache = { at: Date.now(), status };
      return status;
    }
    const data = (await res.json()) as { data?: { id?: string }[] };
    const models = Array.isArray(data?.data)
      ? data.data.map((m) => String(m.id || "")).filter(Boolean)
      : [];
    const status: LocalQwenStatus = {
      configured: true,
      online: true,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      availableModels: models,
      error: null,
    };
    gQwen.__qwenStatusCache = { at: Date.now(), status };
    return status;
  } catch (err) {
    const status: LocalQwenStatus = {
      configured: true,
      online: false,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      availableModels: [],
      error: err instanceof Error ? err.message : "Servidor Muse Glimmer 1.5 local inaccesible",
    };
    gQwen.__qwenStatusCache = { at: Date.now(), status };
    return status;
  }
}

/**
 * Llama EXCLUSIVAMENTE al servidor LLM local (Muse Glimmer 1.5 en el Mini PC).
 * Por privacidad, nunca envía telemetría de alarma, cámaras o presencia a la nube.
 */
async function callLocalQwenJson<T>(
  systemPrompt: string,
  userPrompt: string,
  timeoutMs = 45_000,
): Promise<{ ok: boolean; data: T | null; modelUsed: string; error?: string }> {
  const cfg = await resolveLocalQwenConfig();
  if (!cfg) {
    return { ok: false, data: null, modelUsed: "muse-glimmer-1.5", error: "LLM local no configurado." };
  }

  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.2,
        stream: false,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });

    if (!res.ok) {
      return { ok: false, data: null, modelUsed: cfg.model, error: `Muse Glimmer 1.5 local HTTP ${res.status}` };
    }

    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      model?: string;
    };
    const raw = json.choices?.[0]?.message?.content ?? null;
    const parsed = stripThinkingAndParseJson<T>(raw);
    if (!parsed) {
      return { ok: false, data: null, modelUsed: json.model || cfg.model, error: "Respuesta JSON no válida de Muse Glimmer 1.5 local." };
    }
    return { ok: true, data: parsed, modelUsed: json.model || cfg.model };
  } catch (err) {
    return {
      ok: false,
      data: null,
      modelUsed: cfg.model,
      error: err instanceof Error ? err.message : "Error conectando con Muse Glimmer 1.5 local.",
    };
  }
}

type QwenProposalRaw = {
  shouldPropose?: boolean;
  domain?: string;
  title?: string;
  reason?: string;
  analysisSummary?: string;
  actions?: unknown[];
};

const VALID_DOMAINS = new Set<DomoticProposalDomain>(["heating", "alarm", "solar", "security", "energy"]);

export async function buildDomoticsContext() {
  const today = isoDate();
  const [ha, weather, forecast, contracts, events, domCfg, solarCfg] = await Promise.all([
    getHomeAssistantSnapshot(true).catch(() => null),
    getWeather().catch(() => null),
    getSolarForecast().catch(() => null),
    getEnergyContracts().catch(() => []),
    getEventsBetween(today, today).catch(() => []),
    getDomoticsAutomationConfig(),
    getSolarAutomationConfig(),
  ]);

  const nowMadrid = new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  const todayWeather = weather?.days.find((d) => d.date === today) ?? null;

  return {
    nowMadrid,
    location: "Salamanca (familia con 2 niños pequeños: Fabio y Bruno)",
    homeAssistantConnected: Boolean(ha?.connected),
    boiler: ha?.boiler ?? null,
    alarm: ha?.alarm ?? null,
    openOrAlertSensors: (ha?.securitySensors ?? []).filter((s) => s.isAlert),
    sensorsCount: ha?.securitySensors.length ?? 0,
    camerasCount: ha?.cameras.length ?? 0,
    goodweLive: ha?.goodweLive ?? null,
    goodweMode: ha?.goodweMode ?? null,
    electricDevices: ha?.devices ?? [],
    weather: todayWeather
      ? {
          currentTempC: weather?.current?.temp ?? null,
          minC: todayWeather.tMin,
          maxC: todayWeather.tMax,
          rainProb: todayWeather.rainProb,
        }
      : null,
    solarForecast: forecast
      ? { todayKwh: forecast.todayTotalKwh, tomorrowKwh: forecast.tomorrowTotalKwh }
      : null,
    tariffs: contracts.map((c) => ({
      service: c.service,
      provider: c.provider,
      tariff: c.tariff_name,
      priceKwh: c.energy_price_kwh,
    })),
    todayEvents: events.slice(0, 8).map((ev) => ({ title: ev.title, startsAt: ev.starts_at })),
    preferences: {
      comfortTempC: domCfg.comfortTempC,
      nightEcoTempC: domCfg.nightEcoTempC,
      awayEcoTempC: domCfg.awayEcoTempC,
      boilerMinTempC: domCfg.boilerMinTempC,
      boilerMaxTempC: domCfg.boilerMaxTempC,
      coordinateGasWithSolar: domCfg.coordinateGasWithSolar,
      surplusThresholdW: solarCfg.surplusThresholdW,
    },
  };
}

export type QwenEvaluationResult = {
  ok: boolean;
  localLlmOnline: boolean;
  modelUsed: string;
  createdProposal: DomoticProposal | null;
  analysisSummary: string;
  error?: string;
};

export async function runQwenDomoticsEvaluation(opts?: {
  trigger?: "cron" | "manual";
  userInstruction?: string;
}): Promise<QwenEvaluationResult> {
  const trigger = opts?.trigger ?? "cron";
  const domCfg = await getDomoticsAutomationConfig();
  const qwenCfg = await resolveLocalQwenConfig();

  if (trigger === "cron" && (!domCfg.agentEnabled || (qwenCfg && !qwenCfg.agentEnabled))) {
    return {
      ok: true,
      localLlmOnline: false,
      modelUsed: qwenCfg?.model ?? "muse-glimmer-1.5",
      createdProposal: null,
      analysisSummary: "Agente autónomo Muse Glimmer 1.5 desactivado en ajustes.",
    };
  }

  const context = await buildDomoticsContext();

  const systemPrompt = [
    "Eres el Agente Domótico Local (Muse Glimmer 1.5) de Home Dashboard para una vivienda familiar en Salamanca.",
    "Tu misión es analizar el estado de la caldera Ferroli Connect (gas Naturgy ~0,0899 €/kWh), la instalación fotovoltaica GoodWe (excedentes 0,07 €/kWh), radiadores/Cecotec, cargador EV y la alarma Verisure (Securitas Direct España).",
    "REGLAS ESTRICTAS DE SEGURIDAD:",
    "1. NUNCA propongas desarmar la alarma Verisure. Solo puedes proponer armar (armed_away, armed_home, armed_night, armed_custom_bypass) cuando tenga sentido claro (ej. noche o casa vacía).",
    `2. La temperatura de la caldera Ferroli SIEMPRE debe estar entre ${domCfg.boilerMinTempC} °C y ${domCfg.boilerMaxTempC} °C.`,
    "3. Si hay excedente solar alto (>= umbral) y batería >= 85%, prioriza encender Cecotec/radiadores eléctricos y bajar la caldera de gas en lugar de quemar gas.",
    "4. Si la alarma está en armed_away (nadie en casa) y la caldera está por encima de awayEcoTempC, propón bajar a modo eco.",
    "5. Si hay ventanas/puertas abiertas y la caldera está calentando, propón pausar o bajar la calefacción.",
    "6. Solo propón cambios si aportan ahorro real, confort para los niños o seguridad clara. Si todo está óptimo, responde shouldPropose: false.",
    "Devuelve EXCLUSIVAMENTE un JSON con este formato exacto:",
    `{
  "shouldPropose": boolean,
  "domain": "heating" | "alarm" | "solar" | "security" | "energy",
  "title": "Título corto y claro en español (máx 80 caracteres)",
  "reason": "Explicación concisa en español con los datos concretos que justifican el cambio",
  "analysisSummary": "Resumen breve del estado actual de la vivienda",
  "actions": [
    // Solo objetos de estos tipos exactos:
    // { "type": "boiler_set_temp", "targetTempC": 19.5 }
    // { "type": "boiler_set_mode", "mode": "off" | "heat" | "auto" }
    // { "type": "alarm_arm", "mode": "armed_away" | "armed_home" | "armed_night" | "armed_custom_bypass" }
    // { "type": "device_toggle", "deviceId": "ev_charger" | "radiator_1" | "radiator_2" | "cecotec", "turnOn": true }
    // { "type": "goodwe_set_mode", "mode": "general" | "eco_charge" | "backup" | "off_grid" }
  ]
}`,
  ].join("\n");

  const userPrompt = [
    opts?.userInstruction
      ? `INSTRUCCIÓN DIRECTA DEL USUARIO: "${opts.userInstruction}"`
      : "Revisión periódica autónoma del estado domótico del hogar.",
    "",
    "ESTADO ACTUAL DE LA CASA (JSON):",
    JSON.stringify(context, null, 2),
  ].join("\n");

  const llmRes = await callLocalQwenJson<QwenProposalRaw>(systemPrompt, userPrompt);
  if (!llmRes.ok || !llmRes.data) {
    return {
      ok: false,
      localLlmOnline: false,
      modelUsed: llmRes.modelUsed,
      createdProposal: null,
      analysisSummary: "Muse Glimmer 1.5 local no respondió en el Mini PC.",
      error: llmRes.error,
    };
  }

  const parsed = llmRes.data;
  const summary =
    typeof parsed.analysisSummary === "string" && parsed.analysisSummary.trim()
      ? parsed.analysisSummary.trim()
      : typeof parsed.reason === "string" && parsed.reason.trim()
        ? parsed.reason.trim()
        : "Estado domótico revisado sin cambios necesarios.";

  if (!parsed.shouldPropose || !Array.isArray(parsed.actions) || parsed.actions.length === 0) {
    return {
      ok: true,
      localLlmOnline: true,
      modelUsed: llmRes.modelUsed,
      createdProposal: null,
      analysisSummary: summary,
    };
  }

  const validation = validateProposalActions(parsed.actions, domCfg);
  if (!validation.valid) {
    return {
      ok: false,
      localLlmOnline: true,
      modelUsed: llmRes.modelUsed,
      createdProposal: null,
      analysisSummary: summary,
      error: `Propuesta bloqueada por guardrails de seguridad: ${validation.errors.join(" ")}`,
    };
  }

  const domain: DomoticProposalDomain = VALID_DOMAINS.has(parsed.domain as DomoticProposalDomain)
    ? (parsed.domain as DomoticProposalDomain)
    : "heating";
  const title = (parsed.title || "Ajuste domótico recomendado").trim();
  const reason = (parsed.reason || summary).trim();

  if (trigger === "cron") {
    const duplicate = await hasRecentSimilarProposal(domain, title, 60);
    if (duplicate) {
      return {
        ok: true,
        localLlmOnline: true,
        modelUsed: llmRes.modelUsed,
        createdProposal: null,
        analysisSummary: `Propuesta equivalente ya enviada recientemente: "${title}".`,
      };
    }
  }

  const created = await createDomoticProposal({
    domain,
    title,
    reason,
    actions: validation.sanitizedActions,
    riskLevel: validation.riskLevel,
    source: trigger === "manual" ? "qwen4_manual" : "qwen4_autonomous",
    modelName: llmRes.modelUsed,
    ttlMinutes: domCfg.proposalTtlMinutes,
  });

  return {
    ok: true,
    localLlmOnline: true,
    modelUsed: llmRes.modelUsed,
    createdProposal: created,
    analysisSummary: summary,
  };
}

async function runSingleDomoticAction(action: DomoticPlannedAction, poolInterlockEnabled: boolean): Promise<string> {
  switch (action.type) {
    case "boiler_set_temp": {
      const res = await setFerroliBoilerTemperature(action.targetTempC);
      return res.message;
    }
    case "boiler_set_mode": {
      const res = await setFerroliBoilerMode(action.mode);
      return res.message;
    }
    case "alarm_arm": {
      const res = await setVerisureAlarmMode(action.mode);
      return res.message;
    }
    case "device_toggle": {
      const res = await toggleDomoticDevice(action.deviceId, action.turnOn, { poolInterlockEnabled });
      return res.message;
    }
    case "goodwe_set_mode": {
      const res = await setGoodWeOperationMode(action.mode);
      return res.message;
    }
  }
}

export async function executeApprovedProposal(
  proposalId: number,
  decidedBy: string,
): Promise<{ ok: boolean; proposal: DomoticProposal | null; message: string }> {
  await expireStaleDomoticProposals();
  const proposal = await getDomoticProposalById(proposalId);
  if (!proposal) {
    return { ok: false, proposal: null, message: "Propuesta no encontrada." };
  }
  if (proposal.status !== "pending") {
    return {
      ok: false,
      proposal,
      message: `La propuesta #${proposal.id} ya no está pendiente (estado actual: ${proposal.status}).`,
    };
  }
  if (new Date(proposal.expires_at).getTime() <= Date.now()) {
    const expired = await updateDomoticProposal(proposal.id, { status: "expired" });
    return {
      ok: false,
      proposal: expired,
      message: `La propuesta #${proposal.id} ha caducado y no se ejecutará por seguridad.`,
    };
  }

  const [domCfg, solarCfg] = await Promise.all([
    getDomoticsAutomationConfig(),
    getSolarAutomationConfig(),
  ]);
  const check = validateProposalActions(proposal.actions, domCfg);
  if (!check.valid) {
    const failed = await updateDomoticProposal(proposal.id, {
      status: "failed",
      decidedAt: new Date().toISOString(),
      decidedBy,
      executionResult: `Bloqueada por guardrails: ${check.errors.join("; ")}`,
    });
    return {
      ok: false,
      proposal: failed,
      message: `Acción bloqueada por seguridad: ${check.errors.join("; ")}`,
    };
  }

  const results: string[] = [];
  const errors: string[] = [];
  for (const action of check.sanitizedActions) {
    try {
      const msg = await runSingleDomoticAction(action, solarCfg.poolInterlockEnabled);
      results.push(`✓ ${msg}`);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      errors.push(`✗ ${describeDomoticAction(action)}: ${detail}`);
    }
  }

  const summary = [...results, ...errors].join("\n");
  const finalStatus = errors.length === 0 ? "executed" : "failed";
  const updated = await updateDomoticProposal(proposal.id, {
    status: finalStatus,
    decidedAt: new Date().toISOString(),
    decidedBy,
    executionResult: summary,
  });

  return {
    ok: errors.length === 0,
    proposal: updated,
    message: errors.length === 0 ? `Autorizado y ejecutado:\n${summary}` : `Ejecución con errores:\n${summary}`,
  };
}

export async function rejectDomoticProposal(
  proposalId: number,
  decidedBy: string,
): Promise<{ ok: boolean; proposal: DomoticProposal | null; message: string }> {
  await expireStaleDomoticProposals();
  const proposal = await getDomoticProposalById(proposalId);
  if (!proposal) {
    return { ok: false, proposal: null, message: "Propuesta no encontrada." };
  }
  if (proposal.status !== "pending") {
    return {
      ok: false,
      proposal,
      message: `La propuesta #${proposal.id} ya está en estado "${proposal.status}".`,
    };
  }

  const updated = await updateDomoticProposal(proposal.id, {
    status: "rejected",
    decidedAt: new Date().toISOString(),
    decidedBy,
    executionResult: `Rechazada por ${decidedBy}.`,
  });

  return {
    ok: true,
    proposal: updated,
    message: `Propuesta #${proposal.id} rechazada.`,
  };
}
