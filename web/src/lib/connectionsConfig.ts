import "server-only";
import { getSetting, setSetting, saveDomoticsAutomationConfig } from "./repo";
import { hashPin } from "./session";
import {
  DEFAULT_CONNECTIONS_VALUES,
  SECRET_FIELD_KEYS,
  type ConnectionsPatchInput,
  type ConnectionsUiPayload,
  type DashboardConnectionsValues,
  type SecretFieldKey,
  type SecretSource,
} from "./connectionsShared";

export const CONNECTIONS_SETTING_KEY = "dashboard_connections_config";
const CACHE_TTL_MS = 15_000;

type StoredConnectionsRecord = {
  values?: Partial<DashboardConnectionsValues>;
  secrets?: Partial<Record<SecretFieldKey, string>>;
};

export type EffectiveConnectionsConfig = {
  values: DashboardConnectionsValues;
  secrets: Record<SecretFieldKey, string>;
  secretSources: Record<SecretFieldKey, SecretSource>;
};

const g = globalThis as unknown as {
  __connectionsCfgCache?: { at: number; effective: EffectiveConnectionsConfig };
};

export function invalidateConnectionsConfigCache() {
  g.__connectionsCfgCache = undefined;
}

function cleanStr(v: string | undefined | null): string {
  return typeof v === "string" ? v.trim() : "";
}

function cleanBaseUrl(v: string | undefined | null): string {
  return cleanStr(v).replace(/\/+$/, "");
}

function validateUrlProtocol(
  rawUrl: string,
  fieldLabel: string,
  allowedProtocols: Array<"http:" | "https:">,
): string {
  const cleaned = cleanBaseUrl(rawUrl);
  if (!cleaned) return "";
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error(`${fieldLabel} no es una URL válida.`);
  }
  if (!allowedProtocols.includes(parsed.protocol as "http:" | "https:")) {
    throw new Error(
      `${fieldLabel} debe usar protocolo ${allowedProtocols.join(" o ")}.`,
    );
  }
  return cleaned;
}

function readEnvString(key: string): string {
  return cleanStr(process.env[key]).replace(/^["']|["']$/g, "");
}

async function readStoredRecord(): Promise<StoredConnectionsRecord> {
  try {
    const raw = await getSetting(CONNECTIONS_SETTING_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredConnectionsRecord;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function getEffectiveConnectionsConfig(forceRefresh = false): Promise<EffectiveConnectionsConfig> {
  if (!forceRefresh && g.__connectionsCfgCache && Date.now() - g.__connectionsCfgCache.at < CACHE_TTL_MS) {
    return g.__connectionsCfgCache.effective;
  }

  const stored = await readStoredRecord();
  const sv = stored.values ?? {};
  const ss = stored.secrets ?? {};

  const pickStr = (dbVal: unknown, envKeys: string[], fallback: string): string => {
    if (typeof dbVal === "string" && dbVal.trim() !== "") return dbVal.trim();
    for (const k of envKeys) {
      const e = readEnvString(k);
      if (e) return e;
    }
    return fallback;
  };

  const pickUrl = (dbVal: unknown, envKeys: string[], fallback: string): string => {
    return cleanBaseUrl(pickStr(dbVal, envKeys, fallback));
  };

  const envAgentEnabledRaw = readEnvString("DOMOTICS_AGENT_ENABLED").toLowerCase();
  const domoticsAgentEnabled =
    typeof sv.domoticsAgentEnabled === "boolean"
      ? sv.domoticsAgentEnabled
      : envAgentEnabledRaw === "false"
        ? false
        : DEFAULT_CONNECTIONS_VALUES.domoticsAgentEnabled;

  const values: DashboardConnectionsValues = {
    haUrl: pickUrl(sv.haUrl, ["HA_URL"], DEFAULT_CONNECTIONS_VALUES.haUrl),
    haEntityGoodweMode: pickStr(sv.haEntityGoodweMode, ["HA_ENTITY_GOODWE_MODE"], DEFAULT_CONNECTIONS_VALUES.haEntityGoodweMode),
    haEntityGoodwePv: pickStr(sv.haEntityGoodwePv, ["HA_ENTITY_GOODWE_PV"], DEFAULT_CONNECTIONS_VALUES.haEntityGoodwePv),
    haEntityGoodweLoad: pickStr(sv.haEntityGoodweLoad, ["HA_ENTITY_GOODWE_LOAD"], DEFAULT_CONNECTIONS_VALUES.haEntityGoodweLoad),
    haEntityGoodweSoc: pickStr(sv.haEntityGoodweSoc, ["HA_ENTITY_GOODWE_SOC"], DEFAULT_CONNECTIONS_VALUES.haEntityGoodweSoc),
    haEntityGoodweBatPower: pickStr(sv.haEntityGoodweBatPower, ["HA_ENTITY_GOODWE_BAT_POWER"], DEFAULT_CONNECTIONS_VALUES.haEntityGoodweBatPower),
    haEntityGoodweGrid: pickStr(sv.haEntityGoodweGrid, ["HA_ENTITY_GOODWE_GRID"], DEFAULT_CONNECTIONS_VALUES.haEntityGoodweGrid),
    haEntityGoodweTodayGen: pickStr(sv.haEntityGoodweTodayGen, ["HA_ENTITY_GOODWE_TODAY_GEN"], DEFAULT_CONNECTIONS_VALUES.haEntityGoodweTodayGen),

    haEntityEvSwitch: pickStr(sv.haEntityEvSwitch, ["HA_ENTITY_EV_SWITCH"], DEFAULT_CONNECTIONS_VALUES.haEntityEvSwitch),
    haEntityEvPower: pickStr(sv.haEntityEvPower, ["HA_ENTITY_EV_POWER"], DEFAULT_CONNECTIONS_VALUES.haEntityEvPower),
    haEntityRad1Switch: pickStr(sv.haEntityRad1Switch, ["HA_ENTITY_RAD1_SWITCH"], DEFAULT_CONNECTIONS_VALUES.haEntityRad1Switch),
    haEntityRad1Power: pickStr(sv.haEntityRad1Power, ["HA_ENTITY_RAD1_POWER"], DEFAULT_CONNECTIONS_VALUES.haEntityRad1Power),
    haEntityRad2Switch: pickStr(sv.haEntityRad2Switch, ["HA_ENTITY_RAD2_SWITCH"], DEFAULT_CONNECTIONS_VALUES.haEntityRad2Switch),
    haEntityRad2Power: pickStr(sv.haEntityRad2Power, ["HA_ENTITY_RAD2_POWER"], DEFAULT_CONNECTIONS_VALUES.haEntityRad2Power),
    haEntityCecotecClimate: pickStr(sv.haEntityCecotecClimate, ["HA_ENTITY_CECOTEC_CLIMATE"], DEFAULT_CONNECTIONS_VALUES.haEntityCecotecClimate),
    haEntityPoolPump: pickStr(sv.haEntityPoolPump, ["HA_ENTITY_POOL_PUMP"], DEFAULT_CONNECTIONS_VALUES.haEntityPoolPump),
    haEntityPoolHeater: pickStr(sv.haEntityPoolHeater, ["HA_ENTITY_POOL_HEATER"], DEFAULT_CONNECTIONS_VALUES.haEntityPoolHeater),

    haEntityBoilerClimate: pickStr(sv.haEntityBoilerClimate, ["HA_ENTITY_BOILER_CLIMATE"], DEFAULT_CONNECTIONS_VALUES.haEntityBoilerClimate),
    haEntityBoilerDhwTemp: pickStr(sv.haEntityBoilerDhwTemp, ["HA_ENTITY_BOILER_DHW_TEMP"], DEFAULT_CONNECTIONS_VALUES.haEntityBoilerDhwTemp),
    haEntityBoilerFlowTemp: pickStr(sv.haEntityBoilerFlowTemp, ["HA_ENTITY_BOILER_FLOW_TEMP"], DEFAULT_CONNECTIONS_VALUES.haEntityBoilerFlowTemp),
    haEntityBoilerPressure: pickStr(sv.haEntityBoilerPressure, ["HA_ENTITY_BOILER_PRESSURE"], DEFAULT_CONNECTIONS_VALUES.haEntityBoilerPressure),
    haEntityBoilerBurner: pickStr(sv.haEntityBoilerBurner, ["HA_ENTITY_BOILER_BURNER"], DEFAULT_CONNECTIONS_VALUES.haEntityBoilerBurner),

    haEntityAlarmPanel: pickStr(sv.haEntityAlarmPanel, ["HA_ENTITY_ALARM_PANEL"], DEFAULT_CONNECTIONS_VALUES.haEntityAlarmPanel),
    haEntitySecuritySensors: pickStr(sv.haEntitySecuritySensors, ["HA_ENTITY_SECURITY_SENSORS"], DEFAULT_CONNECTIONS_VALUES.haEntitySecuritySensors),
    haEntityCameras: pickStr(sv.haEntityCameras, ["HA_ENTITY_CAMERAS"], DEFAULT_CONNECTIONS_VALUES.haEntityCameras),
    verisureAppUrl: pickUrl(sv.verisureAppUrl, ["VERISURE_APP_URL"], DEFAULT_CONNECTIONS_VALUES.verisureAppUrl),
    arloAppUrl: pickUrl(sv.arloAppUrl, ["ARLO_APP_URL"], DEFAULT_CONNECTIONS_VALUES.arloAppUrl),

    domoticsLlmBaseUrl: pickUrl(sv.domoticsLlmBaseUrl, ["DOMOTICS_LLM_BASE_URL", "LLM_BASE_URL"], DEFAULT_CONNECTIONS_VALUES.domoticsLlmBaseUrl),
    domoticsLlmModel: pickStr(sv.domoticsLlmModel, ["DOMOTICS_LLM_MODEL", "LLM_MODEL"], DEFAULT_CONNECTIONS_VALUES.domoticsLlmModel),
    domoticsAgentEnabled,
    domoticsAgentCron: pickStr(sv.domoticsAgentCron, ["DOMOTICS_AGENT_CRON"], DEFAULT_CONNECTIONS_VALUES.domoticsAgentCron),

    semsAccount: pickStr(sv.semsAccount, ["SEMS_ACCOUNT"], DEFAULT_CONNECTIONS_VALUES.semsAccount),
    semsStationId: pickStr(sv.semsStationId, ["SEMS_STATION_ID"], DEFAULT_CONNECTIONS_VALUES.semsStationId),
    octopusEmail: pickStr(sv.octopusEmail, ["OCTOPUS_EMAIL"], DEFAULT_CONNECTIONS_VALUES.octopusEmail),
    octopusAccountNumber: pickStr(sv.octopusAccountNumber, ["OCTOPUS_ACCOUNT_NUMBER"], DEFAULT_CONNECTIONS_VALUES.octopusAccountNumber),

    telegramChatId: pickStr(sv.telegramChatId, ["TELEGRAM_CHAT_ID"], DEFAULT_CONNECTIONS_VALUES.telegramChatId),
    telegramAllowedUsers: pickStr(sv.telegramAllowedUsers, ["TELEGRAM_ALLOWED_USERS"], DEFAULT_CONNECTIONS_VALUES.telegramAllowedUsers),
  };

  const secretEnvMap: Record<SecretFieldKey, string> = {
    haToken: "HA_TOKEN",
    haAlarmCode: "HA_ALARM_CODE",
    domoticsAlarmPin: "DOMOTICS_ALARM_PIN",
    semsPassword: "SEMS_PASSWORD",
    octopusPassword: "OCTOPUS_PASSWORD",
    telegramBotToken: "TELEGRAM_BOT_TOKEN",
  };

  const secrets = {} as Record<SecretFieldKey, string>;
  const secretSources = {} as Record<SecretFieldKey, SecretSource>;

  for (const key of SECRET_FIELD_KEYS) {
    const dbVal = cleanStr(ss[key]);
    if (dbVal) {
      secrets[key] = dbVal;
      secretSources[key] = "db";
    } else {
      const envVal = readEnvString(secretEnvMap[key]);
      if (envVal) {
        secrets[key] = envVal;
        secretSources[key] = "env";
      } else {
        secrets[key] = "";
        secretSources[key] = "none";
      }
    }
  }

  const effective: EffectiveConnectionsConfig = { values, secrets, secretSources };
  g.__connectionsCfgCache = { at: Date.now(), effective };
  return effective;
}

/** Versión segura para el navegador: jamás expone contraseñas, tokens ni PINs. */
export async function getConnectionsConfigForUi(): Promise<ConnectionsUiPayload> {
  const effective = await getEffectiveConnectionsConfig();
  return {
    values: effective.values,
    secrets: effective.secretSources,
  };
}

export async function saveConnectionsConfig(patch: ConnectionsPatchInput): Promise<ConnectionsUiPayload> {
  const existing = await readStoredRecord();
  const nextValues: Partial<DashboardConnectionsValues> = { ...(existing.values ?? {}) };
  const nextSecrets: Partial<Record<SecretFieldKey, string>> = { ...(existing.secrets ?? {}) };

  if (patch.values) {
    for (const [rawKey, rawVal] of Object.entries(patch.values)) {
      const k = rawKey as keyof DashboardConnectionsValues;
      if (k === "domoticsAgentEnabled") {
        if (typeof rawVal === "boolean") nextValues.domoticsAgentEnabled = rawVal;
      } else if (typeof rawVal === "string") {
        let cleaned = cleanStr(rawVal);
        if (cleaned !== "") {
          if (k === "haUrl") {
            cleaned = validateUrlProtocol(cleaned, "URL de Home Assistant", ["http:", "https:"]);
          } else if (k === "domoticsLlmBaseUrl") {
            cleaned = validateUrlProtocol(cleaned, "URL de IA Local Muse Glimmer 1.5", ["http:", "https:"]);
          } else if (k === "arloAppUrl") {
            cleaned = validateUrlProtocol(cleaned, "URL de Arlo Live", ["https:"]);
          } else if (k === "verisureAppUrl") {
            cleaned = validateUrlProtocol(cleaned, "URL de My Verisure", ["https:"]);
          }
        }
        if (cleaned === "") {
          delete nextValues[k];
        } else {
          nextValues[k] = cleaned;
        }
      }
    }
  }

  if (patch.clearSecrets && Array.isArray(patch.clearSecrets)) {
    for (const key of patch.clearSecrets) {
      if (SECRET_FIELD_KEYS.includes(key)) {
        delete nextSecrets[key];
      }
    }
  }

  if (patch.secrets) {
    for (const key of SECRET_FIELD_KEYS) {
      const rawVal = patch.secrets[key];
      if (typeof rawVal !== "string") continue;
      const cleaned = rawVal.trim();
      if (!cleaned) continue;

      if (key === "domoticsAlarmPin") {
        if (!/^\d{4,8}$/.test(cleaned)) {
          throw new Error("El PIN de desarmado debe tener entre 4 y 8 dígitos numéricos.");
        }
        nextSecrets[key] = hashPin(cleaned);
      } else if (key === "telegramBotToken") {
        nextSecrets[key] = cleaned.replace(/^bot/i, "").trim();
      } else {
        nextSecrets[key] = cleaned;
      }
    }
  }

  await setSetting(
    CONNECTIONS_SETTING_KEY,
    JSON.stringify({ values: nextValues, secrets: nextSecrets }),
  );

  // Sincronizar URLs y estado del agente con la pestaña Domótica si se actualizaron
  const domPatch: { arloAppUrl?: string; verisureAppUrl?: string; agentEnabled?: boolean } = {};
  if (patch.values?.arloAppUrl !== undefined && nextValues.arloAppUrl) {
    domPatch.arloAppUrl = nextValues.arloAppUrl;
  }
  if (patch.values?.verisureAppUrl !== undefined && nextValues.verisureAppUrl) {
    domPatch.verisureAppUrl = nextValues.verisureAppUrl;
  }
  if (typeof patch.values?.domoticsAgentEnabled === "boolean") {
    domPatch.agentEnabled = patch.values.domoticsAgentEnabled;
  }
  if (Object.keys(domPatch).length > 0) {
    await saveDomoticsAutomationConfig(domPatch).catch(() => {});
  }

  invalidateConnectionsConfigCache();
  return getConnectionsConfigForUi();
}
