import { describe, it, expect } from "vitest";
import {
  evaluateNightBatteryDecision,
  evaluateDaytimeSurplusDecision,
} from "./solarAutopilot";
import { DEFAULT_SOLAR_AUTOMATION_CONFIG } from "./repo";
import { buildDefaultDevices } from "./homeAssistant";

describe("solarAutopilot", () => {
  describe("evaluateNightBatteryDecision", () => {
    it("activa Eco Charge cuando mañana < 10 kWh y HA está conectado", () => {
      const res = evaluateNightBatteryDecision({
        tomorrowKwh: 4.2,
        batterySoc: 30,
        evChargingNow: false,
        config: DEFAULT_SOLAR_AUTOMATION_CONFIG,
        haConnected: true,
      });
      expect(res.action).toBe("set_mode");
      expect(res.mode).toBe("eco_charge");
      expect(res.shouldNotify).toBe(true);
    });

    it("bloquea carga simultánea de batería si el coche está cargando (protección P2 3,3 kW)", () => {
      const res = evaluateNightBatteryDecision({
        tomorrowKwh: 4.2,
        batterySoc: 30,
        evChargingNow: true,
        config: DEFAULT_SOLAR_AUTOMATION_CONFIG,
        haConnected: true,
      });
      expect(res.action).toBe("none");
      expect(res.shouldNotify).toBe(true);
      expect(res.message).toContain("3,3 kW");
    });

    it("mantiene modo general cuando mañana hay sol suficiente (>= 10 kWh)", () => {
      const res = evaluateNightBatteryDecision({
        tomorrowKwh: 18.5,
        batterySoc: 35,
        evChargingNow: false,
        config: DEFAULT_SOLAR_AUTOMATION_CONFIG,
        haConnected: true,
      });
      expect(res.action).toBe("set_mode");
      expect(res.mode).toBe("general");
      expect(res.shouldNotify).toBe(false);
    });
  });

  describe("evaluateDaytimeSurplusDecision", () => {
    it("enciende Cecotec primero cuando excedente >= 1500 W y batería >= 85%", () => {
      const devices = buildDefaultDevices().map((d) => ({ ...d, available: true, isOn: false }));
      const res = evaluateDaytimeSurplusDecision({
        telemetry: {
          pvPowerW: 4500,
          houseLoadW: 800,
          batteryPowerW: 200,
          batterySoc: 92,
          gridPowerW: -2200,
          todayGenerationKwh: 12,
          inverterStatus: "Local",
          updatedAt: new Date().toISOString(),
        },
        devices,
        config: DEFAULT_SOLAR_AUTOMATION_CONFIG,
      });
      expect(res.action).toBe("turn_on");
      expect(res.deviceId).toBe("cecotec");
    });

    it("apaga el último radiador encendido si empieza a importar de red (> 350 W)", () => {
      const devices = buildDefaultDevices().map((d) => ({
        ...d,
        available: true,
        isOn: d.id === "cecotec" || d.id === "radiator_1",
      }));
      const res = evaluateDaytimeSurplusDecision({
        telemetry: {
          pvPowerW: 900,
          houseLoadW: 3200,
          batteryPowerW: -800,
          batterySoc: 70,
          gridPowerW: 500,
          todayGenerationKwh: 12,
          inverterStatus: "Local",
          updatedAt: new Date().toISOString(),
        },
        devices,
        config: DEFAULT_SOLAR_AUTOMATION_CONFIG,
      });
      expect(res.action).toBe("turn_off");
      expect(res.deviceId).toBe("radiator_1");
    });
  });
});
