import { describe, it, expect } from "vitest";
import { getCurrentPeriodInfo, getEnergyRecommendations, OCTOPUS_SOLAR_DEFAULTS } from "./energyShared";

describe("getCurrentPeriodInfo (Octopus Solar 2.0TD, hora Madrid)", () => {
  it("laborable en Punta mañana (11:00 Madrid) = P1", () => {
    const p = getCurrentPeriodInfo(new Date("2026-11-02T10:00:00Z"));
    expect(p.period).toBe("P1");
    expect(p.powerPeriod).toBe("P1");
    expect(p.name).toBe("Punta");
    expect(p.priceKwh).toBe(OCTOPUS_SOLAR_DEFAULTS.priceP1);
    expect(p.isWeekend).toBe(false);
    expect(p.hour).toBe(11);
  });

  it("laborable en Llano tarde (15:30 Madrid) = P2", () => {
    const p = getCurrentPeriodInfo(new Date("2026-11-02T14:30:00Z"));
    expect(p.period).toBe("P2");
    expect(p.powerPeriod).toBe("P1");
    expect(p.name).toBe("Llano");
    expect(p.priceKwh).toBe(OCTOPUS_SOLAR_DEFAULTS.priceP2);
  });

  it("laborable de madrugada (04:00 Madrid) = Valle P3", () => {
    const p = getCurrentPeriodInfo(new Date("2026-11-02T03:00:00Z"));
    expect(p.period).toBe("P3");
    expect(p.powerPeriod).toBe("P2");
    expect(p.name).toBe("Valle");
    expect(p.priceKwh).toBe(OCTOPUS_SOLAR_DEFAULTS.priceP3);
    expect(p.isWeekend).toBe(false);
  });

  it("límite 08:00 Madrid ya es Llano P2, 07:59 es Valle P3", () => {
    expect(getCurrentPeriodInfo(new Date("2026-11-02T07:00:00Z")).period).toBe("P2");
    expect(getCurrentPeriodInfo(new Date("2026-11-02T06:59:00Z")).period).toBe("P3");
  });

  it("fin de semana = Valle P3 24h", () => {
    const p = getCurrentPeriodInfo(new Date("2026-11-07T12:00:00Z"));
    expect(p.period).toBe("P3");
    expect(p.powerPeriod).toBe("P2");
    expect(p.isWeekend).toBe(true);
  });

  it("usa hora de Madrid, no UTC (sábado 00:30 Madrid = viernes 23:30 UTC)", () => {
    expect(getCurrentPeriodInfo(new Date("2026-11-06T23:30:00Z")).isWeekend).toBe(true);
  });
});

describe("getEnergyRecommendations (Octopus Solar + GoodWe)", () => {
  it("funciona sin contratos y con precios por defecto de Octopus Solar", () => {
    const r = getEnergyRecommendations([], null, new Date("2026-11-07T12:00:00Z"));
    expect(r.electricityContract).toBeNull();
    expect(r.tariffPrices.p1).toBe(0.244);
    expect(r.tariffPrices.surplus).toBe(0.07);
    expect(r.ev.status).toBe("optimal");
    expect(typeof r.generalSummary).toBe("string");
  });

  it("EV en espera en horario punta sin excedentes", () => {
    const r = getEnergyRecommendations([], null, new Date("2026-11-02T10:00:00Z"));
    expect(r.ev.status).toBe("wait");
  });

  it("con excedente solar alto (> 1,8 kW) activa radiadores eléctricos y carga EV incluso en Punta", () => {
    const r = getEnergyRecommendations([], null, new Date("2026-11-02T11:00:00Z"), {
      pvPowerW: 4800,
      houseLoadW: 600,
      batterySoc: 98,
      gridPowerW: -2600,
    });
    expect(r.ev.status).toBe("optimal");
    expect(r.heating.status).toBe("optimal");
    expect(r.heating.statusLabel).toContain("radiadores");
  });

  it("recomienda carga nocturna de batería cuando previsión de mañana es baja (< 10 kWh)", () => {
    const r = getEnergyRecommendations([], null, new Date("2026-11-02T20:00:00Z"), {
      pvPowerW: 0,
      houseLoadW: 450,
      batterySoc: 25,
      gridPowerW: 450,
      forecastTomorrowKwh: 4.5,
    });
    expect(r.batteryStrategy.shouldChargeTonight).toBe(true);
    expect(r.batteryStrategy.targetSoc).toBe(90);
    expect(r.batteryStrategy.maxChargePowerKw).toBeLessThanOrEqual(2.5);
  });
});
