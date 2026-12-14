"use client";

import { useEffect, useState, useTransition } from "react";
import { sendTestPushAction } from "@/app/actions";

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type State = "unsupported" | "default" | "denied" | "subscribed" | "unsubscribed";

export function PushNotificationsCard() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
  const [state, setState] = useState<State>("default");
  const [msg, setMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (!cancelled) setState("unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        if (!cancelled) setState("denied");
        return;
      }
      const reg = await navigator.serviceWorker.getRegistration("/sw.js").catch(() => undefined);
      const sub = await reg?.pushManager.getSubscription().catch(() => null);
      if (!cancelled) setState(sub ? "subscribed" : "unsubscribed");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const enable = () => {
    setMsg(null);
    startTransition(async () => {
      try {
        if (!publicKey) throw new Error("Falta NEXT_PUBLIC_VAPID_PUBLIC_KEY en este despliegue.");
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "unsubscribed");
          throw new Error("Permiso de notificaciones no concedido.");
        }
        const reg = (await navigator.serviceWorker.getRegistration("/sw.js")) ?? (await navigator.serviceWorker.register("/sw.js"));
        await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey),
          }));
        const res = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ subscription: sub.toJSON() }),
        });
        if (!res.ok) throw new Error("No se pudo guardar la suscripción.");
        setState("subscribed");
        setMsg("✅ Notificaciones activadas en este dispositivo.");
      } catch (err) {
        setMsg(`⚠️ ${err instanceof Error ? err.message : "No se pudo activar"}`);
      }
    });
  };

  const disable = () => {
    setMsg(null);
    startTransition(async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js");
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          await fetch("/api/push/subscribe", {
            method: "DELETE",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
          await sub.unsubscribe();
        }
        setState("unsubscribed");
        setMsg("Notificaciones desactivadas en este dispositivo.");
      } catch (err) {
        setMsg(`⚠️ ${err instanceof Error ? err.message : "Error"}`);
      }
    });
  };

  const test = () => {
    setMsg(null);
    startTransition(async () => {
      try {
        const res = await sendTestPushAction();
        setMsg(res.ok ? `✅ Enviada a ${res.sent} dispositivo(s).` : `⚠️ ${res.error}`);
      } catch (err) {
        setMsg(`⚠️ ${err instanceof Error ? err.message : "Error"}`);
      }
    });
  };

  const btn = {
    padding: "0.35rem 0.8rem",
    borderRadius: "var(--radius-full)",
    fontSize: "0.75rem",
    fontWeight: 700,
    border: "1px solid var(--apple-border)",
    cursor: isPending ? "wait" : "pointer",
  } as const;

  return (
    <div className="liquid-glass liquid-specular" style={{ padding: "1.35rem" }}>
      <h3 style={{ fontSize: "0.95rem", fontWeight: 700, margin: 0 }}>🔔 Notificaciones Push</h3>
      <p style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)", margin: "0.25rem 0 0.75rem" }}>
        Recibe avisos en este dispositivo cuando sobre sol (lavadora, coche eléctrico) y cada vez que el piloto automático cambie el modo del inversor.
      </p>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
        {state === "unsupported" && (
          <span style={{ fontSize: "0.75rem", color: "var(--apple-text-secondary)" }}>
            Este navegador no admite notificaciones push (en iPhone instala la app en la pantalla de inicio).
          </span>
        )}
        {state === "denied" && (
          <span style={{ fontSize: "0.75rem", color: "var(--apple-red)" }}>
            Notificaciones bloqueadas: habilítalas en los permisos del sitio del navegador.
          </span>
        )}
        {(state === "default" || state === "unsubscribed") && (
          <button type="button" disabled={isPending} onClick={enable} className="btn-primary" style={btn}>
            Activar en este dispositivo
          </button>
        )}
        {state === "subscribed" && (
          <>
            <span style={{ fontSize: "0.75rem", color: "#30d158", fontWeight: 700 }}>🟢 Activas en este dispositivo</span>
            <button type="button" disabled={isPending} onClick={test} style={{ ...btn, background: "rgba(10,132,255,0.15)", color: "var(--apple-blue)" }}>
              Enviar prueba
            </button>
            <button type="button" disabled={isPending} onClick={disable} style={{ ...btn, background: "rgba(255,255,255,0.06)", color: "var(--apple-text-secondary)" }}>
              Desactivar
            </button>
          </>
        )}
      </div>
      {msg && <div style={{ marginTop: "0.6rem", fontSize: "0.76rem" }}>{msg}</div>}
    </div>
  );
}
