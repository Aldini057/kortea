import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Sparkles, User } from 'lucide-react';
import { apiRequest, setClientToken } from '../api.js';

interface ClientAuthRes {
  token: string;
}

export function ClientAuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function loginDemo() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<ClientAuthRes>('/api/client/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'cliente@kortea.mx', password: 'kortea123' })
      });
      setClientToken(res.token);
      navigate('/mis-citas');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo entrar al cliente demo.');
    } finally {
      setLoading(false);
    }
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
      setError(err instanceof Error ? err.message : 'Datos incorrectos.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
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
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2">
        <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
          <Sparkles className="w-4 h-4 text-amber-600" /> Probar como Cliente Demo (Diego Ramírez)
        </div>
        <p className="text-xs text-amber-900">
          Entra con 1 clic para ver confirmaciones de citas, contrapropuestas del barbero y el contador de visitas por barbería.
        </p>
        <button
          type="button"
          disabled={loading}
          onClick={loginDemo}
          className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-bold transition"
        >
          Entrar como Cliente Demo en 1 clic
        </button>
      </div>

      <div className="bg-white border border-stone-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <User className="w-5 h-5 text-amber-600" />
          <h1 className="text-xl font-bold text-stone-900">Mi Cuenta de Cliente</h1>
        </div>
        <p className="text-xs text-stone-500">
          Recibe confirmaciones cuando acepten tu cita, responde cambios de horario y acumula cortes en tus barberías favoritas.
        </p>

        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-stone-100">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              mode === 'login' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
            }`}
          >
            Ya tengo cuenta
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              mode === 'register' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
            }`}
          >
            Crear cuenta gratis
          </button>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Celular (10 dígitos) o Correo
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="3318429910 o cliente@kortea.mx"
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Contraseña</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            {error && <div className="text-xs text-red-600 font-medium">{error}</div>}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold"
            >
              {loading ? 'Entrando...' : 'Iniciar sesión'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Tu nombre completo</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ej. Luis Hernández"
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Celular (10 dígitos)</label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="33 1234 5678"
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Correo electrónico (opcional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Contraseña (mín. 6 caracteres)</label>
              <input
                type="password"
                required
                minLength={6}
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="••••••"
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            {error && <div className="text-xs text-red-600 font-medium">{error}</div>}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold"
            >
              {loading ? 'Creando cuenta...' : 'Crear mi cuenta de cliente'}
            </button>
          </form>
        )}

        <div className="text-center text-xs text-stone-500 pt-1">
          <Link to="/" className="underline hover:text-stone-900">
            Volver a buscar barberías en Guadalajara
          </Link>
        </div>
      </div>
    </div>
  );
}
