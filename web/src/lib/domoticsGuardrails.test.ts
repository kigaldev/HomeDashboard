import { describe, it, expect } from "vitest";
import {
  DEFAULT_DOMOTICS_CONFIG,
  describeDomoticAction,
  stripThinkingAndParseJson,
  validateProposalActions,
} from "./domoticsGuardrails";

describe("domoticsGuardrails", () => {
  it("valida acciones válidas y asigna riskLevel según el impacto", () => {
    const low = validateProposalActions([{ type: "device_toggle", deviceId: "cecotec", turnOn: true }]);
    expect(low.valid).toBe(true);
    expect(low.riskLevel).toBe("low");

    const med = validateProposalActions([{ type: "boiler_set_temp", targetTempC: 19.74 }]);
    expect(med.valid).toBe(true);
    expect(med.riskLevel).toBe("medium");
    expect(med.sanitizedActions[0]).toEqual({ type: "boiler_set_temp", targetTempC: 19.5 });

    const high = validateProposalActions([
      { type: "boiler_set_temp", targetTempC: 17.5 },
      { type: "alarm_arm", mode: "armed_night" },
    ]);
    expect(high.valid).toBe(true);
    expect(high.riskLevel).toBe("high");
  });

  it("bloquea terminantemente cualquier intento de desarmado autónomo de Verisure", () => {
    const res = validateProposalActions([
      { type: "alarm_disarm" },
    ]);
    expect(res.valid).toBe(false);
    expect(res.sanitizedActions).toHaveLength(0);
    expect(res.errors[0]).toMatch(/desarmado/i);

    const res2 = validateProposalActions([
      { type: "alarm_arm", mode: "disarmed" },
    ]);
    expect(res2.valid).toBe(false);
    expect(res2.sanitizedActions).toHaveLength(0);
  });

  it("impone los límites de temperatura configurados y duros de la caldera Ferroli", () => {
    const cfg = { ...DEFAULT_DOMOTICS_CONFIG, boilerMinTempC: 17, boilerMaxTempC: 21.5 };
    expect(validateProposalActions([{ type: "boiler_set_temp", targetTempC: 16 }], cfg).valid).toBe(false);
    expect(validateProposalActions([{ type: "boiler_set_temp", targetTempC: 22 }], cfg).valid).toBe(false);
    expect(validateProposalActions([{ type: "boiler_set_temp", targetTempC: 20 }], cfg).valid).toBe(true);
  });

  it("describe acciones en español claro", () => {
    expect(describeDomoticAction({ type: "boiler_set_temp", targetTempC: 19.5 })).toContain("19.5 °C");
    expect(describeDomoticAction({ type: "alarm_arm", mode: "armed_away" })).toContain("Armado Total");
    expect(describeDomoticAction({ type: "device_toggle", deviceId: "radiator_1", turnOn: false })).toContain("Apagar");
  });

  it("stripThinkingAndParseJson elimina <think>...</think> de Muse Glimmer 1.5 y parsea JSON", () => {
    const raw = `<think>\nAnalizando excedente solar y caldera...\n</think>\n\`\`\`json\n{"shouldPropose":true,"title":"Bajar caldera"}\n\`\`\``;
    const parsed = stripThinkingAndParseJson<{ shouldPropose: boolean; title: string }>(raw);
    expect(parsed).toEqual({ shouldPropose: true, title: "Bajar caldera" });
    expect(stripThinkingAndParseJson("sin json")).toBeNull();
  });
});
