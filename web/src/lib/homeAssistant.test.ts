import { describe, it, expect } from "vitest";
import { mapHomeAssistantStates, buildDefaultDevices, normalizeBoilerTemp } from "./homeAssistant";

describe("homeAssistant state mapping", () => {
  it("buildDefaultDevices expone los 4 dispositivos domóticos configurables (3 enchufes + Cecotec)", () => {
    const devices = buildDefaultDevices();
    expect(devices.map((d) => d.id)).toEqual([
      "ev_charger",
      "radiator_1",
      "radiator_2",
      "cecotec",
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

  it("mapea caldera Ferroli Connect, alarma Verisure, sensores y cámaras Verisure/Arlo", () => {
    const mapped = mapHomeAssistantStates([
      {
        entity_id: "climate.caldera_ferroli",
        state: "heat",
        attributes: {
          friendly_name: "Caldera Ferroli Salón",
          current_temperature: 19.2,
          temperature: 20.5,
          hvac_action: "heating",
          min_temp: 15,
          max_temp: 23,
        },
      },
      { entity_id: "sensor.caldera_ferroli_acs_temp", state: "46" },
      { entity_id: "sensor.caldera_ferroli_impulsion_temp", state: "58.5" },
      { entity_id: "sensor.caldera_ferroli_presion", state: "1.4" },
      { entity_id: "binary_sensor.caldera_ferroli_quemador", state: "on" },
      {
        entity_id: "alarm_control_panel.verisure_alarma",
        state: "armed_night",
        attributes: { friendly_name: "Verisure Casa", changed_by: "Kike" },
      },
      {
        entity_id: "binary_sensor.verisure_puerta_entrada",
        state: "on",
        attributes: { friendly_name: "Puerta Entrada", device_class: "door" },
      },
      {
        entity_id: "binary_sensor.verisure_ventana_salon",
        state: "off",
        attributes: { friendly_name: "Ventana Salón", device_class: "window" },
      },
      {
        entity_id: "sensor.verisure_sentinel_temp",
        state: "20.1",
        attributes: { friendly_name: "Sentinel Temperatura", device_class: "temperature", unit_of_measurement: "°C" },
      },
      {
        entity_id: "camera.verisure_foto_entrada",
        state: "idle",
        attributes: { friendly_name: "Fotodetector Entrada", supported_features: 0 },
      },
      {
        entity_id: "camera.arlo_porche",
        state: "recording",
        attributes: { friendly_name: "Arlo Porche", supported_features: 2 },
      },
    ]);

    expect(mapped.boiler.available).toBe(true);
    expect(mapped.boiler.currentTempC).toBe(19.2);
    expect(mapped.boiler.targetTempC).toBe(20.5);
    expect(mapped.boiler.dhwTempC).toBe(46);
    expect(mapped.boiler.flowTempC).toBe(58.5);
    expect(mapped.boiler.pressureBar).toBe(1.4);
    expect(mapped.boiler.burnerOn).toBe(true);

    expect(mapped.alarm.available).toBe(true);
    expect(mapped.alarm.state).toBe("armed_night");
    expect(mapped.alarm.changedBy).toBe("Kike");

    expect(mapped.securitySensors).toHaveLength(3);
    const door = mapped.securitySensors.find((s) => s.entityId.includes("puerta_entrada"));
    expect(door?.kind).toBe("door");
    expect(door?.isAlert).toBe(true);
    const win = mapped.securitySensors.find((s) => s.entityId.includes("ventana_salon"));
    expect(win?.kind).toBe("window");
    expect(win?.isAlert).toBe(false);
    const sentinel = mapped.securitySensors.find((s) => s.entityId.includes("sentinel"));
    expect(sentinel?.kind).toBe("climate");

    expect(mapped.cameras).toHaveLength(2);
    expect(mapped.cameras.find((c) => c.entityId === "camera.verisure_foto_entrada")?.provider).toBe("verisure");
    const arlo = mapped.cameras.find((c) => c.entityId === "camera.arlo_porche");
    expect(arlo?.provider).toBe("arlo");
    expect(arlo?.supportsStream).toBe(true);
  });

  it("normalizeBoilerTemp redondea a pasos de 0.5 °C y rechaza rangos inseguros", () => {
    expect(normalizeBoilerTemp(19.74)).toBe(19.5);
    expect(normalizeBoilerTemp(20.26)).toBe(20.5);
    expect(() => normalizeBoilerTemp(14.5)).toThrow();
    expect(() => normalizeBoilerTemp(23.5)).toThrow();
  });
});
