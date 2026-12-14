import { describe, it, expect } from "vitest";
import { evaluateOpportunityAlert } from "./solarAlerts";

const prices = { p1: 0.244, p2: 0.177, surplus: 0.07 };
const base = { pvPowerW: 4200, houseLoadW: 500, batterySoc: 97, gridPowerW: -3000, evCharging: false, hour: 13, prices };

describe("evaluateOpportunityAlert", () => {
  it("avisa de cargar el coche con excedente alto y batería llena", () => {
    const a = evaluateOpportunityAlert(base);
    expect(a?.kind).toBe("ev_charge");
    expect(a?.body).toContain("0,07");
  });

  it("si el coche ya carga, sugiere electrodomésticos", () => {
    const a = evaluateOpportunityAlert({ ...base, evCharging: true });
    expect(a?.kind).toBe("appliances");
  });

  it("excedente moderado con batería >= 90% sugiere lavadora", () => {
    const a = evaluateOpportunityAlert({ ...base, batterySoc: 92, gridPowerW: -1500, pvPowerW: 2200 });
    expect(a?.kind).toBe("appliances");
  });

  it("no avisa con batería baja aunque haya sol", () => {
    expect(evaluateOpportunityAlert({ ...base, batterySoc: 60 })).toBeNull();
  });

  it("no avisa de noche ni sin excedente", () => {
    expect(evaluateOpportunityAlert({ ...base, hour: 22 })).toBeNull();
    expect(evaluateOpportunityAlert({ ...base, gridPowerW: 300, pvPowerW: 600 })).toBeNull();
  });
});
