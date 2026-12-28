import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  Phone,
  QrCode,
  Scissors,
  ShieldCheck,
  Store
} from 'lucide-react';
import { ApiError, apiRequest, setAuthToken } from '../api.js';
import { matchZmgNeighborhood, ZMG_ZONES } from '../../shared/zmgZones.js';
import { extractFirstUrl, isAllowedGoogleMapsUrl } from '../../shared/geo.js';
import { isStrongPassword, PASSWORD_POLICY_ERROR } from '../../shared/password.js';
import { isLaunchProPromoActive } from '../../shared/promo.js';
import { PasswordChecklist } from '../../components/PasswordChecklist.js';

interface AuthResponse {
  token: string;
  shop?: {
    id: string;
    slug: string;
    name: string;
    planTier?: string;
    onboardingCompleted?: boolean;
    onboarding_completed?: number;
  };
}

interface OtpResponse {
  ok: boolean;
  message: string;
  cooldownSeconds?: number;
}

interface ClaimShopSummary {
  id: string;
  slug: string;
  name: string;
  category: string;
  municipality: string;
  neighborhood: string;
  addressLine: string;
  phoneWhatsapp: string;
}

interface ClaimLookupResponse {
  ok: boolean;
  codeVerified: boolean;
  shop: ClaimShopSummary;
}

const CLAIM_CATEGORY_LABELS: Record<string, string> = {
  BARBERSHOP: 'Barbería',
  SALON: 'Estética / Salón',
  UNISEX: 'Unisex'
};

interface ResolvedMapsLink {
  ok?: boolean;
  name?: string;
  address?: string;
  neighborhood?: string;
  municipality?: string | null;
  lat: number;
  lng: number;
  mapsUrl: string;
  warning?: string;
}

const INPUT_CLASS =
  'w-full px-3.5 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:outline-none focus:border-white/25 transition';

const SELECT_CLASS =
  'w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] focus:outline-none focus:border-white/25 transition cursor-pointer';

const OTP_INPUT_CLASS =
  'w-full px-4 py-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.12] text-center font-mono text-2xl font-bold tracking-[0.45em] text-[#FAFAFA] placeholder:text-[#9A9AA3]/40 focus:outline-none focus:border-white/35 transition';

function normalizePhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) return digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) return digits.slice(3);
  return digits.slice(-10);
}

function isValidEmailFormat(email: string): boolean {
  return email.length > 0 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const qrFromUrl = searchParams.get('qr') || '';
  const claimFromUrl = (searchParams.get('claim') || '').trim();
  const showLaunchProPromo = isLaunchProPromoActive();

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
  const [mapsUrl, setMapsUrl] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [mapsResolving, setMapsResolving] = useState(false);
  const [mapsStatus, setMapsStatus] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const lastResolvedUrlRef = useRef('');
  const [qrCode, setQrCode] = useState(qrFromUrl);

  // Claim invite mode state
  const [claimMode, setClaimMode] = useState(() => mode === 'register' && Boolean(claimFromUrl));
  const [claimQuery, setClaimQuery] = useState('');
  const [claimCode, setClaimCode] = useState('');
  const [claimShop, setClaimShop] = useState<ClaimShopSummary | null>(null);
  const [claimCodeVerified, setClaimCodeVerified] = useState(false);
  const [claimLookingUp, setClaimLookingUp] = useState(false);
  const [claimLookupError, setClaimLookupError] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);

  const [registerStep, setRegisterStep] = useState<'form' | 'verify'>('form');
  const [otpCode, setOtpCode] = useState('');
  const [registerCooldown, setRegisterCooldown] = useState(0);
  const [registerInfo, setRegisterInfo] = useState('');
  const [resending, setResending] = useState(false);

  const [loginView, setLoginView] = useState<'login' | 'forgot-request' | 'forgot-confirm'>('login');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetCooldown, setResetCooldown] = useState(0);
  const [loginNotice, setLoginNotice] = useState('');
  const [resetInfo, setResetInfo] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    setShowPassword(false);
    setShowNewPassword(false);
    setRegisterStep('form');
    setOtpCode('');
    setRegisterInfo('');
    setRegisterCooldown(0);
    setResending(false);
    setLoginView('login');
    setResetCode('');
    setNewPassword('');
    setResetInfo('');
    setResetCooldown(0);
    setLoginNotice('');
    setMapsStatus(null);
    if (mode === 'register' && claimFromUrl) {
      setClaimMode(true);
    } else if (mode !== 'register') {
      setClaimMode(false);
    }
  }, [mode, claimFromUrl]);

  useEffect(() => {
    if (mode !== 'register' || !claimFromUrl) return;
    let active = true;
    setClaimMode(true);
    setClaimLookingUp(true);
    setClaimLookupError('');
    setClaimShop(null);
    setClaimCodeVerified(false);

    void apiRequest<ClaimLookupResponse>('/api/auth/claim-lookup', {
      method: 'POST',
      body: JSON.stringify({ slug: claimFromUrl })
    })
      .then((res) => {
        if (!active) return;
        setClaimShop(res.shop);
        setClaimCodeVerified(Boolean(res.codeVerified));
      })
      .catch((err) => {
        if (!active) return;
        setClaimLookupError(
          err instanceof Error
            ? err.message
            : 'No pudimos cargar el perfil de invitación. Ingresa tu código de invitación manualmente.'
        );
      })
      .finally(() => {
        if (active) setClaimLookingUp(false);
      });

    return () => {
      active = false;
    };
  }, [mode, claimFromUrl]);

  useEffect(() => {
    if (registerCooldown <= 0 && resetCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setRegisterCooldown((prev) => (prev > 0 ? prev - 1 : 0));
      setResetCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [registerCooldown > 0, resetCooldown > 0]);

  const neighborhoods =
    ZMG_ZONES.find((z) => z.municipality === municipality)?.neighborhoods || [];

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setLoginNotice('');
    try {
      const res = await apiRequest<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password })
      });
      const isOnboardingPending =
        res.shop?.onboardingCompleted === false ||
        (res.shop?.onboarding_completed !== undefined &&
          Number(res.shop.onboarding_completed) === 0);
      const onboardingDone = !isOnboardingPending;
      setAuthToken(
        res.token,
        res.shop
          ? {
              id: res.shop.id,
              slug: res.shop.slug,
              name: res.shop.name,
              isClosedRestOfToday: false,
              logoUrl: null,
              onboardingCompleted: onboardingDone,
              onboarding_completed: onboardingDone ? 1 : 0
            }
          : undefined
      );
      navigate(onboardingDone ? '/panel' : '/panel/bienvenida', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Correo/celular o contraseña incorrectos.');
    } finally {
      setLoading(false);
    }
  }

  async function resolveMapsLink(overrideUrl?: string) {
    const target = (overrideUrl ?? mapsUrl).trim();
    if (!target || mapsResolving) return;
    const extractedUrl = extractFirstUrl(target);
    if (!extractedUrl || !isAllowedGoogleMapsUrl(extractedUrl)) {
      setMapsStatus({
        type: 'warn',
        text: 'Pega un enlace válido de Google Maps (maps.app.goo.gl, goo.gl/maps o google.com/maps).'
      });
      return;
    }

    setMapsResolving(true);
    setMapsStatus(null);
    lastResolvedUrlRef.current = extractedUrl;
    try {
      const res = await apiRequest<ResolvedMapsLink>('/api/public/resolve-maps-link', {
        method: 'POST',
        body: JSON.stringify({ url: target })
      });
      if (res.mapsUrl) setMapsUrl(res.mapsUrl);
      if (Number.isFinite(res.lat) && Number.isFinite(res.lng)) {
        setLatitude(res.lat);
        setLongitude(res.lng);
      }
      const targetMunicipality = res.municipality || municipality;
      if (res.municipality) {
        setMunicipality(res.municipality);
      }
      if (res.neighborhood) {
        setNeighborhood(matchZmgNeighborhood(targetMunicipality, res.neighborhood));
      } else if (res.municipality && res.municipality !== municipality) {
        const first =
          ZMG_ZONES.find((z) => z.municipality === res.municipality)?.neighborhoods[0] || '';
        setNeighborhood(first);
      }
      if (res.address) {
        setAddressLine(res.address);
      }
      if (res.name && !shopName.trim()) {
        setShopName(res.name);
      }
      setMapsStatus(
        res.warning
          ? { type: 'warn', text: res.warning }
          : { type: 'ok', text: 'Ubicación detectada. Revisa y ajusta si lo necesitas.' }
      );
    } catch (err) {
      setMapsStatus({
        type: 'warn',
        text:
          err instanceof Error
            ? err.message
            : 'No pudimos detectar la dirección de ese link. Puedes llenar tu ubicación manualmente.'
      });
    } finally {
      setMapsResolving(false);
    }
  }

  async function handleClaimLookup() {
    const q = claimQuery.trim();
    if (!q) {
      setClaimLookupError('Ingresa tu código de invitación (ej. KRT482) o el enlace/slug de tu QR.');
      return;
    }
    setClaimLookingUp(true);
    setClaimLookupError('');
    setError('');
    try {
      const res = await apiRequest<ClaimLookupResponse>('/api/auth/claim-lookup', {
        method: 'POST',
        body: JSON.stringify({ query: q })
      });
      setClaimShop(res.shop);
      if (res.codeVerified) {
        setClaimCode(q.toUpperCase().replace(/[^A-Z0-9]/g, ''));
        setClaimCodeVerified(true);
      } else {
        setClaimCodeVerified(false);
      }
    } catch (err) {
      setClaimLookupError(
        err instanceof Error ? err.message : 'No encontramos un negocio con ese código o enlace.'
      );
    } finally {
      setClaimLookingUp(false);
    }
  }

  async function handleVerifyClaimCodeInline() {
    const cleanCode = claimCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!claimShop || cleanCode.length < 4) return;
    setClaimLookingUp(true);
    setClaimLookupError('');
    try {
      const res = await apiRequest<ClaimLookupResponse>('/api/auth/claim-lookup', {
        method: 'POST',
        body: JSON.stringify({ slug: claimShop.slug, claimCode: cleanCode })
      });
      setClaimCode(cleanCode);
      setClaimCodeVerified(Boolean(res.codeVerified));
    } catch (err) {
      setClaimCodeVerified(false);
      setClaimLookupError(err instanceof Error ? err.message : 'Código de invitación inválido.');
    } finally {
      setClaimLookingUp(false);
    }
  }

  async function handleSendClaimCode(isResend = false) {
    const cleanEmail = email.trim().toLowerCase();
    const cleanClaimCode = claimCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (!isResend) {
      if (!claimShop) {
        setError('Primero busca tu negocio con el código de invitación o el enlace de tu QR.');
        return;
      }
      if (!cleanClaimCode) {
        setError('Ingresa el código de invitación de 6 caracteres de tu tarjeta (ej. KRT482).');
        return;
      }
      if (!fullName.trim()) {
        setError('Ingresa tu nombre completo como dueño del negocio.');
        return;
      }
      if (!isValidEmailFormat(cleanEmail)) {
        setError('Ingresa un correo electrónico válido.');
        return;
      }
      if (!isStrongPassword(password)) {
        setError(PASSWORD_POLICY_ERROR);
        return;
      }
      if (!acceptedLegal) {
        setError('Debes aceptar los Términos y Condiciones y el Aviso de Privacidad para continuar.');
        return;
      }
    }

    if (isResend) setResending(true);
    else setLoading(true);
    setError('');
    setClaimLookupError('');
    setRegisterInfo('');

    try {
      const res = await apiRequest<OtpResponse>('/api/auth/owner/send-code', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          purpose: 'register',
          claimSlug: claimShop?.slug,
          claimCode: cleanClaimCode
        })
      });
      setEmail(cleanEmail);
      setClaimCode(cleanClaimCode);
      setClaimCodeVerified(true);
      setRegisterStep('verify');
      setOtpCode('');
      setRegisterCooldown(res.cooldownSeconds ?? 60);
      setRegisterInfo('Enviamos un código de 6 dígitos a tu correo. Expira en 10 minutos.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 429 && err.retryAfterSeconds) {
        setEmail(cleanEmail);
        setClaimCode(cleanClaimCode);
        setRegisterStep('verify');
        setRegisterCooldown(err.retryAfterSeconds);
        setRegisterInfo('Ya tienes un código reciente enviado a tu correo. Ingrésalo o espera para reenviar.');
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'No pudimos enviar el código de verificación.');
      }
    } finally {
      if (isResend) setResending(false);
      else setLoading(false);
    }
  }

  async function handleSendRegisterCode(isResend = false) {
    const cleanEmail = email.trim().toLowerCase();
    const normalizedPhone = normalizePhoneDigits(phone);

    if (!isResend) {
      if (!acceptedLegal) {
        setError('Debes aceptar los Términos y Condiciones y el Aviso de Privacidad para continuar.');
        return;
      }
      if (normalizedPhone.length !== 10) {
        setError('Ingresa un número de WhatsApp válido a 10 dígitos.');
        return;
      }
      if (!isValidEmailFormat(cleanEmail)) {
        setError('Ingresa un correo electrónico válido.');
        return;
      }
      if (!isStrongPassword(password)) {
        setError(PASSWORD_POLICY_ERROR);
        return;
      }
    }

    if (isResend) setResending(true);
    else setLoading(true);
    setError('');
    setRegisterInfo('');

    try {
      const res = await apiRequest<OtpResponse>('/api/auth/owner/send-code', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          purpose: 'register',
          phone: normalizedPhone
        })
      });
      setEmail(cleanEmail);
      setRegisterStep('verify');
      setOtpCode('');
      setRegisterCooldown(res.cooldownSeconds ?? 60);
      setRegisterInfo('Enviamos un código de 6 dígitos a tu correo. Expira en 10 minutos.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 429 && err.retryAfterSeconds) {
        setEmail(cleanEmail);
        setRegisterStep('verify');
        setRegisterCooldown(err.retryAfterSeconds);
        setRegisterInfo('Ya tienes un código reciente enviado a tu correo. Ingrésalo o espera para reenviar.');
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'No pudimos enviar el código de verificación.');
      }
    } finally {
      if (isResend) setResending(false);
      else setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    if (claimMode) {
      await handleSendClaimCode(false);
    } else {
      await handleSendRegisterCode(false);
    }
  }

  async function handleConfirmRegister(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(otpCode)) {
      setError('Ingresa el código numérico de 6 dígitos enviado a tu correo.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const cleanEmail = email.trim().toLowerCase();
      const res = claimMode
        ? await apiRequest<AuthResponse>('/api/auth/claim-shop', {
            method: 'POST',
            body: JSON.stringify({
              slug: claimShop?.slug,
              claimCode: claimCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''),
              fullName,
              email: cleanEmail,
              password,
              verificationCode: otpCode
            })
          })
        : await apiRequest<AuthResponse>('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({
              fullName,
              shopName,
              category,
              phone,
              email: cleanEmail,
              password,
              verificationCode: otpCode,
              municipality,
              neighborhood,
              addressLine,
              mapsUrl: mapsUrl.trim() || undefined,
              latitude,
              longitude,
              qrCode
            })
          });
      setAuthToken(
        res.token,
        res.shop
          ? {
              id: res.shop.id,
              slug: res.shop.slug,
              name: res.shop.name,
              isClosedRestOfToday: false,
              logoUrl: null,
              onboardingCompleted: false,
              onboarding_completed: 0
            }
          : undefined
      );
      navigate('/panel/bienvenida', { replace: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : claimMode
            ? 'Error al confirmar el código y reclamar tu negocio.'
            : 'Error al confirmar el código y crear tu negocio.'
      );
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
      const res = await apiRequest<OtpResponse>('/api/auth/owner/send-code', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          purpose: 'reset_password'
        })
      });
      setResetEmail(cleanEmail);
      setLoginView('forgot-confirm');
      setResetCode('');
      setResetCooldown(res.cooldownSeconds ?? 60);
      setResetInfo(
        res.message ||
          'Si el correo está registrado como cuenta de negocio, recibirás un código de 6 dígitos en unos momentos.'
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 429 && err.retryAfterSeconds) {
        setResetEmail(cleanEmail);
        setLoginView('forgot-confirm');
        setResetCooldown(err.retryAfterSeconds);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'No pudimos solicitar el código de recuperación.');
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
      const res = await apiRequest<OtpResponse>('/api/auth/owner/reset-password', {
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

  if (mode === 'login') {
    if (loginView === 'forgot-request') {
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
                Te enviaremos un código de 6 dígitos al correo de tu cuenta de negocio. Expira en 10 minutos.
              </p>
            </div>

            <div>
              <label
                htmlFor="reset-email"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Correo electrónico
              </label>
              <input
                id="reset-email"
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

    if (loginView === 'forgot-confirm') {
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
                htmlFor="reset-code"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Código de 6 dígitos
              </label>
              <input
                id="reset-code"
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
                htmlFor="reset-new-password"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Nueva contraseña
              </label>
              <div className="relative">
                <input
                  id="reset-new-password"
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

          {loginNotice && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-200 font-medium">
              {loginNotice}
            </div>
          )}

          <div>
            <label
              htmlFor="owner-login-identifier"
              className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
            >
              Correo o Celular (10 dígitos)
            </label>
            <input
              id="owner-login-identifier"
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
                htmlFor="owner-login-password"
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
                id="owner-login-password"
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
      </div>
    );
  }

  if (registerStep === 'verify') {
    const targetShopName = claimMode ? claimShop?.name || 'tu negocio' : shopName;
    return (
      <form
        onSubmit={handleConfirmRegister}
        className="max-w-md mx-auto bg-[#141417] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-4"
      >
        <button
          type="button"
          onClick={() => {
            setRegisterStep('form');
            setError('');
            setRegisterInfo('');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Editar datos
        </button>

        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#9A9AA3]" />
            <h1 className="font-display text-xl font-bold tracking-tight text-[#FAFAFA]">
              Verifica tu correo
            </h1>
          </div>
          <p className="text-xs text-[#9A9AA3] leading-relaxed">
            Ingresa el código de 6 dígitos que enviamos a{' '}
            <strong className="text-[#FAFAFA] font-medium break-all">{email}</strong> para confirmar tu cuenta y{' '}
            {claimMode ? 'reclamar' : 'crear'}{' '}
            <strong className="text-[#FAFAFA] font-medium">{targetShopName}</strong>.
          </p>
        </div>

        {registerInfo && (
          <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3.5 py-2.5 text-xs text-[#D4D4D8]">
            {registerInfo}
          </div>
        )}

        <div>
          <label
            htmlFor="reg-otp-code"
            className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
          >
            Código de verificación (6 dígitos)
          </label>
          <input
            id="reg-otp-code"
            name="verificationCode"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className={OTP_INPUT_CLASS}
          />
          <p className="mt-1.5 text-[11px] text-[#9A9AA3]">
            Revisa también tu carpeta de spam o correo no deseado. Expira en 10 minutos.
          </p>
        </div>

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-200 font-medium">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading || otpCode.length !== 6}
          className="w-full py-3 px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold tracking-tight transition disabled:opacity-60 cursor-pointer"
        >
          {loading
            ? 'Confirmando...'
            : claimMode
              ? 'Confirmar y reclamar negocio'
              : 'Confirmar y crear negocio'}
        </button>

        <button
          type="button"
          disabled={resending || registerCooldown > 0}
          onClick={() => void (claimMode ? handleSendClaimCode(true) : handleSendRegisterCode(true))}
          className="w-full py-2.5 px-4 rounded-full bg-[#0B0B0D] hover:bg-white/[0.06] border border-white/[0.08] text-xs font-medium text-[#FAFAFA] transition disabled:opacity-50 cursor-pointer"
        >
          {resending
            ? 'Reenviando...'
            : registerCooldown > 0
              ? `Reenviar código (${registerCooldown}s)`
              : 'Reenviar código'}
        </button>
      </form>
    );
  }

  if (claimMode) {
    return (
      <form
        onSubmit={handleRegister}
        className="max-w-lg mx-auto bg-[#141417] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setClaimMode(false);
              setError('');
              setClaimLookupError('');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Registrar un negocio nuevo
          </button>
          <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] border border-white/[0.10] px-2.5 py-0.5 text-[11px] font-medium text-[#FAFAFA]">
            <QrCode className="w-3 h-3" /> Reclamar invitación
          </span>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Store className="w-5 h-5 text-[#9A9AA3]" />
            <h1 className="font-display text-xl font-bold tracking-tight text-[#FAFAFA]">
              Reclama tu negocio en Kortea
            </h1>
          </div>
          <p className="text-xs text-[#9A9AA3]">
            Ya preparamos tu perfil y tu QR permanente. Valida tu código de invitación, crea tu cuenta y personaliza tus precios en minutos.
          </p>
          {showLaunchProPromo && (
            <p className="text-xs font-medium text-[#D4D4D8] pt-0.5">
              Plan Pro gratis hasta el 28 de febrero · Sin tarjeta ni compromisos
            </p>
          )}
        </div>

        {claimLookingUp && !claimShop && (
          <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-4 flex items-center gap-2.5 text-xs text-[#9A9AA3]">
            <Loader2 className="w-4 h-4 animate-spin text-white" />
            Cargando los datos de tu negocio...
          </div>
        )}

        {!claimShop && !claimLookingUp && (
          <div className="space-y-2.5 p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08]">
            <label
              htmlFor="claim-query"
              className="block text-xs font-medium text-[#FAFAFA]"
            >
              Código de invitación (ej. KRT482) o enlace/slug de tu QR
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="claim-query"
                type="text"
                value={claimQuery}
                onChange={(e) => {
                  setClaimQuery(e.target.value);
                  setClaimLookupError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleClaimLookup();
                  }
                }}
                placeholder="KRT482 o kortea.adgg.uk/tu-negocio"
                className={INPUT_CLASS}
              />
              <button
                type="button"
                disabled={claimLookingUp}
                onClick={() => void handleClaimLookup()}
                className="px-4 py-2.5 rounded-xl bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold whitespace-nowrap transition disabled:opacity-60 cursor-pointer"
              >
                {claimLookingUp ? 'Buscando...' : 'Buscar negocio'}
              </button>
            </div>
            {claimLookupError && (
              <p className="text-xs text-red-300 font-medium">{claimLookupError}</p>
            )}
          </div>
        )}

        {claimShop && (
          <>
            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.12] p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-[#FAFAFA]">{claimShop.name}</span>
                    <span className="rounded-full bg-white/[0.06] border border-white/[0.08] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#D4D4D8]">
                      {CLAIM_CATEGORY_LABELS[claimShop.category] || 'Barbería'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#9A9AA3] font-mono mt-0.5">
                    kortea.adgg.uk/{claimShop.slug}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setClaimShop(null);
                    setClaimCode('');
                    setClaimCodeVerified(false);
                    setClaimLookupError('');
                  }}
                  className="text-[11px] font-medium text-[#9A9AA3] hover:text-[#FAFAFA] underline underline-offset-4 shrink-0 cursor-pointer"
                >
                  Cambiar
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-xs text-[#D4D4D8]">
                <div className="inline-flex items-start gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#9A9AA3] shrink-0 mt-0.5" />
                  <span>
                    {claimShop.addressLine}, {claimShop.neighborhood}, {claimShop.municipality}
                  </span>
                </div>
                <div className="inline-flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#9A9AA3] shrink-0" />
                  <span>{claimShop.phoneWhatsapp}</span>
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="claim-invite-code"
                  className="block text-xs font-medium text-[#9A9AA3]"
                >
                  Código de invitación (anotado en tu tarjeta)
                </label>
                {claimCodeVerified && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Código válido
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  id="claim-invite-code"
                  name="claimCode"
                  type="text"
                  required
                  maxLength={10}
                  value={claimCode}
                  onChange={(e) => {
                    setClaimCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                    setClaimCodeVerified(false);
                    setClaimLookupError('');
                  }}
                  onBlur={() => void handleVerifyClaimCodeInline()}
                  placeholder="Ej. KRT482"
                  className={`${INPUT_CLASS} font-mono uppercase tracking-widest`}
                />
                {!claimCodeVerified && (
                  <button
                    type="button"
                    disabled={claimLookingUp || claimCode.trim().length < 4}
                    onClick={() => void handleVerifyClaimCodeInline()}
                    className="px-3.5 py-2.5 rounded-xl bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-xs font-semibold text-[#FAFAFA] whitespace-nowrap transition disabled:opacity-50 cursor-pointer"
                  >
                    {claimLookingUp ? 'Validando...' : 'Validar'}
                  </button>
                )}
              </div>
              {claimLookupError && (
                <p className="mt-1.5 text-xs text-red-300 font-medium">{claimLookupError}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="claim-full-name"
                className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
              >
                Tu nombre (Dueño)
              </label>
              <input
                id="claim-full-name"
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="claim-email"
                  className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
                >
                  Correo electrónico
                </label>
                <input
                  id="claim-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@negocio.mx"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label
                  htmlFor="claim-password"
                  className="block text-xs font-medium text-[#9A9AA3] mb-1.5"
                >
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="claim-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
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
                <PasswordChecklist password={password} />
              </div>
            </div>

            <label
              htmlFor="claim-accepted-legal"
              className="flex items-start gap-2.5 text-xs text-[#9A9AA3] leading-relaxed cursor-pointer select-none pt-1"
            >
              <input
                id="claim-accepted-legal"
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
              {loading ? 'Enviando código a tu correo...' : 'Continuar y verificar correo →'}
            </button>
          </>
        )}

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

  return (
    <form
      onSubmit={handleRegister}
      className="max-w-lg mx-auto bg-[#141417] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-4"
    >
      <button
        type="button"
        onClick={() => {
          setClaimMode(true);
          setError('');
          setClaimLookupError('');
        }}
        className="w-full p-3 rounded-xl bg-[#0B0B0D] hover:bg-white/[0.04] border border-white/15 flex items-center justify-between gap-3 text-left transition cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white/[0.08] flex items-center justify-center shrink-0">
            <QrCode className="w-4 h-4 text-[#FAFAFA]" />
          </div>
          <span className="text-xs font-semibold text-[#FAFAFA] leading-snug">
            ¿Recibiste un QR o código de invitación? Reclama tu negocio aquí
          </span>
        </div>
        <span className="text-xs font-bold text-[#FAFAFA] shrink-0">→</span>
      </button>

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
        {showLaunchProPromo && (
          <p className="text-xs font-medium text-[#D4D4D8] pt-0.5">
            Plan Pro gratis hasta el 28 de febrero · Sin tarjeta ni compromisos
          </p>
        )}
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

      <div className="space-y-2 p-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08]">
        <label
          htmlFor="reg-maps-url"
          className="block text-xs font-medium text-[#FAFAFA]"
        >
          Pega el link de tu negocio en Google Maps (opcional)
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="reg-maps-url"
            name="mapsUrl"
            type="text"
            inputMode="url"
            value={mapsUrl}
            onChange={(e) => {
              setMapsUrl(e.target.value);
              setMapsStatus(null);
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text').trim();
              const extracted = extractFirstUrl(pasted);
              if (extracted && isAllowedGoogleMapsUrl(extracted)) {
                e.preventDefault();
                setMapsUrl(extracted);
                void resolveMapsLink(pasted);
              }
            }}
            placeholder="Pega el link de tu negocio (maps.app.goo.gl/...)"
            className={`${INPUT_CLASS} bg-[#141417] flex-1 min-w-0`}
          />
          <button
            type="button"
            disabled={mapsResolving || !mapsUrl.trim()}
            onClick={() => void resolveMapsLink()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold whitespace-nowrap disabled:opacity-50 transition cursor-pointer shrink-0"
          >
            {mapsResolving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Detectando...
              </>
            ) : (
              <>
                <MapPin className="w-3.5 h-3.5" />
                Detectar ubicación
              </>
            )}
          </button>
        </div>
        {mapsStatus && (
          <div
            className={`text-[11px] px-3 py-2 rounded-lg border ${
              mapsStatus.type === 'ok'
                ? 'text-emerald-300 bg-emerald-950/40 border-emerald-700/50'
                : 'text-amber-200 bg-amber-950/30 border-amber-700/50'
            }`}
          >
            {mapsStatus.text}
          </div>
        )}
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
              {neighborhood && !neighborhoods.includes(neighborhood) && (
                <option value={neighborhood}>{neighborhood}</option>
              )}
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
            Contraseña
          </label>
          <div className="relative">
            <input
              id="reg-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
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
          <PasswordChecklist password={password} />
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
