import type { Env } from '../db.js';

export type OwnerOtpPurpose =
  | 'register'
  | 'reset_password'
  | 'delete_shop'
  | 'reset_client_password';

export type SendEmailResult =
  | { ok: true; id: string | null }
  | { ok: false; status: number; error: string };

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_FROM = 'Kortea <no-reply@mail.kortea.adgg.uk>';
const ATTEMPT_TIMEOUT_MS = 8000;
const MAX_ATTEMPTS = 2;
const DEFAULT_RETRY_DELAY_MS = 350;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerValue: string | null): number {
  if (!headerValue) return DEFAULT_RETRY_DELAY_MS;
  const seconds = Number(headerValue.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(1500, Math.max(200, Math.round(seconds * 1000)));
  }
  return DEFAULT_RETRY_DELAY_MS;
}

function buildOtpEmailContent(purpose: OwnerOtpPurpose, code: string): {
  subject: string;
  html: string;
  text: string;
} {
  let subject: string;
  let heading: string;
  let intro: string;
  let footerNote: string;

  if (purpose === 'register') {
    subject = 'Código de verificación de Kortea';
    heading = 'Verifica tu correo para crear tu negocio';
    intro =
      'Usa el siguiente código de 6 dígitos para confirmar tu correo y registrar tu barbería o estética en Kortea:';
    footerNote =
      'Si no intentaste registrar un negocio en Kortea, puedes ignorar este correo de forma segura.';
  } else if (purpose === 'reset_password') {
    subject = 'Recupera tu contraseña en Kortea';
    heading = 'Restablece tu contraseña';
    intro =
      'Recibimos una solicitud para cambiar la contraseña de tu cuenta de negocio en Kortea. Usa este código de 6 dígitos:';
    footerNote =
      'Si no solicitaste restablecer tu contraseña, ignora este mensaje; tu cuenta seguirá protegida.';
  } else if (purpose === 'reset_client_password') {
    subject = 'Recupera tu contraseña en Kortea';
    heading = 'Restablece tu contraseña';
    intro =
      'Recibimos una solicitud para cambiar la contraseña de tu cuenta de cliente en Kortea. Usa este código de 6 dígitos:';
    footerNote =
      'Si no solicitaste restablecer tu contraseña, ignora este mensaje; tu cuenta seguirá protegida.';
  } else {
    subject = 'Código para eliminar tu barbería en Kortea';
    heading = 'Confirma la eliminación permanente de tu barbería';
    intro =
      'Recibimos una solicitud para eliminar permanentemente tu barbería y tu cuenta de dueño en Kortea. Esta acción borrará perfil, servicios, horarios, sillas, tienda, promociones, citas y caja de forma irreversible. Ingresa este código de 6 dígitos solo si estás seguro:';
    footerNote =
      'Si no solicitaste eliminar tu barbería, ignora este mensaje y cambia tu contraseña de inmediato; tu cuenta seguirá activa.';
  }

  const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${subject}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#0B0B0D;color:#FAFAFA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#0B0B0D;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:480px;background-color:#141417;border:1px solid #26262B;border-radius:16px;padding:32px 28px;">
            <tr>
              <td align="left" style="padding-bottom:20px;">
                <span style="display:inline-block;font-size:13px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#FAFAFA;">KORTEA</span>
              </td>
            </tr>
            <tr>
              <td align="left" style="padding-bottom:10px;">
                <h1 style="margin:0;font-size:20px;line-height:1.3;font-weight:700;color:#FAFAFA;">${heading}</h1>
              </td>
            </tr>
            <tr>
              <td align="left" style="padding-bottom:24px;">
                <p style="margin:0;font-size:14px;line-height:1.6;color:#9A9AA3;">${intro}</p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding-bottom:20px;">
                <div style="display:inline-block;background-color:#0B0B0D;border:1px solid #2C2C32;border-radius:12px;padding:16px 24px;font-size:34px;font-weight:700;letter-spacing:0.3em;line-height:1.2;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;color:#FAFAFA;">${code}</div>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding-bottom:24px;">
                <p style="margin:0;font-size:13px;line-height:1.5;color:#FAFAFA;font-weight:500;">Este código expira en 10 minutos.</p>
              </td>
            </tr>
            <tr>
              <td align="left" style="border-top:1px solid #26262B;padding-top:18px;">
                <p style="margin:0 0 8px 0;font-size:12px;line-height:1.5;color:#9A9AA3;">${footerNote}</p>
                <p style="margin:0;font-size:12px;line-height:1.5;color:#6E6E77;">Nunca compartas este código con terceros. — Equipo Kortea</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    'KORTEA',
    '',
    heading,
    '',
    intro,
    '',
    `Código de verificación: ${code}`,
    '',
    'Este código expira en 10 minutos.',
    '',
    footerNote,
    'Nunca compartas este código con terceros.',
    '',
    '— Equipo Kortea'
  ].join('\n');

  return { subject, html, text };
}

export async function sendOwnerOtpEmail(
  env: Env,
  params: {
    to: string;
    code: string;
    purpose: OwnerOtpPurpose;
    idempotencyKey: string;
  }
): Promise<SendEmailResult> {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error: 'El envío de correos no está configurado en el servidor.'
    };
  }

  const from = env.RESEND_FROM?.trim() || DEFAULT_FROM;
  const content = buildOtpEmailContent(params.purpose, params.code);
  const payload = JSON.stringify({
    from,
    to: [params.to],
    subject: content.subject,
    html: content.html,
    text: content.text
  });

  let lastStatus = 0;
  let lastError = 'Error de red al enviar correo.';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);

    try {
      const res = await fetch(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': params.idempotencyKey
        },
        body: payload,
        signal: controller.signal
      });

      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { id?: string };
        return { ok: true, id: typeof data.id === 'string' ? data.id : null };
      }

      lastStatus = res.status;
      const errBody = await res.json().catch(() => null) as { message?: string; name?: string } | null;
      const sanitizedMsg =
        typeof errBody?.message === 'string'
          ? errBody.message.slice(0, 160)
          : `HTTP ${res.status}`;
      lastError = sanitizedMsg;

      const isRetryable = res.status === 429 || res.status >= 500;
      if (!isRetryable || attempt === MAX_ATTEMPTS) {
        console.error('[resend-email-error]', {
          status: res.status,
          purpose: params.purpose,
          attempt,
          error: sanitizedMsg
        });
        return { ok: false, status: res.status, error: sanitizedMsg };
      }

      const delayMs =
        res.status === 429
          ? parseRetryAfterMs(res.headers.get('retry-after'))
          : DEFAULT_RETRY_DELAY_MS;
      await sleep(delayMs);
    } catch (err) {
      lastStatus = 0;
      lastError = err instanceof Error && err.name === 'AbortError'
        ? 'Tiempo de espera agotado'
        : 'Error de red';

      if (attempt === MAX_ATTEMPTS) {
        console.error('[resend-email-network-error]', {
          purpose: params.purpose,
          attempt,
          error: lastError
        });
        return { ok: false, status: 502, error: lastError };
      }
      await sleep(DEFAULT_RETRY_DELAY_MS);
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, status: lastStatus || 502, error: lastError };
}
