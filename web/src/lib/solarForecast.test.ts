import { describe, it, expect } from "vitest";
import { buildSolarForecastFromOpenMeteo } from "./solarForecast";

describe("buildSolarForecastFromOpenMeteo", () => {
  it("calcula kWh diarios, pico solar y recomienda no cargar de noche en día soleado", () => {
    const times: string[] = [];
    const gti: number[] = [];
    const cloud: number[] = [];

    for (const day of ["2026-12-04", "2026-12-05"]) {
      for (let h = 0; h < 24; h++) {
        times.push(`${day}T${String(h).padStart(2, "0")}:00`);
        // Curva solar entre 09:00 y 16:00
        const val = h >= 9 && h <= 16 ? Math.max(0, 750 - Math.abs(12 - h) * 150) : 0;
        gti.push(val);
        cloud.push(15);
      }
    }

    const res = buildSolarForecastFromOpenMeteo(times, gti, cloud, "Salamanca");
    expect(res.days).toHaveLength(2);
    expect(res.todayTotalKwh).toBeGreaterThan(12);
    expect(res.tomorrowTotalKwh).toBeGreaterThan(12);
    expect(res.days[0].peakHour).toBe("12:00");
    expect(res.suggestNightBatteryCharge).toBe(false);
    expect(res.todayHourly).toHaveLength(15); // 07:00 .. 21:00
  });

  it("activa recomendación de carga nocturna si mañana < 10 kWh previstos", () => {
    const times: string[] = [];
    const gti: number[] = [];
    const cloud: number[] = [];

    for (let h = 0; h < 24; h++) {
      times.push(`2026-12-04T${String(h).padStart(2, "0")}:00`);
      gti.push(h === 12 ? 600 : 0);
      cloud.push(20);
    }
    for (let h = 0; h < 24; h++) {
      times.push(`2026-12-05T${String(h).padStart(2, "0")}:00`);
      gti.push(h >= 11 && h <= 14 ? 120 : 0);
      cloud.push(92);
    }

    const res = buildSolarForecastFromOpenMeteo(times, gti, cloud, "Salamanca");
    expect(res.tomorrowTotalKwh).toBeLessThan(10);
    expect(res.suggestNightBatteryCharge).toBe(true);
    expect(res.nightChargeReason).toContain("Valle P3");
  });
});
