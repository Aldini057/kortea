import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Sparkles, Scissors } from 'lucide-react';
import { apiRequest, setAuthToken } from '../api.js';
import { ZMG_ZONES } from '../../shared/zmgZones.js';

interface AuthResponse {
  token: string;
}

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const qrFromUrl = searchParams.get('qr') || '';

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [fullName, setFullName] = useState('');
  const [shopName, setShopName] = useState('');
  const [category, setCategory] = useState('BARBERSHOP');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [municipality, setMunicipality] = useState('Guadalajara');
  const [neighborhood, setNeighborhood] = useState('Chapultepec / Americana');
  const [addressLine, setAddressLine] = useState('');
  const [qrCode, setQrCode] = useState(qrFromUrl);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const neighborhoods =
    ZMG_ZONES.find((z) => z.municipality === municipality)?.neighborhoods || [];

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password })
      });
      setAuthToken(res.token);
      navigate('/panel');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos iniciar sesión.');
    } finally {
      setLoading(false);
    }
  }

  async function loginDemoAccount(emailIdentifier: string) {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: emailIdentifier, password: 'kortea123' })
      });
      setAuthToken(res.token);
      navigate('/panel');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al entrar al demo.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          shopName,
          category,
          phone,
          email,
          password,
          municipality,
          neighborhood,
          addressLine,
          qrCode
        })
      });
      setAuthToken(res.token);
      navigate('/panel');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al registrar tu negocio.');
    } finally {
      setLoading(false);
    }
  }

  if (mode === 'login') {
    return (
      <div className="max-w-md mx-auto space-y-4">
        <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#FFFFFF]">
            <Sparkles className="w-4 h-4 text-[#A1A1AA]" /> Entrar a Demostraciones en 1 clic
          </div>
          <p className="text-xs text-[#A1A1AA]">
            Prueba al instante el <strong className="text-[#FFFFFF]">Plan Pro ($150/mes)</strong> con Mi Tienda, productos en Caja y Sillas, o el <strong className="text-[#FFFFFF]">Plan Gratis ($0)</strong> con banner discreto.
          </p>
          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loginDemoAccount('demo@kortea.mx')}
              className="w-full py-2.5 px-3 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-xs font-bold transition"
            >
              Barbería Imperial (Demo Plan Pro — Tienda + Caja)
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loginDemoAccount('estetica@kortea.mx')}
              className="w-full py-2 px-3 rounded-xl bg-[#1E1E24] hover:bg-[#2C2C35] border border-[#2C2C35] text-[#FFFFFF] text-xs font-semibold transition"
            >
              Estética Providencia (Demo Plan Gratis $0 — Banner)
            </button>
          </div>
          <div className="text-[11px] text-[#A1A1AA] pt-0.5">
            ¿Atiendes una segunda silla?{' '}
            <Link to="/silla" className="font-bold text-[#FFFFFF] underline">
              Entra con tu PIN en /silla →
            </Link>
          </div>
        </div>

        <form onSubmit={handleLogin} className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-6 shadow-sm space-y-4">
          <h1 className="text-xl font-bold text-[#FFFFFF]">Acceso para Barberías y Estéticas</h1>

          <div>
            <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Correo o Celular (10 dígitos)</label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="demo@kortea.mx o 3314001122"
              className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Contraseña</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA]"
            />
          </div>

          {error && <div className="text-xs text-red-400 font-medium">{error}</div>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-sm font-semibold transition"
          >
            {loading ? 'Entrando...' : 'Iniciar sesión'}
          </button>

          <div className="text-center text-xs text-[#A1A1AA]">
            ¿Aún no registras tu local?{' '}
            <Link to="/registro" className="font-bold text-[#FFFFFF] underline">
              Crea tu perfil gratis aquí
            </Link>
          </div>
        </form>
      </div>
    );
  }

  return (
    <form onSubmit={handleRegister} className="max-w-lg mx-auto bg-[#141418] border border-[#2C2C35] rounded-2xl p-6 shadow-sm space-y-4">
      <div className="flex items-center gap-2">
        <Scissors className="w-5 h-5 text-[#A1A1AA]" />
        <h1 className="text-xl font-bold text-[#FFFFFF]">Registra tu Barbería o Estética Gratis</h1>
      </div>
      <p className="text-xs text-[#A1A1AA]">
        Plan Gratis permanente ($0 MXN/mes): recibe solicitudes con tu aprobación manual, link directo y QR para tu espejo.
      </p>

      {qrCode && (
        <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-700/60 text-xs text-emerald-300">
          Vinculando automáticamente tu sticker físico QR <strong>#{qrCode}</strong> al terminar el registro.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Nombre del negocio</label>
          <input
            type="text"
            required
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="Ej. Barbería Los Reyes"
            className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Giro</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] focus:outline-none focus:border-[#A1A1AA]"
          >
            <option value="BARBERSHOP">Barbería</option>
            <option value="SALON">Estética / Salón</option>
            <option value="UNISEX">Unisex</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Tu nombre (Dueño)</label>
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Ej. Roberto Silva"
            className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#A1A1AA] mb-1">WhatsApp del negocio (10 dígitos)</label>
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="33 1234 5678"
            className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Municipio (ZMG)</label>
          <select
            value={municipality}
            onChange={(e) => {
              const m = e.target.value;
              setMunicipality(m);
              const first = ZMG_ZONES.find((z) => z.municipality === m)?.neighborhoods[0] || '';
              setNeighborhood(first);
            }}
            className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] focus:outline-none focus:border-[#A1A1AA]"
          >
            {ZMG_ZONES.map((z) => (
              <option key={z.municipality} value={z.municipality}>
                {z.municipality}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Colonia / Zona</label>
          <select
            value={neighborhood}
            onChange={(e) => setNeighborhood(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] focus:outline-none focus:border-[#A1A1AA]"
          >
            {neighborhoods.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Calle y número</label>
        <input
          type="text"
          required
          value={addressLine}
          onChange={(e) => setAddressLine(e.target.value)}
          placeholder="Ej. Av. Revolución 1540, Olímpica"
          className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA]"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Correo electrónico</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
            className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Contraseña (mín. 6)</label>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••"
            className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA]"
          />
        </div>
      </div>

      {!qrFromUrl && (
        <div>
          <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
            Código de sticker QR (Opcional, ej. 005)
          </label>
          <input
            type="text"
            value={qrCode}
            onChange={(e) => setQrCode(e.target.value)}
            placeholder="Déjalo vacío para asignarte uno automático"
            className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA]"
          />
        </div>
      )}

      {error && <div className="text-xs text-red-400 font-medium">{error}</div>}

      <button
        type="submit"
        disabled={loading}
        className="w-full py-3 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-sm font-semibold transition"
      >
        {loading ? 'Creando tu perfil...' : 'Crear mi Barbería en Kortea'}
      </button>

      <div className="text-center text-xs text-[#A1A1AA]">
        ¿Ya tienes cuenta?{' '}
        <Link to="/acceso" className="font-bold text-[#FFFFFF] underline">
          Inicia sesión aquí
        </Link>
      </div>
    </form>
  );
}
