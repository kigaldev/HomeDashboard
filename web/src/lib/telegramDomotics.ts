import "server-only";
import { describeDomoticAction } from "./domoticsGuardrails";
import { executeApprovedProposal, rejectDomoticProposal } from "./domoticsAgent";
import { updateDomoticProposal, type DomoticProposal } from "./repo";
import { isPushConfigured, sendPushToAll } from "./push";
import { escapeHtml } from "./briefing";
import { getEffectiveConnectionsConfig } from "./connectionsConfig";

async function getTelegramCredentials(): Promise<{ token: string; chatId: string }> {
  const effective = await getEffectiveConnectionsConfig();
  const token = effective.secrets.telegramBotToken
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^bot/i, "")
    .trim();
  const chatId = effective.values.telegramChatId.trim();
  return { token, chatId };
}

const DOMAIN_ICONS: Record<DomoticProposal["domain"], string> = {
  heating: "🔥",
  alarm: "🛡️",
  solar: "☀️",
  security: "📷",
  energy: "⚡",
};

const RISK_LABELS: Record<DomoticProposal["risk_level"], string> = {
  low: "Bajo",
  medium: "Medio",
  high: "Alto",
  critical: "Crítico",
};

export function formatProposalTelegramHtml(proposal: DomoticProposal): string {
  const icon = DOMAIN_ICONS[proposal.domain] ?? "🤖";
  const actionsList = proposal.actions
    .map((a) => `• ${escapeHtml(describeDomoticAction(a))}`)
    .join("\n");
  const expiresTime = new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(proposal.expires_at));

  return [
    `${icon} <b>Propuesta Domótica · Muse Glimmer 1.5 Local</b>`,
    `<b>${escapeHtml(proposal.title)}</b>`,
    ``,
    `<i>${escapeHtml(proposal.reason)}</i>`,
    ``,
    `<b>Acciones propuestas:</b>`,
    actionsList,
    ``,
    `⚠️ Riesgo: <b>${RISK_LABELS[proposal.risk_level] ?? proposal.risk_level}</b> · Caduca: <b>${expiresTime}</b>`,
    `¿Autorizas ejecutar estos cambios en Home Assistant?`,
  ].join("\n");
}

export function buildProposalInlineKeyboard(proposalId: number) {
  return {
    inline_keyboard: [
      [
        { text: "✅ Autorizar y ejecutar", callback_data: `dom_approve:${proposalId}` },
        { text: "❌ Rechazar", callback_data: `dom_reject:${proposalId}` },
      ],
    ],
  };
}

export async function notifyNewDomoticProposal(
  proposal: DomoticProposal,
): Promise<{ telegramSent: boolean; pushSent: boolean }> {
  const { token, chatId } = await getTelegramCredentials();
  let telegramSent = false;
  let pushSent = false;

  if (token && chatId) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: formatProposalTelegramHtml(proposal),
          parse_mode: "HTML",
          reply_markup: buildProposalInlineKeyboard(proposal.id),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const json = (await res.json()) as { result?: { message_id?: number } };
        telegramSent = true;
        if (json.result?.message_id) {
          await updateDomoticProposal(proposal.id, {
            telegramMessageId: String(json.result.message_id),
          }).catch(() => {});
        }
      }
    } catch (err) {
      console.error("[telegramDomotics] Error enviando propuesta a Telegram:", err);
    }
  }

  if (isPushConfigured()) {
    const actionsPreview = proposal.actions.map(describeDomoticAction).join(" · ");
    const pushRes = await sendPushToAll({
      title: `🤖 Muse Glimmer 1.5: ${proposal.title}`,
      body: `${actionsPreview} — Pulsa para autorizar o rechazar.`,
      tag: `dom-proposal-${proposal.id}`,
      url: "/?tab=domotica",
    }).catch(() => ({ sent: 0, removed: 0 }));
    pushSent = pushRes.sent > 0;
  }

  return { telegramSent, pushSent };
}

export type TelegramCallbackQuery = {
  id: string;
  data?: string;
  from?: { id?: number | string; first_name?: string };
  message?: {
    message_id?: number;
    chat?: { id?: number | string };
    text?: string;
  };
};

async function answerCallback(token: string, callbackQueryId: string, text: string) {
  if (!token) return;
  await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      text: text.slice(0, 190),
      show_alert: false,
    }),
  }).catch(() => {});
}

async function editCallbackMessage(
  token: string,
  chatId: string | number,
  messageId: number,
  htmlText: string,
) {
  if (!token) return;
  await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      message_id: messageId,
      text: htmlText,
      parse_mode: "HTML",
    }),
  }).catch(() => {});
}

export async function handleTelegramCallbackQuery(
  callbackQuery: TelegramCallbackQuery,
  allowedUsers: string[] = [],
): Promise<{ handled: boolean; ok: boolean; statusText: string }> {
  const { token } = await getTelegramCredentials();
  const data = callbackQuery.data || "";
  const match = data.match(/^(dom_approve|dom_reject):(\d+)$/);
  if (!match) {
    return { handled: false, ok: false, statusText: "Callback no domótico." };
  }

  const fromId = String(callbackQuery.from?.id ?? "");
  if (allowedUsers.length > 0 && !allowedUsers.includes(fromId)) {
    const denied = "⛔ Usuario no autorizado para aprobar acciones domóticas.";
    await answerCallback(token, callbackQuery.id, denied);
    return { handled: true, ok: false, statusText: denied };
  }

  const action = match[1];
  const proposalId = Number(match[2]);
  const decidedBy = `Telegram:${callbackQuery.from?.first_name || fromId || "usuario"}`;

  const result =
    action === "dom_approve"
      ? await executeApprovedProposal(proposalId, decidedBy)
      : await rejectDomoticProposal(proposalId, decidedBy);

  const badge =
    action === "dom_approve"
      ? result.ok
        ? "✅ AUTORIZADO Y EJECUTADO"
        : "⚠️ ERROR AL EJECUTAR"
      : "❌ RECHAZADO";

  await answerCallback(token, callbackQuery.id, `${badge}: ${result.message.replace(/\n/g, " ")}`);

  const chatId = callbackQuery.message?.chat?.id;
  const messageId = callbackQuery.message?.message_id;
  if (chatId !== undefined && messageId !== undefined) {
    const header = result.proposal
      ? formatProposalTelegramHtml(result.proposal).split("\n¿Autorizas")[0]
      : `<b>Propuesta #${proposalId}</b>`;
    const editedHtml = [
      header,
      ``,
      `<b>${badge}</b> por <i>${escapeHtml(decidedBy)}</i>`,
      `<code>${escapeHtml(result.message)}</code>`,
    ].join("\n");
    await editCallbackMessage(token, chatId, messageId, editedHtml);
  }

  return { handled: true, ok: result.ok, statusText: result.message };
}
