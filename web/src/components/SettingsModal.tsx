"use client";

import { useRef, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  updateMemberAction,
  updateSettingAction,
  getGcalUrlsAction,
  verifyGoogleCalendarAction,
  verifyTelegramIntegrationAction,
  syncGoogleCalendarAction,
  getTelegramWebhookStatusAction,
  setTelegramWebhookAction,
  deleteTelegramWebhookAction,
  getConnectionsConfigForUiAction,
  saveConnectionsConfigAction,
  testHomeAssistantConnectionAction,
  testLocalQwenConnectionAction,
  testSolarCloudConnectionAction,
} from "@/app/actions";
import {
  DEFAULT_CONNECTIONS_VALUES,
  type DashboardConnectionsValues,
  type SecretFieldKey,
  type SecretSource,
} from "@/lib/connectionsShared";
import type { Member } from "@/lib/repo";

type SettingsTab = "profiles" | "domotics" | "energy";

type TestStatus = { ok: boolean; message: string } | null;

const EMPTY_SECRETS_SRC: Record<SecretFieldKey, SecretSource> = {
  haToken: "none",
  haAlarmCode: "none",
  domoticsAlarmPin: "none",
  semsPassword: "none",
  octopusPassword: "none",
  telegramBotToken: "none",
};

function SecretBadge({ source }: { source: SecretSource }) {
  if (source === "db") {
    return (
      <span style={{ fontSize: "0.68rem", fontWeight: 700, color: "#10b981", background: "rgba(16,185,129,0.14)", padding: "0.1rem 0.45rem", borderRadius: "999px" }}>
        ✅ Guardado en ajustes
      </span>
    );
  }
  if (source === "env") {
    return (
      <span style={{ fontSize: "0.68rem", fontWeight: 700, color: "#3b82f6", background: "rgba(59,130,246,0.14)", padding: "0.1rem 0.45rem", borderRadius: "999px" }}>
        ✅ Desde .env
      </span>
    );
  }
  return (
    <span style={{ fontSize: "0.68rem", fontWeight: 600, color: "var(--apple-text-tertiary)", background: "var(--apple-surface)", padding: "0.1rem 0.45rem", borderRadius: "999px", border: "1px solid var(--apple-border)" }}>
      Sin configurar
    </span>
  );
}

function StatusBox({ status }: { status: TestStatus }) {
  if (!status) return null;
  return (
    <div
      style={{
        marginTop: "0.45rem",
        padding: "0.5rem 0.7rem",
        borderRadius: "var(--radius-md)",
        fontSize: "0.75rem",
        lineHeight: 1.4,
        background: status.ok ? "rgba(48, 209, 88, 0.12)" : "rgba(255, 69, 58, 0.12)",
        border: `1px solid ${status.ok ? "rgba(48, 209, 88, 0.35)" : "rgba(255, 69, 58, 0.35)"}`,
        color: "var(--apple-text)",
      }}
    >
      {status.ok ? "✅ " : "❌ "}
      {status.message}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  padding: "1rem",
  background: "var(--apple-surface-secondary)",
  borderRadius: "var(--radius-lg)",
  border: "1px solid var(--apple-border)",
  display: "flex",
  flexDirection: "column",
  gap: "0.65rem",
};

const labelStyle: React.CSSProperties = {
  fontSize: "0.74rem",
  fontWeight: 600,
  color: "var(--apple-text-secondary)",
  display: "block",
  marginBottom: "0.2rem",
};

const guideTextStyle: React.CSSProperties = {
  fontSize: "0.74rem",
  color: "var(--apple-text-secondary)",
  margin: 0,
  lineHeight: 1.45,
};

const quickChipStyle: React.CSSProperties = {
  fontSize: "0.68rem",
  padding: "0.18rem 0.5rem",
  borderRadius: "999px",
  border: "1px solid var(--apple-border)",
  background: "var(--apple-surface)",
  color: "var(--apple-blue)",
  cursor: "pointer",
  fontWeight: 600,
};

export function SettingsModal({
  isOpen,
  onClose,
  members = [],
}: {
  isOpen: boolean;
  onClose: () => void;
  members: Member[];
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [activeTab, setActiveTab] = useState<SettingsTab>("profiles");
  const [selectedMember, setSelectedMember] = useState<Member>(members[0]);
  const [name, setName] = useState(selectedMember?.name || "");
  const [emoji, setEmoji] = useState(selectedMember?.emoji || "🙂");
  const [color, setColor] = useState(selectedMember?.color || "#0071e3");
  const [birthdate, setBirthdate] = useState(selectedMember?.birthdate || "");
  const [telegramUserId, setTelegramUserId] = useState(selectedMember?.telegram_user_id || "");
  const [allergies, setAllergies] = useState(selectedMember?.allergies || "");
  const [isPending, startTransition] = useTransition();

  // Calendarios de Google (iCal)
  const [gcalKike, setGcalKike] = useState("");
  const [gcalLara, setGcalLara] = useState("");
  const [gcalKikeChecking, setGcalKikeChecking] = useState(false);
  const [gcalLaraChecking, setGcalLaraChecking] = useState(false);
  const [gcalKikeResult, setGcalKikeResult] = useState<{ ok: boolean; message: string; count?: number } | null>(null);
  const [gcalLaraResult, setGcalLaraResult] = useState<{ ok: boolean; message: string; count?: number } | null>(null);

  // Verificación Telegram y Webhook
  const [telegramChecking, setTelegramChecking] = useState(false);
  const [telegramResult, setTelegramResult] = useState<{
    ok: boolean;
    status?: string;
    botUsername?: string;
    botName?: string;
    message: string;
  } | null>(null);
  const [webhookUrlInput, setWebhookUrlInput] = useState("");
  const [webhookInfo, setWebhookInfo] = useState<{ url?: string; pending_update_count?: number } | null>(null);
  const [webhookStatusLoading, setWebhookStatusLoading] = useState(false);
  const [webhookMsg, setWebhookMsg] = useState<string | null>(null);

  // Conexiones unificadas (HA, Ferroli, Verisure, Arlo, Muse Glimmer 1.5, SEMS+, Octopus, Telegram)
  const [connValues, setConnValues] = useState<DashboardConnectionsValues>(DEFAULT_CONNECTIONS_VALUES);
  const [secretSources, setSecretSources] = useState<Record<SecretFieldKey, SecretSource>>(EMPTY_SECRETS_SRC);
  const [secretDrafts, setSecretDrafts] = useState<Partial<Record<SecretFieldKey, string>>>({});
  const [clearSecrets, setClearSecrets] = useState<SecretFieldKey[]>([]);
  const [connSaving, setConnSaving] = useState(false);
  const [connFeedback, setConnFeedback] = useState<TestStatus>(null);

  // Estados de prueba de cada conexión
  const [haTesting, setHaTesting] = useState(false);
  const [haStatus, setHaStatus] = useState<TestStatus>(null);
  const [qwenTesting, setQwenTesting] = useState(false);
  const [qwenStatus, setQwenStatus] = useState<TestStatus>(null);
  const [semsTesting, setSemsTesting] = useState(false);
  const [semsStatus, setSemsStatus] = useState<TestStatus>(null);
  const [octopusTesting, setOctopusTesting] = useState(false);
  const [octopusStatus, setOctopusStatus] = useState<TestStatus>(null);

  const updateVal = <K extends keyof DashboardConnectionsValues>(key: K, val: DashboardConnectionsValues[K]) => {
    setConnValues((prev) => ({ ...prev, [key]: val }));
  };

  const updateSecret = (key: SecretFieldKey, val: string) => {
    setSecretDrafts((prev) => ({ ...prev, [key]: val }));
    if (val.trim()) {
      setClearSecrets((prev) => prev.filter((k) => k !== key));
    }
  };

  const markClearSecret = (key: SecretFieldKey) => {
    setSecretDrafts((prev) => ({ ...prev, [key]: "" }));
    setClearSecrets((prev) => (prev.includes(key) ? prev : [...prev, key]));
  };

  const refreshWebhookStatus = async () => {
    setWebhookStatusLoading(true);
    try {
      const res = await getTelegramWebhookStatusAction();
      if (res.ok && res.webhook) {
        setWebhookInfo(res.webhook);
        if (res.webhook.url && !webhookUrlInput) {
          setWebhookUrlInput(res.webhook.url);
        }
      }
    } catch (err: unknown) {
      console.error(err);
    } finally {
      setWebhookStatusLoading(false);
    }
  };

  const selectMember = (m: Member) => {
    setSelectedMember(m);
    setName(m.name);
    setEmoji(m.emoji);
    setColor(m.color);
    setBirthdate(m.birthdate || "");
    setTelegramUserId(m.telegram_user_id || "");
    setAllergies(m.allergies || "");
    setTelegramResult(null);
  };

  // Cargar datos al abrir el modal (sin setState síncrono en el cuerpo del efecto)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    getGcalUrlsAction()
      .then(({ urlKike, urlLara }) => {
        if (!cancelled) {
          setGcalKike(urlKike || "");
          setGcalLara(urlLara || "");
        }
      })
      .catch(console.error);

    getTelegramWebhookStatusAction()
      .then((res) => {
        if (!cancelled && res.ok && res.webhook) {
          setWebhookInfo(res.webhook);
          if (res.webhook.url) {
            setWebhookUrlInput((prev) => prev || res.webhook!.url || "");
          }
        }
      })
      .catch(console.error);

    getConnectionsConfigForUiAction()
      .then((payload) => {
        if (!cancelled) {
          setConnValues({ ...DEFAULT_CONNECTIONS_VALUES, ...payload.values });
          setSecretSources(payload.secrets);
          setSecretDrafts({});
          setClearSecrets([]);
        }
      })
      .catch(console.error);

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isInside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!isInside) {
        onClose();
      }
    };

    dialog.addEventListener("click", handleBackdropClick);
    return () => dialog.removeEventListener("click", handleBackdropClick);
  }, [onClose]);

  const handleSaveMember = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append("id", String(selectedMember.id));
    fd.append("name", name);
    fd.append("emoji", emoji);
    fd.append("color", color);
    if (birthdate) fd.append("birthdate", birthdate);
    if (telegramUserId) fd.append("telegramUserId", telegramUserId);
    if (allergies) fd.append("allergies", allergies);

    startTransition(async () => {
      await updateMemberAction(fd);
      onClose();
    });
  };

  const handleSaveConnections = async () => {
    setConnSaving(true);
    setConnFeedback(null);
    try {
      const res = await saveConnectionsConfigAction({
        values: connValues,
        secrets: secretDrafts,
        clearSecrets,
      });
      if (!res.ok || !res.config) {
        setConnFeedback({ ok: false, message: res.message });
        return;
      }
      setConnValues({ ...DEFAULT_CONNECTIONS_VALUES, ...res.config.values });
      setSecretSources(res.config.secrets);
      setSecretDrafts({});
      setClearSecrets([]);
      setConnFeedback({ ok: true, message: res.message });
      router.refresh();
    } catch (err) {
      setConnFeedback({
        ok: false,
        message: err instanceof Error ? err.message : "Error guardando conexiones.",
      });
    } finally {
      setConnSaving(false);
    }
  };

  const handleVerifyTelegram = async () => {
    setTelegramChecking(true);
    try {
      const res = await verifyTelegramIntegrationAction(telegramUserId);
      setTelegramResult(res);
    } catch (err: unknown) {
      setTelegramResult({
        ok: false,
        message: `Error inesperado: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setTelegramChecking(false);
    }
  };

  const handleVerifyGcal = async (member: "kike" | "lara") => {
    if (member === "kike") {
      setGcalKikeChecking(true);
      try {
        const res = await verifyGoogleCalendarAction("kike", gcalKike);
        setGcalKikeResult(res);
      } catch (err: unknown) {
        setGcalKikeResult({
          ok: false,
          message: `Error al conectar: ${err instanceof Error ? err.message : String(err)}`,
        });
      } finally {
        setGcalKikeChecking(false);
      }
    } else {
      setGcalLaraChecking(true);
      try {
        const res = await verifyGoogleCalendarAction("lara", gcalLara);
        setGcalLaraResult(res);
      } catch (err: unknown) {
        setGcalLaraResult({
          ok: false,
          message: `Error al conectar: ${err instanceof Error ? err.message : String(err)}`,
        });
      } finally {
        setGcalLaraChecking(false);
      }
    }
  };

  const handleSaveAllCalendars = async () => {
    if (gcalKike) await updateSettingAction("gcal_url_kike", gcalKike);
    if (gcalLara) await updateSettingAction("gcal_url_lara", gcalLara);
    await syncGoogleCalendarAction();
    await handleVerifyGcal("kike");
    if (gcalLara) await handleVerifyGcal("lara");
  };

  const handleTestHa = async () => {
    setHaTesting(true);
    setHaStatus(null);
    try {
      const res = await saveConnectionsConfigAction({ values: connValues, secrets: secretDrafts, clearSecrets });
      if (res.ok && res.config) {
        setSecretSources(res.config.secrets);
        setSecretDrafts({});
        setClearSecrets([]);
      }
      const test = await testHomeAssistantConnectionAction();
      setHaStatus({ ok: test.ok, message: test.message });
    } catch (err) {
      setHaStatus({ ok: false, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setHaTesting(false);
    }
  };

  const handleTestQwen = async () => {
    setQwenTesting(true);
    setQwenStatus(null);
    try {
      await saveConnectionsConfigAction({ values: connValues, secrets: secretDrafts, clearSecrets });
      const test = await testLocalQwenConnectionAction();
      setQwenStatus({ ok: test.ok, message: test.message });
    } catch (err) {
      setQwenStatus({ ok: false, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setQwenTesting(false);
    }
  };

  const handleTestSolar = async (target: "sems" | "octopus") => {
    if (target === "sems") {
      setSemsTesting(true);
      setSemsStatus(null);
    } else {
      setOctopusTesting(true);
      setOctopusStatus(null);
    }
    try {
      const res = await saveConnectionsConfigAction({ values: connValues, secrets: secretDrafts, clearSecrets });
      if (res.ok && res.config) {
        setSecretSources(res.config.secrets);
        setSecretDrafts({});
        setClearSecrets([]);
      }
      const test = await testSolarCloudConnectionAction(target);
      if (target === "sems") setSemsStatus(test);
      else setOctopusStatus(test);
    } catch (err) {
      const st = { ok: false, message: err instanceof Error ? err.message : String(err) };
      if (target === "sems") setSemsStatus(st);
      else setOctopusStatus(st);
    } finally {
      if (target === "sems") setSemsTesting(false);
      else setOctopusTesting(false);
    }
  };

  const renderSecretInput = (
    key: SecretFieldKey,
    label: string,
    placeholder: string,
    hint?: string,
    inputMode?: "numeric" | "text",
  ) => {
    const src = clearSecrets.includes(key) ? "none" : secretSources[key];
    return (
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.2rem" }}>
          <label style={{ ...labelStyle, marginBottom: 0 }}>{label}</label>
          <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
            <SecretBadge source={src} />
            {src === "db" && (
              <button
                type="button"
                onClick={() => markClearSecret(key)}
                style={{ fontSize: "0.66rem", color: "#ef4444", background: "none", border: "none", cursor: "pointer", padding: 0 }}
              >
                Borrar
              </button>
            )}
          </div>
        </div>
        <input
          type="password"
          inputMode={inputMode}
          placeholder={src !== "none" ? "•••••••• (deja vacío para mantener el actual)" : placeholder}
          value={secretDrafts[key] ?? ""}
          onChange={(e) =>
            updateSecret(key, inputMode === "numeric" ? e.target.value.replace(/\D/g, "").slice(0, 8) : e.target.value)
          }
          className="input-field"
          style={{ fontSize: "0.82rem" }}
          autoComplete="new-password"
        />
        {hint && <span style={{ fontSize: "0.68rem", color: "var(--apple-text-tertiary)" }}>{hint}</span>}
      </div>
    );
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="settings-title"
      style={{
        maxWidth: "740px",
        width: "min(96vw, 740px)",
        maxHeight: "90vh",
        display: isOpen ? "flex" : "none",
        flexDirection: "column",
        overflowY: "auto",
        border: "1px solid var(--apple-border)",
        borderRadius: "var(--radius-xl)",
      }}
    >
      {/* Tirador táctil iOS para móvil */}
      <div className="sheet-handle" />

      {/* Header Apple Style */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "0.9rem",
          borderBottom: "1px solid var(--apple-border)",
          paddingBottom: "0.75rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
          <div className="squircle-icon" style={{ background: "var(--apple-surface-secondary)", color: "var(--apple-text)" }}>
            ⚙️
          </div>
          <div>
            <h2 id="settings-title" style={{ fontSize: "1.1rem", fontWeight: 700, margin: 0, letterSpacing: "-0.02em" }}>
              Ajustes del Hogar y Conexiones
            </h2>
            <p style={{ fontSize: "0.76rem", color: "var(--apple-text-secondary)", margin: 0, marginTop: "0.1rem" }}>
              Perfiles · Home Assistant · Ferroli · Verisure &amp; Arlo · Muse Glimmer 1.5 · Energía Cloud
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="btn-ghost"
          style={{ width: "32px", height: "32px", borderRadius: "50%", padding: 0, justifyContent: "center" }}
        >
          ✕
        </button>
      </div>

      {/* Pestañas principales de Ajustes */}
      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "1.1rem" }}>
        {(
          [
            { id: "profiles", label: "👥 Perfiles y Calendarios" },
            { id: "domotics", label: "🏠 Domótica (HA · Ferroli · Verisure · Muse Glimmer 1.5)" },
            { id: "energy", label: "☀️ Energía Cloud (SEMS+ & Octopus)" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setConnFeedback(null);
            }}
            className={`tab-btn ${activeTab === tab.id ? "active" : ""}`}
            style={{ fontSize: "0.8rem", padding: "0.42rem 0.85rem" }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ════════════ PESTAÑA 1: PERFILES Y CALENDARIOS ════════════ */}
      {activeTab === "profiles" && (
        <div>
          {/* Selector de miembro */}
          <div style={{ marginBottom: "1.1rem" }}>
            <label style={{ fontSize: "0.72rem", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--apple-text-secondary)", display: "block", marginBottom: "0.45rem" }}>
              Editar Perfil Familiar:
            </label>
            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
              {members.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => selectMember(m)}
                  className={`tab-btn ${selectedMember?.id === m.id ? "active" : ""}`}
                  style={{ fontSize: "0.82rem", padding: "0.35rem 0.85rem" }}
                >
                  <span>{m.emoji}</span> <span>{m.name}</span>
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSaveMember} style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 80px 80px", gap: "0.5rem" }}>
              <div>
                <label style={labelStyle}>Nombre</label>
                <input type="text" value={name} onChange={(e) => setName(e.target.value)} required className="input-field" />
              </div>
              <div>
                <label style={labelStyle}>Emoji</label>
                <input type="text" value={emoji} onChange={(e) => setEmoji(e.target.value)} className="input-field" style={{ textAlign: "center" }} />
              </div>
              <div>
                <label style={labelStyle}>Color</label>
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="input-field" style={{ padding: "0.2rem", height: "42px", cursor: "pointer" }} />
              </div>
            </div>

            <div>
              <label style={labelStyle}>Fecha de nacimiento</label>
              <input type="date" value={birthdate} onChange={(e) => setBirthdate(e.target.value)} className="input-field" />
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.25rem" }}>
                <label style={{ ...labelStyle, marginBottom: 0 }}>ID de usuario de Telegram</label>
                <button
                  type="button"
                  onClick={handleVerifyTelegram}
                  disabled={telegramChecking}
                  className="btn-ghost"
                  style={{ fontSize: "0.72rem", padding: "0.2rem 0.55rem", color: "var(--apple-blue)", fontWeight: 600, borderRadius: "var(--radius-sm)", background: "rgba(0, 113, 227, 0.08)" }}
                >
                  {telegramChecking ? "⏳ Comprobando..." : "🔍 Verificar Bot & Acceso"}
                </button>
              </div>
              <input type="text" placeholder="Ej. 6684237859" value={telegramUserId} onChange={(e) => setTelegramUserId(e.target.value)} className="input-field" />
              {telegramResult && (
                <div
                  style={{
                    marginTop: "0.5rem",
                    padding: "0.6rem 0.75rem",
                    borderRadius: "var(--radius-md)",
                    fontSize: "0.75rem",
                    lineHeight: 1.45,
                    background:
                      telegramResult.status === "active"
                        ? "rgba(48, 209, 88, 0.12)"
                        : telegramResult.status === "pending_start"
                          ? "rgba(255, 159, 10, 0.12)"
                          : "rgba(255, 69, 58, 0.12)",
                    border: `1px solid ${
                      telegramResult.status === "active"
                        ? "rgba(48, 209, 88, 0.3)"
                        : telegramResult.status === "pending_start"
                          ? "rgba(255, 159, 10, 0.3)"
                          : "rgba(255, 69, 58, 0.3)"
                    }`,
                    color: "var(--apple-text)",
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "0.5rem",
                  }}
                >
                  <span>{telegramResult.status === "active" ? "✅" : telegramResult.status === "pending_start" ? "⚡" : "❌"}</span>
                  <div style={{ flex: 1 }}>
                    <div>{telegramResult.message}</div>
                    {telegramResult.botUsername && (
                      <div style={{ marginTop: "0.3rem" }}>
                        <a href={`https://t.me/${telegramResult.botUsername}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--apple-blue)", fontWeight: 600, textDecoration: "underline" }}>
                          Abrir @{telegramResult.botUsername} en Telegram ↗
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label style={labelStyle}>Alergias o intolerancias alimentarias</label>
              <input type="text" placeholder="Ej. Frutos secos, lactosa (se tienen en cuenta para las cenas)" value={allergies} onChange={(e) => setAllergies(e.target.value)} className="input-field" />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.35rem" }}>
              <button type="button" onClick={onClose} className="btn-secondary" style={{ padding: "0.5rem 1rem" }}>
                Cerrar
              </button>
              <button type="submit" disabled={isPending} className="btn-primary" style={{ padding: "0.5rem 1.2rem" }}>
                Guardar cambios del perfil
              </button>
            </div>
          </form>

          {/* Google Calendar */}
          <div style={{ ...cardStyle, marginTop: "1.1rem" }}>
            <h3 style={{ fontSize: "0.88rem", fontWeight: 700, margin: 0 }}>📅 Google Calendar (Kike &amp; Lara)</h3>
            <p style={guideTextStyle}>
              En Google Calendar: <em>Configuración</em> → <em>Integrar</em> → copia la <strong>Dirección secreta en formato iCal</strong> (.ics):
            </p>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.2rem" }}>
                <label style={{ ...labelStyle, marginBottom: 0 }}>👨 Calendario de Kike</label>
                <button type="button" onClick={() => handleVerifyGcal("kike")} disabled={gcalKikeChecking} className="btn-ghost" style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem", color: "var(--apple-blue)", background: "rgba(0,113,227,0.08)", borderRadius: "var(--radius-sm)" }}>
                  {gcalKikeChecking ? "⏳ Verificando..." : "🔍 Verificar"}
                </button>
              </div>
              <input type="url" placeholder="URL iCal secreta Google Calendar (Kike)..." value={gcalKike} onChange={(e) => setGcalKike(e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
              <StatusBox status={gcalKikeResult} />
            </div>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.2rem" }}>
                <label style={{ ...labelStyle, marginBottom: 0 }}>👩 Calendario de Lara</label>
                <button type="button" onClick={() => handleVerifyGcal("lara")} disabled={gcalLaraChecking} className="btn-ghost" style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem", color: "var(--apple-blue)", background: "rgba(0,113,227,0.08)", borderRadius: "var(--radius-sm)" }}>
                  {gcalLaraChecking ? "⏳ Verificando..." : "🔍 Verificar"}
                </button>
              </div>
              <input type="url" placeholder="URL iCal secreta Google Calendar (Lara)..." value={gcalLara} onChange={(e) => setGcalLara(e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
              <StatusBox status={gcalLaraResult} />
            </div>
            <button type="button" onClick={handleSaveAllCalendars} className="btn-secondary" style={{ alignSelf: "flex-start", fontSize: "0.8rem", padding: "0.45rem 0.95rem" }}>
              Guardar y Sincronizar Calendarios
            </button>
          </div>

          {/* Telegram Bot & Webhook */}
          <div style={{ ...cardStyle, marginTop: "1rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ fontSize: "0.88rem", fontWeight: 700, margin: 0 }}>🤖 Telegram Bot &amp; Webhook</h3>
              <button type="button" onClick={refreshWebhookStatus} disabled={webhookStatusLoading} className="btn-ghost" style={{ fontSize: "0.72rem", padding: "0.15rem 0.5rem", color: "var(--apple-blue)", background: "rgba(0,113,227,0.08)", borderRadius: "var(--radius-sm)" }}>
                {webhookStatusLoading ? "⏳..." : "🔄 Refrescar"}
              </button>
            </div>
            <div style={{ padding: "0.55rem 0.7rem", borderRadius: "var(--radius-md)", fontSize: "0.75rem", background: webhookInfo?.url ? "rgba(48,209,88,0.12)" : "rgba(255,159,10,0.12)", border: `1px solid ${webhookInfo?.url ? "rgba(48,209,88,0.3)" : "rgba(255,159,10,0.3)"}` }}>
              <strong>{webhookInfo?.url ? "🟢 Webhook Activo" : "🟡 Modo Polling Local / Sin webhook"}</strong>
              {webhookInfo?.url ? (
                <div style={{ marginTop: "0.15rem" }}>Destino: <code>{webhookInfo.url}</code></div>
              ) : (
                <div style={{ marginTop: "0.15rem" }}>En local usa <code>npm run worker</code>. En Vercel/HTTPS configura la URL abajo.</div>
              )}
            </div>
            <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
              <input type="url" placeholder="https://tu-app.vercel.app/api/telegram" value={webhookUrlInput} onChange={(e) => setWebhookUrlInput(e.target.value)} className="input-field" style={{ flex: "1 1 220px", fontSize: "0.82rem" }} />
              <button
                type="button"
                disabled={webhookStatusLoading || !webhookUrlInput.trim()}
                className="btn-primary"
                style={{ fontSize: "0.78rem", padding: "0.4rem 0.8rem" }}
                onClick={async () => {
                  setWebhookStatusLoading(true);
                  setWebhookMsg(null);
                  try {
                    const res = await setTelegramWebhookAction(webhookUrlInput.trim());
                    setWebhookMsg(res.ok ? "✅ Webhook registrado" : `❌ ${res.error || "Error"}`);
                    if (res.ok) await refreshWebhookStatus();
                  } catch (err: unknown) {
                    setWebhookMsg(`❌ ${err instanceof Error ? err.message : String(err)}`);
                  } finally {
                    setWebhookStatusLoading(false);
                  }
                }}
              >
                Conectar
              </button>
              {webhookInfo?.url && (
                <button
                  type="button"
                  disabled={webhookStatusLoading}
                  className="btn-secondary"
                  style={{ fontSize: "0.78rem", padding: "0.4rem 0.8rem" }}
                  onClick={async () => {
                    setWebhookStatusLoading(true);
                    setWebhookMsg(null);
                    try {
                      const res = await deleteTelegramWebhookAction();
                      if (res.ok) {
                        setWebhookMsg("ℹ️ Webhook desactivado");
                        await refreshWebhookStatus();
                      }
                    } finally {
                      setWebhookStatusLoading(false);
                    }
                  }}
                >
                  Quitar
                </button>
              )}
            </div>
            {webhookMsg && <div style={{ fontSize: "0.74rem", color: webhookMsg.startsWith("✅") ? "#30d158" : "#ff453a" }}>{webhookMsg}</div>}

            <details style={{ marginTop: "0.2rem" }}>
              <summary style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--apple-blue)", cursor: "pointer" }}>
                Credenciales del Bot Telegram (opcional si no usas .env)
              </summary>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", marginTop: "0.6rem" }}>
                {renderSecretInput("telegramBotToken", "Token del Bot (@BotFather)", "123456:ABC-DEF...")}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.55rem" }}>
                  <div>
                    <label style={labelStyle}>Chat ID del grupo Casa</label>
                    <input type="text" placeholder="-1001234567890" value={connValues.telegramChatId} onChange={(e) => updateVal("telegramChatId", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
                  </div>
                  <div>
                    <label style={labelStyle}>Usuarios permitidos (IDs CSV)</label>
                    <input type="text" placeholder="6684237859,123456789" value={connValues.telegramAllowedUsers} onChange={(e) => updateVal("telegramAllowedUsers", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
                  </div>
                </div>
                <button type="button" onClick={handleSaveConnections} disabled={connSaving} className="btn-secondary" style={{ alignSelf: "flex-start", fontSize: "0.76rem", padding: "0.4rem 0.85rem" }}>
                  {connSaving ? "Guardando..." : "Guardar credenciales Telegram"}
                </button>
              </div>
            </details>
          </div>
        </div>
      )}

      {/* ════════════ PESTAÑA 2: DOMÓTICA UNIFICADA ════════════ */}
      {activeTab === "domotics" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.95rem" }}>
          <p style={{ ...guideTextStyle, padding: "0.6rem 0.8rem", borderRadius: "var(--radius-md)", background: "rgba(59,130,246,0.08)", border: "1px solid rgba(59,130,246,0.2)" }}>
            Guía rápida integrada: rellena estos campos y pulsa <strong>Probar</strong>. Lo que guardes aquí tiene prioridad sobre <code>.env.local</code> y las contraseñas/tokens nunca se muestran de vuelta en el navegador.
          </p>

          {/* 1. Home Assistant */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>1. Home Assistant (Mini PC Docker)</h3>
              <button type="button" onClick={handleTestHa} disabled={haTesting} className="btn-ghost" style={{ fontSize: "0.73rem", padding: "0.22rem 0.6rem", color: "var(--apple-blue)", background: "rgba(0,113,227,0.1)", borderRadius: "var(--radius-sm)", fontWeight: 600 }}>
                {haTesting ? "⏳ Probando..." : "🔍 Probar Home Assistant"}
              </button>
            </div>
            <p style={guideTextStyle}>
              En Home Assistant: abre <code>http://127.0.0.1:8123</code> → tu perfil → <strong>Seguridad</strong> → <strong>Tokens de acceso de larga duración</strong> → crea <code>HomeDashboard</code>.
            </p>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.25rem" }}>
                <label style={{ ...labelStyle, marginBottom: 0 }}>URL de Home Assistant</label>
                <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                  <button type="button" style={quickChipStyle} onClick={() => updateVal("haUrl", "http://127.0.0.1:8123")}>Local :8123</button>
                  <button type="button" style={quickChipStyle} onClick={() => updateVal("haUrl", "http://host.docker.internal:8123")}>Docker host</button>
                  <button type="button" style={quickChipStyle} onClick={() => updateVal("haUrl", "https://desktop-12bicv3.taild7aefb.ts.net:8443")}>Tailscale :8443</button>
                </div>
              </div>
              <input type="url" placeholder="http://127.0.0.1:8123" value={connValues.haUrl} onChange={(e) => updateVal("haUrl", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
            </div>
            {renderSecretInput("haToken", "Token de larga duración (HA_TOKEN)", "eyJhbGciOi...")}
            <StatusBox status={haStatus} />
          </div>

          {/* 2. Caldera Ferroli Connect */}
          <div style={cardStyle}>
            <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>2. Caldera Ferroli Connect (Wi-Fi)</h3>
            <p style={guideTextStyle}>
              En HA/HACS instala <code>josesblas/ferroli-connect</code> (MQTT local + bridge opcional a la nube Topband), o usa Tuya Local / OpenTherm si tu modelo lo requiere.
            </p>
            <div>
              <label style={labelStyle}>Entidad del termostato (obligatoria)</label>
              <input type="text" placeholder="climate.caldera_ferroli" value={connValues.haEntityBoilerClimate} onChange={(e) => updateVal("haEntityBoilerClimate", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
            </div>
            <details>
              <summary style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--apple-blue)", cursor: "pointer" }}>
                Sensores técnicos opcionales (ACS, impulsión, presión, quemador)
              </summary>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "0.55rem", marginTop: "0.6rem" }}>
                <div>
                  <label style={labelStyle}>Temp. Agua Caliente (ACS)</label>
                  <input type="text" value={connValues.haEntityBoilerDhwTemp} onChange={(e) => updateVal("haEntityBoilerDhwTemp", e.target.value)} className="input-field" style={{ fontSize: "0.8rem" }} />
                </div>
                <div>
                  <label style={labelStyle}>Temp. Impulsión</label>
                  <input type="text" value={connValues.haEntityBoilerFlowTemp} onChange={(e) => updateVal("haEntityBoilerFlowTemp", e.target.value)} className="input-field" style={{ fontSize: "0.8rem" }} />
                </div>
                <div>
                  <label style={labelStyle}>Presión (bar)</label>
                  <input type="text" value={connValues.haEntityBoilerPressure} onChange={(e) => updateVal("haEntityBoilerPressure", e.target.value)} className="input-field" style={{ fontSize: "0.8rem" }} />
                </div>
                <div>
                  <label style={labelStyle}>Estado quemador</label>
                  <input type="text" value={connValues.haEntityBoilerBurner} onChange={(e) => updateVal("haEntityBoilerBurner", e.target.value)} className="input-field" style={{ fontSize: "0.8rem" }} />
                </div>
              </div>
            </details>
          </div>

          {/* 3. Alarma Verisure & Cámaras Arlo */}
          <div style={cardStyle}>
            <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>3. Alarma Verisure (España) &amp; Cámaras Arlo</h3>
            <p style={guideTextStyle}>
              En HA/HACS instala <code>securitas-direct-new-api</code> (país <strong>ES</strong>, 2FA SMS, pon <strong>polling en 10–15 min</strong> para evitar bloqueos) y la integración <strong>Arlo</strong> (idealmente con cuenta secundaria compartida).
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.6rem" }}>
              <div>
                <label style={labelStyle}>Entidad panel de alarma</label>
                <input type="text" placeholder="alarm_control_panel.verisure_alarma" value={connValues.haEntityAlarmPanel} onChange={(e) => updateVal("haEntityAlarmPanel", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
              </div>
              {renderSecretInput("domoticsAlarmPin", "PIN para desarmar en el Dashboard", "Ej. 123456", "4–8 dígitos · se guarda cifrado (scrypt).", "numeric")}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0.6rem" }}>
              {renderSecretInput("haAlarmCode", "Código panel HA (opcional)", "Solo si HA exige código")}
              <div>
                <label style={labelStyle}>URL My Verisure</label>
                <input type="url" value={connValues.verisureAppUrl} onChange={(e) => updateVal("verisureAppUrl", e.target.value)} className="input-field" style={{ fontSize: "0.8rem" }} />
              </div>
              <div>
                <label style={labelStyle}>URL Arlo Live</label>
                <input type="url" value={connValues.arloAppUrl} onChange={(e) => updateVal("arloAppUrl", e.target.value)} className="input-field" style={{ fontSize: "0.8rem" }} />
              </div>
            </div>
            <details>
              <summary style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--apple-blue)", cursor: "pointer" }}>
                Listas manuales de sensores y cámaras (opcional — vacío = autodescubrimiento)
              </summary>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.55rem", marginTop: "0.6rem" }}>
                <div>
                  <label style={labelStyle}>Sensores de seguridad (CSV)</label>
                  <input type="text" placeholder="binary_sensor.puerta_entrada,..." value={connValues.haEntitySecuritySensors} onChange={(e) => updateVal("haEntitySecuritySensors", e.target.value)} className="input-field" style={{ fontSize: "0.8rem" }} />
                </div>
                <div>
                  <label style={labelStyle}>Cámaras Verisure / Arlo (CSV)</label>
                  <input type="text" placeholder="camera.arlo_salon,camera.verisure_entrada" value={connValues.haEntityCameras} onChange={(e) => updateVal("haEntityCameras", e.target.value)} className="input-field" style={{ fontSize: "0.8rem" }} />
                </div>
              </div>
            </details>
          </div>

          {/* 4. IA Local Muse Glimmer 1.5 */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>4. IA Local Muse Glimmer 1.5 (Mini PC · 100 % Privada)</h3>
              <button type="button" onClick={handleTestQwen} disabled={qwenTesting} className="btn-ghost" style={{ fontSize: "0.73rem", padding: "0.22rem 0.6rem", color: "var(--apple-blue)", background: "rgba(0,113,227,0.1)", borderRadius: "var(--radius-sm)", fontWeight: 600 }}>
                {qwenTesting ? "⏳ Probando..." : "🔍 Probar Muse Glimmer 1.5"}
              </button>
            </div>
            <p style={guideTextStyle}>
              Los datos de alarma, sensores y presencia <strong>nunca salen a la nube</strong>. Apunta al servidor OpenAI-compatible de LM Studio u Ollama en tu Mini PC.
            </p>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.25rem" }}>
                <label style={{ ...labelStyle, marginBottom: 0 }}>URL API local (OpenAI-compatible)</label>
                <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                  <button type="button" style={quickChipStyle} onClick={() => updateVal("domoticsLlmBaseUrl", "http://localhost:1234/v1")}>LM Studio :1234</button>
                  <button type="button" style={quickChipStyle} onClick={() => updateVal("domoticsLlmBaseUrl", "http://host.docker.internal:1234/v1")}>Docker :1234</button>
                  <button type="button" style={quickChipStyle} onClick={() => updateVal("domoticsLlmBaseUrl", "http://localhost:11434/v1")}>Ollama :11434</button>
                </div>
              </div>
              <input type="url" placeholder="http://localhost:1234/v1" value={connValues.domoticsLlmBaseUrl} onChange={(e) => updateVal("domoticsLlmBaseUrl", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.6rem", alignItems: "end" }}>
              <div>
                <label style={labelStyle}>Nombre del modelo</label>
                <input type="text" placeholder="muse-glimmer-1.5" value={connValues.domoticsLlmModel} onChange={(e) => updateVal("domoticsLlmModel", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
              </div>
              <div>
                <label style={labelStyle}>Frecuencia de revisión</label>
                <select value={connValues.domoticsAgentCron} onChange={(e) => updateVal("domoticsAgentCron", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }}>
                  <option value="*/15 * * * *">Cada 15 minutos</option>
                  <option value="*/20 * * * *">Cada 20 minutos</option>
                  <option value="*/30 * * * *">Cada 30 minutos</option>
                  <option value="0 * * * *">Cada hora</option>
                </select>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.8rem", fontWeight: 600, paddingBottom: "0.55rem", cursor: "pointer" }}>
                <input type="checkbox" checked={connValues.domoticsAgentEnabled} onChange={(e) => updateVal("domoticsAgentEnabled", e.target.checked)} />
                Agente autónomo activo
              </label>
            </div>
            <StatusBox status={qwenStatus} />
          </div>

          {/* 5. GoodWe local + Enchufes Shelly + Cecotec */}
          <details style={cardStyle}>
            <summary style={{ fontSize: "0.88rem", fontWeight: 700, cursor: "pointer", color: "var(--apple-text)" }}>
              5. GoodWe Local, Enchufes Wi-Fi &amp; Cecotec (Entidades avanzadas HA)
            </summary>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem", marginTop: "0.6rem" }}>
              <p style={guideTextStyle}>
                Ya vienen rellenadas con los nombres por defecto de la guía. Modifícalas solo si en tu Home Assistant tienen otro ID.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "0.5rem" }}>
                <div><label style={labelStyle}>GoodWe Modo</label><input type="text" value={connValues.haEntityGoodweMode} onChange={(e) => updateVal("haEntityGoodweMode", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>GoodWe Solar (W)</label><input type="text" value={connValues.haEntityGoodwePv} onChange={(e) => updateVal("haEntityGoodwePv", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>GoodWe Consumo casa (W)</label><input type="text" value={connValues.haEntityGoodweLoad} onChange={(e) => updateVal("haEntityGoodweLoad", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>GoodWe Batería (%)</label><input type="text" value={connValues.haEntityGoodweSoc} onChange={(e) => updateVal("haEntityGoodweSoc", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>GoodWe Pot. Batería (W)</label><input type="text" value={connValues.haEntityGoodweBatPower} onChange={(e) => updateVal("haEntityGoodweBatPower", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>GoodWe Red (W)</label><input type="text" value={connValues.haEntityGoodweGrid} onChange={(e) => updateVal("haEntityGoodweGrid", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>GoodWe Generación hoy (kWh)</label><input type="text" value={connValues.haEntityGoodweTodayGen} onChange={(e) => updateVal("haEntityGoodweTodayGen", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>Enchufe Coche 10A</label><input type="text" value={connValues.haEntityEvSwitch} onChange={(e) => updateVal("haEntityEvSwitch", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>Potencia Coche (W)</label><input type="text" value={connValues.haEntityEvPower} onChange={(e) => updateVal("haEntityEvPower", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>Enchufe Radiador 1</label><input type="text" value={connValues.haEntityRad1Switch} onChange={(e) => updateVal("haEntityRad1Switch", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>Potencia Radiador 1 (W)</label><input type="text" value={connValues.haEntityRad1Power} onChange={(e) => updateVal("haEntityRad1Power", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>Enchufe Radiador 2</label><input type="text" value={connValues.haEntityRad2Switch} onChange={(e) => updateVal("haEntityRad2Switch", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>Potencia Radiador 2 (W)</label><input type="text" value={connValues.haEntityRad2Power} onChange={(e) => updateVal("haEntityRad2Power", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>Cecotec Ready Warm</label><input type="text" value={connValues.haEntityCecotecClimate} onChange={(e) => updateVal("haEntityCecotecClimate", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>Piscina Depuradora</label><input type="text" value={connValues.haEntityPoolPump} onChange={(e) => updateVal("haEntityPoolPump", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
                <div><label style={labelStyle}>Piscina Climatizador</label><input type="text" value={connValues.haEntityPoolHeater} onChange={(e) => updateVal("haEntityPoolHeater", e.target.value)} className="input-field" style={{ fontSize: "0.78rem" }} /></div>
              </div>
            </div>
          </details>

          <StatusBox status={connFeedback} />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
            <button type="button" onClick={onClose} className="btn-secondary" style={{ padding: "0.5rem 1rem" }}>
              Cerrar
            </button>
            <button type="button" onClick={handleSaveConnections} disabled={connSaving} className="btn-primary" style={{ padding: "0.5rem 1.25rem" }}>
              {connSaving ? "Guardando..." : "💾 Guardar conexiones domóticas"}
            </button>
          </div>
        </div>
      )}

      {/* ════════════ PESTAÑA 3: ENERGÍA CLOUD ════════════ */}
      {activeTab === "energy" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.95rem" }}>
          {/* GoodWe SEMS+ */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>☀️ GoodWe SEMS+ Cloud</h3>
              <button type="button" onClick={() => handleTestSolar("sems")} disabled={semsTesting} className="btn-ghost" style={{ fontSize: "0.73rem", padding: "0.22rem 0.6rem", color: "var(--apple-blue)", background: "rgba(0,113,227,0.1)", borderRadius: "var(--radius-sm)", fontWeight: 600 }}>
                {semsTesting ? "⏳ Probando..." : "🔍 Probar SEMS+"}
              </button>
            </div>
            <p style={guideTextStyle}>
              Opcional cuando ya tienes GoodWe en local por Home Assistant, pero útil como respaldo cloud e histórico.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.6rem" }}>
              <div>
                <label style={labelStyle}>Email / cuenta SEMS+</label>
                <input type="text" placeholder="tu@email.com" value={connValues.semsAccount} onChange={(e) => updateVal("semsAccount", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
              </div>
              {renderSecretInput("semsPassword", "Contraseña SEMS+", "Contraseña de tu cuenta SEMS+")}
              <div>
                <label style={labelStyle}>Station ID (opcional)</label>
                <input type="text" placeholder="Autodetectar si vacío" value={connValues.semsStationId} onChange={(e) => updateVal("semsStationId", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
              </div>
            </div>
            <StatusBox status={semsStatus} />
          </div>

          {/* Octopus Energy España */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>🐙 Octopus Energy España</h3>
              <button type="button" onClick={() => handleTestSolar("octopus")} disabled={octopusTesting} className="btn-ghost" style={{ fontSize: "0.73rem", padding: "0.22rem 0.6rem", color: "var(--apple-blue)", background: "rgba(0,113,227,0.1)", borderRadius: "var(--radius-sm)", fontWeight: 600 }}>
                {octopusTesting ? "⏳ Probando..." : "🔍 Probar Octopus"}
              </button>
            </div>
            <p style={guideTextStyle}>
              Lee el saldo de tu <strong>Solar Wallet</strong> y tu cuenta desde la API Kraken de Octopus Energy España.
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.6rem" }}>
              <div>
                <label style={labelStyle}>Email Octopus Energy</label>
                <input type="email" placeholder="tu@email.com" value={connValues.octopusEmail} onChange={(e) => updateVal("octopusEmail", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
              </div>
              {renderSecretInput("octopusPassword", "Contraseña Octopus", "Contraseña de Octopus Energy")}
              <div>
                <label style={labelStyle}>Número de cuenta (opcional)</label>
                <input type="text" placeholder="A-XXXXXXXX" value={connValues.octopusAccountNumber} onChange={(e) => updateVal("octopusAccountNumber", e.target.value)} className="input-field" style={{ fontSize: "0.82rem" }} />
              </div>
            </div>
            <StatusBox status={octopusStatus} />
          </div>

          <StatusBox status={connFeedback} />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
            <button type="button" onClick={onClose} className="btn-secondary" style={{ padding: "0.5rem 1rem" }}>
              Cerrar
            </button>
            <button type="button" onClick={handleSaveConnections} disabled={connSaving} className="btn-primary" style={{ padding: "0.5rem 1.25rem" }}>
              {connSaving ? "Guardando..." : "💾 Guardar conexiones de energía"}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
