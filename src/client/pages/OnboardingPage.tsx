import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Image as ImageIcon,
  Lock,
  Plus,
  Scissors,
  Sparkles,
  Store,
  Trash2,
  Upload,
  Users
} from 'lucide-react';
import {
  apiRequest,
  getAuthToken,
  isAuthError,
  saveOwnerShop,
  setAuthToken
} from '../api.js';
import { uploadCompressedImage } from '../imageCompress.js';

interface OverviewResponse {
  shop: {
    id: string;
    slug: string;
    name: string;
    planTier: string;
    description: string | null;
    logoUrl?: string | null;
    instagramUrl?: string | null;
    tiktokUrl?: string | null;
    galleryUrls?: string[];
    isClosedRestOfToday?: boolean;
    onboardingCompleted?: boolean;
    onboarding_completed?: number;
    capabilities?: {
      maxStaff: number;
    };
  };
}

interface ServiceRow {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  priceMxn: number;
  isActive: boolean;
}

interface RawScheduleRow {
  day_of_week: number;
  open_time: string;
  close_time: string;
  break_start: string | null;
  break_end: string | null;
  is_closed: boolean;
}

interface EditableScheduleRow {
  day_of_week: number;
  open_time: string;
  close_time: string;
  break_start: string;
  break_end: string;
  is_closed: boolean;
  hasBreak: boolean;
}

interface StaffRow {
  id: string;
  displayName: string;
  isOwnerChair: boolean;
  isActive: boolean;
  pinCode: string;
  commissionPct: number;
  canCollect: boolean;
}

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const DAY_LABELS: Record<number, string> = {
  0: 'Domingo',
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado'
};

const DURATION_OPTIONS = [15, 20, 30, 45, 60, 90, 120];

const STEP_META = [
  { num: 1, title: 'Identidad y Logo', optional: true },
  { num: 2, title: 'Tus Servicios', optional: false },
  { num: 3, title: 'Horarios y Comida', optional: false },
  { num: 4, title: 'Equipo / Sillas', optional: true },
  { num: 5, title: 'Fotos y Publicar', optional: true }
] as const;

const INPUT_CLASS =
  'w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.10] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:outline-none focus:border-white/30 transition';

function getShopInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'K';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
}

function buildWeekSchedules(rows: RawScheduleRow[]): EditableScheduleRow[] {
  const byDay = new Map<number, RawScheduleRow>();
  for (const r of rows) byDay.set(r.day_of_week, r);

  return WEEK_ORDER.map((dow) => {
    const existing = byDay.get(dow);
    if (!existing) {
      return {
        day_of_week: dow,
        open_time: '10:00',
        close_time: '20:00',
        break_start: '',
        break_end: '',
        is_closed: true,
        hasBreak: false
      };
    }
    const bs = existing.break_start || '';
    const be = existing.break_end || '';
    return {
      day_of_week: dow,
      open_time: existing.open_time || '10:00',
      close_time: existing.close_time || '20:00',
      break_start: bs,
      break_end: be,
      is_closed: Boolean(existing.is_closed),
      hasBreak: Boolean(bs && be)
    };
  });
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function isValidTime(hhmm: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm);
}

export function OnboardingPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<number>(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [shop, setShop] = useState<OverviewResponse['shop'] | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [description, setDescription] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [tiktokUrl, setTiktokUrl] = useState('');
  const [savingIdentity, setSavingIdentity] = useState(false);

  const [services, setServices] = useState<ServiceRow[]>([]);
  const [svcName, setSvcName] = useState('');
  const [svcDuration, setSvcDuration] = useState(30);
  const [svcPrice, setSvcPrice] = useState('');
  const [svcBusy, setSvcBusy] = useState(false);

  const [schedules, setSchedules] = useState<EditableScheduleRow[]>(() => buildWeekSchedules([]));
  const [schedBusy, setSchedBusy] = useState(false);

  const [staffList, setStaffList] = useState<StaffRow[]>([]);
  const [staffName, setStaffName] = useState('');
  const [staffPin, setStaffPin] = useState('');
  const [staffCommission, setStaffCommission] = useState('50');
  const [staffCanCollect, setStaffCanCollect] = useState(false);
  const [staffBusy, setStaffBusy] = useState(false);

  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [skippedPhotos, setSkippedPhotos] = useState(false);

  const [copiedLink, setCopiedLink] = useState(false);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!getAuthToken()) {
        navigate('/acceso', { replace: true });
        return;
      }
      setLoading(true);
      setError('');
      try {
        const [ov, svRes, scRes, stRes] = await Promise.all([
          apiRequest<OverviewResponse>('/api/panel/overview', {}, 'owner'),
          apiRequest<{ services: ServiceRow[] }>('/api/panel/services', {}, 'owner'),
          apiRequest<{ schedules: RawScheduleRow[] }>('/api/panel/schedules', {}, 'owner'),
          apiRequest<{ staff: StaffRow[] }>('/api/panel/staff', {}, 'owner')
        ]);
        if (!active) return;

        if (
          Number(ov.shop.onboarding_completed) !== 0 &&
          ov.shop.onboardingCompleted === true
        ) {
          saveOwnerShop({
            id: ov.shop.id,
            slug: ov.shop.slug,
            name: ov.shop.name,
            isClosedRestOfToday: Boolean(ov.shop.isClosedRestOfToday),
            logoUrl: ov.shop.logoUrl || null,
            onboardingCompleted: true,
            onboarding_completed: 1
          });
          navigate('/panel', { replace: true });
          return;
        }

        setShop(ov.shop);
        setLogoUrl(ov.shop.logoUrl || null);
        setDescription(ov.shop.description || '');
        setInstagramUrl(ov.shop.instagramUrl || '');
        setTiktokUrl(ov.shop.tiktokUrl || '');
        setGalleryUrls((ov.shop.galleryUrls || []).slice(0, 3));
        setServices(svRes.services);
        setSchedules(buildWeekSchedules(scRes.schedules));
        setStaffList(stRes.staff);
      } catch (err) {
        if (!active) return;
        if (isAuthError(err)) {
          setAuthToken(null);
          navigate('/acceso', { replace: true });
          return;
        }
        setError(
          err instanceof Error ? err.message : 'No pudimos cargar tu configuración inicial.'
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [navigate]);

  const activeServices = useMemo(() => services.filter((s) => s.isActive), [services]);
  const openDaysCount = useMemo(
    () => schedules.filter((d) => !d.is_closed).length,
    [schedules]
  );
  const activeStaff = useMemo(() => staffList.filter((s) => s.isActive), [staffList]);
  const extraStaffCount = useMemo(
    () => activeStaff.filter((s) => !s.isOwnerChair).length,
    [activeStaff]
  );
  const maxStaff = shop?.capabilities?.maxStaff ?? 1;
  const canAddMoreStaff = activeStaff.length < maxStaff;
  const isFreePlan = (shop?.planTier || 'FREE') === 'FREE';

  const currentMeta = STEP_META[step - 1] || STEP_META[0];
  const publicHostLink = shop ? `kortea.adgg.uk/${shop.slug}` : '';
  const publicFullUrl = shop ? `https://kortea.adgg.uk/${shop.slug}` : '';

  function clearAlerts() {
    setError('');
    setNotice('');
  }

  function goToStep(next: number) {
    clearAlerts();
    setStep(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleLogoUpload(file: File) {
    setLogoUploading(true);
    clearAlerts();
    try {
      const up = await uploadCompressedImage(file, 'owner', {
        maxWidth: 512,
        maxHeight: 512,
        squareCrop: true
      });
      await apiRequest(
        '/api/panel/profile',
        {
          method: 'PUT',
          body: JSON.stringify({ logoUrl: up.url })
        },
        'owner'
      );
      setLogoUrl(up.url);
      if (shop) {
        saveOwnerShop({
          id: shop.id,
          slug: shop.slug,
          name: shop.name,
          isClosedRestOfToday: Boolean(shop.isClosedRestOfToday),
          logoUrl: up.url,
          onboardingCompleted: false,
          onboarding_completed: 0
        });
      }
      setNotice('Logo subido y optimizado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir el logo.');
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleRemoveLogo() {
    setLogoUploading(true);
    clearAlerts();
    try {
      await apiRequest(
        '/api/panel/profile',
        {
          method: 'PUT',
          body: JSON.stringify({ logoUrl: null })
        },
        'owner'
      );
      setLogoUrl(null);
      setNotice('Logo eliminado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo quitar el logo.');
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleIdentityNext() {
    const cleanDesc = description.trim();
    const prevDesc = (shop?.description || '').trim();
    const cleanIg = instagramUrl.trim();
    const prevIg = (shop?.instagramUrl || '').trim();
    const cleanTt = tiktokUrl.trim();
    const prevTt = (shop?.tiktokUrl || '').trim();
    if (cleanDesc !== prevDesc || cleanIg !== prevIg || cleanTt !== prevTt) {
      setSavingIdentity(true);
      clearAlerts();
      try {
        const res = await apiRequest<{
          ok: boolean;
          instagramUrl?: string | null;
          tiktokUrl?: string | null;
        }>(
          '/api/panel/profile',
          {
            method: 'PUT',
            body: JSON.stringify({
              description: cleanDesc || '',
              instagramUrl: cleanIg || null,
              tiktokUrl: cleanTt || null
            })
          },
          'owner'
        );
        const savedIg = res.instagramUrl ?? null;
        const savedTt = res.tiktokUrl ?? null;
        setInstagramUrl(savedIg || '');
        setTiktokUrl(savedTt || '');
        setShop((prev) =>
          prev
            ? {
                ...prev,
                description: cleanDesc || null,
                instagramUrl: savedIg,
                tiktokUrl: savedTt
              }
            : prev
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudieron guardar los datos.');
        setSavingIdentity(false);
        return;
      } finally {
        setSavingIdentity(false);
      }
    }
    goToStep(2);
  }

  async function handleAddService(e: FormEvent) {
    e.preventDefault();
    const name = svcName.trim();
    const price = Number(svcPrice);
    if (!name) {
      setError('Escribe el nombre del servicio.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setError('Ingresa un precio válido en MXN.');
      return;
    }
    setSvcBusy(true);
    clearAlerts();
    try {
      await apiRequest(
        '/api/panel/services',
        {
          method: 'POST',
          body: JSON.stringify({
            name,
            durationMin: svcDuration,
            priceMxn: price
          })
        },
        'owner'
      );
      const svRes = await apiRequest<{ services: ServiceRow[] }>('/api/panel/services', {}, 'owner');
      setServices(svRes.services);
      setSvcName('');
      setSvcPrice('');
      setSvcDuration(30);
      setNotice(`Servicio "${name}" agregado.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar el servicio.');
    } finally {
      setSvcBusy(false);
    }
  }

  async function handleDeleteService(id: string) {
    setSvcBusy(true);
    clearAlerts();
    try {
      await apiRequest(`/api/panel/services/${id}`, { method: 'DELETE' }, 'owner');
      const svRes = await apiRequest<{ services: ServiceRow[] }>('/api/panel/services', {}, 'owner');
      setServices(svRes.services);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el servicio.');
    } finally {
      setSvcBusy(false);
    }
  }

  function updateDay(dow: number, patch: Partial<EditableScheduleRow>) {
    setSchedules((prev) =>
      prev.map((row) => (row.day_of_week === dow ? { ...row, ...patch } : row))
    );
  }

  function copyMondayToWeekdays() {
    const mon = schedules.find((r) => r.day_of_week === 1);
    if (!mon || mon.is_closed) return;
    setSchedules((prev) =>
      prev.map((row) =>
        row.day_of_week >= 2 && row.day_of_week <= 6
          ? {
              ...row,
              is_closed: false,
              open_time: mon.open_time,
              close_time: mon.close_time,
              hasBreak: mon.hasBreak,
              break_start: mon.hasBreak ? mon.break_start : '',
              break_end: mon.hasBreak ? mon.break_end : ''
            }
          : row
      )
    );
    setNotice('Horario de Lunes copiado de Martes a Sábado.');
  }

  async function handleSchedulesNext() {
    clearAlerts();
    const openDays = schedules.filter((d) => !d.is_closed);
    if (openDays.length < 1) {
      setError('Activa al menos 1 día con horario abierto para continuar.');
      return;
    }
    for (const d of openDays) {
      const label = DAY_LABELS[d.day_of_week] || 'Día';
      if (!isValidTime(d.open_time) || !isValidTime(d.close_time)) {
        setError(`Revisa el formato de hora en ${label}.`);
        return;
      }
      const openM = parseMinutes(d.open_time);
      const closeM = parseMinutes(d.close_time);
      if (openM >= closeM) {
        setError(`En ${label}, la apertura debe ser menor al cierre.`);
        return;
      }
      if (d.hasBreak) {
        if (!d.break_start || !d.break_end || !isValidTime(d.break_start) || !isValidTime(d.break_end)) {
          setError(`Completa el inicio y fin de la hora de comida en ${label}.`);
          return;
        }
        const bsM = parseMinutes(d.break_start);
        const beM = parseMinutes(d.break_end);
        if (!(openM < bsM && bsM < beM && beM < closeM)) {
          setError(`En ${label}, la hora de comida debe quedar dentro del horario laboral.`);
          return;
        }
      }
    }

    setSchedBusy(true);
    try {
      await apiRequest(
        '/api/panel/schedules',
        {
          method: 'PUT',
          body: JSON.stringify({
            schedules: schedules.map((d) => ({
              day_of_week: d.day_of_week,
              open_time: d.open_time,
              close_time: d.close_time,
              break_start: !d.is_closed && d.hasBreak && d.break_start ? d.break_start : null,
              break_end: !d.is_closed && d.hasBreak && d.break_end ? d.break_end : null,
              is_closed: d.is_closed
            }))
          })
        },
        'owner'
      );
      goToStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los horarios.');
    } finally {
      setSchedBusy(false);
    }
  }

  async function handleAddStaff(e: FormEvent) {
    e.preventDefault();
    if (!canAddMoreStaff) return;
    const displayName = staffName.trim();
    const cleanPin = staffPin.replace(/\D/g, '').slice(0, 6);
    if (!displayName) {
      setError('Escribe el nombre del barbero o silla.');
      return;
    }
    if (cleanPin && cleanPin.length < 4) {
      setError('El PIN para /silla debe tener entre 4 y 6 dígitos.');
      return;
    }
    const pct = Math.max(0, Math.min(100, Number(staffCommission) || 0));

    setStaffBusy(true);
    clearAlerts();
    try {
      await apiRequest(
        '/api/panel/staff',
        {
          method: 'POST',
          body: JSON.stringify({
            displayName,
            pinCode: cleanPin || undefined,
            commissionPct: pct,
            canCollect: staffCanCollect
          })
        },
        'owner'
      );
      const stRes = await apiRequest<{ staff: StaffRow[] }>('/api/panel/staff', {}, 'owner');
      setStaffList(stRes.staff);
      setStaffName('');
      setStaffPin('');
      setStaffCommission('50');
      setStaffCanCollect(false);
      setNotice(`Silla de "${displayName}" agregada.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar la silla.');
    } finally {
      setStaffBusy(false);
    }
  }

  async function handleDeleteStaff(id: string) {
    setStaffBusy(true);
    clearAlerts();
    try {
      await apiRequest(`/api/panel/staff/${id}`, { method: 'DELETE' }, 'owner');
      const stRes = await apiRequest<{ staff: StaffRow[] }>('/api/panel/staff', {}, 'owner');
      setStaffList(stRes.staff);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la silla.');
    } finally {
      setStaffBusy(false);
    }
  }

  async function handleGalleryUpload(file: File) {
    if (!shop || isFreePlan) return;
    if (galleryUrls.length >= 3) {
      setError('En este paso inicial puedes subir hasta 3 fotos (después hasta 6 en Ajustes).');
      return;
    }
    setGalleryUploading(true);
    clearAlerts();
    try {
      const up = await uploadCompressedImage(file, 'owner', {
        maxWidth: 720,
        maxHeight: 720,
        squareCrop: true
      });
      const next = [...galleryUrls, up.url].slice(0, 3);
      await apiRequest(
        '/api/panel/profile',
        {
          method: 'PUT',
          body: JSON.stringify({ galleryUrls: next })
        },
        'owner'
      );
      setGalleryUrls(next);
      setSkippedPhotos(false);
      setNotice('Foto agregada a tu página.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir la foto.');
    } finally {
      setGalleryUploading(false);
    }
  }

  async function handleRemovePhoto(urlToRemove: string) {
    if (!shop || isFreePlan) return;
    setGalleryUploading(true);
    clearAlerts();
    try {
      const next = galleryUrls.filter((u) => u !== urlToRemove);
      await apiRequest(
        '/api/panel/profile',
        {
          method: 'PUT',
          body: JSON.stringify({ galleryUrls: next })
        },
        'owner'
      );
      setGalleryUrls(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la foto.');
    } finally {
      setGalleryUploading(false);
    }
  }

  async function handleCopyLink() {
    if (!publicFullUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(publicFullUrl);
      } else {
        throw new Error('fallback');
      }
    } catch {
      const ta = document.createElement('textarea');
      ta.value = publicFullUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2200);
  }

  async function handlePublish() {
    if (!shop) return;
    setPublishing(true);
    clearAlerts();
    try {
      await apiRequest('/api/owner/complete-onboarding', { method: 'POST' }, 'owner');
      try {
        localStorage.setItem(`kortea_panel_welcome_${shop.id}`, 'pending');
      } catch {
        // ignore storage errors
      }
      saveOwnerShop({
        id: shop.id,
        slug: shop.slug,
        name: shop.name,
        isClosedRestOfToday: Boolean(shop.isClosedRestOfToday),
        logoUrl: logoUrl || null,
        onboardingCompleted: true,
        onboarding_completed: 1
      });
      window.dispatchEvent(
        new CustomEvent('kortea-shop-updated', {
          detail: { source: 'onboarding', onboardingCompleted: true }
        })
      );
      navigate('/panel', { replace: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo publicar tu negocio. Revisa que tengas al menos 1 servicio y 1 horario.'
      );
    } finally {
      setPublishing(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-xl mx-auto py-12 space-y-4">
        <div className="h-6 w-40 rounded-full bg-[#141417] animate-pulse" />
        <div className="h-2 w-full rounded-full bg-[#141417] animate-pulse" />
        <div className="h-72 w-full rounded-2xl bg-[#141417] border border-white/[0.08] animate-pulse" />
      </div>
    );
  }

  if (!shop) {
    return (
      <div className="max-w-xl mx-auto py-12">
        <div className="rounded-2xl bg-[#141417] border border-white/[0.08] p-6 text-center space-y-4">
          <p className="text-sm text-red-300">{error || 'No se encontró tu negocio.'}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-6 rounded-full bg-[#FFFFFF] text-[#0B0B0D] text-sm font-bold"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  const mondayRow = schedules.find((r) => r.day_of_week === 1);

  return (
    <div className="max-w-xl mx-auto space-y-5 pb-10">
      {/* Progress Header */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9A9AA3]">
              Paso {step} de 5{currentMeta.optional ? ' · Opcional' : ''}
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#FAFAFA] mt-0.5">
              {currentMeta.title}
            </h1>
          </div>
          <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[#141417] border border-white/[0.10] text-[#FAFAFA] shrink-0 max-w-[160px] truncate">
            {shop.name}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1.5" aria-label={`Progreso: paso ${step} de 5`}>
          {STEP_META.map((s) => (
            <div
              key={s.num}
              className={`h-1.5 rounded-full transition-colors ${
                s.num <= step ? 'bg-[#FFFFFF]' : 'bg-white/[0.10]'
              }`}
            />
          ))}
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-2xl bg-red-950/50 border border-red-700/60 text-xs font-semibold text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-3 rounded-2xl bg-emerald-950/50 border border-emerald-700/60 text-xs font-semibold text-emerald-300 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="text-emerald-200 underline shrink-0"
          >
            OK
          </button>
        </div>
      )}

      {/* PASO 1: IDENTIDAD Y LOGO */}
      {step === 1 && (
        <section className="rounded-2xl bg-[#141417] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1C1C21] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Store className="w-5 h-5 text-[#FAFAFA]" />
            </div>
            <p className="text-sm text-[#9A9AA3] leading-relaxed">
              Tu logo aparecerá en el directorio de Guadalajara y en tu enlace de citas.
            </p>
          </div>

          <div className="flex items-center gap-4 p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08]">
            <div className="w-20 h-20 rounded-2xl bg-[#1C1C21] border border-white/[0.12] overflow-hidden flex items-center justify-center shrink-0">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={`Logo de ${shop.name}`}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xl font-extrabold text-[#FAFAFA]">
                  {getShopInitials(shop.name)}
                </span>
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <div className="text-sm font-bold text-[#FAFAFA]">Logo de tu negocio</div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold cursor-pointer transition">
                  <Upload className="w-3.5 h-3.5" />
                  {logoUploading ? 'Subiendo...' : logoUrl ? 'Cambiar logo' : 'Subir logo'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={logoUploading}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void handleLogoUpload(file);
                    }}
                  />
                </label>
                {logoUrl && (
                  <button
                    type="button"
                    disabled={logoUploading}
                    onClick={() => void handleRemoveLogo()}
                    className="min-h-[44px] px-3.5 rounded-full border border-white/[0.14] text-xs font-semibold text-[#9A9AA3] hover:text-red-300 hover:border-red-500/40 transition"
                  >
                    Quitar
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#9A9AA3]">
                Se optimiza automáticamente para cargar rápido.
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="onb-desc" className="block text-xs font-semibold text-[#FAFAFA]">
              Texto breve de bienvenida o descripción
            </label>
            <textarea
              id="onb-desc"
              rows={3}
              maxLength={280}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej. Especialistas en fade, barba con toalla caliente y atención puntual."
              className={`${INPUT_CLASS} min-h-[92px] resize-none`}
            />
            <p className="text-[11px] text-[#9A9AA3] text-right">{description.length}/280</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="onb-instagram" className="block text-xs font-semibold text-[#FAFAFA]">
                Instagram (@usuario o link)
              </label>
              <input
                id="onb-instagram"
                type="text"
                value={instagramUrl}
                onChange={(e) => setInstagramUrl(e.target.value)}
                placeholder="@mi_barberia"
                className={INPUT_CLASS}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="onb-tiktok" className="block text-xs font-semibold text-[#FAFAFA]">
                TikTok (@usuario o link)
              </label>
              <input
                id="onb-tiktok"
                type="text"
                value={tiktokUrl}
                onChange={(e) => setTiktokUrl(e.target.value)}
                placeholder="@mi_barberia"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="min-h-[46px] px-5 rounded-full border border-white/[0.14] hover:border-white/[0.3] text-sm font-semibold text-[#FAFAFA] transition"
            >
              Saltar por ahora
            </button>
            <button
              type="button"
              disabled={savingIdentity || logoUploading}
              onClick={() => void handleIdentityNext()}
              className="min-h-[46px] px-6 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] disabled:opacity-50 text-[#0B0B0D] text-sm font-bold inline-flex items-center justify-center gap-2 transition"
            >
              <span>{savingIdentity ? 'Guardando...' : 'Siguiente'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* PASO 2: TUS SERVICIOS */}
      {step === 2 && (
        <section className="rounded-2xl bg-[#141417] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1C1C21] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Scissors className="w-5 h-5 text-[#FAFAFA]" />
            </div>
            <p className="text-sm text-[#9A9AA3] leading-relaxed">
              Agrega tus servicios reales con duración y precio. Así los verán tus clientes al
              elegir qué reservar (mínimo 1 para continuar).
            </p>
          </div>

          <form
            onSubmit={handleAddService}
            className="p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-3"
          >
            <div className="space-y-1.5">
              <label htmlFor="onb-svc-name" className="block text-xs font-semibold text-[#FAFAFA]">
                Nombre del servicio
              </label>
              <input
                id="onb-svc-name"
                type="text"
                value={svcName}
                onChange={(e) => setSvcName(e.target.value)}
                placeholder="Ej. Corte clásico, Fade + barba, Tinte..."
                className={INPUT_CLASS}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="onb-svc-dur" className="block text-xs font-semibold text-[#FAFAFA]">
                  Duración
                </label>
                <select
                  id="onb-svc-dur"
                  value={svcDuration}
                  onChange={(e) => setSvcDuration(Number(e.target.value))}
                  className={INPUT_CLASS}
                >
                  {DURATION_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="onb-svc-price" className="block text-xs font-semibold text-[#FAFAFA]">
                  Precio (MXN)
                </label>
                <input
                  id="onb-svc-price"
                  type="number"
                  min={0}
                  step="1"
                  inputMode="numeric"
                  value={svcPrice}
                  onChange={(e) => setSvcPrice(e.target.value)}
                  placeholder="Ej. 180"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={svcBusy}
              className="w-full min-h-[44px] px-4 rounded-full bg-[#1C1C21] hover:bg-white/[0.14] border border-white/[0.14] text-sm font-bold text-[#FAFAFA] inline-flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{svcBusy ? 'Agregando...' : 'Agregar servicio'}</span>
            </button>
          </form>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#9A9AA3]">
              <span>Servicios agregados</span>
              <span className={activeServices.length > 0 ? 'text-emerald-400' : 'text-amber-300'}>
                {activeServices.length} activo{activeServices.length === 1 ? '' : 's'}
              </span>
            </div>

            {activeServices.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.15] bg-[#0B0B0D] p-5 text-center text-xs text-[#9A9AA3]">
                Aún no agregas servicios. Añade al menos 1 arriba para poder avanzar.
              </div>
            ) : (
              <div className="space-y-2">
                {activeServices.map((svc) => (
                  <div
                    key={svc.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08]"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#FAFAFA] truncate">{svc.name}</div>
                      <div className="text-xs text-[#9A9AA3]">
                        {svc.durationMin} min · ${svc.priceMxn} MXN
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={svcBusy}
                      aria-label={`Eliminar ${svc.name}`}
                      onClick={() => void handleDeleteService(svc.id)}
                      className="min-w-[40px] min-h-[40px] rounded-xl border border-white/[0.10] text-[#9A9AA3] hover:text-red-300 hover:border-red-500/40 inline-flex items-center justify-center transition shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => goToStep(1)}
              className="min-h-[46px] px-5 rounded-full border border-white/[0.14] hover:border-white/[0.3] text-sm font-semibold text-[#FAFAFA] inline-flex items-center gap-1.5 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Atrás</span>
            </button>
            <button
              type="button"
              disabled={activeServices.length < 1 || svcBusy}
              onClick={() => goToStep(3)}
              className="min-h-[46px] px-6 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0B0D] text-sm font-bold inline-flex items-center gap-2 transition"
            >
              <span>Siguiente</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* PASO 3: HORARIOS Y HORA DE COMIDA */}
      {step === 3 && (
        <section className="rounded-2xl bg-[#141417] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1C1C21] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5 text-[#FAFAFA]" />
            </div>
            <p className="text-sm text-[#9A9AA3] leading-relaxed">
              Kortea calculará tus espacios libres automáticamente según cada servicio. Activa al
              menos 1 día abierto.
            </p>
          </div>

          {mondayRow && !mondayRow.is_closed && (
            <button
              type="button"
              onClick={copyMondayToWeekdays}
              className="min-h-[40px] px-4 rounded-full bg-[#1C1C21] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-semibold text-[#FAFAFA] transition"
            >
              Copiar horario de Lunes a Mar–Sáb
            </button>
          )}

          <div className="space-y-2.5">
            {schedules.map((day) => {
              const isOpen = !day.is_closed;
              return (
                <div
                  key={day.day_of_week}
                  className="p-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-bold text-[#FAFAFA]">
                      {DAY_LABELS[day.day_of_week]}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isOpen}
                      aria-label={`${DAY_LABELS[day.day_of_week]} ${isOpen ? 'abierto' : 'cerrado'}`}
                      onClick={() => updateDay(day.day_of_week, { is_closed: isOpen })}
                      className={`min-h-[34px] px-3 rounded-full text-xs font-bold inline-flex items-center gap-2 border transition ${
                        isOpen
                          ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                          : 'bg-[#141417] text-[#9A9AA3] border-white/[0.12]'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isOpen ? 'bg-emerald-500' : 'bg-[#9A9AA3]/50'
                        }`}
                      />
                      <span>{isOpen ? 'Abierto' : 'Cerrado'}</span>
                    </button>
                  </div>

                  {isOpen && (
                    <div className="space-y-2.5 pt-1">
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="space-y-1">
                          <span className="block text-[11px] font-medium text-[#9A9AA3]">
                            Apertura
                          </span>
                          <input
                            type="time"
                            value={day.open_time}
                            onChange={(e) =>
                              updateDay(day.day_of_week, { open_time: e.target.value })
                            }
                            className={INPUT_CLASS}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-[11px] font-medium text-[#9A9AA3]">
                            Cierre
                          </span>
                          <input
                            type="time"
                            value={day.close_time}
                            onChange={(e) =>
                              updateDay(day.day_of_week, { close_time: e.target.value })
                            }
                            className={INPUT_CLASS}
                          />
                        </label>
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs text-[#9A9AA3] cursor-pointer min-h-[32px]">
                        <input
                          type="checkbox"
                          checked={day.hasBreak}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            updateDay(day.day_of_week, {
                              hasBreak: checked,
                              break_start: checked ? day.break_start || '14:00' : '',
                              break_end: checked ? day.break_end || '15:00' : ''
                            });
                          }}
                          className="w-4 h-4 accent-[#FFFFFF]"
                        />
                        <span>Agregar hora de comida (opcional)</span>
                      </label>

                      {day.hasBreak && (
                        <div className="grid grid-cols-2 gap-2.5">
                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-[#9A9AA3]">
                              Inicio comida
                            </span>
                            <input
                              type="time"
                              value={day.break_start}
                              onChange={(e) =>
                                updateDay(day.day_of_week, { break_start: e.target.value })
                              }
                              className={INPUT_CLASS}
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-[#9A9AA3]">
                              Fin comida
                            </span>
                            <input
                              type="time"
                              value={day.break_end}
                              onChange={(e) =>
                                updateDay(day.day_of_week, { break_end: e.target.value })
                              }
                              className={INPUT_CLASS}
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="min-h-[46px] px-5 rounded-full border border-white/[0.14] hover:border-white/[0.3] text-sm font-semibold text-[#FAFAFA] inline-flex items-center gap-1.5 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Atrás</span>
            </button>
            <button
              type="button"
              disabled={openDaysCount < 1 || schedBusy}
              onClick={() => void handleSchedulesNext()}
              className="min-h-[46px] px-6 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0B0D] text-sm font-bold inline-flex items-center gap-2 transition"
            >
              <span>{schedBusy ? 'Guardando...' : 'Siguiente'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* PASO 4: EQUIPO / SILLAS */}
      {step === 4 && (
        <section className="rounded-2xl bg-[#141417] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1C1C21] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5 text-[#FAFAFA]" />
            </div>
            <p className="text-sm text-[#9A9AA3] leading-relaxed">
              Tu silla principal de dueño ya está lista para recibir citas. Si tienes más barberos,
              agrégalos aquí para darles su propia agenda con PIN en <code className="text-[#FAFAFA]">/silla</code>.
            </p>
          </div>

          <div className="space-y-2">
            {activeStaff.map((member) => (
              <div
                key={member.id}
                className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-[#FAFAFA] truncate">
                      {member.displayName}
                    </span>
                    {member.isOwnerChair ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-700/60 text-emerald-300">
                        Silla principal · Lista
                      </span>
                    ) : member.canCollect ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#1C1C21] border border-white/[0.14] text-[#FAFAFA]">
                        Socio independiente
                      </span>
                    ) : null}
                  </div>
                  {!member.isOwnerChair && (
                    <div className="text-xs text-[#9A9AA3] mt-0.5">
                      Comisión {member.commissionPct}% · PIN:{' '}
                      {member.pinCode ? 'Configurado' : 'Sin PIN'}
                    </div>
                  )}
                </div>
                {!member.isOwnerChair && (
                  <button
                    type="button"
                    disabled={staffBusy}
                    aria-label={`Eliminar ${member.displayName}`}
                    onClick={() => void handleDeleteStaff(member.id)}
                    className="min-w-[40px] min-h-[40px] rounded-xl border border-white/[0.10] text-[#9A9AA3] hover:text-red-300 hover:border-red-500/40 inline-flex items-center justify-center transition shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {!canAddMoreStaff && (
            <div className="flex items-start gap-2.5 text-xs text-amber-300 bg-amber-950/40 border border-amber-700/60 rounded-xl px-3.5 py-3 leading-relaxed">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Tu Plan Gratis incluye 1 silla (la tuya). Cuando necesites agregar más barberos con
                acceso en <strong>/silla</strong>, podrás subir a Plan Básico o Pro desde Ajustes.
              </span>
            </div>
          )}

          <form
            onSubmit={handleAddStaff}
            className={`p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-3 ${
              !canAddMoreStaff ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            <div className="text-xs font-bold text-[#FAFAFA]">Agregar barbero o silla adicional</div>
            <div className="space-y-1.5">
              <label htmlFor="onb-staff-name" className="block text-xs text-[#9A9AA3]">
                Nombre
              </label>
              <input
                id="onb-staff-name"
                type="text"
                disabled={!canAddMoreStaff}
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="Ej. Miguel (Silla 2)"
                className={INPUT_CLASS}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="onb-staff-pin" className="block text-xs text-[#9A9AA3]">
                  PIN para /silla (4–6 dígitos)
                </label>
                <input
                  id="onb-staff-pin"
                  type="text"
                  inputMode="numeric"
                  disabled={!canAddMoreStaff}
                  maxLength={6}
                  value={staffPin}
                  onChange={(e) => setStaffPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Ej. 1234"
                  className={INPUT_CLASS}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="onb-staff-pct" className="block text-xs text-[#9A9AA3]">
                  Comisión (%)
                </label>
                <input
                  id="onb-staff-pct"
                  type="number"
                  min={0}
                  max={100}
                  inputMode="numeric"
                  disabled={!canAddMoreStaff}
                  value={staffCommission}
                  onChange={(e) => setStaffCommission(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
            <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer min-h-[36px]">
              <span className="text-xs text-[#FAFAFA]">
                Socio independiente <span className="text-[#9A9AA3]">(cobra aparte)</span>
              </span>
              <input
                type="checkbox"
                disabled={!canAddMoreStaff}
                checked={staffCanCollect}
                onChange={(e) => setStaffCanCollect(e.target.checked)}
                className="w-4 h-4 accent-[#FFFFFF]"
              />
            </label>
            <button
              type="submit"
              disabled={!canAddMoreStaff || staffBusy}
              className="w-full min-h-[44px] px-4 rounded-full bg-[#1C1C21] hover:bg-white/[0.14] border border-white/[0.14] text-sm font-bold text-[#FAFAFA] inline-flex items-center justify-center gap-2 transition"
            >
              <Plus className="w-4 h-4" />
              <span>{staffBusy ? 'Agregando...' : 'Agregar silla'}</span>
            </button>
          </form>

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => goToStep(3)}
              className="min-h-[46px] px-5 rounded-full border border-white/[0.14] hover:border-white/[0.3] text-sm font-semibold text-[#FAFAFA] inline-flex items-center gap-1.5 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Atrás</span>
            </button>
            <button
              type="button"
              onClick={() => goToStep(5)}
              className="min-h-[46px] px-6 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold inline-flex items-center gap-2 transition"
            >
              <span>{extraStaffCount > 0 ? 'Siguiente' : 'Trabajo solo / Saltar'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* PASO 5: FOTOS Y PUBLICAR */}
      {step === 5 && (
        <section className="rounded-2xl bg-[#141417] border border-white/[0.08] p-5 sm:p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1C1C21] border border-white/[0.08] flex items-center justify-center shrink-0">
              <ImageIcon className="w-5 h-5 text-[#FAFAFA]" />
            </div>
            <p className="text-sm text-[#9A9AA3] leading-relaxed">
              Sube de 1 a 3 fotos reales de tus cortes o de tu local para generar confianza en tu
              página. Si prefieres, salta este paso y agrégalas después.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-[#FAFAFA]">
                Fotos de tu trabajo ({galleryUrls.length}/3)
              </span>
              {!isFreePlan && galleryUrls.length < 3 && (
                <label className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold cursor-pointer transition">
                  <Upload className="w-3.5 h-3.5" />
                  {galleryUploading ? 'Subiendo...' : 'Subir foto'}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={galleryUploading}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void handleGalleryUpload(file);
                    }}
                  />
                </label>
              )}
            </div>

            {isFreePlan ? (
              <div className="space-y-2.5">
                <div className="flex items-start gap-2.5 text-xs text-amber-300 bg-amber-950/40 border border-amber-700/60 rounded-xl px-3.5 py-3 leading-relaxed">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Tu logo ya quedó incluido gratis. La galería de fotos de trabajos se desbloquea
                    con <strong>Plan Básico ($50/mes)</strong> o <strong>Plan Pro ($150/mes)</strong>{' '}
                    en Ajustes.
                  </span>
                </div>
                {!skippedPhotos && (
                  <button
                    type="button"
                    onClick={() => setSkippedPhotos(true)}
                    className="min-h-[40px] px-4 rounded-full border border-white/[0.14] text-xs font-semibold text-[#FAFAFA] hover:border-white/[0.3] transition"
                  >
                    Continuar sin fotos
                  </button>
                )}
              </div>
            ) : galleryUrls.length === 0 ? (
              <div className="space-y-2.5 text-center py-3">
                <p className="text-xs text-[#9A9AA3]">
                  {skippedPhotos
                    ? 'Fotos omitidas por ahora. Podrás subir hasta 6 desde Ajustes.'
                    : 'Aún no subes fotos de tus trabajos.'}
                </p>
                {!skippedPhotos && (
                  <button
                    type="button"
                    onClick={() => setSkippedPhotos(true)}
                    className="min-h-[40px] px-4 rounded-full border border-white/[0.14] text-xs font-semibold text-[#FAFAFA] hover:border-white/[0.3] transition"
                  >
                    Saltar por ahora
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5">
                {galleryUrls.map((url, idx) => (
                  <div
                    key={url}
                    className="relative aspect-square rounded-xl overflow-hidden border border-white/[0.10] bg-[#141417]"
                  >
                    <img
                      src={url}
                      alt={`Foto ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      disabled={galleryUploading}
                      aria-label={`Eliminar foto ${idx + 1}`}
                      onClick={() => void handleRemovePhoto(url)}
                      className="absolute top-1.5 right-1.5 min-w-[28px] min-h-[28px] rounded-lg bg-black/75 text-[#FAFAFA] hover:bg-red-600 inline-flex items-center justify-center transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Resumen rápido */}
          <div className="p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#9A9AA3]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Resumen de tu negocio</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-[#141417] border border-white/[0.06]">
                <div className="text-[#9A9AA3]">Identidad</div>
                <div className="font-bold text-[#FAFAFA] mt-0.5">
                  {logoUrl ? 'Logo listo' : 'Sin logo aún'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#141417] border border-white/[0.06]">
                <div className="text-[#9A9AA3]">Servicios</div>
                <div className="font-bold text-[#FAFAFA] mt-0.5">
                  {activeServices.length} activo{activeServices.length === 1 ? '' : 's'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#141417] border border-white/[0.06]">
                <div className="text-[#9A9AA3]">Horarios</div>
                <div className="font-bold text-[#FAFAFA] mt-0.5">
                  {openDaysCount} día{openDaysCount === 1 ? '' : 's'} abierto
                  {openDaysCount === 1 ? '' : 's'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#141417] border border-white/[0.06]">
                <div className="text-[#9A9AA3]">Equipo / Fotos</div>
                <div className="font-bold text-[#FAFAFA] mt-0.5">
                  {activeStaff.length} silla{activeStaff.length === 1 ? '' : 's'} ·{' '}
                  {galleryUrls.length > 0 ? `${galleryUrls.length} foto(s)` : 'Opcional'}
                </div>
              </div>
            </div>
          </div>

          {/* Tarjeta final con link */}
          <div className="p-4 rounded-2xl bg-[#1C1C21] border border-white/[0.14] space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Tu enlace de citas está listo</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.10] text-sm font-mono text-[#FAFAFA] truncate">
                {publicHostLink}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="min-h-[44px] px-4 rounded-xl bg-[#0B0B0D] hover:bg-white/[0.08] border border-white/[0.14] text-xs font-bold text-[#FAFAFA] inline-flex items-center gap-1.5 shrink-0 transition"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={publishing || galleryUploading}
              onClick={() => void handlePublish()}
              className="w-full min-h-[52px] px-6 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] disabled:opacity-50 text-[#0B0B0D] text-sm font-extrabold tracking-tight inline-flex items-center justify-center gap-2 transition"
            >
              <span>
                {publishing ? 'Publicando...' : 'Publicar mi negocio e ir a Mi Panel'}
              </span>
              {!publishing && <ArrowRight className="w-4 h-4" />}
            </button>
            <button
              type="button"
              disabled={publishing}
              onClick={() => goToStep(4)}
              className="w-full min-h-[44px] px-5 rounded-full border border-white/[0.14] hover:border-white/[0.3] text-sm font-semibold text-[#FAFAFA] inline-flex items-center justify-center gap-1.5 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Atrás</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
