import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { query } from '../db.js';
import { hashPassword, verifyPassword, signToken, requireClientAuth } from '../auth.js';

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) return digits.slice(3);
  return digits.slice(-10);
}

export async function registerClientRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/client/register', async (request, reply) => {
    const body = request.body as {
      fullName?: string;
      phone?: string;
      email?: string;
      password?: string;
    };

    const fullName = body.fullName?.trim();
    const phone = normalizePhone(body.phone || '');
    const email = body.email?.trim().toLowerCase() || null;
    const password = body.password || '';

    if (!fullName || phone.length !== 10 || password.length < 6) {
      return reply.code(400).send({
        error: 'Ingresa tu nombre, celular a 10 dígitos y contraseña (mín. 6 caracteres).'
      });
    }

    const existing = email
      ? await query<{ id: string }>(
          `SELECT id FROM users WHERE phone = $1 OR LOWER(email) = $2 LIMIT 1`,
          [phone, email]
        )
      : await query<{ id: string }>(`SELECT id FROM users WHERE phone = $1 LIMIT 1`, [phone]);

    if (existing.rows.length > 0) {
      return reply.code(409).send({
        error: 'Ese celular o correo ya está registrado. Inicia sesión.'
      });
    }

    const userId = crypto.randomUUID();
    await query(
      `INSERT INTO users (id, role, full_name, phone, email, password_hash)
       VALUES ($1, 'CLIENT', $2, $3, $4, $5)`,
      [userId, fullName, phone, email, hashPassword(password)]
    );

    // Link any previous appointments created with this phone number
    await query(
      `UPDATE appointments SET client_user_id = $1 WHERE client_phone = $2 AND client_user_id IS NULL`,
      [userId, phone]
    );

    const token = signToken({ userId, role: 'CLIENT', shopId: null });
    return reply.code(201).send({
      token,
      client: {
        id: userId,
        fullName,
        phone,
        email,
        role: 'CLIENT'
      }
    });
  });

  app.post('/api/client/login', async (request, reply) => {
    const body = request.body as { identifier?: string; password?: string };
    const identifier = body.identifier?.trim().toLowerCase() || '';
    const password = body.password || '';

    if (!identifier || !password) {
      return reply.code(400).send({ error: 'Ingresa tu celular o correo y contraseña.' });
    }

    const phoneCandidate = normalizePhone(identifier);
    const userRes = await query<{
      id: string;
      role: string;
      full_name: string;
      phone: string | null;
      email: string | null;
      password_hash: string;
    }>(
      `SELECT id, role, full_name, phone, email, password_hash
       FROM users
       WHERE LOWER(email) = $1 OR phone = $2
       ORDER BY CASE WHEN role = 'CLIENT' THEN 0 ELSE 1 END ASC
       LIMIT 1`,
      [identifier, phoneCandidate]
    );

    const user = userRes.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return reply.code(401).send({ error: 'Celular/correo o contraseña incorrectos.' });
    }

    const token = signToken({ userId: user.id, role: user.role, shopId: null });
    return {
      token,
      client: {
        id: user.id,
        fullName: user.full_name,
        phone: user.phone,
        email: user.email,
        role: user.role
      }
    };
  });

  app.get('/api/client/me', async (request, reply) => {
    const auth = await requireClientAuth(request, reply);
    if (!auth) return;

    const userRes = await query<{
      id: string;
      full_name: string;
      phone: string | null;
      email: string | null;
      role: string;
    }>(`SELECT id, full_name, phone, email, role FROM users WHERE id = $1 LIMIT 1`, [auth.userId]);

    const user = userRes.rows[0];
    if (!user) {
      return reply.code(404).send({ error: 'Cuenta de cliente no encontrada.' });
    }

    const alertsRes = await query<{
      id: string;
      status: string;
      appointment_date: string;
      start_time: string;
      proposed_date: string | null;
      proposed_start_time: string | null;
      rejection_reason: string | null;
      shop_name: string;
      shop_slug: string;
      service_name: string;
    }>(
      `SELECT
         a.id, a.status, a.appointment_date, a.start_time,
         a.proposed_date, a.proposed_start_time, a.rejection_reason,
         s.name AS shop_name, s.slug AS shop_slug, sv.name AS service_name
       FROM appointments a
       JOIN shops s ON s.id = a.shop_id
       JOIN services sv ON sv.id = a.service_id
       WHERE a.client_user_id = $1
         AND a.status IN ('CONFIRMED', 'COUNTER_PROPOSED', 'REJECTED')
         AND a.client_ack_status <> a.status
       ORDER BY a.responded_at DESC NULLS LAST, a.created_at DESC`,
      [auth.userId]
    );

    const alerts = alertsRes.rows.map((r) => ({
      id: r.id,
      status: r.status,
      date: r.appointment_date,
      startTime: r.start_time,
      proposedDate: r.proposed_date,
      proposedStartTime: r.proposed_start_time,
      rejectionReason: r.rejection_reason,
      shopName: r.shop_name,
      shopSlug: r.shop_slug,
      serviceName: r.service_name
    }));

    return {
      client: {
        id: user.id,
        fullName: user.full_name,
        phone: user.phone,
        email: user.email,
        role: user.role
      },
      alerts,
      unreadCount: alerts.length
    };
  });

  app.post('/api/client/notifications/ack', async (request, reply) => {
    const auth = await requireClientAuth(request, reply);
    if (!auth) return;

    const body = (request.body || {}) as { appointmentId?: string };
    if (body.appointmentId?.trim()) {
      await query(
        `UPDATE appointments SET client_ack_status = status WHERE id = $1 AND client_user_id = $2`,
        [body.appointmentId.trim(), auth.userId]
      );
    } else {
      await query(
        `UPDATE appointments
         SET client_ack_status = status
         WHERE client_user_id = $1 AND status IN ('CONFIRMED', 'REJECTED')`,
        [auth.userId]
      );
    }
    return { ok: true };
  });

  app.get('/api/client/appointments', async (request, reply) => {
    const auth = await requireClientAuth(request, reply);
    if (!auth) return;

    const apptsRes = await query<{
      id: string;
      status: string;
      client_ack_status: string;
      appointment_date: string;
      start_time: string;
      end_time: string;
      quoted_total_mxn: string;
      client_notes: string | null;
      rejection_reason: string | null;
      proposed_date: string | null;
      proposed_start_time: string | null;
      proposed_end_time: string | null;
      shop_id: string;
      shop_name: string;
      shop_slug: string;
      shop_address: string;
      shop_neighborhood: string;
      service_name: string;
      service_duration: number;
      staff_name: string;
    }>(
      `SELECT
         a.id, a.status, a.client_ack_status,
         a.appointment_date, a.start_time, a.end_time, a.quoted_total_mxn,
         a.client_notes, a.rejection_reason,
         a.proposed_date, a.proposed_start_time, a.proposed_end_time,
         s.id AS shop_id, s.name AS shop_name, s.slug AS shop_slug,
         s.address_line AS shop_address, s.neighborhood AS shop_neighborhood,
         sv.name AS service_name, sv.duration_min AS service_duration,
         st.display_name AS staff_name
       FROM appointments a
       JOIN shops s ON s.id = a.shop_id
       JOIN services sv ON sv.id = a.service_id
       JOIN shop_staff st ON st.id = a.staff_id
       WHERE a.client_user_id = $1
       ORDER BY
         CASE a.status
           WHEN 'COUNTER_PROPOSED' THEN 1
           WHEN 'PENDING' THEN 2
           WHEN 'CONFIRMED' THEN 3
           ELSE 4
         END ASC,
         a.appointment_date DESC,
         a.start_time DESC`,
      [auth.userId]
    );

    const loyaltyRes = await query<{
      shop_id: string;
      shop_name: string;
      shop_slug: string;
      neighborhood: string;
      target_visits: number;
      reward_text: string | null;
      completed_visits: number;
      confirmed_upcoming: number;
    }>(
      `SELECT
         s.id AS shop_id,
         s.name AS shop_name,
         s.slug AS shop_slug,
         s.neighborhood,
         s.loyalty_target_visits AS target_visits,
         s.loyalty_reward_text AS reward_text,
         COUNT(*) FILTER (WHERE a.status = 'COMPLETED')::int AS completed_visits,
         COUNT(*) FILTER (WHERE a.status = 'CONFIRMED')::int AS confirmed_upcoming
       FROM appointments a
       JOIN shops s ON s.id = a.shop_id
       WHERE a.client_user_id = $1 AND s.loyalty_enabled = TRUE
       GROUP BY s.id, s.name, s.slug, s.neighborhood, s.loyalty_target_visits, s.loyalty_reward_text
       ORDER BY completed_visits DESC, confirmed_upcoming DESC, s.name ASC`,
      [auth.userId]
    );

    return {
      appointments: apptsRes.rows.map((r) => ({
        id: r.id,
        status: r.status,
        hasUnreadUpdate:
          ['CONFIRMED', 'COUNTER_PROPOSED', 'REJECTED'].includes(r.status) &&
          r.client_ack_status !== r.status,
        date: r.appointment_date,
        startTime: r.start_time,
        endTime: r.end_time,
        quotedTotalMxn: Number(r.quoted_total_mxn),
        clientNotes: r.client_notes,
        rejectionReason: r.rejection_reason,
        proposedDate: r.proposed_date,
        proposedStartTime: r.proposed_start_time,
        proposedEndTime: r.proposed_end_time,
        shopId: r.shop_id,
        shopName: r.shop_name,
        shopSlug: r.shop_slug,
        shopAddress: r.shop_address,
        shopNeighborhood: r.shop_neighborhood,
        serviceName: r.service_name,
        serviceDuration: r.service_duration,
        staffName: r.staff_name
      })),
      loyalty: loyaltyRes.rows.map((l) => {
        const target = Math.max(1, l.target_visits || 9);
        const completed = Number(l.completed_visits) || 0;
        return {
          shopId: l.shop_id,
          shopName: l.shop_name,
          shopSlug: l.shop_slug,
          neighborhood: l.neighborhood,
          targetVisits: target,
          rewardText: l.reward_text || '10° corte gratis',
          completedVisits: completed,
          confirmedUpcoming: Number(l.confirmed_upcoming) || 0,
          progressInCycle: completed % target,
          rewardsEarned: Math.floor(completed / target)
        };
      })
    };
  });
}
