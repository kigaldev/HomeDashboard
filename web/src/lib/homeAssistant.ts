import "server-only";
import type { SolarLiveTelemetry } from "./sems";

export type DomoticDeviceId =
  | "ev_charger"
  | "radiator_1"
  | "radiator_2"
  | "cecotec"
  | "pool_pump"
  | "pool_heater";

export type GoodWeMode = "general" | "eco_charge" | "backup" | "off_grid";

export type DomoticDeviceState = {
  id: DomoticDeviceId;
  name: string;
  icon: string;
  category: "ev" | "heating" | "pool";
  entityId: string;
  powerEntityId?: string;
  isOn: boolean;
  available: boolean;
  powerW: number | null;
  temperatureC?: number | null;
  targetTempC?: number | null;
  subtitle: string;
};

export type HomeAssistantSnapshot = {
  configured: boolean;
  connected: boolean;
  error: string | null;
  updatedAt: string | null;
  goodweMode: string | null;
  goodweModeOptions: string[];
  goodweLive: SolarLiveTelemetry | null;
  devices: DomoticDeviceState[];
};

const CACHE_TTL_MS = 10 * 1000;
const g = globalThis as unknown as {
  __haCache?: { at: number; snapshot: HomeAssistantSnapshot };
};

export function getDomoticEntityMap() {
  return {
    goodweMode: process.env.HA_ENTITY_GOODWE_MODE || "select.inverter_operation_mode",
    goodwePv: process.env.HA_ENTITY_GOODWE_PV || "sensor.pv_power",
    goodweLoad: process.env.HA_ENTITY_GOODWE_LOAD || "sensor.house_consumption",
    goodweSoc: process.env.HA_ENTITY_GOODWE_SOC || "sensor.battery_state_of_charge",
    goodweBatPower: process.env.HA_ENTITY_GOODWE_BAT_POWER || "sensor.battery_power",
    goodweGrid: process.env.HA_ENTITY_GOODWE_GRID || "sensor.active_power",
    goodweTodayGen: process.env.HA_ENTITY_GOODWE_TODAY_GEN || "sensor.today_s_pv_generation",

    evSwitch: process.env.HA_ENTITY_EV_SWITCH || "switch.cargador_coche",
    evPower: process.env.HA_ENTITY_EV_POWER || "sensor.cargador_coche_power",
    rad1Switch: process.env.HA_ENTITY_RAD1_SWITCH || "switch.radiador_1",
    rad1Power: process.env.HA_ENTITY_RAD1_POWER || "sensor.radiador_1_power",
    rad2Switch: process.env.HA_ENTITY_RAD2_SWITCH || "switch.radiador_2",
    rad2Power: process.env.HA_ENTITY_RAD2_POWER || "sensor.radiador_2_power",
    cecotecClimate: process.env.HA_ENTITY_CECOTEC_CLIMATE || "climate.cecotec_ready_warm",
    poolPump: process.env.HA_ENTITY_POOL_PUMP || "switch.piscina_depuradora",
    poolPumpPower: process.env.HA_ENTITY_POOL_PUMP_POWER || "sensor.piscina_depuradora_power",
    poolHeater: process.env.HA_ENTITY_POOL_HEATER || "switch.piscina_climatizador",
    poolHeaterPower: process.env.HA_ENTITY_POOL_HEATER_POWER || "sensor.piscina_climatizador_power",
  };
}

export function buildDefaultDevices(): DomoticDeviceState[] {
  const e = getDomoticEntityMap();
  return [
    {
      id: "ev_charger",
      name: "Cargador Coche Eléctrico",
      icon: "🚗",
      category: "ev",
      entityId: e.evSwitch,
      powerEntityId: e.evPower,
      isOn: false,
      available: false,
      powerW: null,
      subtitle: "Enchufe Wi-Fi · Máx. 10 A (~2,3 kW)",
    },
    {
      id: "radiator_1",
      name: "Radiador Eléctrico 1",
      icon: "🔥",
      category: "heating",
      entityId: e.rad1Switch,
      powerEntityId: e.rad1Power,
      isOn: false,
      available: false,
      powerW: null,
      subtitle: "Enchufe Wi-Fi · Prioridad excedente solar",
    },
    {
      id: "radiator_2",
      name: "Radiador Eléctrico 2",
      icon: "🔥",
      category: "heating",
      entityId: e.rad2Switch,
      powerEntityId: e.rad2Power,
      isOn: false,
      available: false,
      powerW: null,
      subtitle: "Enchufe Wi-Fi · Prioridad excedente solar",
    },
    {
      id: "cecotec",
      name: "Cecotec Ready Warm",
      icon: "🌡️",
      category: "heating",
      entityId: e.cecotecClimate,
      isOn: false,
      available: false,
      powerW: null,
      temperatureC: null,
      targetTempC: null,
      subtitle: "Wi-Fi (Tuya Local) · Apoyo solar",
    },
    {
      id: "pool_pump",
      name: "Depuradora Piscina",
      icon: "💧",
      category: "pool",
      entityId: e.poolPump,
      powerEntityId: e.poolPumpPower,
      isOn: false,
      available: false,
      powerW: null,
      subtitle: "Filtración solar · Requerida para climatizador",
    },
    {
      id: "pool_heater",
      name: "Climatizador Piscina",
      icon: "🏊",
      category: "pool",
      entityId: e.poolHeater,
      powerEntityId: e.poolHeaterPower,
      isOn: false,
      available: false,
      powerW: null,
      subtitle: "Con enclavamiento de seguridad con depuradora",
    },
  ];
}

type HaRawState = {
  entity_id: string;
  state: string;
  attributes?: Record<string, unknown>;
};

function parseNum(v: string | undefined): number | null {
  if (!v || v === "unknown" || v === "unavailable") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function mapHomeAssistantStates(rawStates: HaRawState[]): Omit<HomeAssistantSnapshot, "configured" | "connected" | "error"> {
  const byId = new Map<string, HaRawState>(rawStates.map((s) => [s.entity_id, s]));
  const e = getDomoticEntityMap();

  const devices = buildDefaultDevices().map((dev) => {
    const st = byId.get(dev.entityId);
    const pwrSt = dev.powerEntityId ? byId.get(dev.powerEntityId) : undefined;
    const isUnavailable = !st || st.state === "unavailable" || st.state === "unknown";
    const isOn = !isUnavailable && st.state !== "off" && st.state !== "idle";
    const powerW = parseNum(pwrSt?.state);

    const attrs = (st?.attributes ?? {}) as Record<string, unknown>;
    const currentTemp = typeof attrs.current_temperature === "number" ? attrs.current_temperature : null;
    const targetTemp = typeof attrs.temperature === "number" ? attrs.temperature : null;

    return {
      ...dev,
      available: !isUnavailable,
      isOn,
      powerW: powerW !== null ? Math.round(powerW) : null,
      temperatureC: dev.id === "cecotec" ? currentTemp : undefined,
      targetTempC: dev.id === "cecotec" ? targetTemp : undefined,
    };
  });

  const modeSt = byId.get(e.goodweMode);
  const goodweMode = modeSt && modeSt.state !== "unavailable" && modeSt.state !== "unknown" ? modeSt.state : null;
  const goodweModeOptions = Array.isArray(modeSt?.attributes?.options)
    ? (modeSt.attributes.options as string[])
    : [];

  const pvW = parseNum(byId.get(e.goodwePv)?.state);
  const loadW = parseNum(byId.get(e.goodweLoad)?.state);
  const soc = parseNum(byId.get(e.goodweSoc)?.state);
  const batW = parseNum(byId.get(e.goodweBatPower)?.state);
  const gridW = parseNum(byId.get(e.goodweGrid)?.state);
  const todayGen = parseNum(byId.get(e.goodweTodayGen)?.state);

  const hasGoodWe = pvW !== null || loadW !== null || soc !== null;
  const goodweLive: SolarLiveTelemetry | null = hasGoodWe
    ? {
        pvPowerW: Math.round(pvW ?? 0),
        houseLoadW: Math.round(loadW ?? 0),
        batterySoc: Math.max(0, Math.min(100, Math.round(soc ?? 0))),
        batteryPowerW: Math.round(batW ?? 0),
        gridPowerW: Math.round(gridW ?? 0),
        todayGenerationKwh: Number((todayGen ?? 0).toFixed(2)),
        inverterStatus: "Local (Home Assistant)",
        updatedAt: new Date().toISOString(),
      }
    : null;

  return {
    updatedAt: new Date().toISOString(),
    goodweMode,
    goodweModeOptions,
    goodweLive,
    devices,
  };
}

function getHaConfig(): { baseUrl: string; token: string } | null {
  const baseUrl = process.env.HA_URL?.trim().replace(/\/+$/, "");
  const token = process.env.HA_TOKEN?.trim();
  if (!baseUrl || !token) return null;
  return { baseUrl, token };
}

export async function getHomeAssistantSnapshot(forceRefresh = false): Promise<HomeAssistantSnapshot> {
  const cfg = getHaConfig();
  if (!cfg) {
    return {
      configured: false,
      connected: false,
      error: null,
      updatedAt: null,
      goodweMode: null,
      goodweModeOptions: [],
      goodweLive: null,
      devices: buildDefaultDevices(),
    };
  }

  if (!forceRefresh && g.__haCache && Date.now() - g.__haCache.at < CACHE_TTL_MS) {
    return g.__haCache.snapshot;
  }

  try {
    const res = await fetch(`${cfg.baseUrl}/api/states`, {
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        configured: true,
        connected: false,
        error: `Home Assistant HTTP ${res.status}`,
        updatedAt: null,
        goodweMode: null,
        goodweModeOptions: [],
        goodweLive: null,
        devices: buildDefaultDevices(),
      };
    }

    const rawStates = (await res.json()) as HaRawState[];
    const mapped = mapHomeAssistantStates(rawStates);
    const snapshot: HomeAssistantSnapshot = {
      configured: true,
      connected: true,
      error: null,
      ...mapped,
    };
    g.__haCache = { at: Date.now(), snapshot };
    return snapshot;
  } catch (err) {
    return {
      configured: true,
      connected: false,
      error: err instanceof Error ? err.message : "No se pudo conectar con Home Assistant",
      updatedAt: null,
      goodweMode: null,
      goodweModeOptions: [],
      goodweLive: null,
      devices: buildDefaultDevices(),
    };
  }
}

async function callHaService(domain: string, service: string, body: Record<string, unknown>): Promise<void> {
  const cfg = getHaConfig();
  if (!cfg) {
    throw new Error("Home Assistant no configurado (falta HA_URL o HA_TOKEN)");
  }

  const res = await fetch(`${cfg.baseUrl}/api/services/${domain}/${service}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Error Home Assistant (${domain}.${service}): HTTP ${res.status}`);
  }
  // Invalidar caché para reflejar el nuevo estado inmediatamente
  g.__haCache = undefined;
}

export async function toggleDomoticDevice(
  deviceId: DomoticDeviceId,
  turnOn: boolean,
  options?: { poolInterlockEnabled?: boolean },
): Promise<{ success: boolean; message: string }> {
  const e = getDomoticEntityMap();
  const interlock = options?.poolInterlockEnabled ?? true;

  // Enclavamiento de seguridad de piscina: no encender climatizador sin depuradora activa
  if (deviceId === "pool_heater" && turnOn && interlock) {
    await callHaService("switch", "turn_on", { entity_id: e.poolPump });
  }

  if (deviceId === "cecotec") {
    await callHaService("climate", turnOn ? "turn_on" : "turn_off", { entity_id: e.cecotecClimate });
    return { success: true, message: `Cecotec Ready Warm ${turnOn ? "encendido" : "apagado"}.` };
  }

  const switchMap: Record<Exclude<DomoticDeviceId, "cecotec">, string> = {
    ev_charger: e.evSwitch,
    radiator_1: e.rad1Switch,
    radiator_2: e.rad2Switch,
    pool_pump: e.poolPump,
    pool_heater: e.poolHeater,
  };

  // Si se apaga la depuradora y el enclavamiento está activo, apagar primero el climatizador
  if (deviceId === "pool_pump" && !turnOn && interlock) {
    await callHaService("switch", "turn_off", { entity_id: e.poolHeater }).catch(() => {});
  }

  await callHaService("switch", turnOn ? "turn_on" : "turn_off", {
    entity_id: switchMap[deviceId],
  });

  return { success: true, message: `Dispositivo ${deviceId} ${turnOn ? "encendido" : "apagado"}.` };
}

export async function setGoodWeOperationMode(mode: GoodWeMode): Promise<{ success: boolean; message: string }> {
  const e = getDomoticEntityMap();
  const modeLabelMap: Record<GoodWeMode, string> = {
    general: "General mode",
    eco_charge: "Eco charge mode",
    backup: "Backup mode",
    off_grid: "Off grid mode",
  };

  await callHaService("select", "select_option", {
    entity_id: e.goodweMode,
    option: modeLabelMap[mode],
  });

  return { success: true, message: `Modo inversor GoodWe cambiado a ${modeLabelMap[mode]}.` };
}
