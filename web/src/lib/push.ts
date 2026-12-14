import "server-only";
import * as webpush from "web-push";
import { q } from "./db";
import { getSetting, setSetting } from "./repo";

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
};

export type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

let tableReady: Promise<void> | null = null;

function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = q(
      `create table if not exists push_subscriptions (
         endpoint text primary key,
         p256dh text not null,
         auth text not null,
         user_agent text,
         created_at timestamptz not null default now()
       )`,
    )
      .then(() => undefined)
      .catch((e) => {
        tableReady = null;
        throw e;
      });
  }
  return tableReady;
}

export function isPushConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function configureVapid(): boolean {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@homedashboard.local", pub, priv);
  return true;
}

export function isValidSubscription(s: unknown): s is PushSubscriptionInput {
  const o = s as PushSubscriptionInput | null;
  return Boolean(
    o &&
      typeof o.endpoint === "string" &&
      o.endpoint.startsWith("https://") &&
      typeof o.keys?.p256dh === "string" &&
      typeof o.keys?.auth === "string",
  );
}

export async function savePushSubscription(sub: PushSubscriptionInput, userAgent?: string | null): Promise<void> {
  await ensureTable();
  await q(
    `insert into push_subscriptions (endpoint, p256dh, auth, user_agent)
     values ($1, $2, $3, $4)
     on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
    [sub.endpoint, sub.keys.p256dh, sub.keys.auth, userAgent ?? null],
  );
}

export async function removePushSubscription(endpoint: string): Promise<void> {
  await ensureTable();
  await q("delete from push_subscriptions where endpoint = $1", [endpoint]);
}

export async function countPushSubscriptions(): Promise<number> {
  await ensureTable();
  const [row] = await q<{ n: number }>("select count(*)::int as n from push_subscriptions");
  return row?.n ?? 0;
}

/** Envía una notificación a todos los dispositivos suscritos y limpia las suscripciones caducadas. */
export async function sendPushToAll(payload: PushPayload): Promise<{ sent: number; removed: number; error?: string }> {
  if (!configureVapid()) {
    return { sent: 0, removed: 0, error: "VAPID no configurado (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY)" };
  }
  await ensureTable();
  const subs = await q<{ endpoint: string; p256dh: string; auth: string }>(
    "select endpoint, p256dh, auth from push_subscriptions",
  );
  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? "/",
    tag: payload.tag,
  });

  let sent = 0;
  let removed = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
          TTL: 60 * 60,
          urgency: "normal",
        });
        sent++;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await q("delete from push_subscriptions where endpoint = $1", [s.endpoint]).catch(() => {});
          removed++;
        } else {
          console.warn("[push] Error enviando notificación:", status ?? (err as Error).message);
        }
      }
    }),
  );
  return { sent, removed };
}

/** Evita repetir el mismo aviso: devuelve true (y registra la hora) solo si ha pasado el tiempo de enfriamiento. */
export async function claimAlertCooldown(kind: string, cooldownMs: number, now = Date.now()): Promise<boolean> {
  const key = `push_cooldown_${kind}`;
  const last = Number((await getSetting(key).catch(() => null)) ?? 0);
  if (Number.isFinite(last) && now - last < cooldownMs) return false;
  await setSetting(key, String(now)).catch(() => {});
  return true;
}
