import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, Eye, EyeOff, Scissors, Sparkles } from 'lucide-react';
import { apiRequest, setAuthToken } from '../api.js';
import { ZMG_ZONES } from '../../shared/zmgZones.js';

interface AuthResponse {
  token: string;
}

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:outline-none focus:border-white/25 transition';

const SELECT_CLASS =
  'w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] focus:outline-none focus:border-white/25 transition cursor-pointer';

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

  const [showPassword, setShowPassword] = useState(false);
  const [demosOpen, setDemosOpen] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    setShowPassword(false);
  }, [mode]);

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
    if (!acceptedLegal) {
      setError('Debes aceptar los Términos y Condiciones y el Aviso de Privacidad para continuar.');
      return;
    }
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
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
        <form
          onSubmit={handleLogin}
          className="bg-[#141417] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-4"
        >
          <div className="space-y-1">
            <h1 className="font-display text-xl font-bold tracking-tight text-[#FAFAFA]">
              Acceso para Barberías y Estéticas
            </h1>
            <p className="text-xs text-[#9A9AA3]">
              Administra tus solicitudes, horarios y servicios desde un solo lugar.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">
              Correo o Celular (10 dígitos)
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
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-medium text-[#9A9AA3]">Contraseña</label>
              <a
                href="mailto:soporte@kortea.adgg.uk?subject=Recuperar%20contrase%C3%B1a%20Kortea&body=Hola%2C%20necesito%20ayuda%20para%20recuperar%20el%20acceso%20a%20mi%20cuenta%20en%20Kortea."
                className="text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] underline underline-offset-4 transition"
              >
                ¿Olvidaste tu contraseña?
              </a>
            </div>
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

          <div className="pt-2 border-t border-white/[0.08] space-y-2 text-center text-xs text-[#9A9AA3]">
            <div>
              ¿Aún no registras tu local?{' '}
              <Link
                to="/registro"
                className="font-semibold text-[#FAFAFA] underline underline-offset-4 hover:text-white transition"
              >
                Crea tu perfil gratis aquí
              </Link>
            </div>
            <div className="text-[11px]">
              ¿Atiendes una segunda silla?{' '}
              <Link
                to="/silla"
                className="font-semibold text-[#FAFAFA] underline underline-offset-4 hover:text-white transition"
              >
                Entra con tu PIN en /silla →
              </Link>
            </div>
          </div>
        </form>

        <div className="bg-[#141417]/70 border border-white/[0.08] rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setDemosOpen((prev) => !prev)}
            aria-expanded={demosOpen}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] transition cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5" />
              ¿Quieres probar antes? Ver demos
            </span>
            <ChevronDown
              aria-hidden="true"
              className={`w-4 h-4 transition-transform duration-200 ${demosOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {demosOpen && (
            <div className="px-5 pb-5 pt-1 space-y-3 border-t border-white/[0.08]">
              <p className="text-xs text-[#9A9AA3]">
                Prueba al instante el <strong className="text-[#FAFAFA]">Plan Pro ($150/mes)</strong> con Mi Tienda, productos en Caja y Sillas, o el <strong className="text-[#FAFAFA]">Plan Gratis ($0)</strong> con banner discreto.
              </p>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loginDemoAccount('demo@kortea.mx')}
                  className="w-full py-2.5 px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold tracking-tight transition disabled:opacity-60 cursor-pointer"
                >
                  Barbería Imperial (Demo Plan Pro — Tienda + Caja)
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loginDemoAccount('estetica@kortea.mx')}
                  className="w-full py-2.5 px-4 rounded-full bg-[#0B0B0D] hover:bg-white/[0.06] border border-white/[0.08] text-[#FAFAFA] text-xs font-semibold tracking-tight transition disabled:opacity-60 cursor-pointer"
                >
                  Estética Providencia (Demo Plan Gratis $0 — Banner)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleRegister}
      className="max-w-lg mx-auto bg-[#141417] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-4"
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Scissors className="w-5 h-5 text-[#9A9AA3]" />
          <h1 className="font-display text-xl font-bold tracking-tight text-[#FAFAFA]">
            Registra tu Barbería o Estética Gratis
          </h1>
        </div>
        <p className="text-xs text-[#9A9AA3]">
          Plan Gratis permanente ($0 MXN/mes): recibe solicitudes con tu aprobación manual, link directo y QR para tu espejo.
        </p>
      </div>

      {qrCode && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200">
          Vinculando automáticamente tu sticker físico QR <strong>#{qrCode}</strong> al terminar el registro.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="reg-shop-name"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            Nombre del negocio
          </label>
          <input
            id="reg-shop-name"
            name="shopName"
            type="text"
            autoComplete="organization"
            required
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="Ej. Barbería Los Reyes"
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label
            htmlFor="reg-category"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            Giro
          </label>
          <div className="relative">
            <select
              id="reg-category"
              name="category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="BARBERSHOP">Barbería</option>
              <option value="SALON">Estética / Salón</option>
              <option value="UNISEX">Unisex</option>
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9A9AA3]"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="reg-full-name"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            Tu nombre (Dueño)
          </label>
          <input
            id="reg-full-name"
            name="fullName"
            type="text"
            autoComplete="name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Ej. Roberto Silva"
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label
            htmlFor="reg-phone"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            WhatsApp del negocio (10 dígitos)
          </label>
          <input
            id="reg-phone"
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
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="reg-municipality"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            Municipio (ZMG)
          </label>
          <div className="relative">
            <select
              id="reg-municipality"
              name="municipality"
              value={municipality}
              onChange={(e) => {
                const m = e.target.value;
                setMunicipality(m);
                const first = ZMG_ZONES.find((z) => z.municipality === m)?.neighborhoods[0] || '';
                setNeighborhood(first);
              }}
              className={SELECT_CLASS}
            >
              {ZMG_ZONES.map((z) => (
                <option key={z.municipality} value={z.municipality}>
                  {z.municipality}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9A9AA3]"
            />
          </div>
        </div>
        <div>
          <label
            htmlFor="reg-neighborhood"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            Colonia / Zona
          </label>
          <div className="relative">
            <select
              id="reg-neighborhood"
              name="neighborhood"
              value={neighborhood}
              onChange={(e) => setNeighborhood(e.target.value)}
              className={SELECT_CLASS}
            >
              {neighborhoods.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9A9AA3]"
            />
          </div>
        </div>
      </div>

      <div>
        <label
          htmlFor="reg-address"
          className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
        >
          Calle y número
        </label>
        <input
          id="reg-address"
          name="addressLine"
          type="text"
          autoComplete="street-address"
          required
          value={addressLine}
          onChange={(e) => setAddressLine(e.target.value)}
          placeholder="Ej. Av. Revolución 1540, Olímpica"
          className={INPUT_CLASS}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label
            htmlFor="reg-email"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            Correo electrónico
          </label>
          <input
            id="reg-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
            className={INPUT_CLASS}
          />
        </div>
        <div>
          <label
            htmlFor="reg-password"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            Contraseña (mín. 8)
          </label>
          <div className="relative">
            <input
              id="reg-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
        </div>
      </div>

      {!qrFromUrl && (
        <div>
          <label
            htmlFor="reg-qr-code"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            ¿Te dieron un código QR físico? Ingrésalo aquí (opcional)
          </label>
          <input
            id="reg-qr-code"
            name="qrCode"
            type="text"
            value={qrCode}
            onChange={(e) => setQrCode(e.target.value)}
            placeholder="Ej. 005 (déjalo vacío para asignarte uno automático)"
            className={INPUT_CLASS}
          />
        </div>
      )}

      <label
        htmlFor="reg-accepted-legal"
        className="flex items-start gap-2.5 text-xs text-[#9A9AA3] leading-relaxed cursor-pointer select-none pt-1"
      >
        <input
          id="reg-accepted-legal"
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
        {loading ? 'Creando tu perfil...' : 'Crear mi negocio en Kortea'}
      </button>

      <div className="text-center text-xs text-[#9A9AA3]">
        ¿Ya tienes cuenta?{' '}
        <Link
          to="/acceso"
          className="font-semibold text-[#FAFAFA] underline underline-offset-4 hover:text-white transition"
        >
          Inicia sesión aquí
        </Link>
      </div>
    </form>
  );
}
