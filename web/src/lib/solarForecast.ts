import { SOLAR_PLANT_CONFIG } from "./energyShared";

export type SolarHourPoint = {
  time: string;
  hour: string;
  gtiWm2: number;
  kw: number;
  cloudCover: number;
};

export type DailyEnergyCurvePoint = {
  hour: string;
  pvKw: number;
  loadKw: number;
  batterySoc: number; // 0..100%
  gridKw: number; // positivo = compra red, negativo = vertido excedentes
};

export type SolarDayForecast = {
  date: string;
  label: string;
  totalKwh: number;
  peakKw: number;
  peakHour: string;
  avgCloudCover: number;
  hours: SolarHourPoint[];
};

export type SolarForecast = {
  place: string;
  peakKwp: number;
  tiltDeg: number;
  azimuthDeg: number;
  days: SolarDayForecast[];
  todayHourly: SolarHourPoint[];
  todayTotalKwh: number;
  tomorrowTotalKwh: number;
  suggestNightBatteryCharge: boolean;
  nightChargeReason: string;
};

const LAT = process.env.WEATHER_LAT || "40.9701";
const LON = process.env.WEATHER_LON || "-5.6635";
const PLACE = process.env.WEATHER_PLACE || "Salamanca";
const TILT_DEG = Number(process.env.SOLAR_TILT_DEG || SOLAR_PLANT_CONFIG.tiltDeg);
const AZIMUTH_DEG = Number(process.env.SOLAR_AZIMUTH_DEG || SOLAR_PLANT_CONFIG.azimuthDeg);

function formatDayLabel(dateStr: string, index: number): string {
  if (index === 0) return "Hoy";
  if (index === 1) return "Mañana";
  try {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString("es-ES", { weekday: "short", day: "numeric" });
  } catch {
    return dateStr;
  }
}

export function buildSolarForecastFromOpenMeteo(
  hourlyTime: string[],
  hourlyGti: number[],
  hourlyCloud: number[],
  place: string = PLACE,
): SolarForecast {
  const byDay = new Map<string, SolarHourPoint[]>();

  for (let i = 0; i < hourlyTime.length; i++) {
    const t = hourlyTime[i] ?? "";
    const date = t.slice(0, 10);
    const hour = t.slice(11, 16) || `${String(i % 24).padStart(2, "0")}:00`;
    if (!date) continue;

    const gti = Math.max(0, Number(hourlyGti[i] ?? 0));
    const cloud = Math.max(0, Math.min(100, Number(hourlyCloud[i] ?? 0)));
    const rawKw = (gti / 1000) * SOLAR_PLANT_CONFIG.peakKw * SOLAR_PLANT_CONFIG.systemEfficiency;
    const kw = Math.min(SOLAR_PLANT_CONFIG.inverterMaxKw, Number(rawKw.toFixed(2)));

    const list = byDay.get(date) ?? [];
    list.push({ time: t, hour, gtiWm2: Math.round(gti), kw, cloudCover: Math.round(cloud) });
    byDay.set(date, list);
  }

  const days: SolarDayForecast[] = Array.from(byDay.entries()).map(([date, hours], idx) => {
    const totalKwh = Number(hours.reduce((sum, h) => sum + h.kw, 0).toFixed(1));
    let peak = hours[0] ?? { kw: 0, hour: "12:00" };
    for (const h of hours) {
      if (h.kw > peak.kw) peak = h;
    }
    const avgCloudCover =
      hours.length > 0
        ? Math.round(hours.reduce((sum, h) => sum + h.cloudCover, 0) / hours.length)
        : 0;

    return {
      date,
      label: formatDayLabel(date, idx),
      totalKwh,
      peakKw: peak.kw,
      peakHour: peak.hour,
      avgCloudCover,
      hours,
    };
  });

  const today = days[0];
  const tomorrow = days[1];
  const todayTotalKwh = today?.totalKwh ?? 0;
  const tomorrowTotalKwh = tomorrow?.totalKwh ?? 0;
  const suggestNightBatteryCharge = tomorrow !== undefined && tomorrowTotalKwh < 10;

  const nightChargeReason =
    tomorrow === undefined
      ? "Sin datos de mañana para calcular carga nocturna."
      : suggestNightBatteryCharge
      ? `Previsión baja mañana (${tomorrowTotalKwh.toFixed(1)} kWh, ${tomorrow.avgCloudCover}% nubes): conviene cargar la batería de 8,3 kWh en Valle P3 (0,146 €/kWh) para evitar Punta P1 (0,244 €/kWh).`
      : `Mañana se prevén ${tomorrowTotalKwh.toFixed(1)} kWh solares (${tomorrow.avgCloudCover}% nubes): no hace falta cargar batería desde la red esta noche.`;

  const todayHourly = (today?.hours ?? []).filter((h) => {
    const hr = Number(h.hour.slice(0, 2));
    return hr >= 7 && hr <= 21;
  });

  return {
    place,
    peakKwp: SOLAR_PLANT_CONFIG.peakKw,
    tiltDeg: TILT_DEG,
    azimuthDeg: AZIMUTH_DEG,
    days,
    todayHourly,
    todayTotalKwh,
    tomorrowTotalKwh,
    suggestNightBatteryCharge,
    nightChargeReason,
  };
}

/**
 * Construye una curva completa de 24h estilo SEMS+ (PV, Consumo Casa, Batería % SoC y Red)
 * a partir de la previsión horaria solar de hoy + perfil típico familiar + capacidad 8,3 kWh.
 */
export function buildDailyEnergyCurve(
  forecast: SolarForecast | null,
  options?: {
    batteryCapacityKwh?: number;
    minReserveSoc?: number;
    initialSoc?: number;
    liveNowHour?: number;
    liveSoc?: number;
    livePvKw?: number;
    liveLoadKw?: number;
  },
): DailyEnergyCurvePoint[] {
  const capKwh = options?.batteryCapacityKwh ?? SOLAR_PLANT_CONFIG.batteryCapacityKwh;
  const minSoc = options?.minReserveSoc ?? 20;
  let soc = options?.initialSoc ?? 35;

  // Perfil horario típico de consumo familiar en Salamanca (kW)
  const typicalLoadByHour = [
    0.35, 0.30, 0.28, 0.28, 0.28, 0.30, 0.45, 0.85,
    1.10, 0.90, 0.75, 0.80, 1.15, 1.65, 1.45, 0.95,
    0.85, 0.95, 1.25, 1.60, 1.85, 1.50, 0.95, 0.55,
  ];

  const todayHours = forecast?.days?.[0]?.hours ?? [];
  const pvByHour = new Map<number, number>();
  for (const h of todayHours) {
    const hr = Number(h.hour.slice(0, 2));
    if (Number.isFinite(hr)) pvByHour.set(hr, h.kw);
  }

  const curve: DailyEnergyCurvePoint[] = [];

  for (let hr = 0; hr < 24; hr++) {
    const isLiveHour = options?.liveNowHour === hr;
    const pvKw = isLiveHour && options?.livePvKw !== undefined
      ? Number(options.livePvKw.toFixed(2))
      : Number((pvByHour.get(hr) ?? 0).toFixed(2));
    const loadKw = isLiveHour && options?.liveLoadKw !== undefined
      ? Number(options.liveLoadKw.toFixed(2))
      : typicalLoadByHour[hr];

    if (isLiveHour && options?.liveSoc !== undefined) {
      soc = Math.max(0, Math.min(100, Math.round(options.liveSoc)));
    }

    const netKw = pvKw - loadKw; // positivo = sobra sol, negativo = falta energía
    let gridKw = 0;

    if (netKw >= 0) {
      // Cargar batería primero (hasta 100%, máx 4 kW)
      const roomKwh = ((100 - soc) / 100) * capKwh;
      const chargeKwh = Math.min(netKw, 4.0, roomKwh);
      soc = Math.min(100, soc + (chargeKwh / capKwh) * 100);
      const exportKw = Math.max(0, netKw - chargeKwh);
      gridKw = -Number(exportKw.toFixed(2));
    } else {
      // Descargar batería hasta minSoc
      const neededKwh = Math.abs(netKw);
      const availKwh = Math.max(0, ((soc - minSoc) / 100) * capKwh);
      const dischargeKwh = Math.min(neededKwh, 5.0, availKwh);
      soc = Math.max(minSoc, soc - (dischargeKwh / capKwh) * 100);
      const importKw = Math.max(0, neededKwh - dischargeKwh);
      gridKw = Number(importKw.toFixed(2));
    }

    curve.push({
      hour: `${String(hr).padStart(2, "0")}:00`,
      pvKw,
      loadKw,
      batterySoc: Math.round(soc),
      gridKw,
    });
  }

  return curve;
}

/**
 * Obtiene la previsión de irradiancia inclinada (GTI) en Open-Meteo sin API key.
 * Orientación Sureste (-45°), tejado inclinado 28° en Salamanca, 5,94 kWp.
 */
export async function getSolarForecast(): Promise<SolarForecast | null> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
    `&hourly=global_tilted_irradiance,cloud_cover` +
    `&tilt=${TILT_DEG}&azimuth=${AZIMUTH_DEG}` +
    `&timezone=Europe%2FMadrid&forecast_days=3`;

  try {
    const res = await fetch(url, {
      next: { revalidate: 1800 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const j = await res.json();
    const times: string[] = j?.hourly?.time ?? [];
    const gti: number[] = j?.hourly?.global_tilted_irradiance ?? [];
    const cloud: number[] = j?.hourly?.cloud_cover ?? [];
    if (times.length === 0) return null;

    return buildSolarForecastFromOpenMeteo(times, gti, cloud, PLACE);
  } catch {
    return null;
  }
}

export type MultiDaySolarBar = {
  date: string;
  label: string;
  generationKwh: number;
  loadKwh: number;
  exportKwh: number;
  cloudCover?: number;
};

/**
 * Obtiene histórico real de irradiancia solar en Salamanca (ayer, 7 días o 15 días) vía Open-Meteo
 * para mostrar curvas y acumulados históricos incluso si SEMS+ está pendiente de credenciales.
 */
export async function getHistoricalSolarFromOpenMeteo(
  range: "yesterday" | "7d" | "15d",
  options?: { batteryCapacityKwh?: number; minReserveSoc?: number },
): Promise<{
  hourlyCurve: DailyEnergyCurvePoint[];
  dailyBars: MultiDaySolarBar[];
  totalGenerationKwh: number;
  periodLabel: string;
} | null> {
  const pastDays = range === "yesterday" ? 2 : range === "7d" ? 7 : 15;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
    `&hourly=global_tilted_irradiance,cloud_cover` +
    `&tilt=${TILT_DEG}&azimuth=${AZIMUTH_DEG}` +
    `&timezone=Europe%2FMadrid&past_days=${pastDays}&forecast_days=1`;

  try {
    const res = await fetch(url, {
      next: { revalidate: 1800 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const j = await res.json();
    const times: string[] = j?.hourly?.time ?? [];
    const gti: number[] = j?.hourly?.global_tilted_irradiance ?? [];
    const cloud: number[] = j?.hourly?.cloud_cover ?? [];
    if (times.length === 0) return null;

    const full = buildSolarForecastFromOpenMeteo(times, gti, cloud, PLACE);
    // El último día de past_days + forecast_days=1 es hoy; el penúltimo es ayer
    const pastOnly = full.days.slice(0, -1);

    if (range === "yesterday") {
      const yDay = pastOnly[pastOnly.length - 1] ?? full.days[0];
      const yForecast: SolarForecast = {
        ...full,
        days: [yDay],
        todayHourly: yDay.hours,
        todayTotalKwh: yDay.totalKwh,
      };
      const hourlyCurve = buildDailyEnergyCurve(yForecast, {
        batteryCapacityKwh: options?.batteryCapacityKwh,
        minReserveSoc: options?.minReserveSoc,
      });
      return {
        hourlyCurve,
        dailyBars: [],
        totalGenerationKwh: yDay.totalKwh,
        periodLabel: `Ayer (${yDay.date})`,
      };
    }

    const sliceCount = range === "7d" ? 7 : 15;
    const selectedDays = pastOnly.slice(-sliceCount);
    const dailyBars: MultiDaySolarBar[] = selectedDays.map((d) => {
      const estLoadKwh = 16.5;
      const exportKwh = Number(Math.max(0, d.totalKwh - Math.min(d.totalKwh, estLoadKwh * 0.72)).toFixed(1));
      return {
        date: d.date,
        label: `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`,
        generationKwh: d.totalKwh,
        loadKwh: estLoadKwh,
        exportKwh,
        cloudCover: d.avgCloudCover,
      };
    });

    const totalGenerationKwh = Number(
      dailyBars.reduce((sum, b) => sum + b.generationKwh, 0).toFixed(1),
    );

    return {
      hourlyCurve: [],
      dailyBars,
      totalGenerationKwh,
      periodLabel: range === "7d" ? "Últimos 7 días" : "Últimos 15 días",
    };
  } catch {
    return null;
  }
}
