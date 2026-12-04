import { SOLAR_PLANT_CONFIG } from "./energyShared";

export type SolarHourPoint = {
  time: string;
  hour: string;
  gtiWm2: number;
  kw: number;
  cloudCover: number;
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
