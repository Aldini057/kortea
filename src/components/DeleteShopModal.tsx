import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Mail, ShieldAlert, X } from 'lucide-react';
import { ApiError, apiRequest } from '../client/api.js';

interface SendDeleteCodeResponse {
  ok: boolean;
  email?: string;
  message?: string;
  cooldownSeconds?: number;
}

interface DeleteShopResponse {
  ok: boolean;
}

export interface DeleteShopModalProps {
  open: boolean;
  shopName: string;
  onClose: () => void;
  onDeleted: () => void;
}

export function DeleteShopModal({ open, shopName, onClose, onDeleted }: DeleteShopModalProps) {
  const [step, setStep] = useState<'warn' | 'verify'>('warn');
  const [code, setCode] = useState('');
  const [targetEmail, setTargetEmail] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [sending, setSending] = useState(false);
  const [resending, setResending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const busy = sending || resending || deleting;

  useEffect(() => {
    if (!open) {
      setStep('warn');
      setCode('');
      setTargetEmail('');
      setCooldown(0);
      setSending(false);
      setResending(false);
      setDeleting(false);
      setError('');
      setInfo('');
    }
  }, [open]);

  useEffect(() => {
    if (!open || cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, cooldown > 0]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  async function handleSendCode(isResend = false) {
    if (busy) return;
    if (isResend) setResending(true);
    else setSending(true);
    setError('');
    setInfo('');

    try {
      const res = await apiRequest<SendDeleteCodeResponse>(
        '/api/owner/delete-shop/send-code',
        { method: 'POST' },
        'owner'
      );
      if (res.email) setTargetEmail(res.email);
      setStep('verify');
      setCode('');
      setCooldown(res.cooldownSeconds ?? 60);
      setInfo(
        res.message ||
          'Enviamos un código de 6 dígitos a tu correo para confirmar la eliminación. Expira en 10 minutos.'
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 429 && err.retryAfterSeconds) {
        setStep('verify');
        setCooldown(err.retryAfterSeconds);
        setInfo('Ya tienes un código reciente enviado a tu correo. Ingrésalo o espera para reenviar.');
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'No pudimos enviar el código de verificación.');
      }
    } finally {
      if (isResend) setResending(false);
      else setSending(false);
    }
  }

  async function handleConfirmDelete(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code)) {
      setError('Ingresa el código numérico de 6 dígitos enviado a tu correo.');
      return;
    }

    setDeleting(true);
    setError('');
    try {
      const res = await apiRequest<DeleteShopResponse>(
        '/api/owner/delete-shop',
        {
          method: 'POST',
          body: JSON.stringify({ code })
        },
        'owner'
      );
      if (res.ok) {
        onDeleted();
      } else {
        setError('No se pudo eliminar la barbería. Intenta de nuevo.');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Código inválido o error al eliminar la barbería.'
      );
    } finally {
      setDeleting(false);
    }
  }

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Eliminar mi barbería"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#141417] border border-white/[0.12] shadow-2xl p-5 sm:p-6 space-y-4 text-[#FAFAFA]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
              {step === 'warn' ? (
                <AlertTriangle className="w-5 h-5" />
              ) : (
                <ShieldAlert className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0 pt-0.5">
              <h2 className="text-base sm:text-lg font-bold text-[#FAFAFA] leading-snug">
                {step === 'warn' ? 'Eliminar mi barbería' : 'Confirma con tu código'}
              </h2>
              <p className="text-xs text-[#9A9AA3] truncate mt-0.5">{shopName}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            aria-label="Cerrar"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-xl border border-white/[0.10] text-[#9A9AA3] hover:text-[#FAFAFA] inline-flex items-center justify-center transition disabled:opacity-50 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {step === 'warn' ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-red-950/40 border border-red-500/30 p-3.5 space-y-2 text-xs sm:text-sm text-red-200 leading-relaxed">
              <p className="font-bold text-red-300">
                Esta acción es permanente e irreversible.
              </p>
              <p>
                Se eliminarán por completo tu <strong>perfil</strong>, <strong>servicios</strong>,{' '}
                <strong>horarios</strong>, <strong>sillas</strong>, <strong>tienda</strong>,{' '}
                <strong>promociones</strong>, <strong>citas</strong>, <strong>caja</strong> y tu{' '}
                <strong>cuenta de dueño</strong>.
              </p>
              <p className="text-red-200/90">
                Podrás volver a registrarte con ese mismo correo después si lo deseas.
              </p>
            </div>

            {error && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-200 font-medium">
                {error}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="min-h-[48px] flex-1 px-4 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-sm font-semibold text-[#FAFAFA] transition disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSendCode(false)}
                className="min-h-[48px] flex-1 px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold inline-flex items-center justify-center gap-2 transition disabled:opacity-50"
              >
                <Mail className="w-4 h-4 shrink-0" />
                <span>{sending ? 'Enviando...' : 'Enviar código a mi correo'}</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleConfirmDelete} className="space-y-4">
            <p className="text-xs text-[#9A9AA3] leading-relaxed">
              Ingresa el código de 6 dígitos que enviamos a{' '}
              <strong className="text-[#FAFAFA] font-medium break-all">
                {targetEmail || 'tu correo registrado'}
              </strong>{' '}
              para confirmar la eliminación permanente.
            </p>

            {info && (
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-xs text-[#D4D4D8]">
                {info}
              </div>
            )}

            <div>
              <label
                htmlFor="delete-shop-otp"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Código de confirmación (6 dígitos)
              </label>
              <input
                id="delete-shop-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full px-4 py-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.12] text-center font-mono text-2xl font-bold tracking-[0.45em] text-[#FAFAFA] placeholder:text-[#9A9AA3]/40 focus:outline-none focus:border-red-500/60 transition"
              />
              <p className="mt-1.5 text-[11px] text-[#9A9AA3]">
                Revisa también tu carpeta de spam. Expira en 10 minutos (máx. 5 intentos).
              </p>
            </div>

            {error && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-200 font-medium">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={deleting || code.length !== 6}
              className="w-full min-h-[48px] px-5 rounded-full bg-red-600 hover:bg-red-500 text-white text-sm font-bold transition disabled:opacity-50"
            >
              {deleting ? 'Eliminando barbería...' : 'Eliminar barbería permanentemente'}
            </button>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                disabled={resending || cooldown > 0 || deleting}
                onClick={() => void handleSendCode(true)}
                className="min-h-[44px] flex-1 px-4 rounded-full bg-[#0B0B0D] hover:bg-white/[0.06] border border-white/[0.10] text-xs font-medium text-[#FAFAFA] transition disabled:opacity-50"
              >
                {resending
                  ? 'Reenviando...'
                  : cooldown > 0
                    ? `Reenviar código (${cooldown}s)`
                    : 'Reenviar código'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={onClose}
                className="min-h-[44px] px-5 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-xs font-semibold text-[#FAFAFA] transition disabled:opacity-50"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
