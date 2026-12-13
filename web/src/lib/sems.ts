import "server-only";
import crypto from "node:crypto";
import { getSetting, setSetting } from "./repo";
import type { DailyEnergyCurvePoint } from "./solarForecast";

export type SolarLiveTelemetry = {
  pvPowerW: number;
  houseLoadW: number;
  batteryPowerW: number; // positivo = cargando, negativo = descargando
  batterySoc: number; // 0..100
  gridPowerW: number; // positivo = importando de red, negativo = exportando a red
  todayGenerationKwh: number;
  todayChargeKwh?: number;
  todayDischargeKwh?: number;
  inverterStatus: string;
  stationName?: string;
  updatedAt: string;
};

export type SemsResult = {
  configured: boolean;
  data: SolarLiveTelemetry | null;
  dailyCurve?: DailyEnergyCurvePoint[];
  error: string | null;
};

export type SolarHistoryRange = "today" | "yesterday" | "7d" | "15d";

export type SemsMultiDayBar = {
  date: string;
  label: string;
  generationKwh: number;
  loadKwh: number;
  exportKwh: number;
  cloudCover?: number;
};

const SEMSPLUS_BASE = "https://semsplus.goodwe.com/web/sems";
const SEMS_SESSION_SETTING_KEY = "sems_plus_session_v1";
const CACHE_TTL_MS = 2 * 60 * 1000;
const SESSION_TTL_MS = 6 * 60 * 60 * 1000; // 6h reutilizando token en DB para evitar logins repetidos en Vercel
const ERROR_COOLDOWN_MS = 90 * 1000;

type SemsDiagMeta = {
  sessionSource: "memory" | "db" | "fresh_login" | "none";
  region: string | null;
  stationName: string | null;
  stationUuid: string | null;
  errorCode: string | null;
  translationCode: string | null;
};

const g = globalThis as unknown as {
  __semsCache?: { at: number; result: SemsResult; meta: SemsDiagMeta };
  __semsErrorCooldown?: { at: number; result: SemsResult; meta: SemsDiagMeta };
};

type SemsPlusStation = {
  id: string;
  name?: string;
  status?: number | string;
  installedPower?: number;
  productionToday?: number;
  proCharStatsToday?: number;
  proDischarStatsToday?: number;
  pSystem?: number;
};

type CachedSemsSession = {
  at: number;
  credFingerprint: string;
  tokenHeader: string;
  region: string;
  station: SemsPlusStation;
};

type SemsPlusSession = {
  ok: boolean;
  source?: "db" | "fresh_login";
  tokenHeader?: string;
  region?: string;
  station?: SemsPlusStation;
  error?: string;
  errorCode?: string | null;
  translationCode?: string | null;
};

function encodeSemsPlusPassword(plain: string): string {
  const md5Hex = crypto.createHash("md5").update(plain).digest("hex");
  return Buffer.from(md5Hex).toString("base64");
}

function makeCredFingerprint(account: string, pwd: string): string {
  return crypto.createHash("sha256").update(`${account}:${pwd}`).digest("hex").slice(0, 16);
}

function formatSemsError(json: {
  code?: string | number;
  translationCode?: string;
  errorMsg?: string;
  description?: string;
}): string {
  const code = String(json.code ?? "?");
  const tCode = json.translationCode || "";
  const msg = (json.errorMsg || json.description || "").trim();

  if (code === "U0216" || tCode === "account_lock_tip") {
    const mins = /^\d+$/.test(msg) ? msg : "10";
    return `Cuenta bloqueada temporalmente por GoodWe (${mins} min) tras varios intentos fallidos o contraseña distinta en Vercel (código ${code})`;
  }
  if (tCode === "code_fault_tip") {
    return `Contraseña incorrecta en SEMS+ (te quedan ${msg || "?"} intentos; código ${code})`;
  }
  if (code === "U0122" || tCode === "server_account_incorrect") {
    return `Usuario o servidor incorrecto en SEMS+ (código ${code})`;
  }
  return `${msg || "Credenciales de SEMS+ rechazadas"} (código ${code}${tCode ? ` · ${tCode}` : ""})`;
}

async function loadCachedSession(credFingerprint: string): Promise<CachedSemsSession | null> {
  try {
    const raw = await getSetting(SEMS_SESSION_SETTING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSemsSession;
    if (
      !parsed ||
      parsed.credFingerprint !== credFingerprint ||
      !parsed.tokenHeader ||
      !parsed.station?.id ||
      Date.now() - Number(parsed.at || 0) > SESSION_TTL_MS
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function saveCachedSession(session: CachedSemsSession): Promise<void> {
  try {
    await setSetting(SEMS_SESSION_SETTING_KEY, JSON.stringify(session));
  } catch {
    // Nunca romper telemetría si la caché de settings falla
  }
}

async function clearCachedSession(): Promise<void> {
  try {
    await setSetting(SEMS_SESSION_SETTING_KEY, "");
  } catch {
    // ignorar
  }
}

async function semsPlusLoginAndDiscover(forceFreshLogin = false): Promise<SemsPlusSession> {
  const account = process.env.SEMS_ACCOUNT?.trim();
  const pwd = process.env.SEMS_PASSWORD?.trim();
  const configuredStationId = process.env.SEMS_STATION_ID?.trim() || "";

  if (!account || !pwd) {
    return { ok: false, error: "Falta SEMS_ACCOUNT o SEMS_PASSWORD" };
  }

  const credFingerprint = makeCredFingerprint(account, pwd);

  // 0. Reutilizar sesión persistida en DB (evita que cold-starts de Vercel disparen cross-login cada vez)
  if (!forceFreshLogin) {
    const cached = await loadCachedSession(credFingerprint);
    if (cached) {
      return {
        ok: true,
        source: "db",
        tokenHeader: cached.tokenHeader,
        region: cached.region,
        station: cached.station,
      };
    }
  }

  // 1. Login en SEMS+ (semsplus.goodwe.com) con el mismo payload del cliente web oficial
  const loginRes = await fetch(`${SEMSPLUS_BASE}/sems-user/api/v1/auth/cross-login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Accept: "application/json, */*;q=0.5",
      token: JSON.stringify({
        uid: "",
        timestamp: 0,
        token: "",
        client: "semsPlusWeb",
        version: "",
        language: "en",
      }),
    },
    body: JSON.stringify({
      account,
      pwd: encodeSemsPlusPassword(pwd),
      isChinese: false,
      agreement: 1,
      isLocal: false,
    }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });

  if (!loginRes.ok) {
    return { ok: false, error: `SEMS+ login HTTP ${loginRes.status}`, errorCode: String(loginRes.status) };
  }

  const loginJson = (await loginRes.json()) as {
    code?: string | number;
    translationCode?: string;
    description?: string;
    errorMsg?: string;
    data?: Record<string, unknown>;
  };

  if (loginJson.code !== "00000" || !loginJson.data) {
    return {
      ok: false,
      error: formatSemsError(loginJson),
      errorCode: loginJson.code != null ? String(loginJson.code) : null,
      translationCode: loginJson.translationCode ?? null,
    };
  }

  const tokenHeader = JSON.stringify(loginJson.data);
  const region = typeof loginJson.data.region === "string" ? loginJson.data.region : "eu";

  // 2. Autodescubrimiento de planta en SEMS+ (encuentra el UUID real aunque SEMS_STATION_ID sea el nombre o esté vacío)
  const pageRes = await fetch(`${SEMSPLUS_BASE}/sems-plant/api/stations/page`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Accept: "application/json, */*;q=0.5",
      token: tokenHeader,
    },
    body: JSON.stringify({ pageNum: 1, pageSize: 20 }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });

  if (!pageRes.ok) {
    return { ok: false, error: `SEMS+ stations HTTP ${pageRes.status}`, errorCode: String(pageRes.status) };
  }

  const pageJson = (await pageRes.json()) as {
    code?: string | number;
    translationCode?: string;
    description?: string;
    errorMsg?: string;
    data?: { dataList?: SemsPlusStation[] };
  };

  const list = pageJson?.data?.dataList ?? [];
  if (pageJson.code !== "00000" || list.length === 0) {
    return {
      ok: false,
      tokenHeader,
      region,
      error: pageJson.errorMsg || "No se encontró ninguna planta en tu cuenta SEMS+",
      errorCode: pageJson.code != null ? String(pageJson.code) : null,
      translationCode: pageJson.translationCode ?? null,
    };
  }

  const station =
    list.find(
      (s) =>
        configuredStationId &&
        (s.id.toLowerCase() === configuredStationId.toLowerCase() ||
          (s.name || "").toLowerCase() === configuredStationId.toLowerCase()),
    ) ?? list[0];

  await saveCachedSession({
    at: Date.now(),
    credFingerprint,
    tokenHeader,
    region,
    station,
  });

  return { ok: true, source: "fresh_login", tokenHeader, region, station };
}

async function fetchSemsFlow(tokenHeader: string, stationId: string) {
  const flowRes = await fetch(
    `${SEMSPLUS_BASE}/sems-plant/api/stations/flow?stationId=${encodeURIComponent(stationId)}`,
    {
      method: "GET",
      headers: {
        "content-type": "application/json",
        Accept: "application/json, */*;q=0.5",
        token: tokenHeader,
      },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    },
  );

  if (!flowRes.ok) {
    return { ok: false as const, status: flowRes.status, json: null };
  }

  const json = (await flowRes.json()) as {
    code?: string | number;
    translationCode?: string;
    errorMsg?: string;
    description?: string;
    data?: {
      id?: string;
      name?: string;
      status?: string | number;
      flows?: {
        pSystem?: string[];
        pBat?: string[];
        pGrid?: string[];
      };
      pSystem?: number; // kW PV
      pAc?: number;
      pBat?: number; // kW Batería
      pGrid?: number; // kW Red
      soc?: number; // % Batería
      pConsum?: number; // kW Consumo Casa
      refreshTime?: string;
    };
  };

  return { ok: true as const, status: flowRes.status, json };
}

async function getSemsTelemetryInternal(): Promise<{ result: SemsResult; meta: SemsDiagMeta }> {
  const account = process.env.SEMS_ACCOUNT?.trim();
  const pwd = process.env.SEMS_PASSWORD?.trim();

  if (!account || !pwd) {
    return {
      result: { configured: false, data: null, error: null },
      meta: { sessionSource: "none", region: null, stationName: null, stationUuid: null, errorCode: null, translationCode: null },
    };
  }

  if (g.__semsCache && Date.now() - g.__semsCache.at < CACHE_TTL_MS) {
    return {
      result: g.__semsCache.result,
      meta: { ...g.__semsCache.meta, sessionSource: "memory" },
    };
  }

  if (g.__semsErrorCooldown && Date.now() - g.__semsErrorCooldown.at < ERROR_COOLDOWN_MS) {
    return {
      result: g.__semsErrorCooldown.result,
      meta: g.__semsErrorCooldown.meta,
    };
  }

  try {
    let session = await semsPlusLoginAndDiscover(false);
    if (!session.ok || !session.tokenHeader || !session.station) {
      const result: SemsResult = {
        configured: true,
        data: null,
        error: session.error || "Error autenticando en SEMS+",
      };
      const meta: SemsDiagMeta = {
        sessionSource: "none",
        region: session.region ?? null,
        stationName: session.station?.name ?? null,
        stationUuid: session.station?.id ?? null,
        errorCode: session.errorCode ?? null,
        translationCode: session.translationCode ?? null,
      };
      if (session.errorCode === "U0216" || session.translationCode === "account_lock_tip") {
        g.__semsErrorCooldown = { at: Date.now(), result, meta };
      }
      return { result, meta };
    }

    let flowResp = await fetchSemsFlow(session.tokenHeader, session.station.id);

    // Si el token cacheado en DB caducó, re-autenticar una única vez
    if (
      session.source === "db" &&
      (!flowResp.ok || flowResp.json?.code !== "00000" || !flowResp.json?.data)
    ) {
      await clearCachedSession();
      session = await semsPlusLoginAndDiscover(true);
      if (!session.ok || !session.tokenHeader || !session.station) {
        const result: SemsResult = {
          configured: true,
          data: null,
          error: session.error || "Error renovando sesión en SEMS+",
        };
        const meta: SemsDiagMeta = {
          sessionSource: "none",
          region: session.region ?? null,
          stationName: null,
          stationUuid: null,
          errorCode: session.errorCode ?? null,
          translationCode: session.translationCode ?? null,
        };
        if (session.errorCode === "U0216" || session.translationCode === "account_lock_tip") {
          g.__semsErrorCooldown = { at: Date.now(), result, meta };
        }
        return { result, meta };
      }
      flowResp = await fetchSemsFlow(session.tokenHeader, session.station.id);
    }

    if (!flowResp.ok || !flowResp.json) {
      return {
        result: { configured: true, data: null, error: `SEMS+ flow HTTP ${flowResp.status}` },
        meta: {
          sessionSource: session.source ?? "fresh_login",
          region: session.region ?? null,
          stationName: session.station.name ?? null,
          stationUuid: session.station.id,
          errorCode: String(flowResp.status),
          translationCode: null,
        },
      };
    }

    const flowJson = flowResp.json;
    if (flowJson.code !== "00000" || !flowJson.data) {
      return {
        result: {
          configured: true,
          data: null,
          error: flowJson.errorMsg || flowJson.description || "SEMS+ no devolvió datos de flujo",
        },
        meta: {
          sessionSource: session.source ?? "fresh_login",
          region: session.region ?? null,
          stationName: session.station.name ?? null,
          stationUuid: session.station.id,
          errorCode: flowJson.code != null ? String(flowJson.code) : null,
          translationCode: flowJson.translationCode ?? null,
        },
      };
    }

    const station = session.station;
    const d = flowJson.data;
    const flows = d.flows ?? {};

    const pvPowerW = Math.round(Math.max(0, Number(d.pSystem ?? station.pSystem ?? 0)) * 1000);
    const houseLoadW = Math.round(Math.max(0, Number(d.pConsum ?? 0)) * 1000);

    // Dirección de batería: si flows.pBat envía a pConsum/pGrid => descargando (-); si pSystem/pGrid envía a pBat => cargando (+)
    const rawBatW = Math.round(Math.abs(Number(d.pBat ?? 0)) * 1000);
    const isBatDischarging =
      Array.isArray(flows.pBat) && (flows.pBat.includes("pConsum") || flows.pBat.includes("pGrid"));
    const isBatCharging =
      (Array.isArray(flows.pSystem) && flows.pSystem.includes("pBat")) ||
      (Array.isArray(flows.pGrid) && flows.pGrid.includes("pBat"));
    const batteryPowerW = isBatDischarging ? -rawBatW : isBatCharging ? rawBatW : Number(d.pBat ?? 0) >= 0 ? -rawBatW : rawBatW;

    // Dirección de red: positivo = importando de red, negativo = exportando excedentes
    const rawGridW = Math.round(Math.abs(Number(d.pGrid ?? 0)) * 1000);
    const isGridImporting =
      Array.isArray(flows.pGrid) && (flows.pGrid.includes("pConsum") || flows.pGrid.includes("pBat"));
    const isGridExporting =
      (Array.isArray(flows.pSystem) && flows.pSystem.includes("pGrid")) ||
      (Array.isArray(flows.pBat) && flows.pBat.includes("pGrid"));
    const gridPowerW = isGridImporting ? rawGridW : isGridExporting ? -rawGridW : Math.round(-Number(d.pGrid ?? 0) * 1000);

    const batterySoc = Math.max(0, Math.min(100, Math.round(Number(d.soc ?? 0))));
    const todayGenerationKwh = Number(Number(station.productionToday ?? 0).toFixed(2));
    const statusVal = String(d.status ?? station.status ?? "1");
    const inverterStatus = statusVal === "1" ? "En línea" : statusVal === "2" ? "En espera" : "Conectado";

    const result: SemsResult = {
      configured: true,
      data: {
        pvPowerW,
        houseLoadW,
        batteryPowerW,
        batterySoc,
        gridPowerW,
        todayGenerationKwh,
        todayChargeKwh: typeof station.proCharStatsToday === "number" ? Number(station.proCharStatsToday.toFixed(2)) : undefined,
        todayDischargeKwh: typeof station.proDischarStatsToday === "number" ? Number(station.proDischarStatsToday.toFixed(2)) : undefined,
        inverterStatus,
        stationName: d.name || station.name,
        updatedAt: d.refreshTime || new Date().toISOString(),
      },
      error: null,
    };

    const meta: SemsDiagMeta = {
      sessionSource: session.source ?? "fresh_login",
      region: session.region ?? null,
      stationName: d.name || station.name || null,
      stationUuid: station.id,
      errorCode: null,
      translationCode: null,
    };

    g.__semsCache = { at: Date.now(), result, meta };
    g.__semsErrorCooldown = undefined;
    return { result, meta };
  } catch (err) {
    return {
      result: {
        configured: true,
        data: null,
        error: err instanceof Error ? err.message : "Error conectando con SEMS+",
      },
      meta: { sessionSource: "none", region: null, stationName: null, stationUuid: null, errorCode: null, translationCode: null },
    };
  }
}

/**
 * Conector Cloud oficial-compatible para GoodWe SEMS+ (semsplus.goodwe.com).
 * Devuelve telemetría real en vivo (PV, consumo casa, % batería, flujo de red y kWh hoy).
 */
export async function getSemsTelemetry(): Promise<SemsResult> {
  const { result } = await getSemsTelemetryInternal();
  return result;
}

export async function getSemsDailyCurve(_dateStr: string): Promise<DailyEnergyCurvePoint[] | null> {
  return null;
}

export async function getSemsDailyBars(_daysCount: 7 | 15): Promise<{
  ok: boolean;
  bars: SemsMultiDayBar[];
  error: string | null;
}> {
  return { ok: false, bars: [], error: null };
}

/** Diagnóstico seguro (sin exponer contraseñas ni tokens) para /api/solar/status. */
export async function getSemsDiagnostics() {
  const account = process.env.SEMS_ACCOUNT?.trim() || "";
  const pwd = process.env.SEMS_PASSWORD?.trim() || "";
  const { result, meta } = await getSemsTelemetryInternal();
  return {
    platform: "semsplus.goodwe.com",
    envConfigured: Boolean(account && pwd),
    accountLength: account.length,
    passwordLength: pwd.length,
    loginOk: Boolean(result.data),
    sessionSource: meta.sessionSource,
    region: meta.region,
    stationName: meta.stationName,
    stationUuid: meta.stationUuid,
    hasRealTelemetry: Boolean(result.data),
    batterySoc: result.data?.batterySoc ?? null,
    pvPowerW: result.data?.pvPowerW ?? null,
    houseLoadW: result.data?.houseLoadW ?? null,
    gridPowerW: result.data?.gridPowerW ?? null,
    todayGenerationKwh: result.data?.todayGenerationKwh ?? null,
    updatedAt: result.data?.updatedAt ?? null,
    errorCode: meta.errorCode,
    translationCode: meta.translationCode,
    error: result.error,
  };
}
