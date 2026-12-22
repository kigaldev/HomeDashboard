"use client";

import { useState, useTransition } from "react";
import type {
  AlarmStateValue,
  AlarmTargetMode,
  BoilerMode,
  DomoticCameraState,
  DomoticDeviceId,
  HomeAssistantSnapshot,
  SecuritySensorKind,
} from "@/lib/homeAssistant";
import type { DomoticProposal } from "@/lib/repo";
import type { LocalQwenStatus } from "@/lib/domoticsAgent";
import {
  DEFAULT_DOMOTICS_CONFIG,
  describeDomoticAction,
  type DomoticsAutomationConfig,
} from "@/lib/domoticsGuardrails";
import {
  approveDomoticProposalAction,
  rejectDomoticProposalAction,
  runQwenDomoticsCheckAction,
  setFerroliBoilerModeAction,
  setFerroliBoilerTempAction,
  setVerisureAlarmAction,
  toggleDomoticDeviceAction,
  updateDomoticsConfigAction,
} from "@/app/actions";

type SubTab = "panel" | "security" | "devices" | "agent";

const ALARM_UI: Record<AlarmStateValue, { label: string; color: string; bg: string; icon: string }> = {
  disarmed: { label: "Desconectada", color: "#10b981", bg: "rgba(16, 185, 129, 0.14)", icon: "🔓" },
  armed_home: { label: "Parcial Día", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.15)", icon: "🏠" },
  armed_night: { label: "Parcial Noche", color: "#6366f1", bg: "rgba(99, 102, 241, 0.16)", icon: "🌙" },
  armed_away: { label: "Armada Total", color: "#ef4444", bg: "rgba(239, 68, 68, 0.16)", icon: "🛡️" },
  armed_custom_bypass: { label: "Perimetral", color: "#0ea5e9", bg: "rgba(14, 165, 233, 0.16)", icon: "🧱" },
  arming: { label: "Armando…", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.16)", icon: "⏳" },
  pending: { label: "Retardo entrada", color: "#f97316", bg: "rgba(249, 115, 22, 0.18)", icon: "⏱️" },
  triggered: { label: "¡ALARMA SALTADA!", color: "#dc2626", bg: "rgba(220, 38, 38, 0.25)", icon: "🚨" },
  unavailable: { label: "Sin conexión HA", color: "#64748b", bg: "rgba(100, 116, 139, 0.15)", icon: "⚪" },
};

const SENSOR_ICON: Record<SecuritySensorKind, string> = {
  door: "🚪",
  window: "🪟",
  motion: "🚶",
  climate: "🌡️",
  battery: "🔋",
  other: "📡",
};

const RISK_STYLE: Record<DomoticProposal["risk_level"], { label: string; color: string; bg: string }> = {
  low: { label: "Riesgo bajo", color: "#10b981", bg: "rgba(16, 185, 129, 0.15)" },
  medium: { label: "Riesgo medio", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.15)" },
  high: { label: "Riesgo alto", color: "#ef4444", bg: "rgba(239, 68, 68, 0.16)" },
  critical: { label: "Crítico", color: "#dc2626", bg: "rgba(220, 38, 38, 0.22)" },
};

const STATUS_LABEL: Record<DomoticProposal["status"], { label: string; color: string }> = {
  pending: { label: "Pendiente", color: "#f59e0b" },
  approved: { label: "Aprobada", color: "#3b82f6" },
  executed: { label: "Ejecutada", color: "#10b981" },
  rejected: { label: "Rechazada", color: "#ef4444" },
  expired: { label: "Caducada", color: "#64748b" },
  failed: { label: "Error", color: "#dc2626" },
};

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("es-ES", {
      timeZone: "Europe/Madrid",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function DomoticsModule({
  haSnapshot = null,
  domoticsConfig = null,
  proposals = [],
  qwenStatus = null,
}: {
  haSnapshot?: HomeAssistantSnapshot | null;
  domoticsConfig?: DomoticsAutomationConfig | null;
  proposals?: DomoticProposal[];
  qwenStatus?: LocalQwenStatus | null;
}) {
  const [subTab, setSubTab] = useState<SubTab>("panel");
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [qwenPrompt, setQwenPrompt] = useState("");
  const [cfgOverrides, setCfgOverrides] = useState<Partial<DomoticsAutomationConfig>>({});
  const baseCfg = domoticsConfig ?? DEFAULT_DOMOTICS_CONFIG;
  const localCfg: DomoticsAutomationConfig = {
    ...baseCfg,
    ...cfgOverrides,
    allowAutonomousDisarm: false,
  };

  // Estado local optimista para consigna de caldera Ferroli
  const boiler = haSnapshot?.boiler;
  const [optimisticTemp, setOptimisticTemp] = useState<{ base: number | null; value: number } | null>(null);
  const draftBoilerTemp =
    optimisticTemp && optimisticTemp.base === (boiler?.targetTempC ?? null)
      ? optimisticTemp.value
      : (boiler?.targetTempC ?? localCfg.comfortTempC);

  // Modal de PIN para desarmar Verisure
  const [showDisarmModal, setShowDisarmModal] = useState(false);
  const [disarmPin, setDisarmPin] = useState("");
  const [disarmError, setDisarmError] = useState<string | null>(null);

  // Cámaras: control de refresh individual y modal ampliado
  const [cameraNonces, setCameraNonces] = useState<Record<string, { nonce: number; refresh: boolean }>>({});
  const [expandedCamera, setExpandedCamera] = useState<DomoticCameraState | null>(null);

  const pendingProposals = proposals.filter((p) => p.status === "pending");
  const historyProposals = proposals.filter((p) => p.status !== "pending");
  const alarm = haSnapshot?.alarm;
  const alarmUi = ALARM_UI[alarm?.state ?? "unavailable"] ?? ALARM_UI.unavailable;
  const sensors = haSnapshot?.securitySensors ?? [];
  const alertSensors = sensors.filter((s) => s.isAlert);
  const cameras = haSnapshot?.cameras ?? [];
  const devices = haSnapshot?.devices ?? [];
  const liveSolar = haSnapshot?.goodweLive ?? null;
  const solarExportW = liveSolar ? Math.max(0, -liveSolar.gridPowerW) : 0;

  const notify = (kind: "ok" | "err", text: string) => setFeedback({ kind, text });

  const handleBoilerTemp = (nextTemp: number) => {
    const clamped = Math.max(15, Math.min(23, Math.round(nextTemp * 2) / 2));
    setOptimisticTemp({ base: boiler?.targetTempC ?? null, value: clamped });
    setFeedback(null);
    startTransition(async () => {
      try {
        const res = await setFerroliBoilerTempAction(clamped);
        notify("ok", res.message);
      } catch (err) {
        setOptimisticTemp(null);
        notify("err", err instanceof Error ? err.message : "Error ajustando la caldera Ferroli.");
      }
    });
  };

  const handleBoilerMode = (mode: BoilerMode) => {
    setFeedback(null);
    startTransition(async () => {
      try {
        const res = await setFerroliBoilerModeAction(mode);
        notify("ok", res.message);
      } catch (err) {
        notify("err", err instanceof Error ? err.message : "Error cambiando el modo de la caldera.");
      }
    });
  };

  const handleAlarmAction = (mode: AlarmTargetMode, pin?: string) => {
    setFeedback(null);
    setDisarmError(null);
    startTransition(async () => {
      try {
        const res = await setVerisureAlarmAction(mode, pin);
        if (!res.success) {
          if (mode === "disarmed") setDisarmError(res.message);
          else notify("err", res.message);
          return;
        }
        notify("ok", res.message);
        if (mode === "disarmed") {
          setShowDisarmModal(false);
          setDisarmPin("");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Error actuando sobre la alarma Verisure.";
        if (mode === "disarmed") setDisarmError(msg);
        else notify("err", msg);
      }
    });
  };

  const handleDeviceToggle = (deviceId: DomoticDeviceId, turnOn: boolean) => {
    setFeedback(null);
    startTransition(async () => {
      try {
        const res = await toggleDomoticDeviceAction(deviceId, turnOn);
        notify("ok", res.message);
      } catch (err) {
        notify("err", err instanceof Error ? err.message : "Error controlando el dispositivo.");
      }
    });
  };

  const handleRunQwen = (customPrompt?: string) => {
    setFeedback(null);
    startTransition(async () => {
      try {
        const res = await runQwenDomoticsCheckAction(customPrompt);
        if (!res.ok) {
          notify("err", res.error || res.analysisSummary);
          return;
        }
        if (res.createdProposal) {
          notify("ok", `Propuesta #${res.createdProposal.id} creada por Muse Glimmer 1.5 y enviada para tu autorización.`);
          setQwenPrompt("");
          setSubTab("panel");
        } else {
          notify("ok", res.analysisSummary);
        }
      } catch (err) {
        notify("err", err instanceof Error ? err.message : "Error consultando a Muse Glimmer 1.5 local.");
      }
    });
  };

  const handleProposalDecision = (proposalId: number, approve: boolean) => {
    setFeedback(null);
    startTransition(async () => {
      try {
        const res = approve
          ? await approveDomoticProposalAction(proposalId)
          : await rejectDomoticProposalAction(proposalId);
        notify(res.ok ? "ok" : "err", res.message);
      } catch (err) {
        notify("err", err instanceof Error ? err.message : "Error procesando la autorización.");
      }
    });
  };

  const saveCfgPatch = (patch: Partial<DomoticsAutomationConfig>, msg = "Ajustes domóticos guardados.") => {
    setCfgOverrides((prev) => ({ ...prev, ...patch }));
    setFeedback(null);
    startTransition(async () => {
      try {
        await updateDomoticsConfigAction(patch);
        setCfgOverrides({});
        notify("ok", msg);
      } catch (err) {
        setCfgOverrides({});
        notify("err", err instanceof Error ? err.message : "Error guardando ajustes.");
      }
    });
  };

  const refreshCamera = (entityId: string) => {
    setCameraNonces((prev) => ({
      ...prev,
      [entityId]: { nonce: Date.now(), refresh: true },
    }));
  };

  const cameraSrc = (cam: DomoticCameraState) => {
    const info = cameraNonces[cam.entityId];
    const params = new URLSearchParams();
    if (info?.refresh) params.set("refresh", "1");
    params.set("t", String(info?.nonce ?? 0));
    return `/api/domotics/camera/${encodeURIComponent(cam.entityId)}?${params.toString()}`;
  };

  const badgeStyle = (ok: boolean): React.CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: "0.35rem",
    fontSize: "0.72rem",
    fontWeight: 600,
    padding: "0.28rem 0.65rem",
    borderRadius: "var(--radius-full)",
    background: ok ? "rgba(16, 185, 129, 0.14)" : "rgba(100, 116, 139, 0.14)",
    color: ok ? "#10b981" : "var(--apple-text-secondary)",
    border: `1px solid ${ok ? "rgba(16, 185, 129, 0.35)" : "var(--apple-border)"}`,
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem", width: "100%", minWidth: 0 }}>
      {/* ── Cabecera Maestra de Domótica ── */}
      <div className="liquid-glass liquid-specular" style={{ padding: "1.25rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.85rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <div
              className="squircle-icon"
              style={{
                background: "rgba(59, 130, 246, 0.16)",
                color: "var(--apple-blue)",
                width: "44px",
                height: "44px",
                borderRadius: "13px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "1.35rem",
                border: "1px solid rgba(59, 130, 246, 0.35)",
              }}
            >
              🏠
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 700, color: "var(--apple-text)" }}>
                Centro Domótico del Hogar
              </h2>
              <p style={{ margin: "0.15rem 0 0", fontSize: "0.8rem", color: "var(--apple-text-secondary)" }}>
                Ferroli Connect · Alarma Verisure &amp; Arlo · Agente Local Muse Glimmer 1.5 con autorización
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isPending}
            onClick={() => handleRunQwen()}
            className="touch-target"
            style={{
              padding: "0.55rem 0.95rem",
              borderRadius: "var(--radius-full)",
              background: "linear-gradient(135deg, #2563eb, #6366f1)",
              color: "#fff",
              border: "none",
              fontWeight: 600,
              fontSize: "0.82rem",
              cursor: isPending ? "wait" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              boxShadow: "0 4px 14px rgba(37, 99, 235, 0.3)",
            }}
          >
            🤖 {isPending ? "Analizando…" : "Analizar con Muse Glimmer 1.5"}
          </button>
        </div>

        {/* Estado en vivo de los 4 pilares */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.9rem" }}>
          <span style={badgeStyle(Boolean(haSnapshot?.connected))}>
            {haSnapshot?.connected ? "🟢" : "⚪"} Home Assistant {haSnapshot?.connected ? "Conectado" : "Sin conexión"}
          </span>
          <span style={badgeStyle(Boolean(boiler?.available))}>
            🔥 Ferroli {boiler?.available ? `${boiler.currentTempC ?? "—"}°C` : "Pendiente"}
          </span>
          <span style={badgeStyle(Boolean(alarm?.available))}>
            {alarmUi.icon} Verisure: {alarmUi.label}
          </span>
          <span style={badgeStyle(Boolean(qwenStatus?.online))}>
            🤖 Muse Glimmer 1.5 {qwenStatus?.online ? `Online (${qwenStatus.model})` : "Offline en Mini PC"}
          </span>
          {pendingProposals.length > 0 && (
            <span
              style={{
                ...badgeStyle(false),
                background: "rgba(245, 158, 11, 0.18)",
                color: "#f59e0b",
                border: "1px solid rgba(245, 158, 11, 0.4)",
              }}
            >
              ⏳ {pendingProposals.length} autorización{pendingProposals.length === 1 ? "" : "es"} pendiente{pendingProposals.length === 1 ? "" : "s"}
            </span>
          )}
        </div>

        {/* Subpestañas internas */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem", marginTop: "0.95rem" }}>
          {(
            [
              { id: "panel", label: `Control & Autorizaciones${pendingProposals.length ? ` (${pendingProposals.length})` : ""}`, icon: "🎛️" },
              { id: "security", label: `Cámaras & Sensores${alertSensors.length ? ` (${alertSensors.length}!)` : ""}`, icon: "📷" },
              { id: "devices", label: "Clima Eléctrico & Enchufes", icon: "🔌" },
              { id: "agent", label: "Agente Muse Glimmer 1.5 & Historial", icon: "🤖" },
            ] as const
          ).map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className="touch-target"
                style={{
                  padding: "0.48rem 0.9rem",
                  borderRadius: "var(--radius-full)",
                  fontSize: "0.8rem",
                  fontWeight: active ? 700 : 500,
                  border: `1px solid ${active ? "var(--apple-blue)" : "var(--apple-border)"}`,
                  background: active ? "var(--apple-blue-subtle)" : "var(--apple-surface-secondary)",
                  color: active ? "var(--apple-blue)" : "var(--apple-text)",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                }}
              >
                <span>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {feedback && (
          <div
            style={{
              marginTop: "0.8rem",
              padding: "0.65rem 0.85rem",
              borderRadius: "var(--radius-md)",
              fontSize: "0.82rem",
              whiteSpace: "pre-line",
              background: feedback.kind === "ok" ? "rgba(16, 185, 129, 0.14)" : "rgba(239, 68, 68, 0.15)",
              border: `1px solid ${feedback.kind === "ok" ? "rgba(16, 185, 129, 0.35)" : "rgba(239, 68, 68, 0.35)"}`,
              color: feedback.kind === "ok" ? "#10b981" : "#ef4444",
            }}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {/* ── SUBPESTAÑA 1: PANEL (Ferroli + Verisure + Bandeja HITL) ── */}
      {subTab === "panel" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {/* Bandeja de Autorizaciones de Muse Glimmer 1.5 */}
          <div className="liquid-glass" style={{ padding: "1.15rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem", marginBottom: "0.75rem" }}>
              <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "var(--apple-text)" }}>
                🤖 Propuestas de Muse Glimmer 1.5 pendientes de autorización ({pendingProposals.length})
              </h3>
              <span style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)" }}>
                100 % local en Mini PC · Nada se ejecuta sin tu permiso
              </span>
            </div>

            {pendingProposals.length === 0 ? (
              <div style={{ fontSize: "0.82rem", color: "var(--apple-text-secondary)", padding: "0.4rem 0 0.7rem" }}>
                No hay acciones pendientes de aprobación ahora mismo.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginBottom: "0.85rem" }}>
                {pendingProposals.map((p) => {
                  const risk = RISK_STYLE[p.risk_level] ?? RISK_STYLE.medium;
                  return (
                    <div
                      key={p.id}
                      style={{
                        padding: "0.95rem",
                        borderRadius: "var(--radius-md)",
                        background: "var(--apple-surface-secondary)",
                        border: "1px solid rgba(245, 158, 11, 0.45)",
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.55rem",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.5rem", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: "0.95rem", color: "var(--apple-text)" }}>{p.title}</strong>
                        <span
                          style={{
                            fontSize: "0.7rem",
                            fontWeight: 700,
                            padding: "0.18rem 0.55rem",
                            borderRadius: "var(--radius-full)",
                            background: risk.bg,
                            color: risk.color,
                          }}
                        >
                          {risk.label}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--apple-text-secondary)" }}>{p.reason}</p>
                      <ul style={{ margin: "0.1rem 0", paddingLeft: "1.2rem", fontSize: "0.8rem", color: "var(--apple-text)" }}>
                        {p.actions.map((a, idx) => (
                          <li key={idx}>{describeDomoticAction(a)}</li>
                        ))}
                      </ul>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.2rem" }}>
                        <span style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>
                          Caduca: {formatTime(p.expires_at)} · Modelo: {p.model_name || "muse-glimmer-1.5"}
                        </span>
                        <div style={{ display: "flex", gap: "0.5rem" }}>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleProposalDecision(p.id, true)}
                            style={{
                              padding: "0.45rem 0.9rem",
                              borderRadius: "var(--radius-full)",
                              background: "#10b981",
                              color: "#fff",
                              border: "none",
                              fontWeight: 700,
                              fontSize: "0.8rem",
                              cursor: "pointer",
                            }}
                          >
                            ✅ Autorizar y ejecutar
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => handleProposalDecision(p.id, false)}
                            style={{
                              padding: "0.45rem 0.9rem",
                              borderRadius: "var(--radius-full)",
                              background: "rgba(239, 68, 68, 0.16)",
                              color: "#ef4444",
                              border: "1px solid rgba(239, 68, 68, 0.4)",
                              fontWeight: 600,
                              fontSize: "0.8rem",
                              cursor: "pointer",
                            }}
                          >
                            ❌ Rechazar
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Petición rápida a Muse Glimmer 1.5 */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!qwenPrompt.trim()) return;
                handleRunQwen(qwenPrompt);
              }}
              style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}
            >
              <input
                type="text"
                value={qwenPrompt}
                onChange={(e) => setQwenPrompt(e.target.value)}
                placeholder="Ej: Esta noche hace 0 °C en Salamanca, prepara propuesta de calefacción…"
                className="input-field"
                style={{ flex: 1, minWidth: "220px", fontSize: "0.82rem" }}
              />
              <button
                type="submit"
                disabled={isPending || !qwenPrompt.trim()}
                style={{
                  padding: "0.48rem 0.95rem",
                  borderRadius: "var(--radius-full)",
                  background: "var(--apple-blue)",
                  color: "#fff",
                  border: "none",
                  fontWeight: 600,
                  fontSize: "0.8rem",
                  cursor: isPending || !qwenPrompt.trim() ? "not-allowed" : "pointer",
                  opacity: isPending || !qwenPrompt.trim() ? 0.6 : 1,
                }}
              >
                Pedir propuesta
              </button>
            </form>
          </div>

          {/* Grid Principal: Ferroli Connect + Alarma Verisure */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1rem" }}>
            {/* 🔥 Caldera Ferroli Connect */}
            <div className="liquid-glass" style={{ padding: "1.2rem", display: "flex", flexDirection: "column", gap: "0.9rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "var(--apple-text)" }}>
                    🔥 Caldera Ferroli Connect
                  </h3>
                  <p style={{ margin: "0.15rem 0 0", fontSize: "0.75rem", color: "var(--apple-text-secondary)" }}>
                    Gas Naturgy RL.2 · 0,0899 €/kWh · Confort {localCfg.comfortTempC}° / Eco {localCfg.nightEcoTempC}°
                  </p>
                </div>
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    padding: "0.22rem 0.6rem",
                    borderRadius: "var(--radius-full)",
                    background: boiler?.burnerOn ? "rgba(249, 115, 22, 0.2)" : "rgba(100, 116, 139, 0.14)",
                    color: boiler?.burnerOn ? "#f97316" : "var(--apple-text-secondary)",
                  }}
                >
                  {boiler?.available ? (boiler.burnerOn ? "Quemador ON" : boiler.mode === "off" ? "Apagada" : "En espera") : "Sin enlace HA"}
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)" }}>Temperatura actual</div>
                  <div style={{ fontSize: "2.1rem", fontWeight: 800, color: "var(--apple-text)", lineHeight: 1.05 }}>
                    {boiler?.currentTempC != null ? `${boiler.currentTempC.toFixed(1)}°` : "—°"}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                  <button
                    type="button"
                    disabled={isPending || !boiler?.available}
                    onClick={() => handleBoilerTemp(draftBoilerTemp - 0.5)}
                    style={{
                      width: "40px",
                      height: "40px",
                      borderRadius: "50%",
                      border: "1px solid var(--apple-border-strong)",
                      background: "var(--apple-surface-secondary)",
                      color: "var(--apple-text)",
                      fontSize: "1.2rem",
                      fontWeight: 700,
                      cursor: boiler?.available ? "pointer" : "not-allowed",
                    }}
                    aria-label="Bajar consigna medio grado"
                  >
                    −
                  </button>
                  <div style={{ textAlign: "center", minWidth: "70px" }}>
                    <div style={{ fontSize: "0.68rem", color: "var(--apple-text-tertiary)" }}>Consigna</div>
                    <div style={{ fontSize: "1.45rem", fontWeight: 700, color: "#f97316" }}>
                      {draftBoilerTemp.toFixed(1)}°
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isPending || !boiler?.available}
                    onClick={() => handleBoilerTemp(draftBoilerTemp + 0.5)}
                    style={{
                      width: "40px",
                      height: "40px",
                      borderRadius: "50%",
                      border: "1px solid var(--apple-border-strong)",
                      background: "var(--apple-surface-secondary)",
                      color: "var(--apple-text)",
                      fontSize: "1.2rem",
                      fontWeight: 700,
                      cursor: boiler?.available ? "pointer" : "not-allowed",
                    }}
                    aria-label="Subir consigna medio grado"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Presets rápidos de caldera */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                <button
                  type="button"
                  disabled={isPending || !boiler?.available}
                  onClick={() => handleBoilerMode("off")}
                  className="btn-ghost"
                  style={{ fontSize: "0.78rem", border: "1px solid var(--apple-border)", borderRadius: "var(--radius-full)", padding: "0.38rem 0.75rem" }}
                >
                  ⏻ Apagar
                </button>
                <button
                  type="button"
                  disabled={isPending || !boiler?.available}
                  onClick={() => handleBoilerTemp(localCfg.nightEcoTempC)}
                  className="btn-ghost"
                  style={{ fontSize: "0.78rem", border: "1px solid var(--apple-border)", borderRadius: "var(--radius-full)", padding: "0.38rem 0.75rem" }}
                >
                  🌙 Eco {localCfg.nightEcoTempC.toFixed(1)}°
                </button>
                <button
                  type="button"
                  disabled={isPending || !boiler?.available}
                  onClick={() => handleBoilerTemp(localCfg.comfortTempC)}
                  className="btn-ghost"
                  style={{ fontSize: "0.78rem", border: "1px solid var(--apple-border)", borderRadius: "var(--radius-full)", padding: "0.38rem 0.75rem" }}
                >
                  ☀️ Confort {localCfg.comfortTempC.toFixed(1)}°
                </button>
                <button
                  type="button"
                  disabled={isPending || !boiler?.available}
                  onClick={() => handleBoilerMode("auto")}
                  className="btn-ghost"
                  style={{ fontSize: "0.78rem", border: "1px solid var(--apple-border)", borderRadius: "var(--radius-full)", padding: "0.38rem 0.75rem" }}
                >
                  🔄 Auto
                </button>
                <button
                  type="button"
                  disabled={isPending || !boiler?.available}
                  onClick={() => handleBoilerMode("heat")}
                  className="btn-ghost"
                  style={{ fontSize: "0.78rem", border: "1px solid var(--apple-border)", borderRadius: "var(--radius-full)", padding: "0.38rem 0.75rem" }}
                >
                  🔥 Calentar
                </button>
              </div>

              {/* Sensores técnicos Ferroli */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.5rem" }}>
                <div style={{ padding: "0.5rem", borderRadius: "var(--radius-sm)", background: "var(--apple-surface-secondary)", textAlign: "center" }}>
                  <div style={{ fontSize: "0.68rem", color: "var(--apple-text-tertiary)" }}>ACS</div>
                  <div style={{ fontSize: "0.9rem", fontWeight: 700 }}>{boiler?.dhwTempC != null ? `${boiler.dhwTempC}°C` : "—"}</div>
                </div>
                <div style={{ padding: "0.5rem", borderRadius: "var(--radius-sm)", background: "var(--apple-surface-secondary)", textAlign: "center" }}>
                  <div style={{ fontSize: "0.68rem", color: "var(--apple-text-tertiary)" }}>Impulsión</div>
                  <div style={{ fontSize: "0.9rem", fontWeight: 700 }}>{boiler?.flowTempC != null ? `${boiler.flowTempC}°C` : "—"}</div>
                </div>
                <div style={{ padding: "0.5rem", borderRadius: "var(--radius-sm)", background: "var(--apple-surface-secondary)", textAlign: "center" }}>
                  <div style={{ fontSize: "0.68rem", color: "var(--apple-text-tertiary)" }}>Presión</div>
                  <div style={{ fontSize: "0.9rem", fontWeight: 700 }}>{boiler?.pressureBar != null ? `${boiler.pressureBar} bar` : "—"}</div>
                </div>
              </div>

              {solarExportW > 1200 && (
                <div
                  style={{
                    fontSize: "0.76rem",
                    padding: "0.55rem 0.75rem",
                    borderRadius: "var(--radius-sm)",
                    background: "rgba(255, 159, 10, 0.14)",
                    color: "#f59e0b",
                    border: "1px solid rgba(255, 159, 10, 0.3)",
                  }}
                >
                  ☀️ Excedente solar actual de <strong>{solarExportW} W</strong> (0,07 €/kWh): conviene priorizar Cecotec / radiadores eléctricos frente a la caldera de gas.
                </div>
              )}
            </div>

            {/* 🛡️ Alarma Verisure (Securitas Direct España) */}
            <div className="liquid-glass" style={{ padding: "1.2rem", display: "flex", flexDirection: "column", gap: "0.9rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "var(--apple-text)" }}>
                    🛡️ Alarma Verisure
                  </h3>
                  <p style={{ margin: "0.15rem 0 0", fontSize: "0.75rem", color: "var(--apple-text-secondary)" }}>
                    Securitas Direct ES · Desarmado protegido con PIN
                  </p>
                </div>
                <a
                  href={localCfg.verisureAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: "0.74rem", fontWeight: 600, color: "var(--apple-blue)", textDecoration: "none" }}
                >
                  My Verisure ↗
                </a>
              </div>

              {/* Estado principal */}
              <div
                style={{
                  padding: "0.95rem 1rem",
                  borderRadius: "var(--radius-md)",
                  background: alarmUi.bg,
                  border: `1px solid ${alarmUi.color}55`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.75rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                  <span style={{ fontSize: "1.7rem" }}>{alarmUi.icon}</span>
                  <div>
                    <div style={{ fontSize: "1.1rem", fontWeight: 800, color: alarmUi.color }}>{alarmUi.label}</div>
                    <div style={{ fontSize: "0.72rem", color: "var(--apple-text-secondary)" }}>
                      Último cambio: {formatTime(alarm?.lastChanged ?? null)}
                      {alarm?.changedBy ? ` · ${alarm.changedBy}` : ""}
                    </div>
                  </div>
                </div>
              </div>

              {/* Controles de armado */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "0.45rem" }}>
                <button
                  type="button"
                  disabled={isPending || !alarm?.available}
                  onClick={() => handleAlarmAction("armed_away")}
                  className="touch-target"
                  style={{
                    padding: "0.55rem 0.7rem",
                    borderRadius: "var(--radius-md)",
                    background: "rgba(239, 68, 68, 0.14)",
                    border: "1px solid rgba(239, 68, 68, 0.35)",
                    color: "#ef4444",
                    fontWeight: 700,
                    fontSize: "0.8rem",
                    cursor: alarm?.available ? "pointer" : "not-allowed",
                  }}
                >
                  🛡️ Armar Total
                </button>
                <button
                  type="button"
                  disabled={isPending || !alarm?.available}
                  onClick={() => handleAlarmAction("armed_home")}
                  className="touch-target"
                  style={{
                    padding: "0.55rem 0.7rem",
                    borderRadius: "var(--radius-md)",
                    background: "rgba(245, 158, 11, 0.14)",
                    border: "1px solid rgba(245, 158, 11, 0.35)",
                    color: "#f59e0b",
                    fontWeight: 700,
                    fontSize: "0.8rem",
                    cursor: alarm?.available ? "pointer" : "not-allowed",
                  }}
                >
                  🏠 Parcial Día
                </button>
                <button
                  type="button"
                  disabled={isPending || !alarm?.available}
                  onClick={() => handleAlarmAction("armed_night")}
                  className="touch-target"
                  style={{
                    padding: "0.55rem 0.7rem",
                    borderRadius: "var(--radius-md)",
                    background: "rgba(99, 102, 241, 0.15)",
                    border: "1px solid rgba(99, 102, 241, 0.35)",
                    color: "#818cf8",
                    fontWeight: 700,
                    fontSize: "0.8rem",
                    cursor: alarm?.available ? "pointer" : "not-allowed",
                  }}
                >
                  🌙 Parcial Noche
                </button>
                <button
                  type="button"
                  disabled={isPending || !alarm?.available}
                  onClick={() => handleAlarmAction("armed_custom_bypass")}
                  className="touch-target"
                  style={{
                    padding: "0.55rem 0.7rem",
                    borderRadius: "var(--radius-md)",
                    background: "rgba(14, 165, 233, 0.14)",
                    border: "1px solid rgba(14, 165, 233, 0.35)",
                    color: "#0ea5e9",
                    fontWeight: 700,
                    fontSize: "0.8rem",
                    cursor: alarm?.available ? "pointer" : "not-allowed",
                  }}
                >
                  🧱 Perimetral
                </button>
              </div>

              {/* Botón de desconexión protegido con PIN */}
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setDisarmError(null);
                  setDisarmPin("");
                  setShowDisarmModal(true);
                }}
                className="touch-target"
                style={{
                  padding: "0.6rem 0.9rem",
                  borderRadius: "var(--radius-md)",
                  background: "rgba(16, 185, 129, 0.14)",
                  border: "1px solid rgba(16, 185, 129, 0.4)",
                  color: "#10b981",
                  fontWeight: 700,
                  fontSize: "0.84rem",
                  cursor: "pointer",
                }}
              >
                🔓 Desconectar Alarma (requiere PIN)
              </button>

              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: "var(--apple-text-secondary)" }}>
                <span>📡 {sensors.length} sensores detectados</span>
                <span style={{ color: alertSensors.length > 0 ? "#f59e0b" : "inherit", fontWeight: alertSensors.length > 0 ? 700 : 400 }}>
                  {alertSensors.length > 0 ? `⚠️ ${alertSensors.length} en alerta` : "✅ Todo cerrado"}
                </span>
                <span>📷 {cameras.length} cámaras</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── SUBPESTAÑA 2: CÁMARAS & SENSORES ── */}
      {subTab === "security" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div className="liquid-glass" style={{ padding: "1.2rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem", marginBottom: "0.85rem" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "var(--apple-text)" }}>
                  📷 Cámaras (Fotodetectores Verisure &amp; Arlo)
                </h3>
                <p style={{ margin: "0.15rem 0 0", fontSize: "0.75rem", color: "var(--apple-text-secondary)" }}>
                  Capturas bajo demanda vía proxy seguro (sin exponer credenciales de Home Assistant)
                </p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <a
                  href={localCfg.arloAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    fontSize: "0.76rem",
                    fontWeight: 600,
                    padding: "0.38rem 0.75rem",
                    borderRadius: "var(--radius-full)",
                    background: "rgba(16, 185, 129, 0.14)",
                    color: "#10b981",
                    border: "1px solid rgba(16, 185, 129, 0.35)",
                    textDecoration: "none",
                  }}
                >
                  🎥 Arlo Live ↗
                </a>
                <a
                  href={localCfg.verisureAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    fontSize: "0.76rem",
                    fontWeight: 600,
                    padding: "0.38rem 0.75rem",
                    borderRadius: "var(--radius-full)",
                    background: "rgba(239, 68, 68, 0.14)",
                    color: "#ef4444",
                    border: "1px solid rgba(239, 68, 68, 0.35)",
                    textDecoration: "none",
                  }}
                >
                  🛡️ My Verisure ↗
                </a>
              </div>
            </div>

            {cameras.length === 0 ? (
              <div
                style={{
                  padding: "1.2rem",
                  borderRadius: "var(--radius-md)",
                  background: "var(--apple-surface-secondary)",
                  border: "1px dashed var(--apple-border-strong)",
                  fontSize: "0.84rem",
                  color: "var(--apple-text-secondary)",
                }}
              >
                No hay entidades <code>camera.*</code> conectadas todavía en Home Assistant. Configura{" "}
                <strong>securitas-direct-new-api</strong> y la integración <strong>Arlo</strong> siguiendo{" "}
                <code>docs/domotics-ferroli-verisure-qwen4-setup.md</code> para verlas aquí automáticamente.
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "0.85rem" }}>
                {cameras.map((cam) => (
                  <div
                    key={cam.entityId}
                    style={{
                      borderRadius: "var(--radius-md)",
                      background: "var(--apple-surface-secondary)",
                      border: "1px solid var(--apple-border)",
                      overflow: "hidden",
                      display: "flex",
                      flexDirection: "column",
                    }}
                  >
                    <div
                      onClick={() => setExpandedCamera(cam)}
                      style={{
                        aspectRatio: "16 / 9",
                        background: "#0f172a",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        position: "relative",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={cameraSrc(cam)}
                        alt={cam.name}
                        style={{ width: "100%", height: "100%", objectFit: "cover" }}
                      />
                      <span
                        style={{
                          position: "absolute",
                          top: "8px",
                          left: "8px",
                          fontSize: "0.66rem",
                          fontWeight: 700,
                          textTransform: "uppercase",
                          padding: "0.18rem 0.5rem",
                          borderRadius: "var(--radius-full)",
                          background: cam.provider === "arlo" ? "rgba(16, 185, 129, 0.85)" : "rgba(239, 68, 68, 0.85)",
                          color: "#fff",
                        }}
                      >
                        {cam.provider === "arlo" ? "Arlo" : cam.provider === "verisure" ? "Verisure" : "Cámara"}
                      </span>
                    </div>
                    <div style={{ padding: "0.7rem 0.85rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--apple-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {cam.name}
                        </div>
                        <div style={{ fontSize: "0.7rem", color: "var(--apple-text-tertiary)" }}>
                          {cam.lastUpdated ? formatTime(cam.lastUpdated) : cam.state}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => refreshCamera(cam.entityId)}
                        style={{
                          padding: "0.35rem 0.65rem",
                          borderRadius: "var(--radius-full)",
                          background: "var(--apple-blue-subtle)",
                          color: "var(--apple-blue)",
                          border: "1px solid rgba(59, 130, 246, 0.35)",
                          fontSize: "0.74rem",
                          fontWeight: 600,
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      >
                        📸 Actualizar foto
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sensores Verisure */}
          <div className="liquid-glass" style={{ padding: "1.2rem" }}>
            <h3 style={{ margin: "0 0 0.75rem", fontSize: "1.05rem", fontWeight: 700, color: "var(--apple-text)" }}>
              📡 Sensores Verisure ({sensors.length})
            </h3>
            {sensors.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--apple-text-secondary)" }}>
                Sin sensores detectados todavía. Cuando conectes Verisure en Home Assistant aparecerán aquí puertas, ventanas, movimiento, Sentinel y baterías.
              </p>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.6rem" }}>
                {sensors.map((s) => (
                  <div
                    key={s.entityId}
                    style={{
                      padding: "0.65rem 0.85rem",
                      borderRadius: "var(--radius-md)",
                      background: s.isAlert ? "rgba(245, 158, 11, 0.14)" : "var(--apple-surface-secondary)",
                      border: `1px solid ${s.isAlert ? "rgba(245, 158, 11, 0.45)" : "var(--apple-border)"}`,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.5rem",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
                      <span>{SENSOR_ICON[s.kind]}</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--apple-text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {s.name}
                        </div>
                        <div style={{ fontSize: "0.68rem", color: "var(--apple-text-tertiary)" }}>{formatTime(s.lastChanged)}</div>
                      </div>
                    </div>
                    <span style={{ fontSize: "0.78rem", fontWeight: 700, color: s.isAlert ? "#f59e0b" : "var(--apple-text)" }}>
                      {s.state}
                      {s.unit ? ` ${s.unit}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── SUBPESTAÑA 3: CLIMA ELÉCTRICO & ENCHUFES ── */}
      {subTab === "devices" && (
        <div className="liquid-glass" style={{ padding: "1.2rem" }}>
          <h3 style={{ margin: "0 0 0.85rem", fontSize: "1.05rem", fontWeight: 700, color: "var(--apple-text)" }}>
            🔌 Clima Eléctrico &amp; Enchufes Inteligentes
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0.8rem" }}>
            {devices.map((dev) => (
              <div
                key={dev.id}
                style={{
                  padding: "0.95rem",
                  borderRadius: "var(--radius-md)",
                  background: "var(--apple-surface-secondary)",
                  border: `1px solid ${dev.isOn ? "rgba(16, 185, 129, 0.45)" : "var(--apple-border)"}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.55rem",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <span style={{ fontSize: "1.25rem" }}>{dev.icon}</span>
                    <div>
                      <div style={{ fontSize: "0.88rem", fontWeight: 700, color: "var(--apple-text)" }}>{dev.name}</div>
                      <div style={{ fontSize: "0.7rem", color: "var(--apple-text-tertiary)" }}>{dev.subtitle}</div>
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.2rem" }}>
                  <div style={{ fontSize: "0.78rem", color: "var(--apple-text-secondary)" }}>
                    {dev.available
                      ? dev.powerW != null
                        ? `⚡ ${dev.powerW} W`
                        : dev.temperatureC != null
                          ? `🌡️ ${dev.temperatureC}°C`
                          : dev.isOn
                            ? "Encendido"
                            : "Apagado"
                      : "Sin enlace HA"}
                  </div>
                  <button
                    type="button"
                    disabled={isPending || !dev.available}
                    onClick={() => handleDeviceToggle(dev.id, !dev.isOn)}
                    style={{
                      padding: "0.38rem 0.85rem",
                      borderRadius: "var(--radius-full)",
                      border: "none",
                      background: dev.isOn ? "#10b981" : "var(--apple-surface)",
                      color: dev.isOn ? "#fff" : "var(--apple-text)",
                      fontWeight: 700,
                      fontSize: "0.78rem",
                      cursor: dev.available ? "pointer" : "not-allowed",
                    }}
                  >
                    {dev.isOn ? "ON" : "OFF"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── SUBPESTAÑA 4: AGENTE MUSE GLIMMER 1.5 & HISTORIAL ── */}
      {subTab === "agent" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div className="liquid-glass" style={{ padding: "1.2rem", display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.6rem" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "var(--apple-text)" }}>
                  🤖 Agente Local Muse Glimmer 1.5 (Mini PC)
                </h3>
                <p style={{ margin: "0.15rem 0 0", fontSize: "0.76rem", color: "var(--apple-text-secondary)" }}>
                  Endpoint: <code>{qwenStatus?.baseUrl || "No configurado"}</code> · Modelo:{" "}
                  <code>{qwenStatus?.model || "muse-glimmer-1.5"}</code>
                </p>
              </div>
              <span style={badgeStyle(Boolean(qwenStatus?.online))}>
                {qwenStatus?.online ? "🟢 Servidor local online" : `⚪ Offline (${qwenStatus?.error || "sin respuesta"})`}
              </span>
            </div>

            {/* Candado de seguridad fijo */}
            <div
              style={{
                padding: "0.65rem 0.85rem",
                borderRadius: "var(--radius-md)",
                background: "rgba(239, 68, 68, 0.12)",
                border: "1px solid rgba(239, 68, 68, 0.35)",
                fontSize: "0.78rem",
                color: "#ef4444",
                fontWeight: 600,
              }}
            >
              🔒 Seguridad fija: el desarmado autónomo de la alarma Verisure está permanentemente bloqueado. Muse Glimmer 1.5 nunca envía datos de alarma, cámaras ni presencia a la nube.
            </div>

            {/* Ajustes del agente */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.75rem" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.82rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={localCfg.agentEnabled}
                  onChange={(e) => saveCfgPatch({ agentEnabled: e.target.checked })}
                />
                Evaluación autónoma periódica activa
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.82rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={localCfg.coordinateGasWithSolar}
                  onChange={(e) => saveCfgPatch({ coordinateGasWithSolar: e.target.checked })}
                />
                Coordinar caldera gas con excedente solar
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.82rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={localCfg.requireApprovalForHeating}
                  onChange={(e) => saveCfgPatch({ requireApprovalForHeating: e.target.checked })}
                />
                Pedir autorización para cambios de caldera
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.82rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={localCfg.requireApprovalForAlarmArm}
                  onChange={(e) => saveCfgPatch({ requireApprovalForAlarmArm: e.target.checked })}
                />
                Pedir autorización para armar alarma
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.65rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.72rem", color: "var(--apple-text-secondary)", marginBottom: "0.2rem" }}>
                  Temp. Confort (°C)
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={16}
                  max={22.5}
                  value={localCfg.comfortTempC}
                  onChange={(e) => setCfgOverrides((c) => ({ ...c, comfortTempC: Number(e.target.value) }))}
                  className="input-field"
                  style={{ width: "100%", fontSize: "0.84rem" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.72rem", color: "var(--apple-text-secondary)", marginBottom: "0.2rem" }}>
                  Eco Noche (°C)
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={15}
                  max={20}
                  value={localCfg.nightEcoTempC}
                  onChange={(e) => setCfgOverrides((c) => ({ ...c, nightEcoTempC: Number(e.target.value) }))}
                  className="input-field"
                  style={{ width: "100%", fontSize: "0.84rem" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.72rem", color: "var(--apple-text-secondary)", marginBottom: "0.2rem" }}>
                  Eco Ausente (°C)
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={15}
                  max={19}
                  value={localCfg.awayEcoTempC}
                  onChange={(e) => setCfgOverrides((c) => ({ ...c, awayEcoTempC: Number(e.target.value) }))}
                  className="input-field"
                  style={{ width: "100%", fontSize: "0.84rem" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.72rem", color: "var(--apple-text-secondary)", marginBottom: "0.2rem" }}>
                  Caducidad propuesta (min)
                </label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={localCfg.proposalTtlMinutes}
                  onChange={(e) => setCfgOverrides((c) => ({ ...c, proposalTtlMinutes: Number(e.target.value) }))}
                  className="input-field"
                  style={{ width: "100%", fontSize: "0.84rem" }}
                />
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.65rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.72rem", color: "var(--apple-text-secondary)", marginBottom: "0.2rem" }}>
                  URL Acceso Directo Arlo
                </label>
                <input
                  type="url"
                  value={localCfg.arloAppUrl}
                  onChange={(e) => setCfgOverrides((c) => ({ ...c, arloAppUrl: e.target.value }))}
                  className="input-field"
                  style={{ width: "100%", fontSize: "0.82rem" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.72rem", color: "var(--apple-text-secondary)", marginBottom: "0.2rem" }}>
                  URL Acceso Directo Verisure
                </label>
                <input
                  type="url"
                  value={localCfg.verisureAppUrl}
                  onChange={(e) => setCfgOverrides((c) => ({ ...c, verisureAppUrl: e.target.value }))}
                  className="input-field"
                  style={{ width: "100%", fontSize: "0.82rem" }}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                disabled={isPending}
                onClick={() =>
                  saveCfgPatch({
                    comfortTempC: localCfg.comfortTempC,
                    nightEcoTempC: localCfg.nightEcoTempC,
                    awayEcoTempC: localCfg.awayEcoTempC,
                    proposalTtlMinutes: localCfg.proposalTtlMinutes,
                    arloAppUrl: localCfg.arloAppUrl,
                    verisureAppUrl: localCfg.verisureAppUrl,
                  })
                }
                style={{
                  padding: "0.5rem 1.05rem",
                  borderRadius: "var(--radius-full)",
                  background: "var(--apple-blue)",
                  color: "#fff",
                  border: "none",
                  fontWeight: 600,
                  fontSize: "0.82rem",
                  cursor: "pointer",
                }}
              >
                Guardar ajustes
              </button>
            </div>
          </div>

          {/* Historial auditado */}
          <div className="liquid-glass" style={{ padding: "1.2rem" }}>
            <h3 style={{ margin: "0 0 0.75rem", fontSize: "1rem", fontWeight: 700, color: "var(--apple-text)" }}>
              🧾 Historial auditado de decisiones ({historyProposals.length})
            </h3>
            {historyProposals.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--apple-text-secondary)" }}>
                Aún no hay propuestas ejecutadas, rechazadas o caducadas.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                {historyProposals.map((p) => {
                  const st = STATUS_LABEL[p.status] ?? { label: p.status, color: "#64748b" };
                  return (
                    <div
                      key={p.id}
                      style={{
                        padding: "0.7rem 0.85rem",
                        borderRadius: "var(--radius-md)",
                        background: "var(--apple-surface-secondary)",
                        border: "1px solid var(--apple-border)",
                        fontSize: "0.8rem",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                        <strong>#{p.id} · {p.title}</strong>
                        <span style={{ fontWeight: 700, color: st.color }}>{st.label}</span>
                      </div>
                      <div style={{ fontSize: "0.72rem", color: "var(--apple-text-tertiary)", marginTop: "0.15rem" }}>
                        {formatTime(p.created_at)}
                        {p.decided_by ? ` · Decidido por ${p.decided_by}` : ""}
                      </div>
                      {p.execution_result && (
                        <div style={{ fontSize: "0.74rem", color: "var(--apple-text-secondary)", marginTop: "0.25rem", whiteSpace: "pre-line" }}>
                          {p.execution_result}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Modal PIN para Desarmar Alarma Verisure ── */}
      {showDisarmModal && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.55)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 200,
            padding: "1rem",
          }}
          onClick={() => setShowDisarmModal(false)}
        >
          <div
            className="liquid-glass"
            style={{ width: "100%", maxWidth: "360px", padding: "1.35rem", borderRadius: "var(--radius-xl)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: "0 0 0.35rem", fontSize: "1.05rem", fontWeight: 700 }}>
              🔓 Desconectar Alarma Verisure
            </h3>
            <p style={{ margin: "0 0 0.9rem", fontSize: "0.8rem", color: "var(--apple-text-secondary)" }}>
              Introduce tu código PIN de seguridad para autorizar el desarmado.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAlarmAction("disarmed", disarmPin);
              }}
              style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
            >
              <input
                type="password"
                inputMode="numeric"
                autoFocus
                maxLength={8}
                value={disarmPin}
                onChange={(e) => setDisarmPin(e.target.value.replace(/\D/g, ""))}
                placeholder="PIN (4–8 dígitos)"
                className="input-field"
                style={{ fontSize: "1.1rem", textAlign: "center", letterSpacing: "0.25em" }}
              />
              {disarmError && (
                <div style={{ fontSize: "0.78rem", color: "#ef4444" }}>{disarmError}</div>
              )}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
                <button
                  type="button"
                  onClick={() => setShowDisarmModal(false)}
                  className="btn-ghost"
                  style={{ fontSize: "0.82rem", padding: "0.45rem 0.85rem" }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isPending || disarmPin.length < 4}
                  style={{
                    padding: "0.48rem 1rem",
                    borderRadius: "var(--radius-full)",
                    background: "#10b981",
                    color: "#fff",
                    border: "none",
                    fontWeight: 700,
                    fontSize: "0.82rem",
                    cursor: isPending || disarmPin.length < 4 ? "not-allowed" : "pointer",
                  }}
                >
                  {isPending ? "Verificando…" : "Desconectar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Modal Ampliado de Cámara ── */}
      {expandedCamera && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.78)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 210,
            padding: "1rem",
          }}
          onClick={() => setExpandedCamera(null)}
        >
          <div
            className="liquid-glass"
            style={{ width: "100%", maxWidth: "820px", padding: "1rem", borderRadius: "var(--radius-xl)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.65rem" }}>
              <strong>{expandedCamera.name}</strong>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <button
                  type="button"
                  onClick={() => refreshCamera(expandedCamera.entityId)}
                  className="btn-ghost"
                  style={{ fontSize: "0.8rem" }}
                >
                  📸 Actualizar
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedCamera(null)}
                  className="btn-ghost"
                  style={{ fontSize: "0.8rem" }}
                >
                  ✕ Cerrar
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={cameraSrc(expandedCamera)}
              alt={expandedCamera.name}
              style={{ width: "100%", maxHeight: "70vh", objectFit: "contain", borderRadius: "var(--radius-md)", background: "#000" }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
