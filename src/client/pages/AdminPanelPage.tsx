import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  LogOut,
  Megaphone,
  Plus,
  QrCode,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import {
  adminApiRequest,
  apiRequest,
  clearAllSessions,
  getAdminToken,
  setAdminToken
} from '../api.js';
import { uploadCompressedImage } from '../imageCompress.js';
import { ZMG_ZONES } from '../../shared/zmgZones.js';
import { ConfirmModal } from '../../components/ConfirmModal.js';

interface InviteServiceDraft {
  name: string;
  durationMin: number;
  priceMxn: number;
}

interface InviteCardData {
  name: string;
  slug: string;
  claimCode: string;
  permanentUrl: string;
}

interface BulkInviteCreatedItem {
  id: string;
  name: string;
  slug: string;
  url: string;
  claimCode: string;
}

interface BulkInviteSkippedItem {
  slug: string;
  name: string;
  reason: string;
}

interface BulkInviteResult {
  created: BulkInviteCreatedItem[];
  skipped: BulkInviteSkippedItem[];
}

const INVITE_DAY_OPTIONS = [
  { day: 1, label: 'Lun' },
  { day: 2, label: 'Mar' },
  { day: 3, label: 'Mié' },
  { day: 4, label: 'Jue' },
  { day: 5, label: 'Vie' },
  { day: 6, label: 'Sáb' },
  { day: 0, label: 'Dom' }
];

const SAMPLE_SERVICES_BY_CATEGORY: Record<string, InviteServiceDraft[]> = {
  BARBERSHOP: [
    { name: 'Corte clásico / Fade', durationMin: 30, priceMxn: 180 },
    { name: 'Corte + Perfilado de barba', durationMin: 45, priceMxn: 260 },
    { name: 'Afeitado / Barba con toalla caliente', durationMin: 25, priceMxn: 130 }
  ],
  SALON: [
    { name: 'Corte de dama y estilizado', durationMin: 45, priceMxn: 260 },
    { name: 'Peinado / Alaciado express', durationMin: 40, priceMxn: 280 },
    { name: 'Retoque de color / Tinte', durationMin: 60, priceMxn: 550 }
  ],
  UNISEX: [
    { name: 'Corte caballero / Fade', durationMin: 30, priceMxn: 180 },
    { name: 'Corte dama', durationMin: 45, priceMxn: 240 },
    { name: 'Peinado y arreglo express', durationMin: 35, priceMxn: 250 }
  ]
};

function slugifyAdminInput(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

interface AdminOverview {
  todayGdl: string;
  weekStartGdl: string;
  kpis: {
    wauShops: number;
    totalShops: number;
    medianResponseMinutes: number;
    weeklyTransactionsCount: number;
    weeklyCompletedApptsCount: number;
    weeklyVolumeMxn: number;
    paidConversionPct: number;
    freeCount: number;
    basicCount: number;
    proCount: number;
    retentionPct: number;
    expiringSoonCount: number;
    expiredGraceCount: number;
    mrrMxn: number;
    cloudCostMxn: number;
  };
  shops: Array<{
    id: string;
    slug: string;
    name: string;
    category: string;
    storedPlanTier: string;
    effectivePlanTier: string;
    planExpiresAt: string | null;
    inGracePeriod: boolean;
    isExpiredDowngrade: boolean;
    isVerified: boolean;
    isPublished: boolean;
    isClaimed?: boolean;
    claimCode?: string | null;
    onboardingCompleted?: boolean;
    municipality: string;
    neighborhood: string;
    phoneWhatsapp: string;
    ownerName: string;
    ownerEmail: string | null;
    staffCount: number;
    productsCount: number;
    appointmentsCount: number;
  }>;
  subscriptionsLog: Array<{
    id: string;
    shopId: string;
    shopName: string;
    planTier: string;
    monthsPaid: number;
    amountMxn: number;
    paymentChannel: string;
    externalRef: string | null;
    approvedAt: string | null;
    expiresAt: string | null;
  }>;
  banners: Array<{
    id: string;
    placement: string;
    sponsorName: string;
    headline: string;
    subtext: string | null;
    ctaLabel: string;
    imageUrl: string | null;
    targetUrl: string;
    municipalityFilter: string | null;
    impressionsCount: number;
    clicksCount: number;
    ctrPct: number;
    activeUntil: string | null;
    isActive: boolean;
  }>;
}

export function AdminPanelPage() {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [tokenReady, setTokenReady] = useState(() => Boolean(getAdminToken()));
  const [tab, setTab] = useState<'SHOPS' | 'BANNERS' | 'LOGS'>('SHOPS');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Plan activation form
  const [subShopId, setSubShopId] = useState('');
  const [subTier, setSubTier] = useState<'FREE' | 'BASIC' | 'PRO'>('BASIC');
  const [subMonths, setSubMonths] = useState(3);
  const [subAmount, setSubAmount] = useState(135);
  const [subChannel, setSubChannel] = useState('SPEI_MANUAL');
  const [subRef, setSubRef] = useState('');

  // New Banner form
  const [banPlacement, setBanPlacement] = useState<'PUBLIC_FREE_SHOP' | 'OWNER_FREE_DASHBOARD'>(
    'PUBLIC_FREE_SHOP'
  );
  const [banSponsor, setBanSponsor] = useState('');
  const [banHeadline, setBanHeadline] = useState('');
  const [banSubtext, setBanSubtext] = useState('');
  const [banCta, setBanCta] = useState('Ver oferta');
  const [banTargetUrl, setBanTargetUrl] = useState('');
  const [banImageUrl, setBanImageUrl] = useState('');
  const [banMuni, setBanMuni] = useState('');
  const [banUntil, setBanUntil] = useState('');
  const [uploadingBannerImg, setUploadingBannerImg] = useState(false);
  const [deleteBannerTarget, setDeleteBannerTarget] = useState<{
    id: string;
    sponsorName: string;
    headline: string;
  } | null>(null);
  const [deleteBannerBusy, setDeleteBannerBusy] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  // Claim invite profile modal & QR card state
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [invName, setInvName] = useState('');
  const [invCategory, setInvCategory] = useState<'BARBERSHOP' | 'SALON' | 'UNISEX'>('BARBERSHOP');
  const [invSlug, setInvSlug] = useState('');
  const [invSlugTouched, setInvSlugTouched] = useState(false);
  const [invPhone, setInvPhone] = useState('');
  const [invMunicipality, setInvMunicipality] = useState('Guadalajara');
  const [invNeighborhood, setInvNeighborhood] = useState('Chapultepec / Americana');
  const [invAddress, setInvAddress] = useState('');
  const [invDescription, setInvDescription] = useState('');
  const [invInstagram, setInvInstagram] = useState('');
  const [invTiktok, setInvTiktok] = useState('');
  const [invOpenTime, setInvOpenTime] = useState('10:00');
  const [invCloseTime, setInvCloseTime] = useState('20:00');
  const [invOpenDays, setInvOpenDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [invIncludeServices, setInvIncludeServices] = useState(true);
  const [invServices, setInvServices] = useState<InviteServiceDraft[]>(() =>
    SAMPLE_SERVICES_BY_CATEGORY.BARBERSHOP.map((s) => ({ ...s }))
  );
  const [invSubmitting, setInvSubmitting] = useState(false);
  const [invError, setInvError] = useState('');

  const [inviteCard, setInviteCard] = useState<InviteCardData | null>(null);
  const [inviteQrDataUrl, setInviteQrDataUrl] = useState('');
  const [copiedField, setCopiedField] = useState<'link' | 'code' | 'qr' | null>(null);

  // Bulk claim invite import modal state
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkJsonInput, setBulkJsonInput] = useState('');
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkError, setBulkError] = useState('');
  const [bulkResult, setBulkResult] = useState<BulkInviteResult | null>(null);
  const [bulkCopiedKey, setBulkCopiedKey] = useState<string | null>(null);

  const inviteNeighborhoods =
    ZMG_ZONES.find((z) => z.municipality === invMunicipality)?.neighborhoods || [];

  useEffect(() => {
    if (!inviteCard) {
      setInviteQrDataUrl('');
      return;
    }
    let active = true;
    void QRCode.toDataURL(inviteCard.permanentUrl, {
      width: 640,
      margin: 2,
      color: { dark: '#0B0B0D', light: '#FFFFFF' }
    })
      .then((url) => {
        if (active) setInviteQrDataUrl(url);
      })
      .catch(() => {
        if (active) setInviteQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [inviteCard]);

  function openNewInviteModal() {
    setInvName('');
    setInvCategory('BARBERSHOP');
    setInvSlug('');
    setInvSlugTouched(false);
    setInvPhone('');
    setInvMunicipality('Guadalajara');
    setInvNeighborhood('Chapultepec / Americana');
    setInvAddress('');
    setInvDescription('');
    setInvInstagram('');
    setInvTiktok('');
    setInvOpenTime('10:00');
    setInvCloseTime('20:00');
    setInvOpenDays([1, 2, 3, 4, 5, 6]);
    setInvIncludeServices(true);
    setInvServices(SAMPLE_SERVICES_BY_CATEGORY.BARBERSHOP.map((s) => ({ ...s })));
    setInvError('');
    setInviteModalOpen(true);
  }

  function toggleInviteDay(day: number) {
    setInvOpenDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  }

  async function createClaimInvite(e: FormEvent) {
    e.preventDefault();
    setInvSubmitting(true);
    setInvError('');
    try {
      const res = await adminApiRequest<{
        ok: boolean;
        shop: {
          name: string;
          slug: string;
          claimCode: string;
          permanentUrl: string;
        };
      }>('/api/admin/claim-invites', {
        method: 'POST',
        body: JSON.stringify({
          name: invName,
          category: invCategory,
          slug: invSlug || slugifyAdminInput(invName),
          phoneWhatsapp: invPhone,
          municipality: invMunicipality,
          neighborhood: invNeighborhood,
          addressLine: invAddress,
          description: invDescription,
          instagramUrl: invInstagram,
          tiktokUrl: invTiktok,
          openTime: invOpenTime,
          closeTime: invCloseTime,
          openDays: invOpenDays,
          services: invIncludeServices ? invServices : []
        })
      });
      setInviteModalOpen(false);
      setInviteCard({
        name: res.shop.name,
        slug: res.shop.slug,
        claimCode: res.shop.claimCode,
        permanentUrl: res.shop.permanentUrl
      });
      setMsg(`Perfil de invitación creado: /${res.shop.slug} (Código ${res.shop.claimCode})`);
      await loadOverview();
    } catch (err) {
      setInvError(
        err instanceof Error ? err.message : 'No pudimos crear el perfil de invitación.'
      );
    } finally {
      setInvSubmitting(false);
    }
  }

  async function copyInviteText(value: string, field: 'link' | 'code') {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  async function copyInviteQrImage() {
    if (!inviteCard || !inviteQrDataUrl) return;
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const blob = await (await fetch(inviteQrDataUrl)).blob();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      } else {
        await navigator.clipboard.writeText(inviteCard.permanentUrl);
      }
      setCopiedField('qr');
      window.setTimeout(() => setCopiedField((prev) => (prev === 'qr' ? null : prev)), 2000);
    } catch {
      try {
        await navigator.clipboard.writeText(inviteCard.permanentUrl);
        setCopiedField('qr');
        window.setTimeout(() => setCopiedField((prev) => (prev === 'qr' ? null : prev)), 2000);
      } catch {
        // Ignore clipboard errors
      }
    }
  }

  function downloadInviteQrImage() {
    if (!inviteCard || !inviteQrDataUrl) return;
    const link = document.createElement('a');
    link.href = inviteQrDataUrl;
    link.download = `kortea-qr-${inviteCard.slug}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function openBulkInviteModal() {
    setBulkJsonInput('');
    setBulkError('');
    setBulkResult(null);
    setBulkCopiedKey(null);
    setBulkModalOpen(true);
  }

  async function submitBulkInvites(e: FormEvent) {
    e.preventDefault();
    setBulkError('');
    setBulkResult(null);

    let parsed: unknown;
    try {
      parsed = JSON.parse(bulkJsonInput);
    } catch {
      setBulkError('El JSON no es válido. Revisa la sintaxis e inténtalo de nuevo.');
      return;
    }

    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : null;

    if (!items || items.length === 0) {
      setBulkError('Pega un arreglo JSON ([...]) con al menos un negocio.');
      return;
    }

    setBulkSubmitting(true);
    try {
      const res = await adminApiRequest<{
        ok: boolean;
        created: BulkInviteCreatedItem[];
        skipped: BulkInviteSkippedItem[];
      }>('/api/admin/claim-invites/bulk', {
        method: 'POST',
        body: JSON.stringify({ items })
      });
      setBulkResult({ created: res.created || [], skipped: res.skipped || [] });
      setMsg(
        `Lote procesado: ${res.created.length} invitación(es) creada(s)${
          res.skipped.length > 0 ? `, ${res.skipped.length} omitida(s)` : ''
        }.`
      );
      await loadOverview();
    } catch (err) {
      setBulkError(
        err instanceof Error ? err.message : 'No pudimos procesar el lote de invitaciones.'
      );
    } finally {
      setBulkSubmitting(false);
    }
  }

  async function downloadBulkQrPng(slug: string, url: string) {
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 640,
        margin: 2,
        color: { dark: '#0B0B0D', light: '#FFFFFF' }
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `kortea-qr-${slug}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      setBulkError('No pudimos generar el QR PNG.');
    }
  }

  async function copyBulkText(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setBulkCopiedKey(key);
      window.setTimeout(() => setBulkCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  async function loadOverview() {
    if (!getAdminToken()) {
      setTokenReady(false);
      return;
    }
    setLoading(true);
    try {
      const res = await adminApiRequest<AdminOverview>('/api/admin/overview');
      setOverview(res);
      if (!subShopId && res.shops[0]) setSubShopId(res.shops[0].id);
      setError('');
    } catch (err) {
      const m = err instanceof Error ? err.message : 'Sesión inválida';
      if (m.toLowerCase().includes('administrador') || m.toLowerCase().includes('expir')) {
        setAdminToken(null);
        setTokenReady(false);
      }
      setError(m);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (tokenReady) void loadOverview();
  }, [tokenReady]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password })
      });
      setAdminToken(res.token);
      setTokenReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Credenciales incorrectas.');
    } finally {
      setLoading(false);
    }
  }

  async function activateSubscription(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await adminApiRequest<{ planTier: string; expiresAt: string | null }>(
        '/api/admin/subscriptions/activate',
        {
          method: 'POST',
          body: JSON.stringify({
            shopId: subShopId,
            planTier: subTier,
            monthsPaid: subMonths,
            amountMxn: subAmount,
            paymentChannel: subChannel,
            externalRef: subRef
          })
        }
      );
      setSubRef('');
      setMsg(
        `Plan actualizado a ${res.planTier}${res.expiresAt ? ` (vence ${res.expiresAt})` : ''}.`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo activar el plan.');
    }
  }

  async function enforceDowngrades() {
    try {
      const res = await adminApiRequest<{ downgradedCount: number }>(
        '/api/admin/subscriptions/enforce-downgrades',
        { method: 'POST' }
      );
      setMsg(
        `Graceful Downgrade ejecutado: ${res.downgradedCount} negocio(s) vencido(s) pasaron a FREE sin borrar datos.`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al ejecutar limpieza.');
    }
  }

  async function toggleShopFlag(id: string, field: 'isVerified' | 'isPublished', value: boolean) {
    try {
      await adminApiRequest(`/api/admin/shops/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: value })
      });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar negocio.');
    }
  }

  async function createBanner(e: FormEvent) {
    e.preventDefault();
    try {
      await adminApiRequest('/api/admin/banners', {
        method: 'POST',
        body: JSON.stringify({
          placement: banPlacement,
          sponsorName: banSponsor,
          headline: banHeadline,
          subtext: banSubtext,
          ctaLabel: banCta,
          imageUrl: banImageUrl,
          targetUrl: banTargetUrl,
          municipalityFilter: banMuni || null,
          activeUntil: banUntil || null,
          isActive: true
        })
      });
      setBanSponsor('');
      setBanHeadline('');
      setBanSubtext('');
      setBanTargetUrl('');
      setBanImageUrl('');
      setMsg('Banner patrocinado publicado en Guadalajara.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear banner.');
    }
  }

  async function toggleBannerActive(id: string, isActive: boolean) {
    try {
      await adminApiRequest(`/api/admin/banners/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive })
      });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar banner.');
    }
  }

  async function deleteBanner(id: string) {
    try {
      await adminApiRequest(`/api/admin/banners/${id}`, { method: 'DELETE' });
      setMsg('Banner eliminado.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar banner.');
    }
  }

  async function handleBannerFile(file: File) {
    setUploadingBannerImg(true);
    setError('');
    try {
      const up = await uploadCompressedImage(file, 'admin', {
        maxWidth: 960,
        maxHeight: 280,
        squareCrop: false
      });
      setBanImageUrl(up.url);
      setMsg(`Banner comprimido a ${(up.sizeBytes / 1024).toFixed(1)} KB y guardado en Edge.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir banner.');
    } finally {
      setUploadingBannerImg(false);
    }
  }

  if (!tokenReady || !overview) {
    return (
      <div className="max-w-md mx-auto">
        <form
          onSubmit={handleLogin}
          className="bg-[#141417] border border-white/[0.08] rounded-2xl p-6 sm:p-7 space-y-4"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#FAFAFA]" />
            <h1 className="font-display text-lg font-bold tracking-tight text-[#FAFAFA]">
              Super Admin Kortea
            </h1>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">Correo Admin</label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="correo@ejemplo.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:outline-none focus:border-white/25 transition"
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
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:outline-none focus:border-white/25 transition"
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
            {loading ? 'Entrando...' : 'Entrar a Super Admin'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#FAFAFA]" />
            <h1 className="font-display text-xl font-bold text-[#FAFAFA]">
              Super Admin Kortea Guadalajara
            </h1>
          </div>
          <p className="text-xs text-[#9A9AA3] mt-0.5">
            Corte GDL: {overview.weekStartGdl} → {overview.todayGdl} • 6 KPIs Semanales + SPEI + Banners
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openNewInviteModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" /> Crear perfil de invitación (QR)
          </button>
          <button
            type="button"
            onClick={openBulkInviteModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.12] text-[#FAFAFA] text-xs font-semibold transition cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" /> Importar lote (JSON)
          </button>
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-semibold text-[#9A9AA3] hover:text-[#FAFAFA] transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Salir Admin
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-semibold text-emerald-300 flex justify-between items-center">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="underline">
            OK
          </button>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs font-semibold text-red-300">
          {error}
        </div>
      )}

      {/* 6 Weekly Founder KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-3.5">
          <div className="text-[11px] text-[#9A9AA3]">1. WAU Shops (7d)</div>
          <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
            {overview.kpis.wauShops} / {overview.kpis.totalShops}
          </div>
          <div className="text-[11px] text-[#9A9AA3] mt-0.5">Negocios con actividad</div>
        </div>
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-3.5">
          <div className="text-[11px] text-[#9A9AA3]">2. Respuesta Barbero</div>
          <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
            {overview.kpis.medianResponseMinutes} min
          </div>
          <div className="text-[11px] text-[#9A9AA3] mt-0.5">Meta &lt; 25 min</div>
        </div>
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-3.5">
          <div className="text-[11px] text-[#9A9AA3]">3. Volumen Semanal</div>
          <div className="text-xl font-extrabold text-emerald-400 mt-1">
            ${overview.kpis.weeklyVolumeMxn}
          </div>
          <div className="text-[11px] text-[#9A9AA3] mt-0.5">
            {overview.kpis.weeklyTransactionsCount} mov. ({overview.kpis.weeklyCompletedApptsCount} {overview.kpis.weeklyCompletedApptsCount === 1 ? 'cita' : 'citas'})
          </div>
        </div>
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-3.5">
          <div className="text-[11px] text-[#9A9AA3]">4. Conversión a Pago</div>
          <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
            {overview.kpis.paidConversionPct}%
          </div>
          <div className="text-[11px] text-[#9A9AA3] mt-0.5">
            F:{overview.kpis.freeCount} • B:{overview.kpis.basicCount} • P:{overview.kpis.proCount}
          </div>
        </div>
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-3.5">
          <div className="text-[11px] text-[#9A9AA3]">5. Retención Pago</div>
          <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
            {overview.kpis.retentionPct}%
          </div>
          <div className="text-[11px] text-[#9A9AA3] mt-0.5">
            Por vencer: {overview.kpis.expiringSoonCount} • Venc.: {overview.kpis.expiredGraceCount}
          </div>
        </div>
        <div className="bg-[#1C1C21] border border-white/[0.12] rounded-2xl p-3.5">
          <div className="text-[11px] text-[#9A9AA3]">6. MRR vs Costo Cloud</div>
          <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
            ${overview.kpis.mrrMxn} / ${overview.kpis.cloudCostMxn}
          </div>
          <div className="text-[11px] text-[#9A9AA3] mt-0.5">MXN/mes en Cloudflare $0</div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[
          { id: 'SHOPS', label: `Negocios y Planes SPEI (${overview.shops.length})`, icon: Store },
          { id: 'BANNERS', label: `Banners Patrocinados (${overview.banners.length})`, icon: Megaphone },
          { id: 'LOGS', label: `Historial Suscripciones (${overview.subscriptionsLog.length})`, icon: BarChart3 }
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs border whitespace-nowrap transition ${
                tab === t.id
                  ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF] font-semibold'
                  : 'bg-[#1C1C21] text-[#9A9AA3] border-white/[0.08] font-medium hover:text-[#FAFAFA] hover:border-white/20'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'SHOPS' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* 1-click SPEI Activation Form */}
          <form
            onSubmit={activateSubscription}
            className="lg:col-span-4 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3 h-fit"
          >
            <h2 className="text-sm font-bold text-[#FAFAFA]">Activar Plan / Pago SPEI en 1 clic</h2>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Negocio</label>
              <select
                value={subShopId}
                onChange={(e) => setSubShopId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
              >
                {overview.shops.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#1C1C21] text-[#FAFAFA]">
                    {s.name} ({s.effectivePlanTier})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Plan</label>
                <select
                  value={subTier}
                  onChange={(e) => {
                    const tier = e.target.value as 'FREE' | 'BASIC' | 'PRO';
                    setSubTier(tier);
                    setSubAmount(
                      tier === 'PRO'
                        ? subMonths === 3
                          ? 400
                          : 150 * subMonths
                        : tier === 'BASIC'
                          ? subMonths === 3
                            ? 135
                            : 50 * subMonths
                          : 0
                    );
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
                >
                  <option value="FREE" className="bg-[#1C1C21] text-[#FAFAFA]">Gratis ($0)</option>
                  <option value="BASIC" className="bg-[#1C1C21] text-[#FAFAFA]">Básico ($50/mes)</option>
                  <option value="PRO" className="bg-[#1C1C21] text-[#FAFAFA]">Pro ($150/mes)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Meses</label>
                <select
                  value={subMonths}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    setSubMonths(m);
                    setSubAmount(
                      subTier === 'PRO'
                        ? m === 3
                          ? 400
                          : 150 * m
                        : subTier === 'BASIC'
                          ? m === 3
                            ? 135
                            : 50 * m
                          : 0
                    );
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
                >
                  <option value={1} className="bg-[#1C1C21] text-[#FAFAFA]">1 mes</option>
                  <option value={3} className="bg-[#1C1C21] text-[#FAFAFA]">3 meses (SPEI)</option>
                  <option value={12} className="bg-[#1C1C21] text-[#FAFAFA]">12 meses</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Monto MXN</label>
                <input
                  type="number"
                  min={0}
                  value={subAmount}
                  onChange={(e) => setSubAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] font-bold focus:outline-none focus:border-white/30 [color-scheme:dark]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Canal</label>
                <select
                  value={subChannel}
                  onChange={(e) => setSubChannel(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
                >
                  <option value="SPEI_MANUAL" className="bg-[#1C1C21] text-[#FAFAFA]">SPEI Transfer</option>
                  <option value="MERCADOPAGO" className="bg-[#1C1C21] text-[#FAFAFA]">Mercado Pago</option>
                  <option value="STRIPE" className="bg-[#1C1C21] text-[#FAFAFA]">Tarjeta Stripe</option>
                  <option value="PROMO" className="bg-[#1C1C21] text-[#FAFAFA]">Cortesía / Promo</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                Clave de rastreo / Referencia
              </label>
              <input
                type="text"
                value={subRef}
                onChange={(e) => setSubRef(e.target.value)}
                placeholder="Ej. SPEI-20261215-001"
                className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
            >
              Activar plan al instante
            </button>

            <button
              type="button"
              onClick={() => void enforceDowngrades()}
              className="w-full py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-semibold text-[#FAFAFA] transition"
            >
              Ejecutar Graceful Downgrade (+3 días gracia)
            </button>
          </form>

          {/* Shops Table */}
          <div className="lg:col-span-8 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#FAFAFA]">Negocios registrados en ZMG</h2>
            <div className="space-y-2.5">
              {overview.shops.map((s) => (
                <div
                  key={s.id}
                  className="p-3.5 rounded-xl bg-[#1C1C21] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-[#FAFAFA]">{s.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          s.effectivePlanTier === 'PRO'
                            ? 'bg-[#FFFFFF] text-[#0B0B0D]'
                            : s.effectivePlanTier === 'BASIC'
                              ? 'bg-white/[0.12] text-[#FAFAFA]'
                              : 'bg-[#141417] text-[#9A9AA3] border border-white/[0.08]'
                        }`}
                      >
                        {s.effectivePlanTier}
                      </span>
                      {s.isClaimed === false && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-500/30 text-[10px] font-bold font-mono">
                          Invitación · {s.claimCode || 'SIN CÓDIGO'}
                        </span>
                      )}
                      {s.isVerified && (
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" /> Verificado
                        </span>
                      )}
                      {s.inGracePeriod && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                          En periodo de gracia (3d)
                        </span>
                      )}
                      {s.isExpiredDowngrade && (
                        <span className="px-2 py-0.5 rounded-full bg-red-500/15 text-red-300 border border-red-500/30 text-[10px] font-bold">
                          Vencido → Graceful FREE
                        </span>
                      )}
                    </div>
                    <div className="text-[#9A9AA3]">
                      /{s.slug} • {s.neighborhood}, {s.municipality}
                      {s.isClaimed === false
                        ? ' • Pendiente de reclamo'
                        : ` • Dueño: ${s.ownerName} (${s.ownerEmail})`}
                    </div>
                    <div className="text-[#9A9AA3]">
                      Sillas: {s.staffCount} • Productos: {s.productsCount} • Citas:{' '}
                      {s.appointmentsCount}
                      {s.planExpiresAt ? ` • Vence: ${s.planExpiresAt}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {s.isClaimed === false && s.claimCode && (
                      <button
                        type="button"
                        onClick={() =>
                          setInviteCard({
                            name: s.name,
                            slug: s.slug,
                            claimCode: s.claimCode!,
                            permanentUrl: `https://kortea.adgg.uk/${s.slug}`
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] font-semibold transition cursor-pointer"
                      >
                        <QrCode className="w-3 h-3" /> QR / Código
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void toggleShopFlag(s.id, 'isVerified', !s.isVerified)}
                      className={`px-3 py-1.5 rounded-full border font-semibold transition ${
                        s.isVerified
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                          : 'bg-[#141417] border-white/[0.10] text-[#FAFAFA] hover:bg-[#27272E]'
                      }`}
                    >
                      {s.isVerified ? 'Quitar Verificado' : 'Verificar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleShopFlag(s.id, 'isPublished', !s.isPublished)}
                      className={`px-3 py-1.5 rounded-full border font-semibold transition ${
                        s.isPublished
                          ? 'bg-[#141417] border-white/[0.10] text-[#FAFAFA] hover:bg-[#27272E]'
                          : 'bg-red-500/15 border-red-500/30 text-red-300 hover:bg-red-500/20'
                      }`}
                    >
                      {s.isPublished ? 'Ocultar' : 'Publicar'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'BANNERS' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={createBanner}
            className="lg:col-span-5 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3 h-fit"
          >
            <h2 className="text-sm font-bold text-[#FAFAFA]">
              Alta de Banner Patrocinado (Solo cuentas FREE)
            </h2>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Ubicación</label>
              <select
                value={banPlacement}
                onChange={(e) => setBanPlacement(e.target.value as typeof banPlacement)}
                className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
              >
                <option value="PUBLIC_FREE_SHOP" className="bg-[#1C1C21] text-[#FAFAFA]">
                  Perfil público FREE (B2C)
                </option>
                <option value="OWNER_FREE_DASHBOARD" className="bg-[#1C1C21] text-[#FAFAFA]">
                  Panel de barbero FREE (B2B Insumos)
                </option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={banSponsor}
                onChange={(e) => setBanSponsor(e.target.value)}
                placeholder="Nombre del patrocinador"
                className="px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
              />
              <input
                type="text"
                value={banCta}
                onChange={(e) => setBanCta(e.target.value)}
                placeholder="Texto botón (CTA)"
                className="px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
              />
            </div>
            <input
              type="text"
              required
              value={banHeadline}
              onChange={(e) => setBanHeadline(e.target.value)}
              placeholder="Título principal del anuncio"
              className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
            />
            <input
              type="text"
              value={banSubtext}
              onChange={(e) => setBanSubtext(e.target.value)}
              placeholder="Subtítulo o descuento (opcional)"
              className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
            />
            <input
              type="url"
              required
              value={banTargetUrl}
              onChange={(e) => setBanTargetUrl(e.target.value)}
              placeholder="URL destino (ej. https://wa.me/521...)"
              className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
            />
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-xs font-semibold text-[#FAFAFA] cursor-pointer transition shrink-0">
                <Upload className="w-3.5 h-3.5" />
                {uploadingBannerImg ? 'Comprimiendo...' : 'Subir imagen .webp'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleBannerFile(f);
                  }}
                />
              </label>
              <input
                type="text"
                value={banImageUrl}
                onChange={(e) => setBanImageUrl(e.target.value)}
                placeholder="o URL imagen opcional"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={banMuni}
                onChange={(e) => setBanMuni(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
              >
                <option value="" className="bg-[#1C1C21] text-[#FAFAFA]">Toda la ZMG</option>
                {ZMG_ZONES.map((z) => (
                  <option
                    key={z.municipality}
                    value={z.municipality}
                    className="bg-[#1C1C21] text-[#FAFAFA]"
                  >
                    {z.municipality}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={banUntil}
                onChange={(e) => setBanUntil(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
            >
              Publicar banner
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#FAFAFA]">
              Banners activos e impresiones reales
            </h2>
            <div className="space-y-2.5">
              {overview.banners.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 rounded-xl bg-[#1C1C21] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-[#141417] border border-white/[0.08] text-[10px] font-bold text-[#9A9AA3]">
                        {b.placement}
                      </span>
                      <span className="font-bold text-[#FAFAFA]">{b.sponsorName}</span>
                    </div>
                    <div className="font-semibold text-[#D4D4D8]">{b.headline}</div>
                    <div className="text-[#9A9AA3]">
                      Impresiones: <strong className="text-[#FAFAFA]">{b.impressionsCount}</strong> • Clics:{' '}
                      <strong className="text-[#FAFAFA]">{b.clicksCount}</strong> • CTR:{' '}
                      <strong className="text-[#FAFAFA]">{b.ctrPct}%</strong>
                      {b.municipalityFilter ? ` • Zona: ${b.municipalityFilter}` : ' • Toda ZMG'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void toggleBannerActive(b.id, !b.isActive)}
                      className={`px-3 py-1.5 rounded-full border font-semibold transition ${
                        b.isActive
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                          : 'bg-[#141417] border-white/[0.10] text-[#9A9AA3] hover:text-[#FAFAFA]'
                      }`}
                    >
                      {b.isActive ? 'Activo' : 'Pausado'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteBannerTarget({
                          id: b.id,
                          sponsorName: b.sponsorName,
                          headline: b.headline
                        })
                      }
                      aria-label={`Eliminar banner ${b.headline}`}
                      className="p-1.5 text-[#9A9AA3] hover:text-red-400 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'LOGS' && (
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#FAFAFA]">
            Bitácora de activaciones SPEI / Planes
          </h2>
          {overview.subscriptionsLog.length === 0 ? (
            <div className="text-xs text-[#9A9AA3] py-6 text-center">
              Sin pagos registrados aún.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.08] text-xs">
              {overview.subscriptionsLog.map((l) => (
                <div key={l.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#FAFAFA]">
                      {l.shopName} → {l.planTier} ({l.monthsPaid}{' '}
                      {l.monthsPaid === 1 ? 'mes' : 'meses'})
                    </div>
                    <div className="text-[#9A9AA3]">
                      Canal: {l.paymentChannel} {l.externalRef ? `• Ref: ${l.externalRef}` : ''}{' '}
                      {l.expiresAt ? `• Vence: ${l.expiresAt}` : ''}
                    </div>
                  </div>
                  <div className="font-bold text-emerald-400">${l.amountMxn} MXN</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <ConfirmModal
        open={deleteBannerTarget !== null}
        variant="danger"
        title="¿Eliminar banner?"
        summaryItems={
          deleteBannerTarget
            ? [
                { label: 'Patrocinador', value: deleteBannerTarget.sponsorName },
                { label: 'Titular', value: deleteBannerTarget.headline }
              ]
            : undefined
        }
        warningText="Este banner dejará de mostrarse inmediatamente y su historial visible se retirará del panel. Esta acción es permanente."
        confirmLabel="Eliminar banner"
        loading={deleteBannerBusy}
        onConfirm={async () => {
          if (!deleteBannerTarget) return;
          setDeleteBannerBusy(true);
          try {
            await deleteBanner(deleteBannerTarget.id);
          } finally {
            setDeleteBannerBusy(false);
            setDeleteBannerTarget(null);
          }
        }}
        onCancel={() => setDeleteBannerTarget(null)}
      />

      <ConfirmModal
        open={logoutConfirmOpen}
        variant="confirm"
        title="¿Cerrar sesión?"
        warningText="Tendrás que volver a iniciar sesión para acceder a tu cuenta."
        cancelLabel="Cancelar"
        confirmLabel="Sí, cerrar sesión"
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          clearAllSessions();
          setOverview(null);
          setTokenReady(false);
        }}
        onCancel={() => setLogoutConfirmOpen(false)}
      />

      {/* Create Claim Invite Modal */}
      {inviteModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Crear perfil de invitación (QR)"
        >
          <form
            onSubmit={createClaimInvite}
            className="w-full max-w-2xl bg-[#141417] border border-white/[0.12] rounded-2xl p-5 sm:p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#FAFAFA] flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-[#FAFAFA]" />
                  Crear perfil de invitación (QR)
                </h2>
                <p className="text-xs text-[#9A9AA3] mt-0.5">
                  No aparecerá en Explorar hasta que el dueño reclame y publique, pero abrirá en vivo en su link permanente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                aria-label="Cerrar modal"
                className="p-1.5 rounded-lg text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06] transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                  Nombre del negocio *
                </label>
                <input
                  type="text"
                  required
                  value={invName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setInvName(val);
                    if (!invSlugTouched) {
                      setInvSlug(slugifyAdminInput(val));
                    }
                  }}
                  placeholder="Ej. Barbería El Patrón"
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Giro</label>
                <select
                  value={invCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value as 'BARBERSHOP' | 'SALON' | 'UNISEX';
                    setInvCategory(nextCat);
                    setInvServices(
                      (SAMPLE_SERVICES_BY_CATEGORY[nextCat] || SAMPLE_SERVICES_BY_CATEGORY.BARBERSHOP).map(
                        (s) => ({ ...s })
                      )
                    );
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
                >
                  <option value="BARBERSHOP" className="bg-[#1C1C21] text-[#FAFAFA]">
                    Barbería
                  </option>
                  <option value="SALON" className="bg-[#1C1C21] text-[#FAFAFA]">
                    Estética / Salón
                  </option>
                  <option value="UNISEX" className="bg-[#1C1C21] text-[#FAFAFA]">
                    Unisex
                  </option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                  Slug permanente *
                </label>
                <div className="flex items-center rounded-xl bg-[#1C1C21] border border-white/[0.10] overflow-hidden focus-within:border-white/30">
                  <span className="pl-3 pr-1 text-[11px] text-[#9A9AA3] font-mono select-none">
                    kortea.adgg.uk/
                  </span>
                  <input
                    type="text"
                    required
                    value={invSlug}
                    onChange={(e) => {
                      setInvSlugTouched(true);
                      setInvSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9-]+/g, '-')
                          .replace(/^-+/, '')
                          .slice(0, 50)
                      );
                    }}
                    placeholder="barberia-el-patron"
                    className="w-full py-2 pr-3 bg-transparent text-xs font-mono text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                  Teléfono / WhatsApp (10 dígitos) *
                </label>
                <input
                  type="tel"
                  required
                  value={invPhone}
                  onChange={(e) => setInvPhone(e.target.value)}
                  placeholder="33 1234 5678"
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Municipio</label>
                <select
                  value={invMunicipality}
                  onChange={(e) => {
                    const m = e.target.value;
                    setInvMunicipality(m);
                    const first = ZMG_ZONES.find((z) => z.municipality === m)?.neighborhoods[0] || '';
                    setInvNeighborhood(first);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
                >
                  {ZMG_ZONES.map((z) => (
                    <option key={z.municipality} value={z.municipality} className="bg-[#1C1C21] text-[#FAFAFA]">
                      {z.municipality}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Colonia</label>
                <input
                  type="text"
                  list="admin-invite-neighborhoods"
                  required
                  value={invNeighborhood}
                  onChange={(e) => setInvNeighborhood(e.target.value)}
                  placeholder="Ej. Chapultepec / Americana"
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
                />
                <datalist id="admin-invite-neighborhoods">
                  {inviteNeighborhoods.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                Dirección (calle y número) *
              </label>
              <input
                type="text"
                required
                value={invAddress}
                onChange={(e) => setInvAddress(e.target.value)}
                placeholder="Ej. Av. Chapultepec Sur 240, Local 3"
                className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                Descripción corta
              </label>
              <textarea
                rows={2}
                value={invDescription}
                onChange={(e) => setInvDescription(e.target.value)}
                placeholder="Ej. Cortes clásicos, fade moderno y barba con atención sin filas en el corazón de la colonia."
                className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30 resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="inv-instagram"
                  className="block text-xs font-medium text-[#9A9AA3] mb-1"
                >
                  Instagram (@usuario o link)
                </label>
                <input
                  id="inv-instagram"
                  type="text"
                  value={invInstagram}
                  onChange={(e) => setInvInstagram(e.target.value)}
                  placeholder="@mi_barberia"
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
                />
              </div>
              <div>
                <label
                  htmlFor="inv-tiktok"
                  className="block text-xs font-medium text-[#9A9AA3] mb-1"
                >
                  TikTok (@usuario o link)
                </label>
                <input
                  id="inv-tiktok"
                  type="text"
                  value={invTiktok}
                  onChange={(e) => setInvTiktok(e.target.value)}
                  placeholder="@mi_barberia"
                  className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
                />
              </div>
            </div>

            {/* Base Schedule */}
            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#FAFAFA]">Horarios base</span>
                <div className="flex items-center gap-2 text-xs">
                  <input
                    type="time"
                    value={invOpenTime}
                    onChange={(e) => setInvOpenTime(e.target.value)}
                    className="px-2.5 py-1 rounded-lg bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] [color-scheme:dark]"
                  />
                  <span className="text-[#9A9AA3]">a</span>
                  <input
                    type="time"
                    value={invCloseTime}
                    onChange={(e) => setInvCloseTime(e.target.value)}
                    className="px-2.5 py-1 rounded-lg bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] [color-scheme:dark]"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {INVITE_DAY_OPTIONS.map((d) => {
                  const active = invOpenDays.includes(d.day);
                  return (
                    <button
                      key={d.day}
                      type="button"
                      onClick={() => toggleInviteDay(d.day)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                        active
                          ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                          : 'bg-[#1C1C21] text-[#9A9AA3] border-white/[0.08] hover:text-[#FAFAFA]'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Sample Services */}
            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#FAFAFA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invIncludeServices}
                    onChange={(e) => setInvIncludeServices(e.target.checked)}
                    className="rounded accent-[#FFFFFF] w-3.5 h-3.5"
                  />
                  Incluir servicios de muestra realistas ({invServices.length})
                </label>
                {invIncludeServices && invServices.length < 4 && (
                  <button
                    type="button"
                    onClick={() =>
                      setInvServices((prev) => [
                        ...prev,
                        { name: '', durationMin: 30, priceMxn: 200 }
                      ])
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FAFAFA] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Añadir
                  </button>
                )}
              </div>

              {invIncludeServices && (
                <div className="space-y-2">
                  {invServices.map((sv, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={sv.name}
                        onChange={(e) =>
                          setInvServices((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, name: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Servicio"
                        className="col-span-6 px-2.5 py-1.5 rounded-lg bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA]"
                      />
                      <input
                        type="number"
                        min={10}
                        max={240}
                        value={sv.durationMin}
                        onChange={(e) =>
                          setInvServices((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, durationMin: Number(e.target.value) } : item
                            )
                          )
                        }
                        title="Duración en minutos"
                        className="col-span-3 px-2 py-1.5 rounded-lg bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] text-center"
                      />
                      <div className="col-span-3 flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          value={sv.priceMxn}
                          onChange={(e) =>
                            setInvServices((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, priceMxn: Number(e.target.value) } : item
                              )
                            )
                          }
                          title="Precio MXN"
                          className="w-full px-2 py-1.5 rounded-lg bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] text-center"
                        />
                        {invServices.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setInvServices((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Quitar servicio"
                            className="p-1 text-[#9A9AA3] hover:text-red-300 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  <p className="text-[11px] text-[#9A9AA3]">
                    Columnas: Nombre · Minutos · Precio MXN (el dueño podrá editarlos en su bienvenida).
                  </p>
                </div>
              )}
            </div>

            {invError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-xs text-red-200 font-medium">
                {invError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                className="px-4 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-semibold text-[#FAFAFA] transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={invSubmitting}
                className="px-5 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold transition disabled:opacity-60 cursor-pointer"
              >
                {invSubmitting ? 'Generando perfil y QR...' : 'Crear invitación y generar QR'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Ready Invite QR + Claim Code Card Modal */}
      {inviteCard && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Tarjeta de invitación QR"
        >
          <div className="w-full max-w-md bg-[#141417] border border-white/[0.12] rounded-2xl p-5 sm:p-6 space-y-4 my-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-200 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  Perfil de invitación listo
                </span>
                <h2 className="font-display text-lg font-bold text-[#FAFAFA] mt-1.5">
                  {inviteCard.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInviteCard(null)}
                aria-label="Cerrar tarjeta"
                className="p-1.5 rounded-lg text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06] transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* QR Code Preview */}
            <div className="flex flex-col items-center gap-3 rounded-2xl bg-[#0B0B0D] border border-white/[0.08] p-5">
              {inviteQrDataUrl ? (
                <img
                  src={inviteQrDataUrl}
                  alt={`QR permanente de ${inviteCard.name}`}
                  className="w-48 h-48 rounded-xl bg-white p-2 shadow-lg"
                />
              ) : (
                <div className="w-48 h-48 rounded-xl bg-white/10 animate-pulse" />
              )}
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={downloadInviteQrImage}
                  disabled={!inviteQrDataUrl}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Descargar PNG
                </button>
                <button
                  type="button"
                  onClick={() => void copyInviteQrImage()}
                  disabled={!inviteQrDataUrl}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-xs font-semibold text-[#FAFAFA] transition disabled:opacity-50 cursor-pointer"
                >
                  {copiedField === 'qr' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" /> QR copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" /> Copiar QR
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Permanent Link */}
            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3.5 space-y-1.5">
              <div className="text-[11px] font-medium text-[#9A9AA3]">
                Enlace permanente (mismo QR antes y después de reclamar)
              </div>
              <div className="flex items-center justify-between gap-2">
                <a
                  href={`/${inviteCard.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono text-[#FAFAFA] hover:underline truncate inline-flex items-center gap-1"
                >
                  {inviteCard.permanentUrl} <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
                <button
                  type="button"
                  onClick={() => void copyInviteText(inviteCard.permanentUrl, 'link')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-[11px] font-semibold text-[#FAFAFA] shrink-0 cursor-pointer"
                >
                  {copiedField === 'link' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" /> Copiar
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Claim Code */}
            <div className="rounded-xl bg-[#0B0B0D] border border-white/15 p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-medium text-[#9A9AA3]">
                  Código de invitación (para la tarjetita física)
                </div>
                <div className="font-mono text-2xl font-extrabold tracking-[0.2em] text-[#FAFAFA] mt-0.5">
                  {inviteCard.claimCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void copyInviteText(inviteCard.claimCode, 'code')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold shrink-0 cursor-pointer"
              >
                {copiedField === 'code' ? (
                  <>
                    <Check className="w-3.5 h-3.5" /> Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copiar código
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Claim Invites JSON Import Modal */}
      {bulkModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Importar lote (JSON)"
        >
          <div className="w-full max-w-2xl bg-[#141417] border border-white/[0.12] rounded-2xl p-5 sm:p-6 space-y-4 my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#FAFAFA] flex items-center gap-2">
                  <Upload className="w-4 h-4 text-[#FAFAFA]" />
                  Importar lote (JSON)
                </h2>
                <p className="text-xs text-[#9A9AA3] mt-0.5">
                  Pega un arreglo JSON de negocios para generar múltiples perfiles de invitación,
                  códigos y QRs en 1 clic.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                aria-label="Cerrar modal de importación"
                className="p-1.5 rounded-lg text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06] transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={submitBulkInvites} className="space-y-3">
              <div>
                <label
                  htmlFor="bulk-invites-json"
                  className="block text-[11px] font-semibold text-[#9A9AA3] mb-1.5"
                >
                  Arreglo JSON de negocios
                </label>
                <textarea
                  id="bulk-invites-json"
                  value={bulkJsonInput}
                  onChange={(e) => setBulkJsonInput(e.target.value)}
                  rows={8}
                  spellCheck={false}
                  placeholder={`[\n  {\n    "name": "Barbería Chapultepec",\n    "category": "BARBERSHOP",\n    "slug": "barberia-chapultepec",\n    "phone": "3312345678",\n    "address": "Av. Chapultepec 120",\n    "neighborhood": "Chapultepec / Americana",\n    "municipality": "Guadalajara",\n    "description": "Cortes clásicos y fade",\n    "instagramUrl": "@barberia_chapultepec",\n    "tiktokUrl": "@barberia_chapultepec",\n    "schedules": [{ "dayOfWeek": 1, "openTime": "10:00", "closeTime": "20:00", "isClosed": false }],\n    "sampleServices": true\n  }\n]`}
                  className="w-full rounded-xl bg-[#0B0B0D] border border-white/[0.10] focus:border-white/30 px-3 py-2.5 text-xs font-mono text-[#FAFAFA] placeholder:text-[#52525B] outline-none resize-y"
                />
              </div>

              {bulkError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                  {bulkError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(false)}
                  className="px-4 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-semibold text-[#9A9AA3] hover:text-[#FAFAFA] transition cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  disabled={bulkSubmitting || !bulkJsonInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  {bulkSubmitting ? 'Creando invitaciones...' : 'Crear invitaciones'}
                </button>
              </div>
            </form>

            {bulkResult && (
              <div className="pt-3 border-t border-white/[0.08] space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {bulkResult.created.length} creado(s)
                  </span>
                  {bulkResult.skipped.length > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-200 font-semibold">
                      {bulkResult.skipped.length} omitido(s)
                    </span>
                  )}
                </div>

                {bulkResult.created.length > 0 && (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {bulkResult.created.map((item) => (
                      <div
                        key={item.slug}
                        className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-bold text-[#FAFAFA] truncate">
                            {item.name || item.slug}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <a
                              href={`/${item.slug}`}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono text-[#A1A1AA] hover:text-[#FAFAFA] hover:underline inline-flex items-center gap-1 truncate max-w-xs"
                            >
                              {item.url}
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                            <span className="px-2 py-0.5 rounded-md bg-white/[0.08] font-mono font-bold tracking-wider text-[#FAFAFA]">
                              {item.claimCode}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void copyBulkText(item.claimCode, `code-${item.slug}`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-[11px] font-semibold text-[#FAFAFA] cursor-pointer"
                          >
                            {bulkCopiedKey === `code-${item.slug}` ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" /> Código
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" /> Código
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void downloadBulkQrPng(item.slug, item.url)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-[11px] font-bold cursor-pointer"
                          >
                            <Download className="w-3 h-3" /> Descargar QR PNG
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {bulkResult.skipped.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-amber-200">Omitidos</div>
                    <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                      {bulkResult.skipped.map((sk, idx) => (
                        <div
                          key={`${sk.slug || sk.name || 'item'}-${idx}`}
                          className="rounded-lg bg-amber-500/10 border border-amber-500/20 px-3 py-1.5 text-[11px] text-amber-200 flex items-center justify-between gap-2"
                        >
                          <span className="font-mono font-semibold truncate">
                            {sk.slug ? `/${sk.slug}` : sk.name || `Elemento #${idx + 1}`}
                          </span>
                          <span className="text-amber-100/80 text-right">{sk.reason}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
