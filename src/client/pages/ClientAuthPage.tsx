import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, User } from 'lucide-react';
import { apiRequest, setClientToken } from '../api.js';
import { isStrongPassword, PASSWORD_POLICY_ERROR } from '../../shared/password.js';
import { PasswordChecklist } from '../../components/PasswordChecklist.js';

interface ClientAuthRes {
  token: string;
}

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:outline-none focus:border-white/25 transition';

export function ClientAuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function switchMode(nextMode: 'login' | 'register') {
    setMode(nextMode);
    setError('');
    setShowPassword(false);
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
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
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">
                Celular (10 dígitos) o Correo
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="tu@correo.com o 33 1234 5678"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">Contraseña</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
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
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">
                Tu nombre completo
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ej. Luis Hernández"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">
                Celular (10 dígitos)
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="33 1234 5678"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">
                Correo electrónico (opcional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">
                Contraseña
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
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
