import { useEffect, useState, type FormEvent } from 'react';
import {
  BarChart3,
  CheckCircle2,
  LogOut,
  Megaphone,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  Upload
} from 'lucide-react';
import {
  adminApiRequest,
  apiRequest,
  getAdminToken,
  setAdminToken
} from '../api.js';
import { uploadCompressedImage } from '../imageCompress.js';
import { ZMG_ZONES } from '../../shared/zmgZones.js';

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

  async function loginDemoAdmin() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'admin@kortea.mx', password: 'kortea123' })
      });
      setAdminToken(res.token);
      setTokenReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo entrar.');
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
      <div className="max-w-md mx-auto space-y-4">
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
            <Sparkles className="w-4 h-4 text-amber-600" /> Panel Fundador / Super Admin Kortea
          </div>
          <p className="text-xs text-amber-900">
            Entra en 1 clic con la cuenta Super Admin demo (<code>admin@kortea.mx</code>).
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loginDemoAdmin()}
            className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-bold"
          >
            Entrar como Super Admin Demo
          </button>
        </div>

        <form
          onSubmit={handleLogin}
          className="bg-white border border-stone-200 rounded-2xl p-6 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-600" />
            <h1 className="text-lg font-bold text-stone-900">Super Admin Kortea (`/admin`)</h1>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">Correo Admin</label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="admin@kortea.mx"
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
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
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
            />
          </div>
          {error && <div className="text-xs text-red-600 font-medium">{error}</div>}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-stone-900 text-white text-sm font-semibold"
          >
            {loading ? 'Entrando...' : 'Entrar a Super Admin'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-600" />
            <h1 className="text-xl font-bold text-stone-900">Super Admin Kortea Guadalajara</h1>
          </div>
          <p className="text-xs text-stone-500 mt-0.5">
            Corte GDL: {overview.weekStartGdl} → {overview.todayGdl} • 6 KPIs Semanales + SPEI + Banners
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setAdminToken(null);
            setOverview(null);
            setTokenReady(false);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-600 hover:text-stone-900"
        >
          <LogOut className="w-3.5 h-3.5" /> Salir Admin
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex justify-between items-center">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="underline">
            OK
          </button>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {/* 6 Weekly Founder KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-stone-200 rounded-2xl p-3.5">
          <div className="text-[11px] text-stone-500">1. WAU Shops (7d)</div>
          <div className="text-xl font-extrabold text-stone-900 mt-1">
            {overview.kpis.wauShops} / {overview.kpis.totalShops}
          </div>
          <div className="text-[11px] text-stone-500 mt-0.5">Negocios con actividad</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-2xl p-3.5">
          <div className="text-[11px] text-stone-500">2. Respuesta Barbero</div>
          <div className="text-xl font-extrabold text-stone-900 mt-1">
            {overview.kpis.medianResponseMinutes} min
          </div>
          <div className="text-[11px] text-stone-500 mt-0.5">Meta &lt; 25 min</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-2xl p-3.5">
          <div className="text-[11px] text-stone-500">3. Volumen Semanal</div>
          <div className="text-xl font-extrabold text-emerald-700 mt-1">
            ${overview.kpis.weeklyVolumeMxn}
          </div>
          <div className="text-[11px] text-stone-500 mt-0.5">
            {overview.kpis.weeklyTransactionsCount} mov. ({overview.kpis.weeklyCompletedApptsCount} {overview.kpis.weeklyCompletedApptsCount === 1 ? 'cita' : 'citas'})
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-2xl p-3.5">
          <div className="text-[11px] text-stone-500">4. Conversión a Pago</div>
          <div className="text-xl font-extrabold text-stone-900 mt-1">
            {overview.kpis.paidConversionPct}%
          </div>
          <div className="text-[11px] text-stone-500 mt-0.5">
            F:{overview.kpis.freeCount} • B:{overview.kpis.basicCount} • P:{overview.kpis.proCount}
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-2xl p-3.5">
          <div className="text-[11px] text-stone-500">5. Retención Pago</div>
          <div className="text-xl font-extrabold text-stone-900 mt-1">
            {overview.kpis.retentionPct}%
          </div>
          <div className="text-[11px] text-stone-500 mt-0.5">
            Por vencer: {overview.kpis.expiringSoonCount} • Venc.: {overview.kpis.expiredGraceCount}
          </div>
        </div>
        <div className="bg-stone-900 text-white rounded-2xl p-3.5">
          <div className="text-[11px] text-stone-300">6. MRR vs Costo Cloud</div>
          <div className="text-xl font-extrabold text-amber-400 mt-1">
            ${overview.kpis.mrrMxn} / ${overview.kpis.cloudCostMxn}
          </div>
          <div className="text-[11px] text-stone-300 mt-0.5">MXN/mes en Cloudflare $0</div>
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
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold border whitespace-nowrap ${
                tab === t.id
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white text-stone-700 border-stone-200'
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
            className="lg:col-span-4 bg-white border border-stone-200 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h2 className="text-sm font-bold text-stone-900">Activar Plan / Pago SPEI en 1 clic</h2>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Negocio</label>
              <select
                value={subShopId}
                onChange={(e) => setSubShopId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
              >
                {overview.shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.effectivePlanTier})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Plan</label>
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
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
                >
                  <option value="FREE">Gratis ($0)</option>
                  <option value="BASIC">Básico ($50/mes)</option>
                  <option value="PRO">Pro ($150/mes)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Meses</label>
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
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
                >
                  <option value={1}>1 mes</option>
                  <option value={3}>3 meses (SPEI)</option>
                  <option value={12}>12 meses</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Monto MXN</label>
                <input
                  type="number"
                  min={0}
                  value={subAmount}
                  onChange={(e) => setSubAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Canal</label>
                <select
                  value={subChannel}
                  onChange={(e) => setSubChannel(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
                >
                  <option value="SPEI_MANUAL">SPEI Transfer</option>
                  <option value="MERCADOPAGO">Mercado Pago</option>
                  <option value="STRIPE">Tarjeta Stripe</option>
                  <option value="PROMO">Cortesía / Promo</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Clave de rastreo / Referencia
              </label>
              <input
                type="text"
                value={subRef}
                onChange={(e) => setSubRef(e.target.value)}
                placeholder="Ej. SPEI-20261215-001"
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              Activar plan al instante
            </button>

            <button
              type="button"
              onClick={() => void enforceDowngrades()}
              className="w-full py-2 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              Ejecutar Graceful Downgrade (+3 días gracia)
            </button>
          </form>

          {/* Shops Table */}
          <div className="lg:col-span-8 bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-stone-900">Negocios registrados en ZMG</h2>
            <div className="space-y-2.5">
              {overview.shops.map((s) => (
                <div
                  key={s.id}
                  className="p-3.5 rounded-xl border border-stone-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-stone-900">{s.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          s.effectivePlanTier === 'PRO'
                            ? 'bg-stone-900 text-amber-400'
                            : s.effectivePlanTier === 'BASIC'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-stone-100 text-stone-700'
                        }`}
                      >
                        {s.effectivePlanTier}
                      </span>
                      {s.isVerified && (
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="w-3 h-3" /> Verificado
                        </span>
                      )}
                      {s.inGracePeriod && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-bold">
                          En periodo de gracia (3d)
                        </span>
                      )}
                      {s.isExpiredDowngrade && (
                        <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold">
                          Vencido → Graceful FREE
                        </span>
                      )}
                    </div>
                    <div className="text-stone-500">
                      /{s.slug} • {s.neighborhood}, {s.municipality} • Dueño: {s.ownerName} (
                      {s.ownerEmail})
                    </div>
                    <div className="text-stone-500">
                      Sillas: {s.staffCount} • Productos: {s.productsCount} • Citas:{' '}
                      {s.appointmentsCount}
                      {s.planExpiresAt ? ` • Vence: ${s.planExpiresAt}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleShopFlag(s.id, 'isVerified', !s.isVerified)}
                      className={`px-2.5 py-1.5 rounded-lg border font-semibold ${
                        s.isVerified
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-white border-stone-300 text-stone-700'
                      }`}
                    >
                      {s.isVerified ? 'Quitar Verificado' : 'Verificar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleShopFlag(s.id, 'isPublished', !s.isPublished)}
                      className={`px-2.5 py-1.5 rounded-lg border font-semibold ${
                        s.isPublished
                          ? 'bg-white border-stone-300 text-stone-700'
                          : 'bg-red-50 border-red-200 text-red-700'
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
            className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 space-y-3 h-fit"
          >
            <h2 className="text-sm font-bold text-stone-900">
              Alta de Banner Patrocinado (Solo cuentas FREE)
            </h2>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Ubicación</label>
              <select
                value={banPlacement}
                onChange={(e) => setBanPlacement(e.target.value as typeof banPlacement)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
              >
                <option value="PUBLIC_FREE_SHOP">Perfil público FREE (B2C)</option>
                <option value="OWNER_FREE_DASHBOARD">Panel de barbero FREE (B2B Insumos)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={banSponsor}
                onChange={(e) => setBanSponsor(e.target.value)}
                placeholder="Patrocinador (ej. Barber Supply)"
                className="px-3 py-2 rounded-xl border border-stone-300 text-xs"
              />
              <input
                type="text"
                value={banCta}
                onChange={(e) => setBanCta(e.target.value)}
                placeholder="Texto botón (CTA)"
                className="px-3 py-2 rounded-xl border border-stone-300 text-xs"
              />
            </div>
            <input
              type="text"
              required
              value={banHeadline}
              onChange={(e) => setBanHeadline(e.target.value)}
              placeholder="Título principal del anuncio"
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs"
            />
            <input
              type="text"
              value={banSubtext}
              onChange={(e) => setBanSubtext(e.target.value)}
              placeholder="Subtítulo o descuento (opcional)"
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs"
            />
            <input
              type="url"
              required
              value={banTargetUrl}
              onChange={(e) => setBanTargetUrl(e.target.value)}
              placeholder="URL destino (ej. https://wa.me/521...)"
              className="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs"
            />
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-300 text-xs font-semibold cursor-pointer hover:bg-stone-50">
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
                className="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={banMuni}
                onChange={(e) => setBanMuni(e.target.value)}
                className="px-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
              >
                <option value="">Toda la ZMG</option>
                {ZMG_ZONES.map((z) => (
                  <option key={z.municipality} value={z.municipality}>
                    {z.municipality}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={banUntil}
                onChange={(e) => setBanUntil(e.target.value)}
                className="px-3 py-2 rounded-xl border border-stone-300 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-stone-900 text-white text-xs font-bold"
            >
              Publicar banner
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-stone-900">Banners activos e impresiones reales</h2>
            <div className="space-y-2.5">
              {overview.banners.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 rounded-xl border border-stone-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-stone-100 text-[10px] font-bold text-stone-700">
                        {b.placement}
                      </span>
                      <span className="font-bold text-stone-900">{b.sponsorName}</span>
                    </div>
                    <div className="font-semibold text-stone-800">{b.headline}</div>
                    <div className="text-stone-500">
                      Impresiones: <strong>{b.impressionsCount}</strong> • Clics:{' '}
                      <strong>{b.clicksCount}</strong> • CTR: <strong>{b.ctrPct}%</strong>
                      {b.municipalityFilter ? ` • Zona: ${b.municipalityFilter}` : ' • Toda ZMG'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void toggleBannerActive(b.id, !b.isActive)}
                      className={`px-2.5 py-1.5 rounded-lg border font-semibold ${
                        b.isActive
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-stone-100 border-stone-300 text-stone-600'
                      }`}
                    >
                      {b.isActive ? 'Activo' : 'Pausado'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteBanner(b.id)}
                      className="p-1.5 text-stone-400 hover:text-red-600"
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
        <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-stone-900">Bitácora de activaciones SPEI / Planes</h2>
          {overview.subscriptionsLog.length === 0 ? (
            <div className="text-xs text-stone-500 py-6 text-center">Sin pagos registrados aún.</div>
          ) : (
            <div className="divide-y divide-stone-100 text-xs">
              {overview.subscriptionsLog.map((l) => (
                <div key={l.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                  <div>
                    <div className="font-bold text-stone-900">
                      {l.shopName} → {l.planTier} ({l.monthsPaid} {l.monthsPaid === 1 ? 'mes' : 'meses'})
                    </div>
                    <div className="text-stone-500">
                      Canal: {l.paymentChannel} {l.externalRef ? `• Ref: ${l.externalRef}` : ''}{' '}
                      {l.expiresAt ? `• Vence: ${l.expiresAt}` : ''}
                    </div>
                  </div>
                  <div className="font-bold text-emerald-700">${l.amountMxn} MXN</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
