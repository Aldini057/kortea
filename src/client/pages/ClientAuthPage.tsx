import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, KeyRound, Mail, User } from 'lucide-react';
import { ApiError, apiRequest, setClientToken } from '../api.js';
import { isStrongPassword, PASSWORD_POLICY_ERROR } from '../../shared/password.js';
import { PasswordChecklist } from '../../components/PasswordChecklist.js';

interface ClientAuthRes {
  token: string;
}

interface OtpResponse {
  ok: boolean;
  message?: string;
  cooldownSeconds?: number;
}

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:outline-none focus:border-white/25 transition';

const OTP_INPUT_CLASS =
  'w-full px-4 py-3 rounded-xl bg-[#0B0B0D] border border-white/[0.12] text-center font-mono text-2xl font-bold tracking-[0.35em] text-[#FAFAFA] placeholder:text-[#9A9AA3]/40 focus:outline-none focus:border-white/30 transition';

const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmailFormat(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 254 && EMAIL_FORMAT_RE.test(trimmed);
}

export function ClientAuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loginView, setLoginView] = useState<'login' | 'forgot-request' | 'forgot-confirm'>('login');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetInfo, setResetInfo] = useState('');
  const [loginNotice, setLoginNotice] = useState('');
  const [resetCooldown, setResetCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResetCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resetCooldown]);

  function switchMode(nextMode: 'login' | 'register') {
    setMode(nextMode);
    setLoginView('login');
    setError('');
    setLoginNotice('');
    setResetInfo('');
    setShowPassword(false);
    setShowNewPassword(false);
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setLoginNotice('');
    try {
      const res = await apiRequest<ClientAuthRes>('/api/client/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password })
      });
      setClientToken(res.token);
      navigate('/mis-citas');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Celular/correo o contraseña incorrectos.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    if (!isStrongPassword(regPassword)) {
      setError(PASSWORD_POLICY_ERROR);
      return;
    }
    if (!acceptedLegal) {
      setError('Debes aceptar los Términos y Condiciones y el Aviso de Privacidad.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<ClientAuthRes>('/api/client/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          phone,
          email: email.trim() || undefined,
          password: regPassword
        })
      });
      setClientToken(res.token);
      navigate('/mis-citas');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear tu cuenta.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSendResetCode(isResend = false) {
    const cleanEmail = resetEmail.trim().toLowerCase();
    if (!isValidEmailFormat(cleanEmail)) {
      setError('Ingresa un correo electrónico válido.');
      return;
    }

    if (isResend) setResending(true);
    else setLoading(true);
    setError('');
    setResetInfo('');

    try {
      const res = await apiRequest<OtpResponse>('/api/auth/client/send-code', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          purpose: 'reset_client_password'
        })
      });
      setResetEmail(cleanEmail);
      setLoginView('forgot-confirm');
      setResetCode('');
      setResetCooldown(res.cooldownSeconds ?? 60);
      setResetInfo(
        res.message ||
          'Si el correo está registrado en una cuenta de cliente, recibirás un código de 6 dígitos en unos momentos.'
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 429 && err.retryAfterSeconds) {
        setResetEmail(cleanEmail);
        setLoginView('forgot-confirm');
        setResetCooldown(err.retryAfterSeconds);
        setError(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : 'No pudimos solicitar el código de recuperación.'
        );
      }
    } finally {
      if (isResend) setResending(false);
      else setLoading(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(resetCode)) {
      setError('Ingresa el código numérico de 6 dígitos.');
      return;
    }
    if (!isStrongPassword(newPassword)) {
      setError(PASSWORD_POLICY_ERROR);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const cleanEmail = resetEmail.trim().toLowerCase();
      const res = await apiRequest<OtpResponse>('/api/auth/client/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          code: resetCode,
          newPassword
        })
      });
      setLoginView('login');
      setIdentifier(cleanEmail);
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setShowNewPassword(false);
      setResetInfo('');
      setResetCooldown(0);
      setLoginNotice(
        res.message || 'Tu contraseña se actualizó correctamente. Ya puedes iniciar sesión.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos actualizar tu contraseña.');
    } finally {
      setLoading(false);
    }
  }

  if (mode === 'login' && loginView === 'forgot-request') {
    return (
      <div className="max-w-md mx-auto space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendResetCode(false);
          }}
          className="bg-[#141417] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-4"
        >
          <button
            type="button"
            onClick={() => {
              setLoginView('login');
              setError('');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver a iniciar sesión
          </button>

          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="w-5 h-5 text-[#9A9AA3]" />
              <h1 className="font-display text-xl font-bold tracking-tight text-[#FAFAFA]">
                Recuperar contraseña
              </h1>
            </div>
            <p className="text-xs text-[#9A9AA3]">
              Te enviaremos un código de 6 dígitos al correo de tu cuenta de cliente. Expira en 10 minutos.
            </p>
          </div>

          <div>
            <label
              htmlFor="client-reset-email"
              className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
            >
              Correo electrónico
            </label>
            <input
              id="client-reset-email"
              name="resetEmail"
              type="email"
              autoComplete="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="tu@correo.com"
              className={INPUT_CLASS}
            />
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-200 font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold tracking-tight transition disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Enviando código...' : 'Enviar código'}
          </button>
        </form>
      </div>
    );
  }

  if (mode === 'login' && loginView === 'forgot-confirm') {
    return (
      <div className="max-w-md mx-auto space-y-4">
        <form
          onSubmit={handleResetPassword}
          className="bg-[#141417] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-4"
        >
          <button
            type="button"
            onClick={() => {
              setLoginView('forgot-request');
              setError('');
              setResetInfo('');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Cambiar correo
          </button>

          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#9A9AA3]" />
              <h1 className="font-display text-xl font-bold tracking-tight text-[#FAFAFA]">
                Crea tu nueva contraseña
              </h1>
            </div>
            <p className="text-xs text-[#9A9AA3]">
              Ingresa el código de 6 dígitos enviado a{' '}
              <strong className="text-[#FAFAFA] font-medium">{resetEmail}</strong> y elige tu nueva contraseña.
            </p>
          </div>

          {resetInfo && (
            <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-xs text-[#D4D4D8]">
              {resetInfo}
            </div>
          )}

          <div>
            <label
              htmlFor="client-reset-code"
              className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
            >
              Código de 6 dígitos
            </label>
            <input
              id="client-reset-code"
              name="resetCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={resetCode}
              onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className={OTP_INPUT_CLASS}
            />
          </div>

          <div>
            <label
              htmlFor="client-reset-new-password"
              className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
            >
              Nueva contraseña
            </label>
            <div className="relative">
              <input
                id="client-reset-new-password"
                name="newPassword"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className={`${INPUT_CLASS} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                aria-label={showNewPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                aria-pressed={showNewPassword}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9A9AA3] hover:text-[#FAFAFA] transition cursor-pointer"
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <PasswordChecklist password={newPassword} />
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-200 font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || resetCode.length !== 6}
            className="w-full py-3 px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold tracking-tight transition disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Actualizando...' : 'Actualizar contraseña'}
          </button>

          <button
            type="button"
            disabled={resending || resetCooldown > 0}
            onClick={() => void handleSendResetCode(true)}
            className="w-full py-2.5 px-4 rounded-full bg-[#0B0B0D] hover:bg-white/[0.06] border border-white/[0.08] text-xs font-medium text-[#FAFAFA] transition disabled:opacity-50 cursor-pointer"
          >
            {resending
              ? 'Reenviando...'
              : resetCooldown > 0
                ? `Reenviar código (${resetCooldown}s)`
                : 'Reenviar código'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto space-y-4">
      <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <User className="w-5 h-5 text-[#9A9AA3]" />
            <h1 className="font-display text-xl font-bold tracking-tight text-[#FAFAFA]">
              Mi Cuenta de Cliente
            </h1>
          </div>
          <p className="text-xs text-[#9A9AA3]">
            Recibe confirmaciones cuando acepten tu cita, responde cambios de horario y acumula cortes en tus barberías favoritas.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0B0D] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              mode === 'login'
                ? 'bg-[#1C1C21] text-[#FAFAFA]'
                : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
            }`}
          >
            Ya tengo cuenta
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            className={`py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              mode === 'register'
                ? 'bg-[#1C1C21] text-[#FAFAFA]'
                : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
            }`}
          >
            Crear cuenta gratis
          </button>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            {loginNotice && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-200 font-medium">
                {loginNotice}
              </div>
            )}
            <div>
              <label
                htmlFor="client-login-identifier"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Celular (10 dígitos) o Correo
              </label>
              <input
                id="client-login-identifier"
                name="identifier"
                type="text"
                autoComplete="email"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="tu@correo.com o 33 1234 5678"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="client-login-password"
                  className="text-xs font-medium text-[#9A9AA3]"
                >
                  Contraseña
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const candidate = identifier.trim().toLowerCase();
                    if (candidate.includes('@')) setResetEmail(candidate);
                    setError('');
                    setLoginNotice('');
                    setLoginView('forgot-request');
                  }}
                  className="text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] underline underline-offset-4 transition cursor-pointer"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>
              <div className="relative">
                <input
                  id="client-login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  className={`${INPUT_CLASS} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  aria-pressed={showPassword}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9A9AA3] hover:text-[#FAFAFA] transition cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            {error && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-200 font-medium">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold tracking-tight transition disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Entrando...' : 'Iniciar sesión'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-4">
            <div>
              <label
                htmlFor="client-reg-full-name"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Tu nombre completo
              </label>
              <input
                id="client-reg-full-name"
                name="fullName"
                type="text"
                autoComplete="name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ej. Luis Hernández"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label
                htmlFor="client-reg-phone"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Celular (10 dígitos)
              </label>
              <input
                id="client-reg-phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="33 1234 5678"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label
                htmlFor="client-reg-email"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Correo electrónico (opcional)
              </label>
              <input
                id="client-reg-email"
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label
                htmlFor="client-reg-password"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Contraseña
              </label>
              <div className="relative">
                <input
                  id="client-reg-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`${INPUT_CLASS} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  aria-pressed={showPassword}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9A9AA3] hover:text-[#FAFAFA] transition cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <PasswordChecklist password={regPassword} />
            </div>

            <label
              htmlFor="client-accepted-legal"
              className="flex items-start gap-2.5 text-xs text-[#9A9AA3] leading-relaxed cursor-pointer select-none pt-1"
            >
              <input
                id="client-accepted-legal"
                name="acceptedLegal"
                type="checkbox"
                required
                checked={acceptedLegal}
                onChange={(e) => setAcceptedLegal(e.target.checked)}
                className="mt-0.5 rounded accent-[#FFFFFF] w-4 h-4 bg-[#0B0B0D] border-white/20 shrink-0 cursor-pointer"
              />
              <span>
                Acepto los{' '}
                <Link
                  to="/terminos"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#FAFAFA] font-medium underline underline-offset-4 hover:text-white transition"
                >
                  Términos y Condiciones
                </Link>{' '}
                y el{' '}
                <Link
                  to="/privacidad"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#FAFAFA] font-medium underline underline-offset-4 hover:text-white transition"
                >
                  Aviso de Privacidad
                </Link>
              </span>
            </label>

            {error && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-200 font-medium">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold tracking-tight transition disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Creando cuenta...' : 'Crear mi cuenta de cliente'}
            </button>
          </form>
        )}

        <div className="pt-2 border-t border-white/[0.08] text-center text-xs text-[#9A9AA3]">
          <Link
            to="/"
            className="font-medium text-[#9A9AA3] hover:text-[#FAFAFA] underline underline-offset-4 transition"
          >
            Volver a Explorar
          </Link>
        </div>
      </div>
    </div>
  );
}
