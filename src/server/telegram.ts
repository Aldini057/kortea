import type { Env } from './db.js';
import { formatTime12h } from './slots.js';

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function callTelegramApi(
  env: Env,
  method: string,
  payload: Record<string, unknown>
): Promise<boolean> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return false;

  const apiBase = (env.TELEGRAM_API_BASE?.trim() || 'https://api.telegram.org').replace(/\/+$/, '');
  try {
    const res = await fetch(`${apiBase}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error(`Telegram ${method} HTTP ${res.status}: ${errBody}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`Telegram ${method} network error:`, err);
    return false;
  }
}

export async function sendTelegramMessage(
  env: Env,
  chatId: string,
  text: string,
  replyMarkup?: Record<string, unknown>
): Promise<boolean> {
  return callTelegramApi(env, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {})
  });
}

export async function editTelegramMessage(
  env: Env,
  chatId: string,
  messageId: number,
  text: string
): Promise<boolean> {
  return callTelegramApi(env, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true
  });
}

export async function answerTelegramCallback(
  env: Env,
  callbackQueryId: string,
  text: string
): Promise<boolean> {
  return callTelegramApi(env, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    text
  });
}

export async function notifyShopNewAppointmentTelegram(
  env: Env,
  params: {
    chatId: string;
    shopName: string;
    appointmentId: string;
    clientName: string;
    clientPhone: string;
    clientNotes: string | null;
    serviceName: string;
    quotedTotalMxn: number;
    date: string;
    startTime: string;
    endTime: string;
    extrasText?: string | null;
  }
): Promise<boolean> {
  const lines = [
    `💈 <b>Nueva solicitud de cita</b>`,
    `🏪 ${escapeHtml(params.shopName)}`,
    ``,
    `👤 <b>Cliente:</b> ${escapeHtml(params.clientName)} (${escapeHtml(params.clientPhone)})`,
    `✂️ <b>Servicio:</b> ${escapeHtml(params.serviceName)} — <b>$${params.quotedTotalMxn} MXN</b>`,
    `📅 <b>Fecha:</b> ${escapeHtml(params.date)}`,
    `🕒 <b>Horario:</b> ${formatTime12h(params.startTime)} – ${formatTime12h(params.endTime)}`
  ];

  if (params.extrasText?.trim()) {
    lines.push(`🛍️ <b>Apartado/Promo:</b> ${escapeHtml(params.extrasText.trim())}`);
  }
  if (params.clientNotes?.trim()) {
    lines.push(`📝 <b>Nota:</b> ${escapeHtml(params.clientNotes.trim())}`);
  }

  return sendTelegramMessage(env, params.chatId, lines.join('\n'), {
    inline_keyboard: [
      [
        { text: '✅ Aceptar', callback_data: `a:${params.appointmentId}` },
        { text: '🕒 Mover +30 min', callback_data: `m:${params.appointmentId}` }
      ],
      [{ text: '❌ Rechazar', callback_data: `r:${params.appointmentId}` }]
    ]
  });
}
