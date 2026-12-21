import { describe, it, expect, beforeAll, vi, beforeEach } from "vitest";

// PGlite en memoria para pruebas aisladas
process.env.VERCEL = "1";
delete process.env.DATABASE_URL;

const mockSetBoilerTemp = vi.fn().mockResolvedValue({ success: true, targetTempC: 18, message: "Caldera Ferroli ajustada a 18.0 °C." });
const mockSetBoilerMode = vi.fn().mockResolvedValue({ success: true, message: "Caldera Ferroli apagada." });
const mockSetAlarmMode = vi.fn().mockResolvedValue({ success: true, message: "Alarma Verisure cambiada a: Parcial Noche." });
const mockToggleDevice = vi.fn().mockResolvedValue({ success: true, message: "Dispositivo cecotec encendido." });
const mockSetGoodWe = vi.fn().mockResolvedValue({ success: true, message: "Modo inversor GoodWe cambiado." });

vi.mock("./homeAssistant", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./homeAssistant")>();
  return {
    ...actual,
    setFerroliBoilerTemperature: mockSetBoilerTemp,
    setFerroliBoilerMode: mockSetBoilerMode,
    setVerisureAlarmMode: mockSetAlarmMode,
    toggleDomoticDevice: mockToggleDevice,
    setGoodWeOperationMode: mockSetGoodWe,
  };
});

describe("domoticsAgent + repo proposals + telegramDomotics (PGlite)", () => {
  let repo: typeof import("./repo");
  let agent: typeof import("./domoticsAgent");
  let tg: typeof import("./telegramDomotics");
  let db: typeof import("./db");

  beforeAll(async () => {
    db = await import("./db");
    repo = await import("./repo");
    agent = await import("./domoticsAgent");
    tg = await import("./telegramDomotics");
    await db.getDb();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("crea, lista, deduplica y expira propuestas domóticas", async () => {
    const p1 = await repo.createDomoticProposal({
      domain: "heating",
      title: "Bajar caldera por excedente solar",
      reason: "Excedente de 2100 W y batería al 90%",
      actions: [{ type: "boiler_set_temp", targetTempC: 18 }],
      riskLevel: "medium",
      modelName: "qwen4-test",
      ttlMinutes: 30,
    });
    expect(p1.status).toBe("pending");
    expect(await repo.hasRecentSimilarProposal("heating", "Bajar caldera por excedente solar", 60)).toBe(true);

    const list = await repo.listDomoticProposals(10);
    expect(list.some((x) => x.id === p1.id)).toBe(true);

    // Simular expiración directa en BD
    await db.q("update domotic_action_proposals set expires_at = now() - interval '5 minutes' where id = $1", [p1.id]);
    const expired = await repo.expireStaleDomoticProposals();
    expect(expired).toBeGreaterThanOrEqual(1);

    const after = await repo.getDomoticProposalById(p1.id);
    expect(after?.status).toBe("expired");
  });

  it("executeApprovedProposal ejecuta acciones válidas y registra auditoría", async () => {
    const p = await repo.createDomoticProposal({
      domain: "alarm",
      title: "Modo noche Verisure y Eco Ferroli",
      reason: "Son las 23:00 y no hay movimiento en salón.",
      actions: [
        { type: "boiler_set_temp", targetTempC: 17.5 },
        { type: "alarm_arm", mode: "armed_night" },
      ],
      riskLevel: "high",
    });

    const res = await agent.executeApprovedProposal(p.id, "Kike");
    expect(res.ok).toBe(true);
    expect(mockSetBoilerTemp).toHaveBeenCalledWith(17.5);
    expect(mockSetAlarmMode).toHaveBeenCalledWith("armed_night");
    expect(res.proposal?.status).toBe("executed");
    expect(res.proposal?.decided_by).toBe("Kike");
  });

  it("rejectDomoticProposal marca como rechazada sin llamar a Home Assistant", async () => {
    const p = await repo.createDomoticProposal({
      domain: "heating",
      title: "Subir caldera manualmente",
      reason: "Prueba rechazo",
      actions: [{ type: "boiler_set_temp", targetTempC: 21 }],
      riskLevel: "medium",
    });

    const res = await agent.rejectDomoticProposal(p.id, "Lara");
    expect(res.ok).toBe(true);
    expect(res.proposal?.status).toBe("rejected");
    expect(res.proposal?.decided_by).toBe("Lara");
    expect(mockSetBoilerTemp).not.toHaveBeenCalled();
  });

  it("handleTelegramCallbackQuery valida usuarios autorizados y aprueba desde botón", async () => {
    const p = await repo.createDomoticProposal({
      domain: "solar",
      title: "Encender Cecotec con excedente",
      reason: "Excedente 1900 W",
      actions: [{ type: "device_toggle", deviceId: "cecotec", turnOn: true }],
      riskLevel: "low",
    });

    const denied = await tg.handleTelegramCallbackQuery(
      { id: "cb1", data: `dom_approve:${p.id}`, from: { id: "999", first_name: "Intruso" } },
      ["111", "222"],
    );
    expect(denied.handled).toBe(true);
    expect(denied.ok).toBe(false);
    expect(mockToggleDevice).not.toHaveBeenCalled();

    const approved = await tg.handleTelegramCallbackQuery(
      { id: "cb2", data: `dom_approve:${p.id}`, from: { id: "111", first_name: "Kike" } },
      ["111", "222"],
    );
    expect(approved.handled).toBe(true);
    expect(approved.ok).toBe(true);
    expect(mockToggleDevice).toHaveBeenCalledWith("cecotec", true, expect.any(Object));
  });
});
