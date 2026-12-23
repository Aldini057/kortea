import type { Hono } from 'hono';
import { query, type Env } from '../db.js';
import {
  getJwtSecret,
  hashPassword,
  requireClientAuth,
  signToken,
  verifyPassword
} from '../auth.js';
import { expireStalePendingAppointments } from '../services/shopOps.js';
import { isStrongPassword, PASSWORD_POLICY_ERROR } from '../../shared/password.js';

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) return digits.slice(3);
  return digits.slice(-10);
}

export function registerClientRoutes(app: Hono<{ Bindings: Env }>): void {
  app.post('/api/client/register', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      fullName?: string;
      phone?: string;
      email?: string;
      password?: string;
    };

    const fullName = body.fullName?.trim();
    const phone = normalizePhone(body.phone || '');
    const email = body.email?.trim().toLowerCase() || null;
    const password = body.password || '';

    if (!fullName || phone.length !== 10) {
      return c.json({ error: 'Ingresa tu nombre y celular a 10 dígitos.' }, 400);
    }
    if (!isStrongPassword(password)) {
      return c.json({ error: PASSWORD_POLICY_ERROR }, 400);
    }

    const existing = email
      ? await query<{ id: string }>(
          c.env.DB,
          `SELECT id FROM users WHERE phone = ? OR LOWER(email) = ? LIMIT 1`,
          [phone, email]
        )
      : await query<{ id: string }>(c.env.DB, `SELECT id FROM users WHERE phone = ? LIMIT 1`, [
          phone
        ]);

    if (existing.rows.length > 0) {
      return c.json({ error: 'Ese celular o correo ya está registrado. Inicia sesión.' }, 409);
    }

    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    await query(
      c.env.DB,
      `INSERT INTO users (id, role, full_name, phone, email, password_hash)
       VALUES (?, 'CLIENT', ?, ?, ?, ?)`,
      [userId, fullName, phone, email, passwordHash]
    );

    // Link any previous appointments created with this phone number
    await query(
      c.env.DB,
      `UPDATE appointments SET client_user_id = ? WHERE client_phone = ? AND client_user_id IS NULL`,
      [userId, phone]
    );

    const token = await signToken({ userId, role: 'CLIENT', shopId: null }, getJwtSecret(c.env));
    return c.json(
      {
        token,
        client: {
          id: userId,
          fullName,
          phone,
          email,
          role: 'CLIENT'
        }
      },
      201
    );
  });

  app.post('/api/client/login', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      identifier?: string;
      password?: string;
    };
    const identifier = body.identifier?.trim().toLowerCase() || '';
    const password = body.password || '';

    if (!identifier || !password) {
      return c.json({ error: 'Ingresa tu celular o correo y contraseña.' }, 400);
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
      c.env.DB,
      `SELECT id, role, full_name, phone, email, password_hash
       FROM users
       WHERE LOWER(email) = ? OR phone = ?
       ORDER BY CASE WHEN role = 'CLIENT' THEN 0 ELSE 1 END ASC
       LIMIT 1`,
      [identifier, phoneCandidate.length === 10 ? phoneCandidate : '__no_phone_match__']
    );

    const user = userRes.rows[0];
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return c.json({ error: 'Celular/correo o contraseña incorrectos.' }, 401);
    }

    const token = await signToken(
      { userId: user.id, role: user.role, shopId: null },
      getJwtSecret(c.env)
    );
    return c.json({
      token,
      client: {
        id: user.id,
        fullName: user.full_name,
        phone: user.phone,
        email: user.email,
        role: user.role
      }
    });
  });

  app.get('/api/client/me', async (c) => {
    const authRes = await requireClientAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;
    await expireStalePendingAppointments(c.env.DB);

    const userRes = await query<{
      id: string;
      full_name: string;
      phone: string | null;
      email: string | null;
      role: string;
    }>(c.env.DB, `SELECT id, full_name, phone, email, role FROM users WHERE id = ? LIMIT 1`, [
      auth.userId
    ]);

    const user = userRes.rows[0];
    if (!user) {
      return c.json({ error: 'Cuenta de cliente no encontrada.' }, 404);
    }

    const [alertsRes, pendingCountRes] = await Promise.all([
      query<{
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
        c.env.DB,
        `SELECT
           a.id, a.status, a.appointment_date, a.start_time,
           a.proposed_date, a.proposed_start_time, a.rejection_reason,
           s.name AS shop_name, s.slug AS shop_slug, sv.name AS service_name
         FROM appointments a
         JOIN shops s ON s.id = a.shop_id
         JOIN services sv ON sv.id = a.service_id
         WHERE a.client_user_id = ?
           AND a.status IN ('CONFIRMED', 'COUNTER_PROPOSED', 'REJECTED')
           AND a.client_ack_status <> a.status
         ORDER BY CASE WHEN a.responded_at IS NULL THEN 1 ELSE 0 END ASC, a.responded_at DESC, a.created_at DESC`,
        [auth.userId]
      ),
      query<{ count: number }>(
        c.env.DB,
        `SELECT COUNT(*) AS count
         FROM appointments
         WHERE client_user_id = ?
           AND status IN ('PENDING', 'COUNTER_PROPOSED')`,
        [auth.userId]
      )
    ]);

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

    const activePendingCount = Number(pendingCountRes.rows[0]?.count || 0);

    return c.json({
      client: {
        id: user.id,
        fullName: user.full_name,
        phone: user.phone,
        email: user.email,
        role: user.role
      },
      alerts,
      unreadCount: alerts.length,
      activePendingCount,
      hasActivePendingAppointments: activePendingCount > 0
    });
  });

  app.post('/api/client/notifications/ack', async (c) => {
    const authRes = await requireClientAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;

    const body = (await c.req.json().catch(() => ({}))) as { appointmentId?: string };
    if (body.appointmentId?.trim()) {
      await query(
        c.env.DB,
        `UPDATE appointments SET client_ack_status = status WHERE id = ? AND client_user_id = ?`,
        [body.appointmentId.trim(), auth.userId]
      );
    } else {
      await query(
        c.env.DB,
        `UPDATE appointments
         SET client_ack_status = status
         WHERE client_user_id = ? AND status IN ('CONFIRMED', 'REJECTED')`,
        [auth.userId]
      );
    }
    return c.json({ ok: true });
  });

  app.get('/api/client/appointments', async (c) => {
    const authRes = await requireClientAuth(c);
    if (!authRes.ok) return authRes.res;
    const auth = authRes.auth;
    await expireStalePendingAppointments(c.env.DB);

    const [apptsRes, loyaltyRes] = await Promise.all([
      query<{
        id: string;
        status: string;
        client_ack_status: string;
        appointment_date: string;
        start_time: string;
        end_time: string;
        quoted_total_mxn: number;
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
        c.env.DB,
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
         WHERE a.client_user_id = ?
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
      ),
      query<{
        shop_id: string;
        shop_name: string;
        shop_slug: string;
        neighborhood: string;
        target_visits: number;
        reward_text: string | null;
        completed_visits: number;
        confirmed_upcoming: number;
      }>(
        c.env.DB,
        `SELECT
           s.id AS shop_id,
           s.name AS shop_name,
           s.slug AS shop_slug,
           s.neighborhood,
           s.loyalty_target_visits AS target_visits,
           s.loyalty_reward_text AS reward_text,
           SUM(CASE WHEN a.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_visits,
           SUM(CASE WHEN a.status = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed_upcoming
         FROM appointments a
         JOIN shops s ON s.id = a.shop_id
         WHERE a.client_user_id = ? AND s.loyalty_enabled = 1
         GROUP BY s.id, s.name, s.slug, s.neighborhood, s.loyalty_target_visits, s.loyalty_reward_text
         ORDER BY completed_visits DESC, confirmed_upcoming DESC, s.name ASC`,
        [auth.userId]
      )
    ]);

    return c.json({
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
        const target = Math.max(1, Number(l.target_visits) || 9);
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
    });
  });
}
