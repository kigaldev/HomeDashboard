import { z } from "zod";

export type DomoticProposalDomain = "heating" | "alarm" | "solar" | "security" | "energy";
export type DomoticProposalRisk = "low" | "medium" | "high" | "critical";
export type DomoticProposalStatus = "pending" | "approved" | "rejected" | "executed" | "expired" | "failed";

/**
 * Acciones domóticas permitidas para propuestas del Agente Local Muse Glimmer 1.5.
 * POR SEGURIDAD: `alarm_disarm` está estructuralmente excluida. El agente
 * nunca puede proponer ni ejecutar el desarmado de la alarma Verisure.
 */
export const DomoticPlannedActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("boiler_set_temp"),
    targetTempC: z.number().finite(),
  }),
  z.object({
    type: z.literal("boiler_set_mode"),
    mode: z.enum(["off", "heat", "auto"]),
  }),
  z.object({
    type: z.literal("alarm_arm"),
    mode: z.enum(["armed_away", "armed_home", "armed_night", "armed_custom_bypass"]),
  }),
  z.object({
    type: z.literal("device_toggle"),
    deviceId: z.enum(["ev_charger", "radiator_1", "radiator_2", "cecotec"]),
    turnOn: z.boolean(),
  }),
  z.object({
    type: z.literal("goodwe_set_mode"),
    mode: z.enum(["general", "eco_charge", "backup", "off_grid"]),
  }),
]);

export type DomoticPlannedAction = z.infer<typeof DomoticPlannedActionSchema>;

export type DomoticsAutomationConfig = {
  agentEnabled: boolean;
  requireApprovalForHeating: boolean;
  requireApprovalForAlarmArm: boolean;
  /** Siempre false: el agente nunca puede desarmar la alarma de forma autónoma. */
  allowAutonomousDisarm: false;
  boilerMinTempC: number;
  boilerMaxTempC: number;
  comfortTempC: number;
  nightEcoTempC: number;
  awayEcoTempC: number;
  coordinateGasWithSolar: boolean;
  proposalTtlMinutes: number;
  arloAppUrl: string;
  verisureAppUrl: string;
};

export const DEFAULT_DOMOTICS_CONFIG: DomoticsAutomationConfig = {
  agentEnabled: true,
  requireApprovalForHeating: true,
  requireApprovalForAlarmArm: true,
  allowAutonomousDisarm: false,
  boilerMinTempC: 16,
  boilerMaxTempC: 22.5,
  comfortTempC: 20.0,
  nightEcoTempC: 17.5,
  awayEcoTempC: 17.0,
  coordinateGasWithSolar: true,
  proposalTtlMinutes: 30,
  arloAppUrl: "https://my.arlo.com",
  verisureAppUrl: "https://customers.verisure.es",
};

export const HARD_BOILER_MIN_TEMP_C = 15;
export const HARD_BOILER_MAX_TEMP_C = 23;

const RISK_RANK: Record<DomoticProposalRisk, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function validateProposalActions(
  rawActions: unknown,
  config: DomoticsAutomationConfig = DEFAULT_DOMOTICS_CONFIG,
): {
  valid: boolean;
  sanitizedActions: DomoticPlannedAction[];
  riskLevel: DomoticProposalRisk;
  errors: string[];
} {
  if (!Array.isArray(rawActions) || rawActions.length === 0) {
    return {
      valid: false,
      sanitizedActions: [],
      riskLevel: "low",
      errors: ["La propuesta no contiene ninguna acción válida."],
    };
  }

  if (rawActions.length > 6) {
    return {
      valid: false,
      sanitizedActions: [],
      riskLevel: "high",
      errors: ["Demasiadas acciones en una sola propuesta (máximo 6)."],
    };
  }

  const minAllowed = Math.max(HARD_BOILER_MIN_TEMP_C, Math.min(HARD_BOILER_MAX_TEMP_C, config.boilerMinTempC));
  const maxAllowed = Math.min(HARD_BOILER_MAX_TEMP_C, Math.max(minAllowed, config.boilerMaxTempC));

  const sanitizedActions: DomoticPlannedAction[] = [];
  const errors: string[] = [];
  let highestRisk: DomoticProposalRisk = "low";

  const elevateRisk = (r: DomoticProposalRisk) => {
    if (RISK_RANK[r] > RISK_RANK[highestRisk]) highestRisk = r;
  };

  for (let i = 0; i < rawActions.length; i++) {
    const raw = rawActions[i];
    if (
      raw &&
      typeof raw === "object" &&
      "type" in raw &&
      typeof (raw as { type?: unknown }).type === "string" &&
      /disarm/i.test((raw as { type: string }).type)
    ) {
      errors.push(`Acción #${i + 1}: el desarmado autónomo de la alarma está prohibido por seguridad.`);
      continue;
    }

    const parsed = DomoticPlannedActionSchema.safeParse(raw);
    if (!parsed.success) {
      errors.push(`Acción #${i + 1}: formato o tipo no permitido.`);
      continue;
    }

    const action = parsed.data;
    if (action.type === "boiler_set_temp") {
      const rounded = Math.round(action.targetTempC * 2) / 2;
      if (rounded < minAllowed || rounded > maxAllowed) {
        errors.push(
          `Acción #${i + 1}: temperatura ${rounded} °C fuera del rango seguro (${minAllowed} °C – ${maxAllowed} °C).`,
        );
        continue;
      }
      sanitizedActions.push({ type: "boiler_set_temp", targetTempC: rounded });
      elevateRisk("medium");
    } else if (action.type === "boiler_set_mode") {
      sanitizedActions.push(action);
      elevateRisk("medium");
    } else if (action.type === "alarm_arm") {
      sanitizedActions.push(action);
      elevateRisk("high");
    } else {
      sanitizedActions.push(action);
      elevateRisk("low");
    }
  }

  return {
    valid: errors.length === 0 && sanitizedActions.length > 0,
    sanitizedActions,
    riskLevel: highestRisk,
    errors,
  };
}

const ALARM_ARM_LABELS: Record<"armed_away" | "armed_home" | "armed_night" | "armed_custom_bypass", string> = {
  armed_away: "Armado Total",
  armed_home: "Parcial Día",
  armed_night: "Parcial Noche",
  armed_custom_bypass: "Perimetral",
};

const DEVICE_LABELS: Record<"ev_charger" | "radiator_1" | "radiator_2" | "cecotec", string> = {
  ev_charger: "Cargador Coche Eléctrico",
  radiator_1: "Radiador Eléctrico 1",
  radiator_2: "Radiador Eléctrico 2",
  cecotec: "Cecotec Ready Warm",
};

const GOODWE_LABELS: Record<"general" | "eco_charge" | "backup" | "off_grid", string> = {
  general: "Autoconsumo (General)",
  eco_charge: "Carga en Valle (Eco Charge)",
  backup: "Modo Backup",
  off_grid: "Modo Aislado (Off Grid)",
};

export function describeDomoticAction(action: DomoticPlannedAction): string {
  switch (action.type) {
    case "boiler_set_temp":
      return `Ajustar caldera Ferroli a ${action.targetTempC.toFixed(1)} °C`;
    case "boiler_set_mode":
      return action.mode === "off"
        ? "Apagar caldera Ferroli"
        : action.mode === "auto"
          ? "Poner caldera Ferroli en modo Automático"
          : "Activar caldera Ferroli en modo Calefacción";
    case "alarm_arm":
      return `Conectar alarma Verisure (${ALARM_ARM_LABELS[action.mode]})`;
    case "device_toggle":
      return `${action.turnOn ? "Encender" : "Apagar"} ${DEVICE_LABELS[action.deviceId]}`;
    case "goodwe_set_mode":
      return `Cambiar inversor GoodWe a ${GOODWE_LABELS[action.mode]}`;
  }
}

/**
 * Elimina bloques <think>...</think> propios de modelos razonadores (Qwen 3/4)
 * y extrae el primer objeto JSON válido de la respuesta.
 */
export function stripThinkingAndParseJson<T>(rawText: string | null | undefined): T | null {
  if (!rawText) return null;
  const withoutThink = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const start = withoutThink.indexOf("{");
  const end = withoutThink.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    return JSON.parse(withoutThink.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
