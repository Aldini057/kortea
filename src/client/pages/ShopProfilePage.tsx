import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  MapPin,
  Clock,
  CheckCircle2,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Scissors,
  Calendar,
  UserCheck,
  ShoppingBag,
  Sparkles,
  Megaphone,
  Images,
  X
} from 'lucide-react';
import {
  apiRequest,
  clientApiRequest,
  emitAppointmentChange,
  formatTime12,
  getClientToken,
  getUpcomingDates,
  setClientToken
} from '../api.js';
import { CATEGORY_LABELS, DAY_NAMES_ES } from '../../shared/zmgZones.js';

interface ShopDetail {
  id: string;
  slug: string;
  name: string;
  category: string;
  planTier: string;
  isVerified: boolean;
  municipality: string;
  neighborhood: string;
  addressLine: string;
  mapsUrl: string | null;
  phoneWhatsapp: string;
  description: string | null;
  isClosedRestOfToday: boolean;
  closedTodayOverride?: string | null;
  galleryUrls?: string[];
  logoUrl?: string | null;
}

interface ServiceItem {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  priceMxn: number;
}

interface ProductItem {
  id: string;
  name: string;
  category: string;
  description: string | null;
  imageUrl: string | null;
  priceMxn: number;
  trackInventory: boolean;
  stockQty: number | null;
  outOfStock: boolean;
}

interface PromotionItem {
  id: string;
  title: string;
  description: string | null;
  serviceId: string;
  serviceName: string;
  serviceDuration: number;
  includedProductId: string | null;
  includedProductName: string | null;
  includedProductOutOfStock: boolean;
  regularPriceMxn: number;
  promoPriceMxn: number;
  validDays: number[] | null;
  validUntil: string | null;
}

interface AdBannerItem {
  id: string;
  sponsorName: string;
  headline: string;
  subtext: string | null;
  ctaLabel: string;
  imageUrl: string | null;
  clickUrl: string;
}

interface StaffItem {
  id: string;
  displayName: string;
}

interface ScheduleItem {
  day_of_week: number;
  open_time: string;
  close_time: string;
  break_start: string | null;
  break_end: string | null;
  is_closed: boolean;
}

interface SlotItem {
  startTime: string;
  endTime: string;
  label: string;
}

interface ClientMe {
  id: string;
  fullName: string;
  phone: string | null;
}

const PRODUCT_CAT_LABELS: Record<string, string> = {
  STYLING: 'Cera / Gel',
  BEARD: 'Barba',
  HAIR: 'Cabello',
  SKINCARE: 'Facial',
  OTHER: 'Otro'
};

function getShopInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w && w !== '&' && w.toLowerCase() !== 'de' && w.toLowerCase() !== 'la');
  if (words.length === 0) return 'K';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function getDayOfWeekUtc(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function isShopClosedOnDate(
  dateStr: string,
  todayStr: string,
  schedList: ScheduleItem[],
  shopData: ShopDetail | null
): boolean {
  if (shopData?.closedTodayOverride && dateStr === shopData.closedTodayOverride) {
    return true;
  }
  if (dateStr === todayStr && shopData?.isClosedRestOfToday) {
    return true;
  }
  const dow = getDayOfWeekUtc(dateStr);
  const sched = schedList.find((sc) => sc.day_of_week === dow);
  return Boolean(sched?.is_closed);
}

export function ShopProfilePage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const dateCarouselRef = useRef<HTMLDivElement | null>(null);

  function scrollDateCarousel(direction: -1 | 1) {
    dateCarouselRef.current?.scrollBy({ left: direction * 240, behavior: 'smooth' });
  }

  const [shop, setShop] = useState<ShopDetail | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [promotions, setPromotions] = useState<PromotionItem[]>([]);
  const [adBanner, setAdBanner] = useState<AdBannerItem | null>(null);
  const [staff, setStaff] = useState<StaffItem[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [todayGdl, setTodayGdl] = useState('');

  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [selectedPromoId, setSelectedPromoId] = useState('');
  const [productCart, setProductCart] = useState<Record<string, number>>({});
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);

  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [closedReason, setClosedReason] = useState('NONE');
  const [slotsLoading, setSlotsLoading] = useState(false);

  // Client session state
  const [clientMe, setClientMe] = useState<ClientMe | null>(null);
  const [authTab, setAuthTab] = useState<'register' | 'login'>('register');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientPassword, setClientPassword] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [clientNotes, setClientNotes] = useState('');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function refreshClientSession() {
    if (!getClientToken()) {
      setClientMe(null);
      return;
    }
    try {
      const res = await clientApiRequest<{ client: ClientMe }>('/api/client/me');
      setClientMe(res.client);
    } catch {
      setClientToken(null);
      setClientMe(null);
    }
  }

  useEffect(() => {
    void refreshClientSession();
    const handler = () => void refreshClientSession();
    window.addEventListener('kortea-auth-change', handler);
    return () => window.removeEventListener('kortea-auth-change', handler);
  }, []);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    setError('');
    setSelectedPromoId('');
    setProductCart({});
    apiRequest<{
      shop: ShopDetail;
      services: ServiceItem[];
      products: ProductItem[];
      promotions: PromotionItem[];
      adBanner: AdBannerItem | null;
      staff: StaffItem[];
      schedules: ScheduleItem[];
      todayGdl: string;
    }>(`/api/public/shops/${encodeURIComponent(slug)}`)
      .then((res) => {
        setShop(res.shop);
        setServices(res.services);
        setProducts(res.products || []);
        setPromotions(res.promotions || []);
        setAdBanner(res.adBanner || null);
        setStaff(res.staff);
        setSchedules(res.schedules);
        setTodayGdl(res.todayGdl);
        if (res.services[0]) setSelectedServiceId(res.services[0].id);
        if (res.staff[0]) setSelectedStaffId(res.staff[0].id);

        const upcoming = getUpcomingDates(res.todayGdl, 14);
        const firstOpen = upcoming.find(
          (d) => !isShopClosedOnDate(d.date, res.todayGdl, res.schedules, res.shop)
        );
        setSelectedDate(firstOpen ? firstOpen.date : res.todayGdl);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'No pudimos abrir este perfil.');
      })
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    if (!slug || !selectedDate || !selectedServiceId) return;
    setSlotsLoading(true);
    setSelectedTime('');
    const params = new URLSearchParams({
      date: selectedDate,
      serviceId: selectedServiceId
    });
    if (selectedStaffId) params.set('staffId', selectedStaffId);

    apiRequest<{ slots: SlotItem[]; closedReason: string }>(
      `/api/public/shops/${encodeURIComponent(slug)}/slots?${params.toString()}`
    )
      .then((res) => {
        setSlots(res.slots);
        setClosedReason(res.closedReason);
      })
      .catch(() => {
        setSlots([]);
      })
      .finally(() => setSlotsLoading(false));
  }, [slug, selectedDate, selectedServiceId, selectedStaffId]);

  const selectedService = services.find((s) => s.id === selectedServiceId);
  const selectedPromo = promotions.find((pr) => pr.id === selectedPromoId) || null;
  const dateChips = todayGdl
    ? getUpcomingDates(todayGdl, 14).map((dc) => ({
        ...dc,
        dayOfWeek: getDayOfWeekUtc(dc.date),
        isClosed: isShopClosedOnDate(dc.date, todayGdl, schedules, shop)
      }))
    : [];

  const cartItems = Object.entries(productCart)
    .filter(([, qty]) => qty > 0)
    .map(([productId, qty]) => {
      const product = products.find((p) => p.id === productId);
      return product ? { product, qty } : null;
    })
    .filter((x): x is { product: ProductItem; qty: number } => Boolean(x));

  const basePriceMxn = selectedPromo
    ? selectedPromo.promoPriceMxn
    : selectedService?.priceMxn || 0;
  const productsTotalMxn = cartItems.reduce(
    (sum, item) => sum + item.product.priceMxn * item.qty,
    0
  );
  const totalQuotedMxn = Number((basePriceMxn + productsTotalMxn).toFixed(2));

  function updateProductQty(product: ProductItem, delta: number) {
    setProductCart((prev) => {
      const current = prev[product.id] || 0;
      const maxQty =
        product.trackInventory && product.stockQty !== null
          ? Math.min(3, product.stockQty)
          : 3;
      const next = Math.max(0, Math.min(maxQty, current + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[product.id];
      else copy[product.id] = next;
      return copy;
    });
  }

  async function loginDemoClientInline() {
    setError('');
    try {
      const res = await apiRequest<{ token: string; client: ClientMe }>('/api/client/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'cliente@kortea.mx', password: 'kortea123' })
      });
      setClientToken(res.token);
      setClientMe(res.client);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo entrar al cliente demo.');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!slug || !selectedServiceId || !selectedDate || !selectedTime) return;
    setSubmitting(true);
    setError('');

    try {
      if (!clientMe) {
        if (authTab === 'register') {
          const reg = await apiRequest<{ token: string; client: ClientMe }>('/api/client/register', {
            method: 'POST',
            body: JSON.stringify({
              fullName: clientName.trim(),
              phone: clientPhone.trim(),
              email: clientEmail.trim() || undefined,
              password: clientPassword
            })
          });
          setClientToken(reg.token);
          setClientMe(reg.client);
        } else {
          const log = await apiRequest<{ token: string; client: ClientMe }>('/api/client/login', {
            method: 'POST',
            body: JSON.stringify({
              identifier: loginIdentifier.trim(),
              password: loginPassword
            })
          });
          setClientToken(log.token);
          setClientMe(log.client);
        }
      }

      const res = await clientApiRequest<{ id: string }>('/api/public/appointments', {
        method: 'POST',
        body: JSON.stringify({
          slug,
          serviceId: selectedServiceId,
          staffId: selectedStaffId,
          promotionId: selectedPromoId || undefined,
          products: cartItems.map((i) => ({ productId: i.product.id, qty: i.qty })),
          date: selectedDate,
          startTime: selectedTime,
          clientNotes: clientNotes.trim()
        })
      });
      emitAppointmentChange();
      navigate(`/c/${res.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-[#A1A1AA]">
        Cargando horarios disponibles...
      </div>
    );
  }

  if (!shop) {
    return (
      <div className="max-w-md mx-auto bg-[#141418] border border-[#2C2C35] rounded-2xl p-6 text-center space-y-3">
        <div className="font-bold text-lg text-[#FFFFFF]">Negocio no encontrado</div>
        <p className="text-sm text-[#A1A1AA]">
          {error || 'Revisa el enlace o busca otra barbería en Guadalajara.'}
        </p>
        <Link
          to="/"
          className="inline-block px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-sm font-semibold transition"
        >
          Ir al buscador
        </Link>
      </div>
    );
  }

  const isSalon = shop.category === 'SALON' || shop.category === 'UNISEX';

  return (
    <div className="max-w-3xl mx-auto space-y-5" data-shop-theme={shop.category}>
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A1A1AA] hover:text-[#FFFFFF]"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Volver al buscador de Guadalajara
      </Link>

      {/* Shop Header */}
      <div
        className="rounded-2xl p-5 sm:p-6 shadow-md space-y-3 border border-[#2C2C35]"
        style={{
          backgroundColor: 'var(--kortea-hero-bg)',
          color: '#FFFFFF'
        }}
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-3.5 min-w-0">
            {shop.logoUrl ? (
              <img
                src={shop.logoUrl}
                alt={`Logo de ${shop.name}`}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover shrink-0 border border-[#2C2C35]/60 bg-[#0A0A0C]"
              />
            ) : (
              <div
                aria-hidden="true"
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl shrink-0 border border-[#2C2C35]/60 bg-[#1E1E24] text-[#FFFFFF] font-display font-extrabold text-lg sm:text-xl flex items-center justify-center tracking-wide"
              >
                {getShopInitials(shop.name)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`text-[11px] font-bold uppercase tracking-wide px-2.5 py-0.5 rounded-full border ${
                    shop.category === 'BARBERSHOP'
                      ? 'bg-[#2563EB]/20 text-blue-300 border-[#2563EB]/50'
                      : 'bg-[#1E1E24] text-[#A1A1AA] border-[#2C2C35]'
                  }`}
                >
                  {CATEGORY_LABELS[shop.category] || 'Barbería'}
                </span>
                {shop.isVerified && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold bg-emerald-950/70 text-emerald-300 border border-emerald-700/60 px-2 py-0.5 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Verificado
                  </span>
                )}
                {shop.planTier === 'PRO' && (
                  <span
                    className="text-[11px] font-bold px-2 py-0.5 rounded-full"
                    style={{
                      backgroundColor: 'var(--kortea-accent)',
                      color: 'var(--kortea-cta-text)'
                    }}
                  >
                    PRO
                  </span>
                )}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#FFFFFF] mt-2">
                {shop.name}
              </h1>
            </div>
          </div>

          <span
            className={`text-xs font-semibold px-3 py-1 rounded-full border ${
              shop.isClosedRestOfToday
                ? 'bg-red-950/70 text-red-300 border-red-700/60'
                : 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
            }`}
          >
            {shop.isClosedRestOfToday ? 'Cerrado el resto de hoy' : '● Recibiendo solicitudes'}
          </span>
        </div>

        {shop.description && <p className="text-sm text-[#A1A1AA]">{shop.description}</p>}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#A1A1AA] pt-1">
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5" style={{ color: 'var(--kortea-accent)' }} />
            {shop.addressLine} ({shop.neighborhood})
          </span>
          {shop.mapsUrl && (
            <a
              href={shop.mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#A1A1AA] hover:text-[#FFFFFF] hover:underline"
            >
              Abrir mapa <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>

      {/* Work Gallery (BASIC / PRO only) */}
      {shop.planTier !== 'FREE' && shop.galleryUrls && shop.galleryUrls.length > 0 && (
        <section className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 sm:p-5 shadow-sm space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#FFFFFF] flex items-center gap-2">
              <Images className="w-4 h-4" style={{ color: 'var(--kortea-accent)' }} /> Galería de
              trabajos
            </h2>
            <span className="text-[11px] text-[#A1A1AA]">
              {shop.galleryUrls.length} foto{shop.galleryUrls.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {shop.galleryUrls.map((url, idx) => (
              <button
                key={url}
                type="button"
                onClick={() => setLightboxImg(url)}
                className="shrink-0 w-32 h-32 sm:w-36 sm:h-36 rounded-xl overflow-hidden border border-[#2C2C35] hover:border-[#A1A1AA] transition bg-[#0A0A0C]"
              >
                <img
                  src={url}
                  alt={`Trabajo ${idx + 1} de ${shop.name}`}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Discreet Sponsored Banner ONLY on FREE shops */}
      {adBanner && (
        <a
          href={adBanner.clickUrl}
          target="_blank"
          rel="noreferrer"
          className="block rounded-2xl bg-[#141418] border border-[#2C2C35] hover:border-[#A1A1AA] p-4 transition"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {adBanner.imageUrl ? (
                <img
                  src={adBanner.imageUrl}
                  alt={adBanner.sponsorName}
                  className="w-16 h-12 rounded-lg object-cover border border-[#2C2C35] shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-xl bg-[#1E1E24] text-[#FFFFFF] flex items-center justify-center shrink-0">
                  <Megaphone className="w-4 h-4" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#A1A1AA]">
                  Patrocinado en GDL • {adBanner.sponsorName}
                </div>
                <div className="text-xs sm:text-sm font-bold text-[#FFFFFF] truncate">
                  {adBanner.headline}
                </div>
                {adBanner.subtext && (
                  <div className="text-[11px] text-[#A1A1AA] truncate">{adBanner.subtext}</div>
                )}
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] text-xs font-semibold shrink-0">
              {adBanner.ctaLabel} →
            </span>
          </div>
        </a>
      )}

      {/* Booking Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 sm:p-6 shadow-sm space-y-6"
      >
        {/* Optional PRO Combos / Promotions */}
        {promotions.length > 0 && (
          <div className="space-y-2.5">
            <h2 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#A1A1AA]" /> Promociones y Combos
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {promotions.map((pr) => {
                const active = pr.id === selectedPromoId;
                return (
                  <button
                    key={pr.id}
                    type="button"
                    disabled={pr.includedProductOutOfStock}
                    onClick={() => {
                      if (active) {
                        setSelectedPromoId('');
                      } else {
                        setSelectedPromoId(pr.id);
                        setSelectedServiceId(pr.serviceId);
                      }
                    }}
                    className={`p-3.5 rounded-xl border text-left transition ${
                      active
                        ? 'border-[#A1A1AA] bg-[#1E1E24] text-[#FFFFFF] shadow-sm'
                        : 'border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] hover:border-[#A1A1AA]/70'
                    } disabled:opacity-50`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-sm text-[#FFFFFF]">{pr.title}</span>
                      <div className="text-right shrink-0">
                        <div className="text-[11px] line-through text-[#A1A1AA]/60">
                          ${pr.regularPriceMxn}
                        </div>
                        <div className="font-extrabold text-sm text-[#FFFFFF]">
                          ${pr.promoPriceMxn}
                        </div>
                      </div>
                    </div>
                    {pr.description && (
                      <p className="text-xs text-[#A1A1AA] mt-1">{pr.description}</p>
                    )}
                    <div
                      className={`text-[11px] font-semibold mt-1.5 ${
                        pr.includedProductOutOfStock
                          ? 'text-red-400'
                          : active
                            ? 'text-blue-300'
                            : 'text-[#A1A1AA]'
                      }`}
                    >
                      {pr.includedProductOutOfStock
                        ? 'Combo agotado temporalmente'
                        : active
                          ? '✓ Combo aplicado'
                          : 'Toca para aplicar combo'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 1: Service */}
        <div className="space-y-2.5">
          <h2 className="font-display text-sm font-bold text-[#FFFFFF] flex items-center gap-2">
            <Scissors className="w-4 h-4" style={{ color: 'var(--kortea-accent)' }} /> 1. Elige el
            servicio
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {services.map((svc) => {
              const active = svc.id === selectedServiceId && !selectedPromoId;
              const activeByPromo = svc.id === selectedServiceId && Boolean(selectedPromoId);
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => {
                    setSelectedServiceId(svc.id);
                    setSelectedPromoId('');
                  }}
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--kortea-accent)',
                          borderColor: 'var(--kortea-accent)',
                          color: 'var(--kortea-cta-text)'
                        }
                      : activeByPromo
                        ? {
                            backgroundColor: 'var(--kortea-elevated)',
                            borderColor: 'var(--kortea-accent)',
                            color: '#FFFFFF'
                          }
                        : undefined
                  }
                  className={`p-3.5 rounded-xl border text-left transition ${
                    active
                      ? 'shadow-sm'
                      : activeByPromo
                        ? ''
                        : 'border-[#2C2C35] hover:border-[#A1A1AA] bg-[#0A0A0C] text-[#FFFFFF]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-sm">{svc.name}</span>
                    <span
                      className="font-bold text-sm"
                      style={{
                        color: active ? 'var(--kortea-cta-text)' : '#A1A1AA'
                      }}
                    >
                      ${svc.priceMxn}
                    </span>
                  </div>
                  {svc.description && (
                    <p
                      className={`text-xs mt-1 ${active ? 'opacity-85' : 'text-[#A1A1AA]'}`}
                    >
                      {svc.description}
                    </p>
                  )}
                  <div
                    className={`text-xs mt-2 flex items-center gap-1 ${
                      active ? 'opacity-85' : 'text-[#A1A1AA]'
                    }`}
                  >
                    <Clock className="w-3 h-3" /> {svc.durationMin} min
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Product Showcase (BASIC / PRO) */}
        {products.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-[#2C2C35]/60">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#A1A1AA]" /> Aparta productos para tu cita
                (Opcional)
              </h2>
              <span className="text-[11px] text-[#A1A1AA]">Pagas en el local</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {products.map((prod) => {
                const qty = productCart[prod.id] || 0;
                return (
                  <div
                    key={prod.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      qty > 0
                        ? 'border-[#A1A1AA] bg-[#1E1E24]/60'
                        : 'border-[#2C2C35] bg-[#0A0A0C]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {prod.imageUrl ? (
                        <img
                          src={prod.imageUrl}
                          alt={prod.name}
                          className="w-12 h-12 rounded-lg object-cover border border-[#2C2C35] shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-[#1E1E24] text-[#A1A1AA] flex items-center justify-center shrink-0">
                          <ShoppingBag className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-[#FFFFFF] line-clamp-2 leading-snug">{prod.name}</div>
                        <div className="text-[11px] text-[#A1A1AA]">
                          {PRODUCT_CAT_LABELS[prod.category] || prod.category} •{' '}
                          <strong className="text-[#A1A1AA]">${prod.priceMxn} MXN</strong>
                        </div>
                        {prod.outOfStock ? (
                          <div className="text-[10px] font-bold text-red-300 mt-0.5">Agotado</div>
                        ) : prod.trackInventory && prod.stockQty !== null ? (
                          <div className="text-[10px] text-emerald-300 font-medium mt-0.5">
                            {prod.stockQty} disp.
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {prod.outOfStock ? (
                        <span className="text-[11px] px-2 py-1 rounded-lg bg-[#141418] text-[#A1A1AA]/60 border border-[#2C2C35] font-semibold">
                          Agotado
                        </span>
                      ) : qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => updateProductQty(prod, 1)}
                          className="px-2.5 py-1.5 rounded-lg border border-[#2C2C35] hover:border-[#A1A1AA] bg-[#141418] text-xs font-semibold text-[#FFFFFF] transition"
                        >
                          + Apartar
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 bg-[#0A0A0C] border border-[#2C2C35] text-[#FFFFFF] rounded-lg px-1.5 py-1 text-xs font-bold">
                          <button
                            type="button"
                            onClick={() => updateProductQty(prod, -1)}
                            className="w-5 h-5 rounded bg-[#1E1E24] hover:bg-[#2C2C35] text-[#FFFFFF]"
                          >
                            -
                          </button>
                          <span>{qty}</span>
                          <button
                            type="button"
                            onClick={() => updateProductQty(prod, 1)}
                            className="w-5 h-5 rounded bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF]"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Staff selector if > 1 */}
        {staff.length > 1 && (
          <div className="space-y-2">
            <h2 className="text-sm font-bold text-[#FFFFFF]">Con quién te atiendes</h2>
            <div className="flex flex-wrap gap-2">
              {staff.map((st) => {
                const active = selectedStaffId === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStaffId(st.id)}
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--kortea-accent)',
                            borderColor: 'var(--kortea-accent)',
                            color: 'var(--kortea-cta-text)'
                          }
                        : undefined
                    }
                    className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition ${
                      active
                        ? 'font-bold shadow-sm'
                        : 'border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] hover:border-[#A1A1AA]'
                    }`}
                  >
                    {st.displayName}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 2: Date */}
        <div className="space-y-2.5">
          <h2 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#A1A1AA]" /> 2. Elige el día
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Ver días anteriores"
              onClick={() => scrollDateCarousel(-1)}
              className="hidden md:flex shrink-0 w-8 h-8 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] hover:border-[#A1A1AA] text-[#A1A1AA] hover:text-[#FFFFFF] items-center justify-center transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div
              ref={dateCarouselRef}
              className="min-w-0 flex-1 flex gap-2.5 overflow-x-auto px-0.5 py-0.5 scroll-px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden snap-x snap-mandatory"
            >
              {dateChips.map((dc) => {
                const active = !dc.isClosed && dc.date === selectedDate;
                return (
                  <button
                    key={dc.date}
                    type="button"
                    disabled={dc.isClosed}
                    onClick={dc.isClosed ? undefined : () => setSelectedDate(dc.date)}
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--kortea-accent)',
                            borderColor: 'var(--kortea-accent)',
                            color: 'var(--kortea-cta-text)'
                          }
                        : undefined
                    }
                    className={`shrink-0 snap-start px-3 py-2 rounded-xl border text-center min-w-[78px] md:min-w-0 md:w-[calc((100%-50px)/6)] transition ${
                      dc.isClosed
                        ? 'opacity-40 cursor-not-allowed border-[#2C2C35]/60 bg-[#0A0A0C] text-[#A1A1AA]/60'
                        : active
                          ? 'shadow-sm'
                          : 'border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] hover:border-[#A1A1AA]'
                    }`}
                  >
                    <div className="text-xs font-bold">{dc.label}</div>
                    <div className={`text-[11px] ${active ? 'opacity-85' : 'text-[#A1A1AA]'}`}>
                      {dc.sub}
                    </div>
                    {dc.isClosed && (
                      <div className="text-[10px] font-semibold text-[#A1A1AA]/60 mt-0.5">Cerrado</div>
                    )}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-label="Ver días siguientes"
              onClick={() => scrollDateCarousel(1)}
              className="hidden md:flex shrink-0 w-8 h-8 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] hover:border-[#A1A1AA] text-[#A1A1AA] hover:text-[#FFFFFF] items-center justify-center transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Step 3: Time Slots */}
        <div className="space-y-2.5">
          <h2 className="font-display text-sm font-bold text-[#FFFFFF]">
            3. Horarios disponibles
          </h2>
          {slotsLoading ? (
            <div className="text-xs text-[#A1A1AA] py-3">Calculando espacios libres...</div>
          ) : slots.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-xs text-[#A1A1AA]">
              {closedReason === 'CLOSED_TODAY_OVERRIDE'
                ? 'El barbero cerró agenda por el resto del día de hoy. Prueba seleccionando mañana.'
                : closedReason === 'SCHEDULE_CLOSED'
                  ? 'Este negocio no abre este día de la semana. Elige otro día arriba.'
                  : 'Ya no quedan horarios disponibles este día. Selecciona otro día en el calendario.'}
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {slots.map((sl) => {
                const active = sl.startTime === selectedTime;
                return (
                  <button
                    key={sl.startTime}
                    type="button"
                    onClick={() => setSelectedTime(sl.startTime)}
                    style={
                      active
                        ? {
                            backgroundColor: 'var(--kortea-accent)',
                            borderColor: 'var(--kortea-accent)',
                            color: 'var(--kortea-cta-text)'
                          }
                        : undefined
                    }
                    className={`py-2.5 px-2 rounded-xl border text-xs font-semibold transition ${
                      active
                        ? 'shadow-sm font-bold'
                        : 'border-[#2C2C35] bg-[#0A0A0C] hover:border-[#A1A1AA] text-[#FFFFFF]'
                    }`}
                  >
                    {sl.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Step 4: Client Account Session */}
        <div className="space-y-3 pt-3 border-t border-[#2C2C35]/60">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-[#FFFFFF]">
              4. Tu cuenta de cliente (para recibir confirmaciones y sumar visitas)
            </h2>
          </div>

          {clientMe ? (
            <div className="p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-700/60 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-emerald-200">
                <UserCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>
                  Agendando como <strong>{clientMe.fullName}</strong> ({clientMe.phone})
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setClientToken(null);
                  setClientMe(null);
                }}
                className="font-semibold text-emerald-300 underline shrink-0"
              >
                Cambiar cuenta
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg bg-[#141418] border border-[#2C2C35] p-0.5">
                  <button
                    type="button"
                    onClick={() => setAuthTab('register')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                      authTab === 'register'
                        ? 'bg-[#1E1E24] text-[#FFFFFF] shadow-sm'
                        : 'text-[#A1A1AA]'
                    }`}
                  >
                    Soy nuevo (Cuenta rápida)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthTab('login')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                      authTab === 'login'
                        ? 'bg-[#1E1E24] text-[#FFFFFF] shadow-sm'
                        : 'text-[#A1A1AA]'
                    }`}
                  >
                    Ya tengo cuenta
                  </button>
                </div>

                <button
                  type="button"
                  onClick={loginDemoClientInline}
                  className="text-xs font-bold text-[#A1A1AA] hover:text-[#FFFFFF] underline"
                >
                  Usar Cliente Demo (Diego) en 1 clic
                </button>
              </div>

              {authTab === 'register' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                      Tu nombre
                    </label>
                    <input
                      type="text"
                      required
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder="Ej. Carlos Pérez"
                      className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#141418] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                      Celular (10 dígitos)
                    </label>
                    <input
                      type="tel"
                      required
                      value={clientPhone}
                      onChange={(e) => setClientPhone(e.target.value)}
                      placeholder="33 1234 5678"
                      className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#141418] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                      Crea una contraseña (mín. 6)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={clientPassword}
                      onChange={(e) => setClientPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#141418] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                      Correo (opcional)
                    </label>
                    <input
                      type="email"
                      value={clientEmail}
                      onChange={(e) => setClientEmail(e.target.value)}
                      placeholder="tu@correo.com"
                      className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#141418] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA] text-sm"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                      Celular o Correo
                    </label>
                    <input
                      type="text"
                      required
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      placeholder="3318429910 o cliente@kortea.mx"
                      className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#141418] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                      Contraseña
                    </label>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#141418] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 focus:outline-none focus:border-[#A1A1AA] text-sm"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
              {isSalon ? 'Nota opcional para tu estilista' : 'Nota opcional para el barbero'}
            </label>
            <input
              type="text"
              value={clientNotes}
              onChange={(e) => setClientNotes(e.target.value)}
              placeholder={
                isSalon
                  ? 'Ej. Corte en capas, peinado o llego 5 min antes'
                  : 'Ej. Fade medio con navaja, o llego 5 min antes'
              }
              className="w-full px-3 py-2.5 rounded-xl border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60 text-sm focus:outline-none focus:border-[#A1A1AA]"
            />
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-xs text-red-300 font-medium">
            {error}
          </div>
        )}

        <div className="sticky bottom-2 z-20 sm:static bg-[#141418]/95 backdrop-blur-md border border-[#2C2C35] sm:border-0 sm:border-t sm:border-[#2C2C35]/60 rounded-2xl sm:rounded-none p-3.5 sm:p-0 sm:pt-3 shadow-lg sm:shadow-none flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-[#A1A1AA] space-y-0.5">
            {selectedService ? (
              <>
                <div>
                  Pagas directo en el local:{' '}
                  <strong className="text-[#FFFFFF] text-sm">${totalQuotedMxn} MXN</strong>
                  {selectedTime && <> • {formatTime12(selectedTime)}</>}
                </div>
                {(selectedPromo || cartItems.length > 0) && (
                  <div className="text-[11px] font-medium text-[#A1A1AA]">
                    {selectedPromo
                      ? `${selectedPromo.title} ($${selectedPromo.promoPriceMxn})`
                      : `${selectedService.name} ($${selectedService.priceMxn})`}
                    {cartItems.length > 0 &&
                      ` + ${cartItems.map((i) => `${i.product.name} x${i.qty}`).join(', ')}`}
                  </div>
                )}
              </>
            ) : (
              'Selecciona un servicio'
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || !selectedTime}
            className="px-5 py-3 rounded-xl text-sm font-semibold transition disabled:bg-[#1E1E24]/50 disabled:text-[#A1A1AA]/60"
            style={
              !submitting && selectedTime
                ? {
                    backgroundColor: 'var(--kortea-accent)',
                    color: 'var(--kortea-cta-text)'
                  }
                : undefined
            }
          >
            {submitting
              ? 'Enviando solicitud...'
              : selectedTime
                ? `Solicitar cita (${formatTime12(selectedTime)})`
                : 'Elige un horario arriba'}
          </button>
        </div>
      </form>

      {/* Weekly Hours Summary */}
      <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 text-xs space-y-2">
        <h3 className="font-bold text-[#FFFFFF]">Horario habitual</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-[#A1A1AA]">
          {schedules.map((sc) => (
            <div key={sc.day_of_week} className="flex items-center justify-between gap-4 py-1 border-b border-[#2C2C35]/40">
              <span className="font-medium text-[#FFFFFF]">{DAY_NAMES_ES[sc.day_of_week]}</span>
              <span className="shrink-0">
                {sc.is_closed
                  ? 'Cerrado'
                  : `${formatTime12(sc.open_time)} – ${formatTime12(sc.close_time)}`}
              </span>
            </div>
          ))}
        </div>
      </div>

      {lightboxImg && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxImg(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImg(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="Cerrar foto"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImg}
            alt={`Trabajo de ${shop.name}`}
            className="max-w-full max-h-[85vh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
