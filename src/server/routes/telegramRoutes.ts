import type { Hono } from 'hono';
import { batch, query, type Env } from '../db.js';
import { formatTime12h } from '../slots.js';
import {
  applyAppointmentDecisionOp,
  getTodayAgendaOp,
  getTodayCashSummaryOp,
  HttpError,
  recordExpenseOp,
  recordWalkInOp,
  setShopClosedTodayOp
} from '../services/shopOps.js';
import {
  answerTelegramCallback,
  editTelegramMessage,
  escapeHtml,
  sendTelegramMessage
} from '../telegram.js';
import { notifyClientAppointmentDecisionPush } from '../webpush.js';

interface TelegramUpdate {
  message?: {
    message_id?: number;
    text?: string;
    chat?: { id: number | string };
  };
  callback_query?: {
    id: string;
    data?: string;
    from?: { id: number | string };
    message?: {
      message_id?: number;
      chat?: { id: number | string };
    };
  };
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

const COMMAND_HELP_HTML = [
  `<b>Comandos rápidos de Kortea:</b>`,
  `• /hoy — Agenda y citas de hoy`,
  `• /caja — Resumen de caja del día`,
  `• /venta 150 Corte — Registrar venta sin cita`,
  `• /gasto 80 Navajas — Registrar salida/gasto`,
  `• /cerrar — Cerrar resto de hoy (emergencia)`,
  `• /abrir — Reabrir citas para hoy`
].join('\n');

function statusLabel(status: string): string {
  switch (status) {
    case 'CONFIRMED':
      return '✅';
    case 'PENDING':
      return '⏳';
    case 'COUNTER_PROPOSED':
      return '🕒';
    case 'COMPLETED':
      return '💰';
    case 'REJECTED':
    case 'CANCELLED':
    case 'NO_SHOW':
      return '❌';
    default:
      return '•';
  }
}

export function registerTelegramRoutes(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/telegram/webhook', async (c) => {
    const expectedSecret = c.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (expectedSecret) {
      const provided = c.req.header('x-telegram-bot-api-secret-token')?.trim() || '';
      if (!provided || !timingSafeEqualStrings(provided, expectedSecret)) {
        return c.json({ error: 'Webhook no autorizado.' }, 401);
      }
    }

    const update = (await c.req.json().catch(() => null)) as TelegramUpdate | null;
    if (!update) {
      return c.json({ ok: true });
    }

    // 1. Handle inline keyboard button callbacks (a:<id>, m:<id>, r:<id>)
    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = String(cb.message?.chat?.id ?? cb.from?.id ?? '');
      const rawData = cb.data || '';
      const sepIdx = rawData.indexOf(':');
      const code = sepIdx > 0 ? rawData.slice(0, sepIdx) : '';
      const appointmentId = sepIdx > 0 ? rawData.slice(sepIdx + 1).trim() : '';

      if (!chatId || !appointmentId || !['a', 'm', 'r'].includes(code)) {
        await answerTelegramCallback(c.env, cb.id, 'Acción no reconocida.');
        return c.json({ ok: true });
      }

      const shopRes = await query<{ id: string; name: string }>(
        c.env.DB,
        `SELECT id, name FROM shops WHERE telegram_chat_id = ? LIMIT 1`,
        [chatId]
      );
      const shop = shopRes.rows[0];
      if (!shop) {
        await answerTelegramCallback(
          c.env,
          cb.id,
          'Este chat no está vinculado a ninguna barbería en Kortea.'
        );
        return c.json({ ok: true });
      }

      try {
        if (code === 'a') {
          const res = await applyAppointmentDecisionOp({
            db: c.env.DB,
            shopId: shop.id,
            appointmentId,
            action: 'ACCEPT'
          });
          if (res.status === 'CONFIRMED') {
            const appt = res.appointment;
            const pushPromise = notifyClientAppointmentDecisionPush(c.env, {
              clientUserId: appt.client_user_id,
              shopName: appt.shop_name,
              appointmentId: appt.id,
              status: 'CONFIRMED',
              serviceName: appt.service_name,
              date: appt.appointment_date,
              startTime: appt.start_time
            });
            try {
              c.executionCtx.waitUntil(pushPromise);
            } catch {
              void pushPromise;
            }
            await answerTelegramCallback(c.env, cb.id, '✅ Cita confirmada');
            if (cb.message?.message_id) {
              await editTelegramMessage(
                c.env,
                chatId,
                cb.message.message_id,
                [
                  `✅ <b>Cita CONFIRMADA</b>`,
                  `🏪 ${escapeHtml(shop.name)}`,
                  `👤 ${escapeHtml(appt.client_name)} (${escapeHtml(appt.client_phone)})`,
                  `✂️ ${escapeHtml(appt.service_name)} — $${appt.quoted_total_mxn} MXN`,
                  `📅 ${escapeHtml(appt.appointment_date)} • ${formatTime12h(appt.start_time)}`
                ].join('\n')
              );
            }
          }
        } else if (code === 'm') {
          const res = await applyAppointmentDecisionOp({
            db: c.env.DB,
            shopId: shop.id,
            appointmentId,
            action: 'COUNTER',
            offsetMinutes: 30
          });
          if (res.status === 'COUNTER_PROPOSED') {
            const appt = res.appointment;
            const pushPromise = notifyClientAppointmentDecisionPush(c.env, {
              clientUserId: appt.client_user_id,
              shopName: appt.shop_name,
              appointmentId: appt.id,
              status: 'COUNTER_PROPOSED',
              serviceName: appt.service_name,
              date: appt.appointment_date,
              startTime: appt.start_time,
              proposedDate: res.proposedDate,
              proposedStartTime: res.proposedStartTime
            });
            try {
              c.executionCtx.waitUntil(pushPromise);
            } catch {
              void pushPromise;
            }
            await answerTelegramCallback(
              c.env,
              cb.id,
              `🕒 Propuesta enviada: ${formatTime12h(res.proposedStartTime)}`
            );
            if (cb.message?.message_id) {
              await editTelegramMessage(
                c.env,
                chatId,
                cb.message.message_id,
                [
                  `🕒 <b>Cambio +30 min sugerido al cliente</b>`,
                  `🏪 ${escapeHtml(shop.name)}`,
                  `👤 ${escapeHtml(appt.client_name)} (${escapeHtml(appt.client_phone)})`,
                  `✂️ ${escapeHtml(appt.service_name)} — $${appt.quoted_total_mxn} MXN`,
                  `📅 ${escapeHtml(res.proposedDate)} • <b>${formatTime12h(res.proposedStartTime)}</b>`,
                  `<i>El cliente recibirá la notificación para aceptar en Kortea.</i>`
                ].join('\n')
              );
            }
          }
        } else if (code === 'r') {
          const res = await applyAppointmentDecisionOp({
            db: c.env.DB,
            shopId: shop.id,
            appointmentId,
            action: 'REJECT',
            reason: 'Horario no disponible por el momento.'
          });
          if (res.status === 'REJECTED') {
            const appt = res.appointment;
            const pushPromise = notifyClientAppointmentDecisionPush(c.env, {
              clientUserId: appt.client_user_id,
              shopName: appt.shop_name,
              appointmentId: appt.id,
              status: 'REJECTED',
              serviceName: appt.service_name,
              date: appt.appointment_date,
              startTime: appt.start_time,
              reason: res.reason
            });
            try {
              c.executionCtx.waitUntil(pushPromise);
            } catch {
              void pushPromise;
            }
            await answerTelegramCallback(c.env, cb.id, '❌ Cita rechazada');
            if (cb.message?.message_id) {
              await editTelegramMessage(
                c.env,
                chatId,
                cb.message.message_id,
                [
                  `❌ <b>Cita RECHAZADA</b>`,
                  `🏪 ${escapeHtml(shop.name)}`,
                  `👤 ${escapeHtml(appt.client_name)} (${escapeHtml(appt.client_phone)})`,
                  `✂️ ${escapeHtml(appt.service_name)}`,
                  `📅 ${escapeHtml(appt.appointment_date)} • ${formatTime12h(appt.start_time)}`
                ].join('\n')
              );
            }
          }
        }
      } catch (err) {
        const msg = err instanceof HttpError ? err.message : 'No se pudo procesar la cita.';
        await answerTelegramCallback(c.env, cb.id, msg);
      }

      return c.json({ ok: true });
    }

    // 2. Handle text slash commands
    const text = update.message?.text?.trim();
    const chatId = update.message?.chat?.id !== undefined ? String(update.message.chat.id) : '';
    if (!text || !chatId) {
      return c.json({ ok: true });
    }

    const cmdMatch = text.match(/^\/([a-zA-Z0-9_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]*))?$/);
    if (!cmdMatch) {
      return c.json({ ok: true });
    }

    const command = cmdMatch[1].toLowerCase();
    const args = (cmdMatch[2] || '').trim();

    if (command === 'start') {
      if (args) {
        const shopRes = await query<{ id: string; name: string }>(
          c.env.DB,
          `SELECT id, name FROM shops WHERE telegram_link_token = ? LIMIT 1`,
          [args]
        );
        const shop = shopRes.rows[0];
        if (!shop) {
          await sendTelegramMessage(
            c.env,
            chatId,
            `⚠️ Este enlace ya expiró o ya fue usado.\n\nEntra a tu panel web en <b>Kortea → Conectar Telegram</b> para generar uno nuevo.`
          );
          return c.json({ ok: true });
        }

        await batch(c.env.DB, [
          {
            sql: `UPDATE shops SET telegram_chat_id = NULL WHERE telegram_chat_id = ?`,
            params: [chatId]
          },
          {
            sql: `UPDATE shops SET telegram_chat_id = ?, telegram_link_token = NULL WHERE id = ?`,
            params: [chatId, shop.id]
          }
        ]);

        await sendTelegramMessage(
          c.env,
          chatId,
          [
            `✅ <b>¡Telegram vinculado a ${escapeHtml(shop.name)}!</b>`,
            `Aquí recibirás tus nuevas solicitudes de citas al instante para aceptarlas, moverlas +30 min o rechazarlas en 1 toque.`,
            ``,
            COMMAND_HELP_HTML
          ].join('\n')
        );
        return c.json({ ok: true });
      }

      const linked = await query<{ id: string; name: string }>(
        c.env.DB,
        `SELECT id, name FROM shops WHERE telegram_chat_id = ? LIMIT 1`,
        [chatId]
      );
      if (linked.rows[0]) {
        await sendTelegramMessage(
          c.env,
          chatId,
          `💈 Conectado a <b>${escapeHtml(linked.rows[0].name)}</b>.\n\n${COMMAND_HELP_HTML}`
        );
      } else {
        await sendTelegramMessage(
          c.env,
          chatId,
          `👋 Bienvenido al bot de <b>Kortea</b>.\n\nPara vincular tu barbería, entra a tu panel web (<code>/panel</code>) y presiona <b>"Conectar Telegram"</b>.`
        );
      }
      return c.json({ ok: true });
    }

    // All operational commands require a linked shop
    const shopRes = await query<{ id: string; name: string }>(
      c.env.DB,
      `SELECT id, name FROM shops WHERE telegram_chat_id = ? LIMIT 1`,
      [chatId]
    );
    const shop = shopRes.rows[0];
    if (!shop) {
      await sendTelegramMessage(
        c.env,
        chatId,
        `⚠️ Este chat aún no está conectado a ningún negocio.\nVe a <b>Kortea → Mi Panel → Conectar Telegram</b>.`
      );
      return c.json({ ok: true });
    }

    if (command === 'ayuda' || command === 'help') {
      await sendTelegramMessage(
        c.env,
        chatId,
        `💈 <b>${escapeHtml(shop.name)}</b>\n\n${COMMAND_HELP_HTML}`
      );
      return c.json({ ok: true });
    }

    if (command === 'hoy') {
      const agenda = await getTodayAgendaOp(c.env.DB, shop.id);
      const header = [
        `📅 <b>Agenda de hoy (${escapeHtml(agenda.todayGdl)}) — ${escapeHtml(agenda.shopName)}</b>`,
        agenda.isClosedRestOfToday ? `🔴 <i>Agenda cerrada el resto de hoy</i>` : `🟢 <i>Recibiendo citas hoy</i>`,
        ``
      ];

      if (agenda.appointments.length === 0) {
        header.push(`No hay citas agendadas para hoy.`);
      } else {
        for (const a of agenda.appointments) {
          const shownTime =
            a.status === 'COUNTER_PROPOSED' && a.proposedStartTime
              ? `${formatTime12h(a.proposedStartTime)} (prop.)`
              : formatTime12h(a.startTime);
          header.push(
            `${statusLabel(a.status)} <b>${shownTime}</b> — ${escapeHtml(a.clientName)} • ${escapeHtml(a.serviceName)} ($${a.quotedTotalMxn})`
          );
        }
      }

      if (agenda.futurePendingCount > 0) {
        header.push(``, `📬 Además tienes <b>${agenda.futurePendingCount}</b> solicitud(es) pendiente(s) de días próximos.`);
      }

      await sendTelegramMessage(c.env, chatId, header.join('\n'));
      return c.json({ ok: true });
    }

    if (command === 'caja') {
      const cash = await getTodayCashSummaryOp(c.env.DB, shop.id);
      await sendTelegramMessage(
        c.env,
        chatId,
        [
          `💵 <b>Caja de hoy (${escapeHtml(cash.date)}) — ${escapeHtml(shop.name)}</b>`,
          `• Entradas: <b>+$${cash.totalIn} MXN</b> (Efec: $${cash.byMethod.CASH} | SPEI: $${cash.byMethod.TRANSFER} | Tarj: $${cash.byMethod.CARD})`,
          `• Salidas / Gastos: <b>-$${cash.totalOut} MXN</b>`,
          `• <b>Dinero libre hoy: $${cash.netCash} MXN</b>`,
          `• Efectivo físico en cajón: <b>$${cash.cashInDrawer} MXN</b>`,
          `• Clientes atendidos: <b>${cash.clientsCount}</b>`
        ].join('\n')
      );
      return c.json({ ok: true });
    }

    if (command === 'venta') {
      const m = args.match(/^\$?(\d+(?:\.\d{1,2})?)\s+(.+)$/);
      if (!m) {
        await sendTelegramMessage(
          c.env,
          chatId,
          `Uso correcto:\n<code>/venta 150 Corte clásico</code>`
        );
        return c.json({ ok: true });
      }
      try {
        const saved = await recordWalkInOp(c.env.DB, {
          shopId: shop.id,
          amountMxn: Number(m[1]),
          concept: m[2],
          paymentMethod: 'CASH',
          category: 'WALK_IN_SERVICE'
        });
        const cash = await getTodayCashSummaryOp(c.env.DB, shop.id);
        await sendTelegramMessage(
          c.env,
          chatId,
          `✅ Venta registrada: <b>+$${saved.amountMxn} MXN</b> (${escapeHtml(saved.concept)})\n💵 Dinero libre hoy: <b>$${cash.netCash} MXN</b>`
        );
      } catch (err) {
        const msg = err instanceof HttpError ? err.message : 'No se pudo registrar la venta.';
        await sendTelegramMessage(c.env, chatId, `⚠️ ${escapeHtml(msg)}`);
      }
      return c.json({ ok: true });
    }

    if (command === 'gasto') {
      const m = args.match(/^\$?(\d+(?:\.\d{1,2})?)\s+(.+)$/);
      if (!m) {
        await sendTelegramMessage(
          c.env,
          chatId,
          `Uso correcto:\n<code>/gasto 80 Navajas y papel</code>`
        );
        return c.json({ ok: true });
      }
      try {
        const saved = await recordExpenseOp(c.env.DB, {
          shopId: shop.id,
          amountMxn: Number(m[1]),
          concept: m[2],
          category: 'SUPPLIES',
          paymentMethod: 'CASH'
        });
        const cash = await getTodayCashSummaryOp(c.env.DB, shop.id);
        await sendTelegramMessage(
          c.env,
          chatId,
          `🧾 Gasto descontado: <b>-$${saved.amountMxn} MXN</b> (${escapeHtml(saved.concept)})\n💵 Dinero libre hoy: <b>$${cash.netCash} MXN</b>`
        );
      } catch (err) {
        const msg = err instanceof HttpError ? err.message : 'No se pudo registrar el gasto.';
        await sendTelegramMessage(c.env, chatId, `⚠️ ${escapeHtml(msg)}`);
      }
      return c.json({ ok: true });
    }

    if (command === 'cerrar') {
      const res = await setShopClosedTodayOp(c.env.DB, shop.id, 'CLOSE');
      await sendTelegramMessage(
        c.env,
        chatId,
        `🔴 <b>${escapeHtml(shop.name)}</b> quedó <b>cerrada por el resto de hoy (${escapeHtml(res.todayGdl)})</b>.\nPara volver a recibir citas hoy envía /abrir.`
      );
      return c.json({ ok: true });
    }

    if (command === 'abrir') {
      const res = await setShopClosedTodayOp(c.env.DB, shop.id, 'OPEN');
      await sendTelegramMessage(
        c.env,
        chatId,
        `🟢 <b>${escapeHtml(shop.name)}</b> está <b>abierta de nuevo hoy (${escapeHtml(res.todayGdl)})</b> para recibir solicitudes.`
      );
      return c.json({ ok: true });
    }

    await sendTelegramMessage(
      c.env,
      chatId,
      `Comando no reconocido.\n\n${COMMAND_HELP_HTML}`
    );
    return c.json({ ok: true });
  });
}
