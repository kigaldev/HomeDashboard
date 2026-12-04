import { describe, it, expect } from "vitest";
import { mapHomeAssistantStates, buildDefaultDevices } from "./homeAssistant";

describe("homeAssistant state mapping", () => {
  it("buildDefaultDevices expone los 6 dispositivos domóticos previstos", () => {
    const devices = buildDefaultDevices();
    expect(devices.map((d) => d.id)).toEqual([
      "ev_charger",
      "radiator_1",
      "radiator_2",
      "cecotec",
      "pool_pump",
      "pool_heater",
    ]);
  });

  it("mapea telemetría local de GoodWe GW8K-EHA-G20 y estados de enchufes/Cecotec", () => {
    const mapped = mapHomeAssistantStates([
      { entity_id: "sensor.pv_power", state: "4120" },
      { entity_id: "sensor.house_consumption", state: "950" },
      { entity_id: "sensor.battery_state_of_charge", state: "84" },
      { entity_id: "sensor.battery_power", state: "1800" },
      { entity_id: "sensor.active_power", state: "-1370" },
      { entity_id: "sensor.today_s_pv_generation", state: "14.6" },
      {
        entity_id: "select.inverter_operation_mode",
        state: "General mode",
        attributes: { options: ["General mode", "Eco charge mode", "Backup mode"] },
      },
      { entity_id: "switch.cargador_coche", state: "on" },
      { entity_id: "sensor.cargador_coche_power", state: "2280.4" },
      {
        entity_id: "climate.cecotec_ready_warm",
        state: "heat",
        attributes: { current_temperature: 19.5, temperature: 21 },
      },
    ]);

    expect(mapped.goodweLive).not.toBeNull();
    expect(mapped.goodweLive?.pvPowerW).toBe(4120);
    expect(mapped.goodweLive?.batterySoc).toBe(84);
    expect(mapped.goodweLive?.gridPowerW).toBe(-1370);
    expect(mapped.goodweMode).toBe("General mode");

    const ev = mapped.devices.find((d) => d.id === "ev_charger");
    expect(ev?.isOn).toBe(true);
    expect(ev?.available).toBe(true);
    expect(ev?.powerW).toBe(2280);

    const cecotec = mapped.devices.find((d) => d.id === "cecotec");
    expect(cecotec?.isOn).toBe(true);
    expect(cecotec?.temperatureC).toBe(19.5);
    expect(cecotec?.targetTempC).toBe(21);
  });
});
