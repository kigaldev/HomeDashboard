import { describe, it, expect, beforeAll, afterEach } from "vitest";

process.env.VERCEL = "1";
delete process.env.DATABASE_URL;

describe("connectionsConfig (PGlite en memoria)", () => {
  let cfg: typeof import("./connectionsConfig");
  let session: typeof import("./session");
  let db: typeof import("./db");

  beforeAll(async () => {
    db = await import("./db");
    cfg = await import("./connectionsConfig");
    session = await import("./session");
    await db.getDb();
  });

  afterEach(() => {
    delete process.env.HA_URL;
    delete process.env.HA_TOKEN;
    cfg.invalidateConnectionsConfigCache();
  });

  it("aplica prioridad BD > env > defaults y no filtra secretos a la UI", async () => {
    process.env.HA_URL = "http://env-ha:8123";
    process.env.HA_TOKEN = "env-secret-token";
    cfg.invalidateConnectionsConfigCache();

    const fromEnv = await cfg.getConnectionsConfigForUi();
    expect(fromEnv.values.haUrl).toBe("http://env-ha:8123");
    expect(fromEnv.secrets.haToken).toBe("env");
    expect(JSON.stringify(fromEnv)).not.toContain("env-secret-token");

    const saved = await cfg.saveConnectionsConfig({
      values: {
        haUrl: "http://127.0.0.1:8123///",
        haEntityBoilerClimate: "climate.ferroli_salon",
        domoticsLlmBaseUrl: "http://localhost:1234/v1/",
        domoticsLlmModel: "qwen4-local",
      },
      secrets: {
        haToken: "db-secret-token",
        semsPassword: "sems-pass-123",
      },
    });

    expect(saved.values.haUrl).toBe("http://127.0.0.1:8123");
    expect(saved.values.domoticsLlmBaseUrl).toBe("http://localhost:1234/v1");
    expect(saved.values.haEntityBoilerClimate).toBe("climate.ferroli_salon");
    expect(saved.secrets.haToken).toBe("db");
    expect(saved.secrets.semsPassword).toBe("db");
    expect(JSON.stringify(saved)).not.toContain("db-secret-token");
    expect(JSON.stringify(saved)).not.toContain("sems-pass-123");
  });

  it("hashea domoticsAlarmPin con scrypt y conserva/borra secretos explícitamente", async () => {
    await cfg.saveConnectionsConfig({
      secrets: { domoticsAlarmPin: "2580" },
    });

    const effective = await cfg.getEffectiveConnectionsConfig(true);
    expect(effective.secrets.domoticsAlarmPin.startsWith("scrypt$")).toBe(true);
    expect(session.checkPin(effective.secrets.domoticsAlarmPin, "2580").ok).toBe(true);
    expect(session.checkPin(effective.secrets.domoticsAlarmPin, "9999").ok).toBe(false);

    // Guardar otro valor sin tocar el secreto preserva el PIN
    await cfg.saveConnectionsConfig({
      values: { arloAppUrl: "https://my.arlo.com/test" },
      secrets: { domoticsAlarmPin: "" },
    });
    const stillHasPin = await cfg.getEffectiveConnectionsConfig(true);
    expect(stillHasPin.secretSources.domoticsAlarmPin).toBe("db");
    expect(stillHasPin.values.arloAppUrl).toBe("https://my.arlo.com/test");

    // Borrar explícitamente el secreto
    await cfg.saveConnectionsConfig({ clearSecrets: ["domoticsAlarmPin"] });
    const cleared = await cfg.getEffectiveConnectionsConfig(true);
    expect(cleared.secretSources.domoticsAlarmPin).toBe("none");
  });

  it("rechaza un PIN de desarmado que no sea de 4-8 dígitos", async () => {
    await expect(
      cfg.saveConnectionsConfig({ secrets: { domoticsAlarmPin: "abc" } }),
    ).rejects.toThrow(/4 y 8/i);
  });

  it("valida esquemas de URL para prevenir enlaces javascript:/data:", async () => {
    await expect(
      cfg.saveConnectionsConfig({ values: { arloAppUrl: "javascript:alert(1)" } }),
    ).rejects.toThrow(/https:/i);
    await expect(
      cfg.saveConnectionsConfig({ values: { verisureAppUrl: "http://insecure.example.com" } }),
    ).rejects.toThrow(/https:/i);
    await expect(
      cfg.saveConnectionsConfig({ values: { haUrl: "ftp://192.168.1.2" } }),
    ).rejects.toThrow(/http:|https:/i);
  });
});
