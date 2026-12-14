import "server-only";
import { getSolarForecast } from "./solarForecast";
import { getSemsTelemetry, type SolarLiveTelemetry } from "./sems";
import {
  GOODWE_MODE_LABELS,
  getHomeAssistantSnapshot,
  setGoodWeOperationMode,
  toggleDomoticDevice,
  type DomoticDeviceId,
  type DomoticDeviceState,
  type GoodWeMode,
} from "./homeAssistant";
import { getEnergyContracts, getSolarAutomationConfig, type SolarAutomationConfig } from "./repo";
import { extractTariffPrices } from "./energyShared";
import { evaluateOpportunityAlert } from "./solarAlerts";
import { claimAlertCooldown, isPushConfigured, sendPushToAll } from "./push";
import { hourNow } from "./dates";

export type NightDecision = {
  action: "set_mode" | "none";
  mode?: GoodWeMode;
  shouldNotify: boolean;
  message: string;
};

export type SurplusDecision = {
  action: "turn_on" | "turn_off" | "none";
  deviceId?: DomoticDeviceId;
  reason: string;
};

/**
 * Decisión pura nocturna (22:30h): evalúa si programar carga en Valle P3
 * según previsión solar de mañana, SoC actual y potencia nocturna P2 (5,1 kW).
 */
export function evaluateNightBatteryDecision(input: {
  tomorrowKwh: number | null;
  batterySoc: number | null;
  evChargingNow: boolean;
  config: SolarAutomationConfig;
  haConnected: boolean;
}): NightDecision {
  const { tomorrowKwh, batterySoc, evChargingNow, config, haConnected } = input;

  if (!config.autoNightBatteryCharge || tomorrowKwh === null) {
    return {
      action: "none",
      shouldNotify: false,
      message: "Regla de carga nocturna desactivada o sin previsión solar.",
    };
  }

  if (tomorrowKwh < 10) {
    const targetSoc = tomorrowKwh < 5 ? 90 : 75;
    if (evChargingNow && config.protectValleyPowerLimit) {
      return {
        action: "none",
        shouldNotify: true,
        message: `⚠️ Mañana previsión solar baja (${tomorrowKwh.toFixed(1)} kWh), pero el coche eléctrico está cargando. Para respetar tu potencia Valle P2 de 5,1 kW no se activa carga simultánea de batería.`,
      };
    }

    if (batterySoc !== null && batterySoc >= targetSoc) {
      return {
        action: "none",
        shouldNotify: false,
        message: `Batería ya al ${batterySoc}% (>= objetivo ${targetSoc}%), no hace falta cargar en Valle.`,
      };
    }

    return {
      action: haConnected ? "set_mode" : "none",
      mode: "eco_charge",
      shouldNotify: true,
      message: haConnected
        ? `🌧️ Mañana previsión solar baja (${tomorrowKwh.toFixed(1)} kWh). Activado modo <b>Carga en Valle (Eco Charge)</b> en GoodWe (objetivo ${targetSoc}%, ahorrarás ~0,078 €/kWh frente a Punta P1).`
        : `🌧️ Mañana previsión solar baja (${tomorrowKwh.toFixed(1)} kWh). Consejo: programa carga nocturna de la batería de 8,3 kWh en Valle P3 (00:00–08:00) al ${targetSoc}% desde SEMS+ (sin superar 2,2 kW por potencia P2 de 5,1 kW).`,
    };
  }

  return {
    action: haConnected ? "set_mode" : "none",
    mode: "general",
    shouldNotify: false,
    message: `☀️ Mañana ${tomorrowKwh.toFixed(1)} kWh previstos: se mantiene modo Autoconsumo sin carga nocturna de red.`,
  };
}

/**
 * Decisión pura de excedentes diurnos (cascada escalonada para radiadores eléctricos).
 * Prioridad de encendido: Cecotec Ready Warm -> Radiador 1 -> Radiador 2.
 * Prioridad de apagado (orden inverso): Radiador 2 -> Radiador 1 -> Cecotec.
 */
export function evaluateDaytimeSurplusDecision(input: {
  telemetry: SolarLiveTelemetry | null;
  devices: DomoticDeviceState[];
  config: SolarAutomationConfig;
}): SurplusDecision {
  const { telemetry, devices, config } = input;
  if (!config.autoSurplusRadiators || !telemetry) {
    return { action: "none", reason: "Piloto automático de excedentes inactivo o sin telemetría." };
  }

  const heaterOrder: DomoticDeviceId[] = ["cecotec", "radiator_1", "radiator_2"];
  const heaters = heaterOrder
    .map((id) => devices.find((d) => d.id === id))
    .filter((d): d is DomoticDeviceState => Boolean(d && d.available));

  if (heaters.length === 0) {
    return { action: "none", reason: "No hay radiadores disponibles en Home Assistant." };
  }

  const exportW = Math.max(0, -telemetry.gridPowerW);
  const importW = Math.max(0, telemetry.gridPowerW);
  const batteryDischargingHard = telemetry.batteryPowerW < -600 && telemetry.batterySoc < 85;

  // 1. Apagado en cascada si estamos importando de red (> 350 W) o vaciando batería
  if (importW > 350 || batteryDischargingHard) {
    const onHeater = [...heaters].reverse().find((h) => h.isOn);
    if (onHeater) {
      return {
        action: "turn_off",
        deviceId: onHeater.id,
        reason: `Apagado ${onHeater.name} para evitar consumo de red (${importW} W) o descarga de batería (${telemetry.batterySoc}%).`,
      };
    }
    return { action: "none", reason: "Sin radiadores encendidos." };
  }

  // 2. Encendido en cascada si hay excedente sostenido >= umbral y batería casi llena (>= 85%)
  if (exportW >= config.surplusThresholdW && telemetry.batterySoc >= 85) {
    const offHeater = heaters.find((h) => !h.isOn);
    if (offHeater) {
      return {
        action: "turn_on",
        deviceId: offHeater.id,
        reason: `☀️ Excedente de ${exportW} W (batería ${telemetry.batterySoc}%): encendido automático de ${offHeater.name} (más barato que el gas).`,
      };
    }
  }

  return { action: "none", reason: "Balance estable, sin cambios." };
}

export async function runNightBatteryCheck(): Promise<{
  executed: boolean;
  shouldNotify: boolean;
  message: string;
}> {
  const [forecast, ha, sems, config] = await Promise.all([
    getSolarForecast().catch(() => null),
    getHomeAssistantSnapshot(true).catch(() => null),
    getSemsTelemetry().catch(() => null),
    getSolarAutomationConfig(),
  ]);

  const live = ha?.goodweLive ?? sems?.data ?? null;
  const evDev = ha?.devices.find((d) => d.id === "ev_charger");

  const decision = evaluateNightBatteryDecision({
    tomorrowKwh: forecast?.tomorrowTotalKwh ?? null,
    batterySoc: live?.batterySoc ?? null,
    evChargingNow: Boolean(evDev?.isOn),
    config,
    haConnected: Boolean(ha?.connected),
  });

  let executed = false;
  let message = decision.message;
  let shouldNotify = decision.shouldNotify;
  if (decision.action === "set_mode" && decision.mode && ha?.connected) {
    const targetLabel = GOODWE_MODE_LABELS[decision.mode];
    const previous = ha.goodweMode;
    if (previous && previous === targetLabel) {
      // Ya está en el modo deseado: no se toca el inversor ni se avisa
      return { executed: false, shouldNotify: decision.shouldNotify && decision.mode === "eco_charge", message };
    }
    try {
      await setGoodWeOperationMode(decision.mode);
      executed = true;
      shouldNotify = true;
      message = `${decision.message}\n🔁 Cambio automático de modo: ${previous ?? "desconocido"} → ${targetLabel}.`;
    } catch (err) {
      return {
        executed: false,
        shouldNotify: true,
        message: `⚠️ Error aplicando modo GoodWe nocturno: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  return { executed, shouldNotify, message };
}

/**
 * Al terminar el Valle (07:55) devuelve el inversor a Autoconsumo si se quedó en Carga en Valle,
 * para no seguir comprando energía de red en Llano/Punta.
 */
export async function runMorningModeRestore(): Promise<{ executed: boolean; message: string | null }> {
  const ha = await getHomeAssistantSnapshot(true).catch(() => null);
  if (!ha?.connected) return { executed: false, message: null };
  if (ha.goodweMode !== GOODWE_MODE_LABELS.eco_charge) return { executed: false, message: null };
  try {
    await setGoodWeOperationMode("general");
    return {
      executed: true,
      message: `☀️ Fin del Valle P3: GoodWe vuelve automáticamente a ${GOODWE_MODE_LABELS.general} (autoconsumo con las placas).`,
    };
  } catch (err) {
    return {
      executed: false,
      message: `⚠️ No pude volver a Autoconsumo tras el Valle: ${err instanceof Error ? err.message : String(err)}. Revísalo manualmente.`,
    };
  }
}

/**
 * Detecta ventanas de excedente y envía un push (lavadora, coche...). Funciona solo con SEMS+,
 * no necesita Home Assistant. Aplica enfriamiento para no repetir avisos.
 */
export async function runOpportunityPushCheck(): Promise<{ sent: boolean; message: string | null }> {
  if (!isPushConfigured()) return { sent: false, message: null };
  const [ha, sems, config, contracts] = await Promise.all([
    getHomeAssistantSnapshot().catch(() => null),
    getSemsTelemetry().catch(() => null),
    getSolarAutomationConfig(),
    getEnergyContracts().catch(() => []),
  ]);
  if (config.pushOpportunityAlerts === false) return { sent: false, message: null };

  const live = ha?.goodweLive ?? sems?.data ?? null;
  if (!live) return { sent: false, message: null };

  const electricity = contracts.find((c) => c.service === "electricity" && c.active) ?? null;
  const prices = extractTariffPrices(electricity);
  const ev = ha?.devices.find((d) => d.id === "ev_charger");

  const alert = evaluateOpportunityAlert({
    pvPowerW: live.pvPowerW,
    houseLoadW: live.houseLoadW,
    batterySoc: live.batterySoc,
    gridPowerW: live.gridPowerW,
    evCharging: Boolean(ev?.isOn),
    hour: hourNow(),
    prices,
  });
  if (!alert) return { sent: false, message: null };
  if (!(await claimAlertCooldown(alert.kind, alert.cooldownMs))) return { sent: false, message: null };

  const res = await sendPushToAll({ title: alert.title, body: alert.body, tag: alert.tag, url: "/" });
  return { sent: res.sent > 0, message: `${alert.title}\n${alert.body}` };
}

export async function runDaytimeSurplusCheck(): Promise<{
  executed: boolean;
  message: string | null;
}> {
  const [ha, sems, config] = await Promise.all([
    getHomeAssistantSnapshot(true).catch(() => null),
    getSemsTelemetry().catch(() => null),
    getSolarAutomationConfig(),
  ]);

  if (!ha?.connected) {
    return { executed: false, message: null };
  }

  const telemetry = ha.goodweLive ?? sems?.data ?? null;
  const decision = evaluateDaytimeSurplusDecision({
    telemetry,
    devices: ha.devices,
    config,
  });

  if (decision.action === "none" || !decision.deviceId) {
    return { executed: false, message: null };
  }

  try {
    await toggleDomoticDevice(decision.deviceId, decision.action === "turn_on", {
      poolInterlockEnabled: config.poolInterlockEnabled,
    });
    return { executed: true, message: decision.reason };
  } catch (err) {
    console.error("[solarAutopilot] Error en cascada de excedentes:", err);
    return { executed: false, message: null };
  }
}
