export type DashboardConnectionsValues = {
  // Home Assistant base
  haUrl: string;
  // GoodWe local entities
  haEntityGoodweMode: string;
  haEntityGoodwePv: string;
  haEntityGoodweLoad: string;
  haEntityGoodweSoc: string;
  haEntityGoodweBatPower: string;
  haEntityGoodweGrid: string;
  haEntityGoodweTodayGen: string;
  // Enchufes inteligentes, Cecotec y piscina
  haEntityEvSwitch: string;
  haEntityEvPower: string;
  haEntityRad1Switch: string;
  haEntityRad1Power: string;
  haEntityRad2Switch: string;
  haEntityRad2Power: string;
  haEntityCecotecClimate: string;
  haEntityPoolPump: string;
  haEntityPoolHeater: string;
  // Caldera Ferroli Connect
  haEntityBoilerClimate: string;
  haEntityBoilerDhwTemp: string;
  haEntityBoilerFlowTemp: string;
  haEntityBoilerPressure: string;
  haEntityBoilerBurner: string;
  // Alarma Verisure & Cámaras Arlo
  haEntityAlarmPanel: string;
  haEntitySecuritySensors: string;
  haEntityCameras: string;
  verisureAppUrl: string;
  arloAppUrl: string;
  // IA Local Muse Glimmer 1.5 (Mini PC)
  domoticsLlmBaseUrl: string;
  domoticsLlmModel: string;
  domoticsAgentEnabled: boolean;
  domoticsAgentCron: string;
  // Energía Cloud (SEMS+ & Octopus)
  semsAccount: string;
  semsStationId: string;
  octopusEmail: string;
  octopusAccountNumber: string;
  // Telegram
  telegramChatId: string;
  telegramAllowedUsers: string;
};

export type SecretFieldKey =
  | "haToken"
  | "haAlarmCode"
  | "domoticsAlarmPin"
  | "semsPassword"
  | "octopusPassword"
  | "telegramBotToken";

export type SecretSource = "db" | "env" | "none";

export type ConnectionsUiPayload = {
  values: DashboardConnectionsValues;
  secrets: Record<SecretFieldKey, SecretSource>;
};

export type ConnectionsPatchInput = {
  values?: Partial<DashboardConnectionsValues>;
  secrets?: Partial<Record<SecretFieldKey, string>>;
  clearSecrets?: SecretFieldKey[];
};

export const SECRET_FIELD_KEYS: SecretFieldKey[] = [
  "haToken",
  "haAlarmCode",
  "domoticsAlarmPin",
  "semsPassword",
  "octopusPassword",
  "telegramBotToken",
];

export const DEFAULT_CONNECTIONS_VALUES: DashboardConnectionsValues = {
  haUrl: "",
  haEntityGoodweMode: "select.inverter_operation_mode",
  haEntityGoodwePv: "sensor.pv_power",
  haEntityGoodweLoad: "sensor.house_consumption",
  haEntityGoodweSoc: "sensor.battery_state_of_charge",
  haEntityGoodweBatPower: "sensor.battery_power",
  haEntityGoodweGrid: "sensor.active_power",
  haEntityGoodweTodayGen: "sensor.today_s_pv_generation",

  haEntityEvSwitch: "switch.cargador_coche",
  haEntityEvPower: "sensor.cargador_coche_power",
  haEntityRad1Switch: "switch.radiador_1",
  haEntityRad1Power: "sensor.radiador_1_power",
  haEntityRad2Switch: "switch.radiador_2",
  haEntityRad2Power: "sensor.radiador_2_power",
  haEntityCecotecClimate: "climate.cecotec_ready_warm",
  haEntityPoolPump: "switch.piscina_depuradora",
  haEntityPoolHeater: "switch.piscina_climatizador",

  haEntityBoilerClimate: "climate.caldera_ferroli",
  haEntityBoilerDhwTemp: "sensor.caldera_ferroli_acs_temp",
  haEntityBoilerFlowTemp: "sensor.caldera_ferroli_impulsion_temp",
  haEntityBoilerPressure: "sensor.caldera_ferroli_presion",
  haEntityBoilerBurner: "binary_sensor.caldera_ferroli_quemador",

  haEntityAlarmPanel: "alarm_control_panel.verisure_alarma",
  haEntitySecuritySensors: "",
  haEntityCameras: "",
  verisureAppUrl: "https://customers.verisure.es",
  arloAppUrl: "https://my.arlo.com",

  domoticsLlmBaseUrl: "",
  domoticsLlmModel: "muse-glimmer-1.5",
  domoticsAgentEnabled: true,
  domoticsAgentCron: "*/20 * * * *",

  semsAccount: "",
  semsStationId: "",
  octopusEmail: "",
  octopusAccountNumber: "",

  telegramChatId: "",
  telegramAllowedUsers: "",
};
