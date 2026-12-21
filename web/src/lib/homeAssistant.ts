import "server-only";
import type { SolarLiveTelemetry } from "./sems";
import { getEffectiveConnectionsConfig } from "./connectionsConfig";
import type { DashboardConnectionsValues } from "./connectionsShared";

export type DomoticDeviceId =
  | "ev_charger"
  | "radiator_1"
  | "radiator_2"
  | "cecotec"
  | "pool_pump"
  | "pool_heater";

export type GoodWeMode = "general" | "eco_charge" | "backup" | "off_grid";

export type BoilerMode = "off" | "heat" | "auto";

export type FerroliBoilerState = {
  entityId: string;
  name: string;
  available: boolean;
  mode: BoilerMode | string;
  hvacAction: string | null;
  currentTempC: number | null;
  targetTempC: number | null;
  minTempC: number;
  maxTempC: number;
  dhwTempC: number | null;
  flowTempC: number | null;
  pressureBar: number | null;
  burnerOn: boolean | null;
  presetMode: string | null;
};

export type AlarmStateValue =
  | "disarmed"
  | "armed_home"
  | "armed_night"
  | "armed_away"
  | "armed_custom_bypass"
  | "arming"
  | "pending"
  | "triggered"
  | "unavailable";

export type AlarmTargetMode =
  | "disarmed"
  | "armed_home"
  | "armed_night"
  | "armed_away"
  | "armed_custom_bypass";

export type VerisureAlarmState = {
  entityId: string;
  name: string;
  available: boolean;
  state: AlarmStateValue;
  changedBy: string | null;
  lastChanged: string | null;
  codeFormat: string | null;
  supportedFeatures: number;
};

export type SecuritySensorKind = "door" | "window" | "motion" | "climate" | "battery" | "other";

export type SecuritySensorState = {
  entityId: string;
  name: string;
  kind: SecuritySensorKind;
  state: string;
  isAlert: boolean;
  unit: string | null;
  lastChanged: string | null;
};

export type CameraProvider = "verisure" | "arlo" | "other";

export type DomoticCameraState = {
  entityId: string;
  name: string;
  provider: CameraProvider;
  available: boolean;
  state: string;
  supportsSnapshot: boolean;
  supportsStream: boolean;
  lastUpdated: string | null;
};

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
  boiler: FerroliBoilerState;
  alarm: VerisureAlarmState;
  securitySensors: SecuritySensorState[];
  cameras: DomoticCameraState[];
};

const CACHE_TTL_MS = 10 * 1000;
const CAMERA_REFRESH_COOLDOWN_MS = 30 * 1000;
const g = globalThis as unknown as {
  __haCache?: { at: number; snapshot: HomeAssistantSnapshot };
  __haCameraRefreshAt?: Record<string, number>;
};

export function invalidateHomeAssistantCache() {
  g.__haCache = undefined;
}

export function getDomoticEntityMap(values?: Partial<DashboardConnectionsValues>) {
  return {
    goodweMode: values?.haEntityGoodweMode || process.env.HA_ENTITY_GOODWE_MODE || "select.inverter_operation_mode",
    goodwePv: values?.haEntityGoodwePv || process.env.HA_ENTITY_GOODWE_PV || "sensor.pv_power",
    goodweLoad: values?.haEntityGoodweLoad || process.env.HA_ENTITY_GOODWE_LOAD || "sensor.house_consumption",
    goodweSoc: values?.haEntityGoodweSoc || process.env.HA_ENTITY_GOODWE_SOC || "sensor.battery_state_of_charge",
    goodweBatPower: values?.haEntityGoodweBatPower || process.env.HA_ENTITY_GOODWE_BAT_POWER || "sensor.battery_power",
    goodweGrid: values?.haEntityGoodweGrid || process.env.HA_ENTITY_GOODWE_GRID || "sensor.active_power",
    goodweTodayGen: values?.haEntityGoodweTodayGen || process.env.HA_ENTITY_GOODWE_TODAY_GEN || "sensor.today_s_pv_generation",

    evSwitch: values?.haEntityEvSwitch || process.env.HA_ENTITY_EV_SWITCH || "switch.cargador_coche",
    evPower: values?.haEntityEvPower || process.env.HA_ENTITY_EV_POWER || "sensor.cargador_coche_power",
    rad1Switch: values?.haEntityRad1Switch || process.env.HA_ENTITY_RAD1_SWITCH || "switch.radiador_1",
    rad1Power: values?.haEntityRad1Power || process.env.HA_ENTITY_RAD1_POWER || "sensor.radiador_1_power",
    rad2Switch: values?.haEntityRad2Switch || process.env.HA_ENTITY_RAD2_SWITCH || "switch.radiador_2",
    rad2Power: values?.haEntityRad2Power || process.env.HA_ENTITY_RAD2_POWER || "sensor.radiador_2_power",
    cecotecClimate: values?.haEntityCecotecClimate || process.env.HA_ENTITY_CECOTEC_CLIMATE || "climate.cecotec_ready_warm",
    poolPump: values?.haEntityPoolPump || process.env.HA_ENTITY_POOL_PUMP || "switch.piscina_depuradora",
    poolPumpPower: process.env.HA_ENTITY_POOL_PUMP_POWER || "sensor.piscina_depuradora_power",
    poolHeater: values?.haEntityPoolHeater || process.env.HA_ENTITY_POOL_HEATER || "switch.piscina_climatizador",
    poolHeaterPower: process.env.HA_ENTITY_POOL_HEATER_POWER || "sensor.piscina_climatizador_power",

    boilerClimate: values?.haEntityBoilerClimate || process.env.HA_ENTITY_BOILER_CLIMATE || "climate.caldera_ferroli",
    boilerDhwTemp: values?.haEntityBoilerDhwTemp || process.env.HA_ENTITY_BOILER_DHW_TEMP || "sensor.caldera_ferroli_acs_temp",
    boilerFlowTemp: values?.haEntityBoilerFlowTemp || process.env.HA_ENTITY_BOILER_FLOW_TEMP || "sensor.caldera_ferroli_impulsion_temp",
    boilerPressure: values?.haEntityBoilerPressure || process.env.HA_ENTITY_BOILER_PRESSURE || "sensor.caldera_ferroli_presion",
    boilerBurner: values?.haEntityBoilerBurner || process.env.HA_ENTITY_BOILER_BURNER || "binary_sensor.caldera_ferroli_quemador",

    alarmPanel: values?.haEntityAlarmPanel || process.env.HA_ENTITY_ALARM_PANEL || "alarm_control_panel.verisure_alarma",
    securitySensorsCsv: values?.haEntitySecuritySensors ?? process.env.HA_ENTITY_SECURITY_SENSORS ?? "",
    camerasCsv: values?.haEntityCameras ?? process.env.HA_ENTITY_CAMERAS ?? "",
  };
}

export function buildDefaultBoiler(values?: Partial<DashboardConnectionsValues>): FerroliBoilerState {
  const e = getDomoticEntityMap(values);
  return {
    entityId: e.boilerClimate,
    name: "Caldera Ferroli Connect",
    available: false,
    mode: "off",
    hvacAction: null,
    currentTempC: null,
    targetTempC: null,
    minTempC: 15,
    maxTempC: 23,
    dhwTempC: null,
    flowTempC: null,
    pressureBar: null,
    burnerOn: null,
    presetMode: null,
  };
}

export function buildDefaultAlarm(values?: Partial<DashboardConnectionsValues>): VerisureAlarmState {
  const e = getDomoticEntityMap(values);
  return {
    entityId: e.alarmPanel,
    name: "Alarma Verisure",
    available: false,
    state: "unavailable",
    changedBy: null,
    lastChanged: null,
    codeFormat: null,
    supportedFeatures: 0,
  };
}

export function buildDefaultDevices(values?: Partial<DashboardConnectionsValues>): DomoticDeviceState[] {
  const e = getDomoticEntityMap(values);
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
  ];
}

type HaRawState = {
  entity_id: string;
  state: string;
  last_changed?: string;
  last_updated?: string;
  attributes?: Record<string, unknown>;
};

function parseNum(v: string | undefined): number | null {
  if (!v || v === "unknown" || v === "unavailable") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseCsvList(csv: string): string[] {
  return csv
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const VALID_ALARM_STATES = new Set<AlarmStateValue>([
  "disarmed",
  "armed_home",
  "armed_night",
  "armed_away",
  "armed_custom_bypass",
  "arming",
  "pending",
  "triggered",
]);

function classifySensorKind(entityId: string, deviceClass: string | undefined, friendlyName: string): SecuritySensorKind {
  const dc = (deviceClass || "").toLowerCase();
  const hay = `${entityId} ${friendlyName}`.toLowerCase();
  if (dc === "door" || dc === "opening" && /puerta|door|entrada|portal/.test(hay)) return "door";
  if (dc === "window" || /ventana|window|balcon|balcón|terraza/.test(hay)) return "window";
  if (dc === "motion" || dc === "occupancy" || dc === "presence" || /movimiento|motion|pir|radar|foto/.test(hay)) return "motion";
  if (dc === "battery" || /bater[ií]a|battery/.test(hay)) return "battery";
  if (dc === "temperature" || dc === "humidity" || /temp|humedad|humidity|sentinel|aire|air/.test(hay)) return "climate";
  if (/puerta|door|entrada/.test(hay)) return "door";
  return "other";
}

function isSensorInAlert(kind: SecuritySensorKind, state: string): boolean {
  const low = state.toLowerCase();
  if (low === "unavailable" || low === "unknown") return false;
  if (kind === "door" || kind === "window" || kind === "motion") {
    return low === "on" || low === "open" || low === "detected";
  }
  if (kind === "battery") {
    if (low === "on") return true;
    const n = Number(low);
    return Number.isFinite(n) && n < 20;
  }
  return false;
}

function classifyCameraProvider(entityId: string, friendlyName: string): CameraProvider {
  const hay = `${entityId} ${friendlyName}`.toLowerCase();
  if (hay.includes("arlo")) return "arlo";
  if (hay.includes("verisure") || hay.includes("securitas") || hay.includes("foto")) return "verisure";
  return "other";
}

export function mapHomeAssistantStates(
  rawStates: HaRawState[],
  overrides?: Partial<DashboardConnectionsValues>,
): Omit<HomeAssistantSnapshot, "configured" | "connected" | "error"> {
  const byId = new Map<string, HaRawState>(rawStates.map((s) => [s.entity_id, s]));
  const e = getDomoticEntityMap(overrides);

  const devices = buildDefaultDevices(overrides).map((dev) => {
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

  // Caldera Ferroli Connect
  const boilerSt = byId.get(e.boilerClimate);
  const boilerAttrs = (boilerSt?.attributes ?? {}) as Record<string, unknown>;
  const boilerAvailable = Boolean(boilerSt && boilerSt.state !== "unavailable" && boilerSt.state !== "unknown");
  const burnerRaw = byId.get(e.boilerBurner)?.state?.toLowerCase();
  const hvacAction = typeof boilerAttrs.hvac_action === "string" ? boilerAttrs.hvac_action : null;
  const burnerOn =
    burnerRaw === "on" || burnerRaw === "true"
      ? true
      : burnerRaw === "off" || burnerRaw === "false"
        ? false
        : hvacAction === "heating"
          ? true
          : hvacAction === "idle" || hvacAction === "off"
            ? false
            : null;
  const boiler: FerroliBoilerState = {
    entityId: e.boilerClimate,
    name: typeof boilerAttrs.friendly_name === "string" ? boilerAttrs.friendly_name : "Caldera Ferroli Connect",
    available: boilerAvailable,
    mode: boilerAvailable ? boilerSt!.state : "off",
    hvacAction,
    currentTempC: typeof boilerAttrs.current_temperature === "number" ? boilerAttrs.current_temperature : null,
    targetTempC: typeof boilerAttrs.temperature === "number" ? boilerAttrs.temperature : null,
    minTempC: typeof boilerAttrs.min_temp === "number" ? boilerAttrs.min_temp : 15,
    maxTempC: typeof boilerAttrs.max_temp === "number" ? boilerAttrs.max_temp : 23,
    dhwTempC: parseNum(byId.get(e.boilerDhwTemp)?.state),
    flowTempC: parseNum(byId.get(e.boilerFlowTemp)?.state),
    pressureBar: parseNum(byId.get(e.boilerPressure)?.state),
    burnerOn,
    presetMode: typeof boilerAttrs.preset_mode === "string" ? boilerAttrs.preset_mode : null,
  };

  // Alarma Verisure (Securitas Direct España)
  const alarmPanels = rawStates.filter((s) => s.entity_id.startsWith("alarm_control_panel."));
  const alarmSt =
    byId.get(e.alarmPanel) ??
    alarmPanels.find((s) => /verisure|securitas/i.test(s.entity_id)) ??
    alarmPanels[0];
  const alarmAttrs = (alarmSt?.attributes ?? {}) as Record<string, unknown>;
  const alarmAvailable = Boolean(alarmSt && alarmSt.state !== "unavailable" && alarmSt.state !== "unknown");
  const rawAlarmState = (alarmSt?.state ?? "unavailable").toLowerCase() as AlarmStateValue;
  const alarm: VerisureAlarmState = {
    entityId: alarmSt?.entity_id ?? e.alarmPanel,
    name: typeof alarmAttrs.friendly_name === "string" ? alarmAttrs.friendly_name : "Alarma Verisure",
    available: alarmAvailable,
    state: alarmAvailable && VALID_ALARM_STATES.has(rawAlarmState) ? rawAlarmState : "unavailable",
    changedBy: typeof alarmAttrs.changed_by === "string" ? alarmAttrs.changed_by : null,
    lastChanged: alarmSt?.last_changed ?? alarmSt?.last_updated ?? null,
    codeFormat: typeof alarmAttrs.code_format === "string" ? alarmAttrs.code_format : null,
    supportedFeatures: typeof alarmAttrs.supported_features === "number" ? alarmAttrs.supported_features : 0,
  };

  // Sensores de seguridad (lista explícita CSV o autodescubrimiento verisure/securitas/sentinel)
  const explicitSensorIds = parseCsvList(e.securitySensorsCsv);
  const sensorStates = explicitSensorIds.length > 0
    ? explicitSensorIds.map((id) => byId.get(id)).filter((s): s is HaRawState => Boolean(s))
    : rawStates.filter((s) => {
        if (!s.entity_id.startsWith("binary_sensor.") && !s.entity_id.startsWith("sensor.")) return false;
        return /verisure|securitas|alarma|sentinel/i.test(s.entity_id);
      });
  const securitySensors: SecuritySensorState[] = sensorStates.map((st) => {
    const attrs = (st.attributes ?? {}) as Record<string, unknown>;
    const friendlyName = typeof attrs.friendly_name === "string" ? attrs.friendly_name : st.entity_id;
    const deviceClass = typeof attrs.device_class === "string" ? attrs.device_class : undefined;
    const kind = classifySensorKind(st.entity_id, deviceClass, friendlyName);
    const unit = typeof attrs.unit_of_measurement === "string" ? attrs.unit_of_measurement : null;
    return {
      entityId: st.entity_id,
      name: friendlyName,
      kind,
      state: st.state,
      isAlert: isSensorInAlert(kind, st.state),
      unit,
      lastChanged: st.last_changed ?? st.last_updated ?? null,
    };
  });

  // Cámaras (Verisure fotodetectores + Arlo)
  const explicitCameraIds = parseCsvList(e.camerasCsv);
  const cameraStates = explicitCameraIds.length > 0
    ? explicitCameraIds.map((id) => byId.get(id)).filter((s): s is HaRawState => Boolean(s))
    : rawStates.filter((s) => s.entity_id.startsWith("camera."));
  const cameras: DomoticCameraState[] = cameraStates.map((st) => {
    const attrs = (st.attributes ?? {}) as Record<string, unknown>;
    const friendlyName = typeof attrs.friendly_name === "string" ? attrs.friendly_name : st.entity_id;
    const features = typeof attrs.supported_features === "number" ? attrs.supported_features : 0;
    const available = st.state !== "unavailable" && st.state !== "unknown";
    return {
      entityId: st.entity_id,
      name: friendlyName,
      provider: classifyCameraProvider(st.entity_id, friendlyName),
      available,
      state: st.state,
      supportsSnapshot: available,
      supportsStream: Boolean(features & 2),
      lastUpdated: st.last_updated ?? st.last_changed ?? null,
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
    boiler,
    alarm,
    securitySensors,
    cameras,
  };
}

async function getHaConfig(): Promise<{
  baseUrl: string;
  token: string;
  values: DashboardConnectionsValues;
  alarmCode: string;
} | null> {
  const effective = await getEffectiveConnectionsConfig();
  const baseUrl = effective.values.haUrl.trim().replace(/\/+$/, "");
  const token = effective.secrets.haToken.trim();
  if (!baseUrl || !token) return null;
  return {
    baseUrl,
    token,
    values: effective.values,
    alarmCode: effective.secrets.haAlarmCode.trim(),
  };
}

function buildDisconnectedSnapshot(
  configured: boolean,
  error: string | null,
  values?: Partial<DashboardConnectionsValues>,
): HomeAssistantSnapshot {
  return {
    configured,
    connected: false,
    error,
    updatedAt: null,
    goodweMode: null,
    goodweModeOptions: [],
    goodweLive: null,
    devices: buildDefaultDevices(values),
    boiler: buildDefaultBoiler(values),
    alarm: buildDefaultAlarm(values),
    securitySensors: [],
    cameras: [],
  };
}

export async function getHomeAssistantSnapshot(forceRefresh = false): Promise<HomeAssistantSnapshot> {
  const cfg = await getHaConfig();
  if (!cfg) {
    return buildDisconnectedSnapshot(false, null);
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
      return buildDisconnectedSnapshot(true, `Home Assistant HTTP ${res.status}`, cfg.values);
    }

    const rawStates = (await res.json()) as HaRawState[];
    const mapped = mapHomeAssistantStates(rawStates, cfg.values);
    const snapshot: HomeAssistantSnapshot = {
      configured: true,
      connected: true,
      error: null,
      ...mapped,
    };
    g.__haCache = { at: Date.now(), snapshot };
    return snapshot;
  } catch (err) {
    return buildDisconnectedSnapshot(
      true,
      err instanceof Error ? err.message : "No se pudo conectar con Home Assistant",
      cfg.values,
    );
  }
}

async function callHaService(domain: string, service: string, body: Record<string, unknown>): Promise<void> {
  const cfg = await getHaConfig();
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
  const effective = await getEffectiveConnectionsConfig();
  const e = getDomoticEntityMap(effective.values);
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

export const GOODWE_MODE_LABELS: Record<GoodWeMode, string> = {
  general: "General mode",
  eco_charge: "Eco charge mode",
  backup: "Backup mode",
  off_grid: "Off grid mode",
};

export async function setGoodWeOperationMode(mode: GoodWeMode): Promise<{ success: boolean; message: string }> {
  const effective = await getEffectiveConnectionsConfig();
  const e = getDomoticEntityMap(effective.values);

  await callHaService("select", "select_option", {
    entity_id: e.goodweMode,
    option: GOODWE_MODE_LABELS[mode],
  });

  return { success: true, message: `Modo inversor GoodWe cambiado a ${GOODWE_MODE_LABELS[mode]}.` };
}

export function normalizeBoilerTemp(targetTempC: number): number {
  if (!Number.isFinite(targetTempC) || targetTempC < 15 || targetTempC > 23) {
    throw new Error(`Temperatura de caldera fuera de rango seguro (15 °C – 23 °C): ${targetTempC}`);
  }
  return Math.round(targetTempC * 2) / 2;
}

export async function setFerroliBoilerTemperature(
  targetTempC: number,
): Promise<{ success: boolean; message: string; targetTempC: number }> {
  const temp = normalizeBoilerTemp(targetTempC);
  const effective = await getEffectiveConnectionsConfig();
  const e = getDomoticEntityMap(effective.values);

  await callHaService("climate", "set_temperature", {
    entity_id: e.boilerClimate,
    temperature: temp,
  });

  return {
    success: true,
    targetTempC: temp,
    message: `Caldera Ferroli ajustada a ${temp.toFixed(1)} °C.`,
  };
}

export async function setFerroliBoilerMode(mode: BoilerMode): Promise<{ success: boolean; message: string }> {
  const effective = await getEffectiveConnectionsConfig();
  const e = getDomoticEntityMap(effective.values);

  await callHaService("climate", "set_hvac_mode", {
    entity_id: e.boilerClimate,
    hvac_mode: mode,
  });

  const label = mode === "off" ? "apagada" : mode === "auto" ? "en modo automático" : "en calefacción";
  return { success: true, message: `Caldera Ferroli ${label}.` };
}

const ALARM_SERVICE_MAP: Record<AlarmTargetMode, { service: string; label: string }> = {
  disarmed: { service: "alarm_disarm", label: "Desconectada" },
  armed_away: { service: "alarm_arm_away", label: "Armada Total" },
  armed_home: { service: "alarm_arm_home", label: "Parcial Día" },
  armed_night: { service: "alarm_arm_night", label: "Parcial Noche" },
  armed_custom_bypass: { service: "alarm_arm_custom_bypass", label: "Perimetral" },
};

export async function setVerisureAlarmMode(
  mode: AlarmTargetMode,
  code?: string,
): Promise<{ success: boolean; message: string }> {
  const snapshot = await getHomeAssistantSnapshot();
  const effective = await getEffectiveConnectionsConfig();
  const e = getDomoticEntityMap(effective.values);
  const entityId = snapshot.alarm.entityId || e.alarmPanel;
  const spec = ALARM_SERVICE_MAP[mode];
  const alarmCode = code?.trim() || effective.secrets.haAlarmCode.trim() || "";

  const payload: Record<string, unknown> = { entity_id: entityId };
  if (alarmCode) {
    payload.code = alarmCode;
  }

  await callHaService("alarm_control_panel", spec.service, payload);

  return { success: true, message: `Alarma Verisure cambiada a: ${spec.label}.` };
}

export async function fetchHaCameraProxyImage(
  entityId: string,
  opts?: { refresh?: boolean },
): Promise<{
  ok: boolean;
  status: number;
  contentType?: string;
  buffer?: Buffer;
  error?: string;
}> {
  if (!/^camera\.[a-z0-9_]+$/i.test(entityId)) {
    return { ok: false, status: 400, error: "Identificador de cámara inválido." };
  }

  const cfg = await getHaConfig();
  if (!cfg) {
    return { ok: false, status: 503, error: "Home Assistant no está configurado." };
  }

  const snapshot = await getHomeAssistantSnapshot();
  if (!snapshot.connected) {
    return { ok: false, status: 503, error: snapshot.error || "Home Assistant sin conexión." };
  }

  const allowed = snapshot.cameras.some((c) => c.entityId === entityId);
  if (!allowed) {
    return { ok: false, status: 404, error: "Cámara no encontrada en Home Assistant." };
  }

  if (opts?.refresh) {
    const refreshMap = (g.__haCameraRefreshAt ??= {});
    const lastAt = refreshMap[entityId] ?? 0;
    if (Date.now() - lastAt >= CAMERA_REFRESH_COOLDOWN_MS) {
      refreshMap[entityId] = Date.now();
      await callHaService("camera", "snapshot", {
        entity_id: entityId,
        filename: `/config/www/hd_cam_${entityId.replace(/[^a-z0-9_]/gi, "_")}.jpg`,
      }).catch(() => {
        // Algunos fotodetectores/cámaras no admiten camera.snapshot con filename
      });
    }
  }

  try {
    const res = await fetch(`${cfg.baseUrl}/api/camera_proxy/${encodeURIComponent(entityId)}`, {
      headers: {
        Authorization: `Bearer ${cfg.token}`,
      },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    });

    if (!res.ok) {
      return { ok: false, status: res.status, error: `Home Assistant camera_proxy HTTP ${res.status}` };
    }

    const contentType = res.headers.get("content-type") || "image/jpeg";
    const arr = await res.arrayBuffer();
    return { ok: true, status: 200, contentType, buffer: Buffer.from(arr) };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      error: err instanceof Error ? err.message : "Error obteniendo imagen de cámara.",
    };
  }
}
