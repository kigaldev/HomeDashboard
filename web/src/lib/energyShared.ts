import type { EnergyContract } from "./repo";
import type { DayWeather } from "./weather";

export const SOLAR_PLANT_CONFIG = {
  panelsCount: 11,
  panelWatts: 540,
  peakKw: 5.94,
  inverterModel: "GoodWe GW8K-EHA-G20",
  inverterMaxKw: 8.0,
  batteryModel: "GoodWe GW8.3-BAT-D-G20",
  batteryCapacityKwh: 8.3,
  tiltDeg: 28,
  azimuthDeg: -45, // Sureste
  systemEfficiency: 0.82,
} as const;

export const OCTOPUS_SOLAR_DEFAULTS = {
  provider: "Octopus Energy",
  tariffName: "Octopus Solar",
  accessToll: "2.0TD",
  priceP1: 0.244,
  priceP2: 0.177,
  priceP3: 0.146,
  surplusPrice: 0.07,
  powerP1Kw: 5.1,
  powerP2Kw: 3.3,
  powerPriceP1: 0.12,
  powerPriceP2: 0.12,
  solarWalletMaxKwh: 1000,
} as const;

export type LiveSolarInput = {
  pvPowerW: number;
  houseLoadW: number;
  batterySoc: number;
  batteryPowerW?: number;
  gridPowerW: number; // positivo = importando de red, negativo = exportando a red
  forecastTomorrowKwh?: number | null;
};

export type PeriodInfo = {
  period: "P1" | "P2" | "P3";
  powerPeriod: "P1" | "P2";
  name: "Punta" | "Llano" | "Valle";
  isWeekend: boolean;
  hour: number;
  priceKwh: number;
  description: string;
};

export type DeviceRecommendation = {
  device: "ev" | "washer" | "dishwasher" | "heating" | "pool";
  title: string;
  icon: string;
  status: "optimal" | "recommended" | "avoid" | "wait";
  statusLabel: string;
  statusColor: string;
  bestHours: string;
  tip: string;
  estimatedCost: string;
};

export type BatteryStrategy = {
  shouldChargeTonight: boolean;
  targetSoc: number;
  maxChargePowerKw: number;
  title: string;
  reason: string;
  estimatedSavingPerKwh: number;
};

export type TariffPrices = {
  p1: number;
  p2: number;
  p3: number;
  surplus: number;
  powerP1Kw: number;
  powerP2Kw: number;
  powerPriceP1: number;
  powerPriceP2: number;
  solarWalletMaxKwh: number;
};

export function extractTariffPrices(contract: EnergyContract | null): TariffPrices {
  const meta = (contract?.metadata ?? {}) as Record<string, unknown>;
  const num = (val: unknown, fallback: number): number =>
    typeof val === "number" && Number.isFinite(val) ? val : fallback;

  const fallbackBase = contract?.energy_price_kwh ?? OCTOPUS_SOLAR_DEFAULTS.priceP2;

  return {
    p1: num(meta.price_p1, contract ? Math.max(fallbackBase, OCTOPUS_SOLAR_DEFAULTS.priceP1) : OCTOPUS_SOLAR_DEFAULTS.priceP1),
    p2: num(meta.price_p2, contract ? fallbackBase : OCTOPUS_SOLAR_DEFAULTS.priceP2),
    p3: num(meta.price_p3, OCTOPUS_SOLAR_DEFAULTS.priceP3),
    surplus: num(meta.surplus_price_kwh, OCTOPUS_SOLAR_DEFAULTS.surplusPrice),
    powerP1Kw: num(meta.contracted_power_p1_kw, OCTOPUS_SOLAR_DEFAULTS.powerP1Kw),
    powerP2Kw: num(meta.contracted_power_p2_kw, OCTOPUS_SOLAR_DEFAULTS.powerP2Kw),
    powerPriceP1: contract?.power_p1_kw ?? OCTOPUS_SOLAR_DEFAULTS.powerPriceP1,
    powerPriceP2: contract?.power_p2_kw ?? OCTOPUS_SOLAR_DEFAULTS.powerPriceP2,
    solarWalletMaxKwh: num(meta.solar_wallet_max_kwh, OCTOPUS_SOLAR_DEFAULTS.solarWalletMaxKwh),
  };
}

/**
 * Determina el periodo horario oficial 2.0TD de Octopus Solar en España peninsular (Europe/Madrid).
 * - P3 Valle (Potencia P2): Fines de semana 24h y L-V de 00:00 a 07:59.
 * - P1 Punta (Potencia P1): L-V de 10:00 a 13:59 y de 18:00 a 21:59.
 * - P2 Llano (Potencia P1): L-V de 08:00 a 09:59, de 14:00 a 17:59 y de 22:00 a 23:59.
 */
export function getCurrentPeriodInfo(
  now: Date = new Date(),
  prices?: { p1?: number; p2?: number; p3?: number },
): PeriodInfo {
  const p1 = prices?.p1 ?? OCTOPUS_SOLAR_DEFAULTS.priceP1;
  const p2 = prices?.p2 ?? OCTOPUS_SOLAR_DEFAULTS.priceP2;
  const p3 = prices?.p3 ?? OCTOPUS_SOLAR_DEFAULTS.priceP3;

  const spainTimeStr = now.toLocaleString("en-US", { timeZone: "Europe/Madrid" });
  const d = new Date(spainTimeStr);
  const dayOfWeek = d.getDay(); // 0 domingo, 6 sábado
  const hour = d.getHours();

  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

  if (isWeekend) {
    return {
      period: "P3",
      powerPeriod: "P2",
      name: "Valle",
      isWeekend: true,
      hour,
      priceKwh: p3,
      description: `Fin de semana (24h Valle P3 a ${p3.toFixed(3)} €/kWh): potencia contratada ${OCTOPUS_SOLAR_DEFAULTS.powerP2Kw} kW.`,
    };
  }

  if (hour >= 0 && hour < 8) {
    return {
      period: "P3",
      powerPeriod: "P2",
      name: "Valle",
      isWeekend: false,
      hour,
      priceKwh: p3,
      description: `Horario Valle P3 (00:00–08:00) a ${p3.toFixed(3)} €/kWh. Ojo: potencia nocturna contratada de ${OCTOPUS_SOLAR_DEFAULTS.powerP2Kw} kW.`,
    };
  }

  if ((hour >= 10 && hour < 14) || (hour >= 18 && hour < 22)) {
    return {
      period: "P1",
      powerPeriod: "P1",
      name: "Punta",
      isWeekend: false,
      hour,
      priceKwh: p1,
      description: `Horario Punta P1 (${hour < 14 ? "10:00–14:00" : "18:00–22:00"}) a ${p1.toFixed(3)} €/kWh: prioriza autoconsumo solar o batería.`,
    };
  }

  return {
    period: "P2",
    powerPeriod: "P1",
    name: "Llano",
    isWeekend: false,
    hour,
    priceKwh: p2,
    description: `Horario Llano P2 a ${p2.toFixed(3)} €/kWh (potencia contratada ${OCTOPUS_SOLAR_DEFAULTS.powerP1Kw} kW).`,
  };
}

/**
 * Genera recomendaciones de consumo y estrategia de batería combinando Octopus Solar 2.0TD,
 * meteorología de Salamanca y telemetría/previsión solar.
 */
export function getEnergyRecommendations(
  contracts: EnergyContract[],
  todayWeather: DayWeather | null = null,
  now: Date = new Date(),
  liveSolar?: LiveSolarInput | null,
): {
  periodInfo: PeriodInfo;
  electricityContract: EnergyContract | null;
  gasContract: EnergyContract | null;
  tariffPrices: TariffPrices;
  ev: DeviceRecommendation;
  washer: DeviceRecommendation;
  dishwasher: DeviceRecommendation;
  heating: DeviceRecommendation;
  pool: DeviceRecommendation;
  batteryStrategy: BatteryStrategy;
  generalSummary: string;
} {
  const electricity = contracts.find((c) => c.service === "electricity" && c.active) ?? contracts[0] ?? null;
  const gas = contracts.find((c) => c.service === "gas" && c.active) ?? contracts[1] ?? null;

  const tariffPrices = extractTariffPrices(electricity);
  const periodInfo = getCurrentPeriodInfo(now, {
    p1: tariffPrices.p1,
    p2: tariffPrices.p2,
    p3: tariffPrices.p3,
  });

  const gasPrice = gas?.energy_price_kwh ?? 0.0899;

  // Excedente neto en W si tenemos telemetría SEMS+ en vivo
  const netExportW = liveSolar ? Math.max(0, -liveSolar.gridPowerW) : 0;
  const surplusW = liveSolar
    ? Math.max(netExportW, liveSolar.batterySoc >= 95 ? Math.max(0, liveSolar.pvPowerW - liveSolar.houseLoadW) : 0)
    : 0;
  const hasHighSurplus = surplusW >= 1800;
  const hasModerateSurplus = surplusW >= 1000;
  const isSolarMidday = periodInfo.hour >= 11 && periodInfo.hour < 16;
  const isSunnyWeather = todayWeather ? todayWeather.code <= 2 : false;
  const isValley = periodInfo.period === "P3";
  const isPeak = periodInfo.period === "P1";

  // 1. Coche Eléctrico (EV)
  const evCostSolar = (20 * tariffPrices.surplus).toFixed(2);
  const evCostValley = (20 * tariffPrices.p3).toFixed(2);
  const evFullValley = (50 * tariffPrices.p3).toFixed(2);
  const evOptimal = hasHighSurplus || isValley;

  const ev: DeviceRecommendation = {
    device: "ev",
    title: "Coche Eléctrico",
    icon: "🚗",
    status: evOptimal ? "optimal" : isSolarMidday && isSunnyWeather ? "recommended" : "wait",
    statusLabel: hasHighSurplus
      ? `Excedente solar (${(surplusW / 1000).toFixed(1)} kW)`
      : isValley
      ? "Valle P3 activo"
      : isSolarMidday && isSunnyWeather
      ? "Ventana solar Sureste"
      : "Esperar a solar o Valle (00:00)",
    statusColor: evOptimal ? "#34c759" : isSolarMidday && isSunnyWeather ? "#0071e3" : "#ff9500",
    bestHours: "11:30–15:30 (excedentes) o 00:00–07:59 (Valle P3)",
    tip: hasHighSurplus
      ? `Tienes ${(surplusW / 1000).toFixed(1)} kW de excedente: cargar ahora cuesta solo ${tariffPrices.surplus.toFixed(2)} €/kWh (coste de oportunidad).`
      : isValley
      ? `Tramo Valle P3 (${tariffPrices.p3.toFixed(3)} €/kWh). Ojo: tu potencia nocturna P2 es de ${tariffPrices.powerP2Kw} kW; no cargues el coche y la batería de casa desde la red a la vez.`
      : `Evita cargar de red en Punta (${tariffPrices.p1.toFixed(3)} €/kWh). En enchufe Schuko limita el cargador portátil a 8–10 A (1,8–2,3 kW) para no sobrepasar ${tariffPrices.powerP2Kw} kW ni recalentar.`,
    estimatedCost: `~${evCostSolar} € con excedentes (20 kWh) · ~${evCostValley} € en Valle · ~${evFullValley} € carga 50 kWh Valle`,
  };

  // 2. Lavadora / Secadora
  const washerOptimal = hasModerateSurplus || (isSolarMidday && !isPeak) || isValley;
  const washerCostSolar = (1.5 * tariffPrices.surplus).toFixed(2);
  const washerCostValley = (1.5 * tariffPrices.p3).toFixed(2);

  const washer: DeviceRecommendation = {
    device: "washer",
    title: "Lavadora / Secadora",
    icon: "🧺",
    status: hasModerateSurplus || isValley ? "optimal" : isPeak && !isSolarMidday ? "avoid" : "recommended",
    statusLabel: hasModerateSurplus
      ? "Excedente solar disponible"
      : isValley
      ? "Valle P3 económico"
      : isPeak && !isSolarMidday
      ? "Evitar Punta P1"
      : "Apto con sol / Llano",
    statusColor: hasModerateSurplus || isValley ? "#34c759" : isPeak && !isSolarMidday ? "#ff3b30" : "#0071e3",
    bestHours: "11:30–15:30 (sol Sureste) o 00:00–08:00 (Valle P3)",
    tip: hasModerateSurplus
      ? "Aprovecha los excedentes de tus 11 placas ahora antes de verterlos a 0,07 €/kWh."
      : isPeak && !isSolarMidday
      ? `Estás en Punta (${tariffPrices.p1.toFixed(3)} €/kWh). Si la batería está baja, pospón a las 14:00 (Llano) o fin de semana.`
      : "Prioriza las horas centrales de sol (tejado Sureste rinde fuerte desde las 10:30-11:00) o programas en Valle P3.",
    estimatedCost: `~${washerCostSolar} € con sol · ~${washerCostValley} € en Valle (1,5 kWh)`,
  };

  // 3. Lavavajillas
  const dishwasherCostSolar = (1.2 * tariffPrices.surplus).toFixed(2);
  const dishwasherCostValley = (1.2 * tariffPrices.p3).toFixed(2);
  const dishwasherOptimal = hasModerateSurplus || isValley;

  const dishwasher: DeviceRecommendation = {
    device: "dishwasher",
    title: "Lavavajillas",
    icon: "🍽️",
    status: dishwasherOptimal ? "optimal" : isPeak ? "avoid" : "recommended",
    statusLabel: hasModerateSurplus ? "Ideal ahora (Solar)" : isValley ? "Ideal (Valle P3)" : isPeak ? "Evitar Punta P1" : "Llano P2 aceptable",
    statusColor: dishwasherOptimal ? "#34c759" : isPeak ? "#ff3b30" : "#0071e3",
    bestHours: "12:00–15:30 (excedentes) o 00:00–08:00 (Valle P3)",
    tip: "Si hay sol tras comer, ponlo a las 14:30 con excedentes; si no, prográmalo a las 00:30 en Valle P3.",
    estimatedCost: `~${dishwasherCostSolar} € con sol · ~${dishwasherCostValley} € en Valle (1,2 kWh)`,
  };

  // 4. Calefacción: Radiadores Eléctricos (solo excedente) vs Caldera de Gas
  const tMin = todayWeather?.tMin ?? 5;
  const gasThermalKwhCost = gasPrice / 0.9; // ~0,10 €/kWh térmico con rendimiento 90%
  const boilerCostPerHour = (9 * gasPrice).toFixed(2);
  const electricSurplusCostPerHour = (1.5 * tariffPrices.surplus).toFixed(2);
  const useElectricRadiators = hasHighSurplus || (isSolarMidday && isSunnyWeather && (!liveSolar || liveSolar.batterySoc >= 85));

  const heating: DeviceRecommendation = {
    device: "heating",
    title: "Calefacción (Gas vs Radiadores)",
    icon: useElectricRadiators ? "☀️" : "♨️",
    status: useElectricRadiators ? "optimal" : "recommended",
    statusLabel: useElectricRadiators ? "Usar radiadores con sol" : "Priorizar Gas Natural",
    statusColor: useElectricRadiators ? "#34c759" : "#ff9500",
    bestHours: "Radiadores Wi-Fi: 11:30–15:30 con excedentes · Gas: resto del día",
    tip: useElectricRadiators
      ? `Con excedente solar (${tariffPrices.surplus.toFixed(2)} €/kWh) los 3 radiadores eléctricos salen un ~30% más baratos que el gas (~${gasThermalKwhCost.toFixed(3)} €/kWh térmico). Apágalos al caer la tarde para no vaciar los 8,3 kWh de batería.`
      : `Sin excedentes solares, el gas (${gasThermalKwhCost.toFixed(3)} €/kWh térmico) es más barato que comprar luz (${tariffPrices.p3.toFixed(3)}–${tariffPrices.p1.toFixed(3)} €/kWh) o gastar batería. Mantén ${tMin <= 4 ? "20°C día / 17,5°C noche" : "20°C confort"}.`,
    estimatedCost: `Radiador 1,5 kW con sol: ${electricSurplusCostPerHour} €/h · Caldera gas: ~${boilerCostPerHour} €/h`,
  };

  // 5. Piscina Climatizada (solo recomendación de programación horaria en cuadro)
  const tMax = todayWeather?.tMax ?? 15;
  const isPoolSolarWindow = periodInfo.hour >= 11 && periodInfo.hour < 16;
  const pool: DeviceRecommendation = {
    device: "pool",
    title: "Piscina Climatizada (Programación)",
    icon: "🏊",
    status: isPoolSolarWindow && (hasModerateSurplus || isSunnyWeather) ? "optimal" : "recommended",
    statusLabel: isPoolSolarWindow ? "Franja solar óptima" : "Programar 11:00–15:30",
    statusColor: isPoolSolarWindow ? "#34c759" : "#0071e3",
    bestHours: "Depuradora: 11:00–15:30 · Climatizador: 11:30–15:00",
    tip: `Programa el temporizador del cuadro en las horas centrales de sol Sureste y máxima temperatura exterior (${tMax}°C hoy) para maximizar el rendimiento de la bomba de calor y cubrirla con placas (coste excedente ${tariffPrices.surplus.toFixed(2)} €/kWh) en vez de red.`,
    estimatedCost: `~${(4 * tariffPrices.surplus).toFixed(2)} € ciclo solar (4 kWh) vs ~${(4 * tariffPrices.p1).toFixed(2)} € en Punta`,
  };

  // 6. Estrategia nocturna de batería GoodWe 8,3 kWh
  const roundTripEfficiency = 0.88;
  const effectiveNightChargeCost = tariffPrices.p3 / roundTripEfficiency; // ~0.166 €/kWh
  const savingVsP1 = Number((tariffPrices.p1 - effectiveNightChargeCost).toFixed(3));
  const tomorrowKwh = liveSolar?.forecastTomorrowKwh ?? null;
  const shouldChargeTonight = tomorrowKwh !== null && tomorrowKwh < 10;

  const batteryStrategy: BatteryStrategy = shouldChargeTonight
    ? {
        shouldChargeTonight: true,
        targetSoc: tomorrowKwh! < 5 ? 90 : 75,
        maxChargePowerKw: 2.2,
        title: `Cargar batería esta noche en Valle P3 (al ${tomorrowKwh! < 5 ? 90 : 75}%)`,
        reason: `Previsión baja mañana (${tomorrowKwh!.toFixed(1)} kWh). Cargar en P3 (${tariffPrices.p3.toFixed(3)} €/kWh → ~${effectiveNightChargeCost.toFixed(3)} €/kWh útil) ahorra ~${savingVsP1.toFixed(3)} €/kWh frente a Punta P1 (${tariffPrices.p1.toFixed(3)} €/kWh). Limitar a 2,2 kW por potencia P2 de ${tariffPrices.powerP2Kw} kW.`,
        estimatedSavingPerKwh: savingVsP1,
      }
    : {
        shouldChargeTonight: false,
        targetSoc: 20,
        maxChargePowerKw: 0,
        title: tomorrowKwh !== null
          ? `No cargar de red esta noche (mañana ${tomorrowKwh.toFixed(1)} kWh previstos)`
          : "Modo Autoconsumo estándar (reserva mínima 15-20%)",
        reason: tomorrowKwh !== null
          ? `La producción solar prevista mañana (${tomorrowKwh.toFixed(1)} kWh) recargará la batería de 8,3 kWh gratis sin comprar energía en Valle.`
          : `Conecta la previsión solar o SEMS+ para decidir automáticamente si cargar en Valle (${tariffPrices.p3.toFixed(3)} €/kWh) en días nublados.`,
        estimatedSavingPerKwh: savingVsP1,
      };

  const generalSummary = hasHighSurplus
    ? `☀️ Excedente solar activo (${(surplusW / 1000).toFixed(1)} kW): momento óptimo para radiadores Wi-Fi, lavadora o cargar el coche a ${tariffPrices.surplus.toFixed(2)} €/kWh.`
    : periodInfo.isWeekend
    ? `🎉 Fin de semana en Valle P3 (${tariffPrices.p3.toFixed(3)} €/kWh): potencia contratada ${tariffPrices.powerP2Kw} kW, evita simultanear cargas grandes.`
    : isPeak
    ? `⚡ Tramo Punta P1 (${tariffPrices.p1.toFixed(3)} €/kWh): evita consumos de red y deja que trabaje la batería de 8,3 kWh o las placas.`
    : isValley
    ? `🌙 Tramo Valle P3 (${tariffPrices.p3.toFixed(3)} €/kWh): buen momento para programar lavados o coche eléctrico (máx. ${tariffPrices.powerP2Kw} kW contratados).`
    : `🌤️ Tramo Llano P2 (${tariffPrices.p2.toFixed(3)} €/kWh): aprovecha las horas de sol Sureste para electrodomésticos y radiadores.`;

  return {
    periodInfo,
    electricityContract: electricity,
    gasContract: gas,
    tariffPrices,
    ev,
    washer,
    dishwasher,
    heating,
    pool,
    batteryStrategy,
    generalSummary,
  };
}
