import { useEffect, useRef, useState, type FormEvent, type TouchEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams, useLocation, Link } from 'react-router-dom';
import {
  MapPin,
  Phone,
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
  Images,
  X
} from 'lucide-react';
import {
  apiRequest,
  isNotFoundError,
  clientApiRequest,
  emitAppointmentChange,
  formatDateFriendly,
  formatTime12,
  getClientToken,
  getUpcomingDates,
  setClientToken
} from '../api.js';
import {
  generateDemoSlots,
  getDemoShopBySlug,
  getDemoTodayGdl
} from '../data/demoShops.js';
import { CATEGORY_LABELS, DAY_NAMES_ES } from '../../shared/zmgZones.js';
import { isStrongPassword, PASSWORD_POLICY_ERROR } from '../../shared/password.js';
import { isLaunchProPromoActive } from '../../shared/promo.js';
import { PasswordChecklist } from '../../components/PasswordChecklist.js';
import { ConfirmModal, type ConfirmSummaryItem } from '../../components/ConfirmModal.js';
import { NotFoundPage } from '../../components/NotFoundPage.js';

interface ShopDetail {
  id: string;
  slug: string;
  name: string;
  category: string;
  planTier: string;
  isVerified: boolean;
  isClaimed?: boolean;
  municipality: string;
  neighborhood: string;
  addressLine: string;
  mapsUrl: string | null;
  phoneWhatsapp: string;
  description: string | null;
  isClosedRestOfToday: boolean;
  closedTodayOverride?: string | null;
  coverUrl?: string | null;
  galleryUrls?: string[];
  logoUrl?: string | null;
  instagramUrl?: string | null;
  tiktokUrl?: string | null;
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

function isPromoEligibleOnDate(pr: PromotionItem, dateStr: string): boolean {
  if (pr.includedProductOutOfStock) return false;
  if (dateStr && pr.validUntil && dateStr > pr.validUntil) return false;
  if (dateStr && pr.validDays && pr.validDays.length > 0) {
    if (!pr.validDays.includes(getDayOfWeekUtc(dateStr))) return false;
  }
  return true;
}

function normalizeLocationText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function formatShopLocation(shop: ShopDetail): string {
  const address = (shop.addressLine || '').trim();
  const neighborhood = (shop.neighborhood || '').trim();
  const municipality = (shop.municipality || '').trim();

  const parts: string[] = [];
  if (address) parts.push(address);

  const joinedNormalized = () => normalizeLocationText(parts.join(', '));

  if (neighborhood) {
    const coreNeighborhood = normalizeLocationText(neighborhood)
      .replace(/^(?:col\.?|colonia)\s+/, '')
      .trim();
    if (!coreNeighborhood || !joinedNormalized().includes(coreNeighborhood)) {
      parts.push(neighborhood);
    }
  }

  if (municipality) {
    const normalizedMunicipality = normalizeLocationText(municipality);
    if (normalizedMunicipality && !joinedNormalized().includes(normalizedMunicipality)) {
      parts.push(municipality);
    }
  }

  return parts.join(', ');
}

const WHATSAPP_PREFILL_TEXT =
  'Hola, vi su página en Kortea y quisiera información';

function extractPhoneMx10(raw: string): string | null {
  const digits = (raw || '').replace(/\D/g, '');
  const local10 =
    digits.length === 12 && digits.startsWith('52')
      ? digits.slice(2)
      : digits.length === 13 && digits.startsWith('521')
        ? digits.slice(3)
        : digits;
  return local10.length === 10 ? local10 : null;
}

function formatPhoneMx(raw: string): string {
  const local10 = extractPhoneMx10(raw);
  if (local10) {
    return `${local10.slice(0, 2)} ${local10.slice(2, 6)} ${local10.slice(6)}`;
  }
  return (raw || '').trim();
}

function buildWhatsAppUrl(raw: string): string | null {
  const local10 = extractPhoneMx10(raw);
  if (!local10) return null;
  return `https://wa.me/52${local10}?text=${encodeURIComponent(WHATSAPP_PREFILL_TEXT)}`;
}

function usePrefersReducedMotion(): boolean {
  const [prefersReduced, setPrefersReduced] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setPrefersReduced(event.matches);
    setPrefersReduced(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return prefersReduced;
}

interface DemoConfirmedBooking {
  shopName: string;
  serviceLabel: string;
  productsLabel: string | null;
  staffLabel: string;
  dateTimeLabel: string;
  totalMxn: number;
  clientName: string | null;
}

export function ShopProfilePage({ demoMode = false }: { demoMode?: boolean }) {
  const { slug } = useParams<{ slug: string }>();
  const { pathname } = useLocation();
  const isDemoMode = demoMode || pathname.startsWith('/demos/');
  const navigate = useNavigate();
  const dateCarouselRef = useRef<HTMLDivElement | null>(null);

  function scrollDateCarousel(direction: -1 | 1) {
    const el = dateCarouselRef.current;
    if (!el) return;
    const step = Math.max(240, el.clientWidth - 20);
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  }

  const [shop, setShop] = useState<ShopDetail | null>(null);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [promotions, setPromotions] = useState<PromotionItem[]>([]);
  const [staff, setStaff] = useState<StaffItem[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [todayGdl, setTodayGdl] = useState('');

  const effectivePlanTier = (shop?.planTier || 'FREE').trim().toUpperCase();
  const showDiscreetKorteaSignature =
    Boolean(shop) && shop?.isClaimed === true && effectivePlanTier === 'FREE';
  const showLaunchProPromo = isLaunchProPromoActive();

  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [selectedPromoId, setSelectedPromoId] = useState('');
  const [productCart, setProductCart] = useState<Record<string, number>>({});
  const [comboAutoProducts, setComboAutoProducts] = useState<Set<string>>(() => new Set());
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [lightboxDragX, setLightboxDragX] = useState(0);
  const [lightboxDragging, setLightboxDragging] = useState(false);
  const [detailProduct, setDetailProduct] = useState<ProductItem | null>(null);

  useEffect(() => {
    if (!detailProduct) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailProduct(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [detailProduct]);

  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [closedReason, setClosedReason] = useState('NONE');
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [autoSkippedToday, setAutoSkippedToday] = useState(false);
  const autoAdvancePendingRef = useRef(true);
  const prefetchedSlotsRef = useRef<{ key: string; slots: SlotItem[]; closedReason: string } | null>(null);
  const shopContextRef = useRef<{ todayGdl: string; schedules: ScheduleItem[]; shop: ShopDetail | null }>({
    todayGdl: '',
    schedules: [],
    shop: null
  });
  shopContextRef.current = { todayGdl, schedules, shop };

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
  const hasFixedBottomBar = !loading && Boolean(shop);
  useEffect(() => {
    if (!hasFixedBottomBar) return;
    const footer = document.querySelector('footer');
    if (!footer) return;
    footer.classList.add('pb-36', 'sm:pb-28');
    return () => {
      footer.classList.remove('pb-36', 'sm:pb-28');
    };
  }, [hasFixedBottomBar]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmBookOpen, setConfirmBookOpen] = useState(false);
  const [demoConfirmedBooking, setDemoConfirmedBooking] = useState<DemoConfirmedBooking | null>(null);
  const [error, setError] = useState('');
  const [loadErrorType, setLoadErrorType] = useState<'none' | 'not_found' | 'server'>('none');
  const [reloadTick, setReloadTick] = useState(0);
  const [heroSlideIdx, setHeroSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const prefersReducedMotion = usePrefersReducedMotion();
  const heroTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const heroSwipedRef = useRef(false);
  const heroLastSwipeAtRef = useRef(0);
  const lightboxTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lightboxSwipedRef = useRef(false);
  const lightboxLastSwipeAtRef = useRef(0);

  useEffect(() => {
    if (!isDemoMode) return;
    const prevTitle = document.title;
    document.title = shop ? `${shop.name} · Kortea Demo` : 'Kortea · Demo';

    const existing = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    let createdMeta: HTMLMetaElement | null = null;
    const prevContent = existing?.getAttribute('content') ?? null;

    if (existing) {
      existing.setAttribute('content', 'noindex, nofollow');
    } else {
      createdMeta = document.createElement('meta');
      createdMeta.setAttribute('name', 'robots');
      createdMeta.setAttribute('content', 'noindex, nofollow');
      document.head.appendChild(createdMeta);
    }

    return () => {
      document.title = prevTitle;
      if (existing) {
        if (prevContent === null) existing.removeAttribute('content');
        else existing.setAttribute('content', prevContent);
      } else if (createdMeta && createdMeta.parentNode) {
        createdMeta.parentNode.removeChild(createdMeta);
      }
    };
  }, [isDemoMode, shop]);

  useEffect(() => {
    if (!demoConfirmedBooking) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDemoConfirmedBooking(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [demoConfirmedBooking]);

  const galleryPhotos = (shop?.galleryUrls || []).filter((url) => Boolean(url && url.trim()));
  const galleryKey = galleryPhotos.join('|');
  const coverPhoto = (shop?.coverUrl || '').trim();
  const heroPhotos = coverPhoto
    ? [coverPhoto, ...galleryPhotos.filter((u) => u !== coverPhoto)]
    : galleryPhotos;
  const heroKey = heroPhotos.join('|');
  const activeLightboxIdx =
    lightboxIdx !== null && galleryPhotos.length > 0
      ? ((lightboxIdx % galleryPhotos.length) + galleryPhotos.length) % galleryPhotos.length
      : null;
  const isLightboxOpen = activeLightboxIdx !== null;

  function closeLightbox() {
    setLightboxIdx(null);
    setLightboxDragX(0);
    setLightboxDragging(false);
    lightboxTouchStartRef.current = null;
  }

  function goPrevLightbox() {
    if (galleryPhotos.length <= 1) return;
    setLightboxIdx((prev) =>
      prev === null ? null : (prev - 1 + galleryPhotos.length) % galleryPhotos.length
    );
  }

  function goNextLightbox() {
    if (galleryPhotos.length <= 1) return;
    setLightboxIdx((prev) => (prev === null ? null : (prev + 1) % galleryPhotos.length));
  }

  function handleHeroTouchStart(e: TouchEvent<HTMLDivElement>) {
    setHeroPaused(true);
    heroSwipedRef.current = false;
    if (e.touches.length === 1) {
      heroTouchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    } else {
      heroTouchStartRef.current = null;
    }
  }

  function handleHeroTouchEnd(e: TouchEvent<HTMLDivElement>) {
    setHeroPaused(false);
    const start = heroTouchStartRef.current;
    heroTouchStartRef.current = null;
    if (!start || heroPhotos.length <= 1 || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      heroSwipedRef.current = true;
      heroLastSwipeAtRef.current = Date.now();
      setHeroSlideIdx((prev) =>
        dx < 0
          ? (prev + 1) % heroPhotos.length
          : (prev - 1 + heroPhotos.length) % heroPhotos.length
      );
    }
  }

  function handleHeroTouchCancel() {
    heroTouchStartRef.current = null;
    setHeroPaused(false);
  }

  function handleHeroClick() {
    if (heroSwipedRef.current) {
      heroSwipedRef.current = false;
      if (Date.now() - heroLastSwipeAtRef.current < 500) {
        return;
      }
    }
    setHeroSlideIdx((prev) => (prev + 1) % heroPhotos.length);
  }

  function handleLightboxTouchStart(e: TouchEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button')) return;
    lightboxSwipedRef.current = false;
    if (e.touches.length === 1) {
      lightboxTouchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      setLightboxDragging(true);
      setLightboxDragX(0);
    } else {
      lightboxTouchStartRef.current = null;
      setLightboxDragging(false);
      setLightboxDragX(0);
    }
  }

  function handleLightboxTouchMove(e: TouchEvent<HTMLDivElement>) {
    const start = lightboxTouchStartRef.current;
    if (!start || galleryPhotos.length <= 1 || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      setLightboxDragX(Math.max(-220, Math.min(220, dx)));
    }
  }

  function handleLightboxTouchEnd(e: TouchEvent<HTMLDivElement>) {
    const start = lightboxTouchStartRef.current;
    lightboxTouchStartRef.current = null;
    setLightboxDragging(false);
    setLightboxDragX(0);
    if (!start || galleryPhotos.length <= 1 || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      lightboxSwipedRef.current = true;
      lightboxLastSwipeAtRef.current = Date.now();
      if (dx < 0) goNextLightbox();
      else goPrevLightbox();
    }
  }

  function handleLightboxTouchCancel() {
    lightboxTouchStartRef.current = null;
    setLightboxDragging(false);
    setLightboxDragX(0);
  }

  function handleLightboxBackdropClick() {
    if (lightboxSwipedRef.current) {
      lightboxSwipedRef.current = false;
      if (Date.now() - lightboxLastSwipeAtRef.current < 500) {
        return;
      }
    }
    closeLightbox();
  }

  useEffect(() => {
    setHeroSlideIdx(0);
    setLightboxIdx(null);
    setLightboxDragX(0);
    setLightboxDragging(false);
  }, [slug, heroKey, galleryKey]);

  useEffect(() => {
    if (heroPhotos.length <= 1 || heroPaused || prefersReducedMotion || isLightboxOpen) return;
    const timer = window.setTimeout(() => {
      setHeroSlideIdx((prev) => (prev + 1) % heroPhotos.length);
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [heroSlideIdx, heroPhotos.length, heroPaused, prefersReducedMotion, isLightboxOpen]);

  useEffect(() => {
    if (!isLightboxOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeLightbox();
      } else if (e.key === 'ArrowLeft' && galleryPhotos.length > 1) {
        e.preventDefault();
        goPrevLightbox();
      } else if (e.key === 'ArrowRight' && galleryPhotos.length > 1) {
        e.preventDefault();
        goNextLightbox();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isLightboxOpen, galleryPhotos.length]);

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
    if (isDemoMode) {
      setClientMe(null);
      return;
    }
    void refreshClientSession();
    const handler = () => void refreshClientSession();
    window.addEventListener('kortea-auth-change', handler);
    return () => window.removeEventListener('kortea-auth-change', handler);
  }, [isDemoMode]);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setLoading(true);
    setShop(null);
    setError('');
    setLoadErrorType('none');
    setDemoConfirmedBooking(null);
    setConfirmBookOpen(false);
    setSelectedServiceId('');
    setSelectedStaffId('');
    setSelectedDate('');
    setSelectedTime('');
    setSlots([]);
    setAutoSkippedToday(false);
    autoAdvancePendingRef.current = true;
    prefetchedSlotsRef.current = null;
    setSelectedPromoId('');
    setProductCart({});
    setComboAutoProducts(new Set());

    if (isDemoMode) {
      const demo = getDemoShopBySlug(slug);
      if (!demo) {
        setLoadErrorType('not_found');
        setError('Este ejemplo de demostración no existe.');
        setLoading(false);
        return;
      }
      const today = getDemoTodayGdl();
      setShop(demo.shop);
      setLoadErrorType('none');
      setServices(demo.services);
      setProducts(demo.products);
      setPromotions(demo.promotions);
      setStaff(demo.staff);
      setSchedules(demo.schedules);
      setTodayGdl(today);
      if (demo.services[0]) setSelectedServiceId(demo.services[0].id);
      if (demo.staff[0]) setSelectedStaffId(demo.staff[0].id);

      const upcoming = getUpcomingDates(today, 7);
      const firstOpen = upcoming.find(
        (d) => !isShopClosedOnDate(d.date, today, demo.schedules, demo.shop)
      );
      setSelectedDate(firstOpen ? firstOpen.date : today);
      setLoading(false);
      return;
    }

    apiRequest<{
      shop: ShopDetail;
      services: ServiceItem[];
      products: ProductItem[];
      promotions: PromotionItem[];
      staff: StaffItem[];
      schedules: ScheduleItem[];
      todayGdl: string;
    }>(`/api/public/shops/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (cancelled) return;
        setShop(res.shop);
        setLoadErrorType('none');
        setServices(res.services);
        setProducts(res.products || []);
        setPromotions(res.promotions || []);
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
        if (cancelled) return;
        if (isNotFoundError(err)) {
          setLoadErrorType('not_found');
          setError(
            err instanceof Error
              ? err.message
              : 'Revisa el enlace o busca otra barbería en Guadalajara.'
          );
        } else {
          setLoadErrorType('server');
          setError('No pudimos cargar la información en este momento');
        }
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, reloadTick, isDemoMode]);

  useEffect(() => {
    if (!slug || !selectedDate || !selectedServiceId) return;
    const currentSlug = slug;
    const currentServiceId = selectedServiceId;
    const currentStaffId = selectedStaffId;
    const currentKey = `${currentSlug}|${selectedDate}|${currentServiceId}|${currentStaffId}`;

    if (prefetchedSlotsRef.current && prefetchedSlotsRef.current.key === currentKey) {
      const cached = prefetchedSlotsRef.current;
      prefetchedSlotsRef.current = null;
      setSlots(cached.slots);
      setClosedReason(cached.closedReason);
      setSelectedTime('');
      setSlotsLoading(false);
      return;
    }

    if (isDemoMode) {
      const demo = getDemoShopBySlug(currentSlug);
      if (!demo) {
        setSlots([]);
        setClosedReason('NONE');
        setSelectedTime('');
        setSlotsLoading(false);
        return;
      }
      const svcDuration =
        demo.services.find((s) => s.id === currentServiceId)?.durationMin ?? 40;
      const { todayGdl: currentToday, schedules: currentSchedules, shop: currentShop } =
        shopContextRef.current;
      const baseToday = currentToday || getDemoTodayGdl();
      const res = generateDemoSlots(
        demo.shop.slug,
        selectedDate,
        svcDuration,
        currentStaffId,
        demo.schedules,
        baseToday
      );
      setSelectedTime('');

      if (res.slots.length > 0) {
        autoAdvancePendingRef.current = false;
        setSlots(res.slots);
        setClosedReason(res.closedReason);
        setSlotsLoading(false);
        return;
      }

      if (autoAdvancePendingRef.current) {
        autoAdvancePendingRef.current = false;
        const candidates = getUpcomingDates(baseToday, 7).filter(
          (d) =>
            d.date > selectedDate &&
            !isShopClosedOnDate(d.date, baseToday, currentSchedules, currentShop)
        );
        for (const cand of candidates) {
          const candRes = generateDemoSlots(
            demo.shop.slug,
            cand.date,
            svcDuration,
            currentStaffId,
            demo.schedules,
            baseToday
          );
          if (candRes.slots.length > 0) {
            prefetchedSlotsRef.current = {
              key: `${currentSlug}|${cand.date}|${currentServiceId}|${currentStaffId}`,
              slots: candRes.slots,
              closedReason: candRes.closedReason
            };
            setSlots(candRes.slots);
            setClosedReason(candRes.closedReason);
            if (selectedDate === baseToday) {
              setAutoSkippedToday(true);
            }
            setSelectedDate(cand.date);
            setSlotsLoading(false);
            return;
          }
        }
      }

      setSlots(res.slots);
      setClosedReason(res.closedReason);
      setSlotsLoading(false);
      return;
    }

    let cancelled = false;
    setSlotsLoading(true);
    setSelectedTime('');

    const fetchSlotsForDate = async (dateStr: string) => {
      const params = new URLSearchParams({
        date: dateStr,
        serviceId: currentServiceId
      });
      if (currentStaffId) params.set('staffId', currentStaffId);
      return apiRequest<{ slots: SlotItem[]; closedReason: string }>(
        `/api/public/shops/${encodeURIComponent(currentSlug)}/slots?${params.toString()}`
      );
    };

    void (async () => {
      try {
        const res = await fetchSlotsForDate(selectedDate);
        if (cancelled) return;

        if (res.slots.length > 0) {
          autoAdvancePendingRef.current = false;
          setSlots(res.slots);
          setClosedReason(res.closedReason);
          return;
        }

        if (autoAdvancePendingRef.current) {
          autoAdvancePendingRef.current = false;
          const {
            todayGdl: currentToday,
            schedules: currentSchedules,
            shop: currentShop
          } = shopContextRef.current;

          if (currentToday) {
            const candidates = getUpcomingDates(currentToday, 14).filter(
              (d) =>
                d.date > selectedDate &&
                !isShopClosedOnDate(d.date, currentToday, currentSchedules, currentShop)
            );
            for (const cand of candidates) {
              try {
                const candRes = await fetchSlotsForDate(cand.date);
                if (cancelled) return;
                if (candRes.slots.length > 0) {
                  prefetchedSlotsRef.current = {
                    key: `${currentSlug}|${cand.date}|${currentServiceId}|${currentStaffId}`,
                    slots: candRes.slots,
                    closedReason: candRes.closedReason
                  };
                  setSlots(candRes.slots);
                  setClosedReason(candRes.closedReason);
                  if (selectedDate === currentToday) {
                    setAutoSkippedToday(true);
                  }
                  setSelectedDate(cand.date);
                  return;
                }
              } catch {
                if (cancelled) return;
              }
            }
          }
        }

        setSlots(res.slots);
        setClosedReason(res.closedReason);
      } catch {
        if (!cancelled) {
          setSlots([]);
        }
      } finally {
        if (!cancelled) {
          setSlotsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [slug, selectedDate, selectedServiceId, selectedStaffId, isDemoMode]);

  const selectedService = services.find((s) => s.id === selectedServiceId);
  const dateChips = todayGdl
    ? getUpcomingDates(todayGdl, isDemoMode ? 7 : 14).map((dc) => ({
        ...dc,
        dayOfWeek: getDayOfWeekUtc(dc.date),
        isClosed: isShopClosedOnDate(dc.date, todayGdl, schedules, shop)
      }))
    : [];
  const nextOpenDate = dateChips.find((dc) => !dc.isClosed && dc.date > selectedDate) || null;
  const tomorrowDate = dateChips[1]?.date || '';
  const todayDow = todayGdl ? getDayOfWeekUtc(todayGdl) : -1;

  const cartItems = Object.entries(productCart)
    .filter(([, qty]) => qty > 0)
    .map(([productId, qty]) => {
      const product = products.find((p) => p.id === productId);
      return product ? { product, qty } : null;
    })
    .filter((x): x is { product: ProductItem; qty: number } => Boolean(x));

  const matchingCartPromo =
    promotions
      .filter(
        (pr) =>
          pr.serviceId === selectedServiceId &&
          Boolean(pr.includedProductId) &&
          (productCart[pr.includedProductId!] || 0) >= 1 &&
          isPromoEligibleOnDate(pr, selectedDate) &&
          pr.regularPriceMxn > pr.promoPriceMxn
      )
      .sort(
        (a, b) =>
          b.regularPriceMxn - b.promoPriceMxn - (a.regularPriceMxn - a.promoPriceMxn)
      )[0] || null;

  const explicitPromo =
    promotions.find(
      (pr) =>
        pr.id === selectedPromoId &&
        pr.serviceId === selectedServiceId &&
        isPromoEligibleOnDate(pr, selectedDate) &&
        (!pr.includedProductId || (productCart[pr.includedProductId] || 0) >= 1)
    ) || null;

  const effectivePromo = explicitPromo || matchingCartPromo;

  const suggestedPromo = !effectivePromo
    ? promotions
        .filter(
          (pr) =>
            pr.serviceId === selectedServiceId &&
            isPromoEligibleOnDate(pr, selectedDate) &&
            pr.regularPriceMxn > pr.promoPriceMxn
        )
        .sort(
          (a, b) =>
            b.regularPriceMxn - b.promoPriceMxn - (a.regularPriceMxn - a.promoPriceMxn)
        )[0] || null
    : null;

  const billableCartItems = cartItems
    .map((item) => {
      if (effectivePromo?.includedProductId === item.product.id) {
        const extraQty = item.qty - 1;
        return extraQty > 0 ? { ...item, qty: extraQty } : null;
      }
      return item;
    })
    .filter((x): x is { product: ProductItem; qty: number } => Boolean(x));

  const basePriceMxn = effectivePromo
    ? effectivePromo.promoPriceMxn
    : selectedService?.priceMxn || 0;
  const productsTotalMxn = billableCartItems.reduce(
    (sum, item) => sum + item.product.priceMxn * item.qty,
    0
  );
  const totalQuotedMxn = Number((basePriceMxn + productsTotalMxn).toFixed(2));
  const regularBaseMxn = effectivePromo
    ? effectivePromo.regularPriceMxn
    : selectedService?.priceMxn || 0;
  const regularTotalMxn = Number((regularBaseMxn + productsTotalMxn).toFixed(2));
  const comboSavingsMxn = effectivePromo
    ? Math.max(0, Number((regularBaseMxn - effectivePromo.promoPriceMxn).toFixed(2)))
    : 0;
  const extraProductsQty = billableCartItems.reduce((sum, item) => sum + item.qty, 0);

  function applyPromotion(pr: PromotionItem) {
    setSelectedPromoId(pr.id);
    setSelectedServiceId(pr.serviceId);

    const includedId = pr.includedProductId || null;
    const toRemove = Array.from(comboAutoProducts).filter((pid) => pid !== includedId);
    const willAutoAdd = Boolean(includedId && (productCart[includedId] || 0) === 0);

    if (toRemove.length > 0 || includedId) {
      setProductCart((prev) => {
        const copy = { ...prev };
        for (const pid of toRemove) {
          const nextQty = (copy[pid] || 0) - 1;
          if (nextQty <= 0) delete copy[pid];
          else copy[pid] = nextQty;
        }
        if (includedId) {
          copy[includedId] = Math.max(1, copy[includedId] || 0);
        }
        return copy;
      });
    }

    setComboAutoProducts((prev) => {
      const next = new Set(prev);
      for (const pid of toRemove) next.delete(pid);
      if (includedId && willAutoAdd) next.add(includedId);
      return next;
    });
  }

  function removePromotion(pr: PromotionItem) {
    setSelectedPromoId('');
    if (pr.includedProductId) {
      const pid = pr.includedProductId;
      setProductCart((prev) => {
        const copy = { ...prev };
        const nextQty = (copy[pid] || 0) - 1;
        if (nextQty <= 0) delete copy[pid];
        else copy[pid] = nextQty;
        return copy;
      });
      setComboAutoProducts((prev) => {
        if (!prev.has(pid)) return prev;
        const next = new Set(prev);
        next.delete(pid);
        return next;
      });
    }
  }

  function handleSelectService(svcId: string) {
    setSelectedServiceId(svcId);
    setSelectedPromoId('');
    if (comboAutoProducts.size > 0) {
      const eligibleForNextService = new Set(
        promotions
          .filter(
            (pr) =>
              pr.serviceId === svcId &&
              Boolean(pr.includedProductId) &&
              isPromoEligibleOnDate(pr, selectedDate) &&
              pr.regularPriceMxn > pr.promoPriceMxn
          )
          .map((pr) => pr.includedProductId!)
      );
      const toRemove = Array.from(comboAutoProducts).filter(
        (pid) => !eligibleForNextService.has(pid)
      );
      if (toRemove.length > 0) {
        setProductCart((prev) => {
          const copy = { ...prev };
          for (const pid of toRemove) {
            const nextQty = (copy[pid] || 0) - 1;
            if (nextQty <= 0) delete copy[pid];
            else copy[pid] = nextQty;
          }
          return copy;
        });
        setComboAutoProducts((prev) => {
          const next = new Set(prev);
          for (const pid of toRemove) next.delete(pid);
          return next;
        });
      }
    }
  }

  useEffect(() => {
    if (comboAutoProducts.size === 0) return;
    const activeIncludedId = effectivePromo?.includedProductId || null;
    const staleAutoIds = Array.from(comboAutoProducts).filter(
      (pid) => pid !== activeIncludedId
    );
    if (staleAutoIds.length === 0) return;

    setProductCart((prev) => {
      let changed = false;
      const copy = { ...prev };
      for (const pid of staleAutoIds) {
        if ((copy[pid] || 0) > 0) {
          changed = true;
          const nextQty = copy[pid] - 1;
          if (nextQty <= 0) delete copy[pid];
          else copy[pid] = nextQty;
        }
      }
      return changed ? copy : prev;
    });
    setComboAutoProducts((prev) => {
      const next = new Set(prev);
      for (const pid of staleAutoIds) next.delete(pid);
      return next;
    });
  }, [effectivePromo, comboAutoProducts]);

  function updateProductQty(product: ProductItem, delta: number) {
    const current = productCart[product.id] || 0;
    const maxQty =
      product.trackInventory && product.stockQty !== null
        ? Math.min(3, product.stockQty)
        : 3;
    const next = Math.max(0, Math.min(maxQty, current + delta));

    if (next === 0) {
      if (selectedPromoId) {
        const activePromoObj = promotions.find((pr) => pr.id === selectedPromoId);
        if (activePromoObj?.includedProductId === product.id) {
          setSelectedPromoId('');
        }
      }
      if (comboAutoProducts.has(product.id)) {
        setComboAutoProducts((prev) => {
          if (!prev.has(product.id)) return prev;
          const copy = new Set(prev);
          copy.delete(product.id);
          return copy;
        });
      }
    }

    setProductCart((prev) => {
      const cur = prev[product.id] || 0;
      const n = Math.max(0, Math.min(maxQty, cur + delta));
      const copy = { ...prev };
      if (n === 0) delete copy[product.id];
      else copy[product.id] = n;
      return copy;
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (shop?.isClaimed === false) return;
    if (!slug || !selectedServiceId || !selectedDate || !selectedTime) return;
    if (!isDemoMode && !clientMe && authTab === 'register' && !isStrongPassword(clientPassword)) {
      setError(PASSWORD_POLICY_ERROR);
      return;
    }
    setError('');
    setConfirmBookOpen(true);
  }

  async function executeBooking() {
    if (shop?.isClaimed === false) return;
    if (!slug || !selectedServiceId || !selectedDate || !selectedTime) return;
    if (isDemoMode) {
      setConfirmBookOpen(false);
      setDemoConfirmedBooking({
        shopName: shop?.name || 'Barbería demo',
        serviceLabel: effectivePromo
          ? `${effectivePromo.title} (Combo)`
          : selectedService?.name || '',
        productsLabel:
          cartItems.length > 0
            ? cartItems.map((i) => `${i.product.name} ×${i.qty}`).join(', ')
            : null,
        staffLabel:
          staff.find((s) => s.id === selectedStaffId)?.displayName ||
          staff[0]?.displayName ||
          'Barbero disponible',
        dateTimeLabel: `${formatDateFriendly(selectedDate, todayGdl)} · ${formatTime12(selectedTime)}`,
        totalMxn: totalQuotedMxn,
        clientName: clientName.trim() || null
      });
      return;
    }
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
          promotionId: effectivePromo?.id || undefined,
          products: billableCartItems.map((i) => ({ productId: i.product.id, qty: i.qty })),
          date: selectedDate,
          startTime: selectedTime,
          clientNotes: clientNotes.trim()
        })
      });
      setConfirmBookOpen(false);
      emitAppointmentChange();
      navigate(`/c/${res.id}`);
    } catch (err) {
      setConfirmBookOpen(false);
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div
        className="max-w-3xl mx-auto py-20 text-center text-sm text-neutral-400 antialiased"
        style={{ fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" }}
      >
        Cargando horarios disponibles...
      </div>
    );
  }

  if (!shop) {
    if (loadErrorType === 'not_found') {
      if (isDemoMode) {
        return (
          <div
            className="max-w-md mx-auto mt-10 bg-[#141417] border border-white/[0.08] rounded-2xl p-8 sm:p-10 text-center space-y-4 antialiased"
            style={{ fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" }}
          >
            <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#9A9AA3]">
              404
            </div>
            <h1 className="text-xl font-bold tracking-tight text-[#FAFAFA]">Demo no encontrado</h1>
            <p className="text-sm text-[#9A9AA3] leading-relaxed">
              El perfil de demostración que abriste no existe. Explora los 5 ejemplos disponibles.
            </p>
            <div className="pt-1">
              <Link
                to="/demos"
                className="inline-flex items-center justify-center px-6 py-2.5 rounded-full bg-[#FFFFFF] hover:bg-neutral-200 text-[#0B0B0D] text-sm font-semibold tracking-tight transition"
              >
                Ver todos los demos
              </Link>
            </div>
          </div>
        );
      }
      return (
        <NotFoundPage
          title="Página no encontrada"
          description="El enlace que abriste no existe o el negocio ya no está disponible en Kortea."
        />
      );
    }

    return (
      <div
        className="max-w-md mx-auto mt-8 bg-[#141417] border border-white/[0.08] rounded-2xl p-8 text-center space-y-4 antialiased"
        style={{ fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" }}
      >
        <div className="font-bold text-lg tracking-tight text-white">
          No pudimos cargar la información en este momento
        </div>
        <p className="text-sm text-neutral-400">
          Ocurrió un problema temporal al conectar con el servidor. Intenta nuevamente.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-[#FFFFFF] hover:bg-neutral-200 text-[#0B0B0D] text-sm font-semibold transition"
          >
            Reintentar
          </button>
          <Link
            to={isDemoMode ? '/demos' : '/'}
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-[#FAFAFA] text-sm font-semibold transition"
          >
            {isDemoMode ? 'Volver a Explorar' : 'Ir al buscador'}
          </Link>
        </div>
      </div>
    );
  }

  const isSalon = shop.category === 'SALON' || shop.category === 'UNISEX';
  const activeHeroIdx = heroPhotos.length > 0 ? heroSlideIdx % heroPhotos.length : 0;
  const formattedLocation = formatShopLocation(shop);
  const formattedPhone = formatPhoneMx(shop.phoneWhatsapp || '');
  const whatsappUrl = buildWhatsAppUrl(shop.phoneWhatsapp || '');
  const galleryGridClass =
    galleryPhotos.length === 1
      ? 'grid-cols-1 max-w-xs'
      : galleryPhotos.length === 2
        ? 'grid-cols-2'
        : 'grid-cols-3';

  let stepCursor = 1;
  const serviceStepNum = stepCursor++;
  const productsStepNum = products.length > 0 ? stepCursor++ : null;
  const staffStepNum = staff.length > 1 ? stepCursor++ : null;
  const dateStepNum = stepCursor++;
  const slotsStepNum = stepCursor++;
  const accountStepNum = stepCursor++;

  return (
    <div
      className="max-w-3xl mx-auto space-y-9 pb-36 sm:pb-28 text-white antialiased"
      style={{ fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" }}
      data-shop-theme={shop.category}
    >
      {isDemoMode ? (
        <div className="rounded-2xl bg-[#141417] border border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-neutral-300">
            <span className="w-1.5 h-1.5 rounded-full bg-white/70 shrink-0" />
            <span>Modo demostración · Ejemplo visual de Kortea</span>
          </div>
          <Link
            to="/demos"
            className="inline-flex items-center gap-1 text-xs font-semibold text-white hover:text-neutral-300 transition shrink-0"
          >
            ← Volver a Explorar
          </Link>
        </div>
      ) : (
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-400 hover:text-white transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Volver al buscador de Guadalajara
        </Link>
      )}

      {/* Claim Invite Banner (visible only while shop.isClaimed === false) */}
      {shop.isClaimed === false && (
        <div className="rounded-2xl bg-[#141417] border border-white/15 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              <Sparkles className="w-3.5 h-3.5 text-white/80" /> Página lista para activar
            </div>
            <p className="text-sm sm:text-[15px] font-semibold text-white leading-snug">
              ¿Eres el dueño de {shop.name}? Ya preparamos tu página en Kortea.
            </p>
            {showLaunchProPromo && (
              <p className="text-xs text-[#D4D4D8]">
                Plan Pro gratis hasta el 28 de febrero · Sin tarjeta ni compromisos
              </p>
            )}
          </div>
          <Link
            to={`/registro?claim=${encodeURIComponent(shop.slug)}`}
            className="inline-flex items-center justify-center rounded-full bg-white hover:bg-neutral-200 text-[#0B0B0D] px-5 py-2.5 text-xs sm:text-sm font-bold tracking-tight transition shrink-0"
          >
            Reclamar y activar gratis →
          </Link>
        </div>
      )}

      {/* Editorial Shop Hero */}
      <header className="relative overflow-hidden rounded-3xl bg-[#141417] border border-white/[0.08]">
        {heroPhotos.length > 0 && (
          <div
            onClick={heroPhotos.length > 1 ? handleHeroClick : undefined}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') setHeroPaused(true);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setHeroPaused(false);
            }}
            onTouchStart={handleHeroTouchStart}
            onTouchEnd={handleHeroTouchEnd}
            onTouchCancel={handleHeroTouchCancel}
            title={heroPhotos.length > 1 ? 'Toca para ver la siguiente foto' : undefined}
            className={`relative h-36 sm:h-48 w-full overflow-hidden ${
              heroPhotos.length > 1 ? 'cursor-pointer select-none touch-pan-y' : ''
            }`}
          >
            {heroPhotos.map((url, idx) => (
              <img
                key={`${url}-${idx}`}
                src={url}
                alt={
                  heroPhotos.length > 1
                    ? `Portada ${idx + 1} de ${shop.name}`
                    : `Portada de ${shop.name}`
                }
                aria-hidden={idx !== activeHeroIdx}
                loading={idx === 0 ? 'eager' : 'lazy'}
                decoding="async"
                draggable={false}
                className={`absolute inset-0 w-full h-full object-cover object-[50%_20%] transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${
                  idx === activeHeroIdx ? 'opacity-55' : 'opacity-0'
                }`}
              />
            ))}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141417] via-[#141417]/55 to-[#0B0B0D]/25"
            />
            {heroPhotos.length > 1 && (
              <div
                className="absolute bottom-12 sm:bottom-14 right-4 sm:right-6 z-20 flex items-center gap-1.5"
                role="tablist"
                aria-label={`Fotos de portada de ${shop.name}`}
              >
                {heroPhotos.map((url, idx) => (
                  <button
                    key={`${url}-${idx}`}
                    type="button"
                    role="tab"
                    aria-selected={idx === activeHeroIdx}
                    aria-label={`Ver foto ${idx + 1} de ${heroPhotos.length}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setHeroSlideIdx(idx);
                    }}
                    className="group/bar py-1.5 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/60 rounded-sm"
                  >
                    <span
                      className={`block h-1 rounded-full transition-all duration-300 motion-reduce:transition-none ${
                        idx === activeHeroIdx
                          ? 'w-6 bg-white'
                          : 'w-3 bg-white/30 group-hover/bar:bg-white/60'
                      }`}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div
          className={`relative px-5 sm:px-8 pb-6 sm:pb-8 space-y-4 ${
            heroPhotos.length > 0 ? '-mt-10 sm:-mt-12' : 'pt-6 sm:pt-8'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-start sm:items-end gap-4 min-w-0">
              {shop.logoUrl ? (
                <img
                  src={shop.logoUrl}
                  alt={`Logo de ${shop.name}`}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover shrink-0 border border-white/15 bg-[#0B0B0D] shadow-xl"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl shrink-0 border border-white/15 bg-[#0B0B0D] text-white font-bold text-lg sm:text-xl flex items-center justify-center tracking-wide shadow-xl"
                >
                  {getShopInitials(shop.name)}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="bg-white/[0.06] text-neutral-300 border border-white/[0.08] rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider">
                    {CATEGORY_LABELS[shop.category] || 'Barbería'}
                  </span>
                  {shop.isClaimed === false && (
                    <span className="bg-[#0B0B0D]/80 border border-white/[0.12] text-neutral-300 rounded-full px-2.5 py-0.5 text-[11px] font-medium inline-flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-neutral-400" />
                      Vista previa · En activación
                    </span>
                  )}
                  {shop.isVerified && (
                    <span className="bg-white/[0.06] text-neutral-200 border border-white/[0.08] rounded-full px-2.5 py-0.5 text-[11px] font-medium inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-white/80" /> Verificado
                    </span>
                  )}
                  {shop.planTier === 'PRO' && (
                    <span className="bg-white text-[#0B0B0D] rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest">
                      PRO
                    </span>
                  )}
                </div>
                <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight mt-2">
                  {shop.name}
                </h1>
              </div>
            </div>

            {shop.isClaimed !== false && (
              <span className="self-start sm:self-auto bg-[#0B0B0D]/80 border border-white/[0.08] text-neutral-300 rounded-full px-3 py-1 text-xs font-medium inline-flex items-center gap-2 shrink-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    shop.isClosedRestOfToday ? 'bg-neutral-500' : 'bg-emerald-400/80'
                  }`}
                />
                {shop.isClosedRestOfToday ? 'Cerrado el resto de hoy' : 'Recibiendo solicitudes'}
              </span>
            )}
          </div>

          {shop.description && (
            <p className="text-sm text-neutral-400 leading-relaxed max-w-2xl">
              {shop.description}
            </p>
          )}

          {(formattedLocation ||
            formattedPhone ||
            whatsappUrl ||
            shop.mapsUrl ||
            shop.instagramUrl ||
            shop.tiktokUrl) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-neutral-400 pt-1">
              {formattedLocation && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  <span>{formattedLocation}</span>
                </span>
              )}
              {formattedPhone && (
                <a
                  href={`tel:${shop.phoneWhatsapp.replace(/\D/g, '')}`}
                  className="inline-flex items-center gap-1.5 text-neutral-300 hover:text-white transition tabular-nums"
                >
                  <Phone className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  <span>{formattedPhone}</span>
                </a>
              )}
              {shop.mapsUrl && (
                <a
                  href={shop.mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-neutral-300 hover:text-white transition"
                >
                  Abrir mapa <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {(whatsappUrl || shop.instagramUrl || shop.tiktokUrl) && (
                <div className="inline-flex flex-wrap items-center gap-2">
                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`WhatsApp de ${shop.name}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0B0B0D] hover:bg-[#1C1C21] border border-white/[0.14] text-neutral-100 hover:text-white font-medium transition"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        fillRule="evenodd"
                        className="w-3.5 h-3.5 shrink-0"
                        aria-hidden="true"
                      >
                        <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2ZM17.84 15.97c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.37-.14-.2-1.18-1.57-1.18-2.99 0-1.42.74-2.12 1.01-2.41.26-.29.58-.36.77-.36h.56c.18 0 .42-.07.66.5.24.58.82 2.01.9 2.16.07.14.12.31.02.5-.1.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.59.17.29.74 1.22 1.59 1.98 1.1.98 2.02 1.28 2.31 1.43.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.19-.29.38-.24.65-.14.26.1 1.68.79 1.97.94.29.14.48.22.55.34.07.12.07.7-.17 1.37Z" />
                      </svg>
                      <span>WhatsApp</span>
                    </a>
                  )}
                  {shop.instagramUrl && (
                    <a
                      href={shop.instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Instagram de ${shop.name}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-neutral-200 hover:text-white font-medium transition"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-3.5 h-3.5 shrink-0"
                        aria-hidden="true"
                      >
                        <rect x="2.5" y="2.5" width="19" height="19" rx="5" />
                        <circle cx="12" cy="12" r="4.2" />
                        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
                      </svg>
                      <span>Instagram</span>
                    </a>
                  )}
                  {shop.tiktokUrl && (
                    <a
                      href={shop.tiktokUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`TikTok de ${shop.name}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-neutral-200 hover:text-white font-medium transition"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        className="w-3.5 h-3.5 shrink-0"
                        aria-hidden="true"
                      >
                        <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.27 6.27 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.76a4.85 4.85 0 0 1-1.01-.07Z" />
                      </svg>
                      <span>TikTok</span>
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Work Gallery (BASIC / PRO only) */}
      {shop.planTier !== 'FREE' && galleryPhotos.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold tracking-tight text-white flex items-center gap-2">
              <Images className="w-4 h-4 text-neutral-400" /> Galería
            </h2>
            <span className="text-xs text-neutral-500 tabular-nums">
              {galleryPhotos.length} foto{galleryPhotos.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className={`grid gap-2.5 sm:gap-3 ${galleryGridClass}`}>
            {galleryPhotos.map((url, idx) => (
              <button
                key={`${url}-${idx}`}
                type="button"
                onClick={() => setLightboxIdx(idx)}
                className="group aspect-square w-full overflow-hidden rounded-xl bg-[#141417] border border-white/[0.08] hover:border-white/25 transition focus:outline-none focus:border-white/40"
              >
                <img
                  src={url}
                  alt={`Trabajo ${idx + 1} de ${shop.name}`}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition duration-300"
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Booking Form (Open editorial layout directly on #0B0B0D canvas) */}
      <form onSubmit={handleSubmit} className="space-y-10">
        {/* Optional PRO Combos / Promotions */}
        {promotions.length > 0 && (
          <section className="space-y-3 pt-8 border-t border-white/[0.08]">
            <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-neutral-400" /> Promociones y Combos
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {promotions.map((pr) => {
                const active = effectivePromo?.id === pr.id;
                const eligibleOnDate = isPromoEligibleOnDate(pr, selectedDate);
                const savings = Math.max(0, Number((pr.regularPriceMxn - pr.promoPriceMxn).toFixed(2)));
                return (
                  <button
                    key={pr.id}
                    type="button"
                    disabled={pr.includedProductOutOfStock || !eligibleOnDate}
                    onClick={() => (active ? removePromotion(pr) : applyPromotion(pr))}
                    className={`p-4 rounded-2xl border text-left transition flex flex-col justify-between gap-3 ${
                      active
                        ? 'border-white bg-[#141417] text-white'
                        : 'border-white/[0.08] bg-[#141417] text-white hover:border-white/25'
                    } disabled:opacity-45 disabled:cursor-not-allowed`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-semibold text-sm text-white leading-snug">
                          {pr.title}
                        </span>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="text-[11px] line-through text-neutral-500">
                            ${pr.regularPriceMxn}
                          </div>
                          <div className="font-bold text-base text-white">${pr.promoPriceMxn}</div>
                        </div>
                      </div>
                      {pr.description && (
                        <p className="text-xs text-neutral-400 leading-relaxed">{pr.description}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {pr.includedProductOutOfStock ? (
                        <span className="text-[11px] font-medium text-red-300/80">
                          Combo agotado temporalmente
                        </span>
                      ) : !eligibleOnDate ? (
                        <span className="text-[11px] font-medium text-neutral-400">
                          No aplica el día elegido
                        </span>
                      ) : active ? (
                        <>
                          <span className="inline-flex items-center rounded-full bg-[#FFFFFF] text-[#0B0B0D] px-3 py-1 text-[11px] font-bold">
                            ✓ Combo aplicado
                          </span>
                          {savings > 0 && (
                            <span className="text-[11px] font-semibold text-emerald-400 tabular-nums">
                              Ahorras ${savings} con combo
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-emerald-400/35 bg-emerald-500/10 text-emerald-300 px-3 py-1 text-[11px] font-semibold tabular-nums">
                          {savings > 0 ? `Aplicar combo · ahorra $${savings}` : 'Aplicar combo'}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Step: Service */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
              <Scissors className="w-4 h-4 text-neutral-400" /> {serviceStepNum}. Elige el servicio
            </h2>
            <span className="text-xs text-neutral-500 tabular-nums">
              {services.length} {services.length === 1 ? 'opción' : 'opciones'}
            </span>
          </div>

          <div className="border-t border-white/[0.08]">
            {services.map((svc) => {
              const active = svc.id === selectedServiceId && !effectivePromo;
              const activeByPromo = svc.id === selectedServiceId && Boolean(effectivePromo);
              return (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => handleSelectService(svc.id)}
                  className={`w-full text-left transition flex items-start justify-between gap-4 ${
                    active
                      ? 'rounded-2xl bg-[#141417] border border-white px-4 py-4 my-2'
                      : activeByPromo
                        ? 'rounded-2xl bg-[#141417] border border-white/35 px-4 py-4 my-2'
                        : 'py-4 px-2 sm:px-3 border-b border-white/[0.08] hover:bg-white/[0.02]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-white leading-snug">
                      {svc.name}
                    </div>
                    {svc.description && (
                      <p className="text-xs text-neutral-400 mt-1 leading-relaxed">
                        {svc.description}
                      </p>
                    )}
                    <div className="text-xs text-neutral-500 mt-1.5 inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3 h-3" /> {svc.durationMin} min
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <span className="text-base font-bold text-white tabular-nums">
                      ${svc.priceMxn}
                    </span>
                    {active ? (
                      <span className="rounded-full bg-[#FFFFFF] text-[#0B0B0D] px-3 py-1 text-[11px] font-bold">
                        Seleccionado
                      </span>
                    ) : activeByPromo ? (
                      <span className="rounded-full bg-white/10 text-white px-3 py-1 text-[11px] font-medium">
                        En combo
                      </span>
                    ) : (
                      <span className="rounded-full border border-white/[0.12] text-neutral-300 px-3 py-1 text-[11px] font-medium">
                        Elegir
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Optional Product Showcase (Catalog style) */}
        {products.length > 0 && (
          <section className="space-y-4 pt-8 border-t border-white/[0.08]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-neutral-400" /> {productsStepNum}. Aparta productos
              </h2>
              <span className="text-xs text-neutral-500">Opcional · Pagas en el local</span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {products.map((prod) => {
                const qty = productCart[prod.id] || 0;
                const includedInCombo = effectivePromo?.includedProductId === prod.id;
                return (
                  <div
                    key={prod.id}
                    className={`rounded-2xl bg-[#141417] border flex flex-col overflow-hidden transition ${
                      qty > 0
                        ? 'border-white/70'
                        : 'border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <div
                      onClick={() => setDetailProduct(prod)}
                      className="text-left flex-1 flex flex-col group cursor-pointer rounded-t-2xl"
                    >
                      <div className="p-3 pb-0 w-full">
                        <div className="aspect-square w-full rounded-xl overflow-hidden bg-[#0B0B0D] border border-white/[0.06] flex items-center justify-center">
                          {prod.imageUrl ? (
                            <img
                              src={prod.imageUrl}
                              alt={prod.name}
                              loading="lazy"
                              className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
                            />
                          ) : (
                            <ShoppingBag className="w-7 h-7 text-neutral-600" />
                          )}
                        </div>
                      </div>

                      <div className="p-3.5 pb-2 flex-1 flex flex-col justify-between gap-2 w-full">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-1 text-[10px] text-neutral-500 uppercase tracking-wider">
                            <span className="truncate">
                              {PRODUCT_CAT_LABELS[prod.category] || prod.category}
                            </span>
                            {!prod.outOfStock && prod.trackInventory && prod.stockQty !== null && (
                              <span className="shrink-0 tabular-nums">{prod.stockQty} disp.</span>
                            )}
                          </div>
                          <div className="font-semibold text-xs sm:text-sm text-white line-clamp-2 leading-snug">
                            {prod.name}
                          </div>
                          {prod.description && (
                            <p className="text-[11px] text-neutral-400 line-clamp-2 leading-relaxed">
                              {prod.description}
                            </p>
                          )}
                        </div>
                        <div className="space-y-1.5 pt-0.5">
                          <div className="flex items-center justify-between gap-1.5 flex-wrap">
                            <div className="text-sm font-bold text-white tabular-nums">
                              ${prod.priceMxn}{' '}
                              <span className="text-[11px] font-medium text-neutral-400">MXN</span>
                            </div>
                            {includedInCombo && (
                              <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 px-2 py-0.5 text-[10px] font-semibold">
                                Incluido en combo
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailProduct(prod);
                            }}
                            aria-label={`Ver detalle de ${prod.name}`}
                            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-neutral-400 group-hover:text-white hover:text-white underline underline-offset-2 decoration-white/25 group-hover:decoration-white/70 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded"
                          >
                            Ver detalle
                            <ChevronRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="px-3.5 pb-3.5 pt-1">
                      {prod.outOfStock ? (
                        <span className="block w-full text-center py-2 px-3 rounded-full bg-white/[0.04] text-neutral-500 border border-white/[0.06] text-xs font-medium">
                          Agotado
                        </span>
                      ) : qty === 0 ? (
                        <button
                          type="button"
                          onClick={() => updateProductQty(prod, 1)}
                          className="w-full rounded-full bg-[#FFFFFF] text-[#0B0B0D] hover:bg-neutral-200 py-2 px-3 text-xs font-semibold transition"
                        >
                          + Apartar
                        </button>
                      ) : (
                        <div className="rounded-full bg-[#0B0B0D] border border-white/25 px-1.5 py-1 flex items-center justify-between text-xs font-bold text-white">
                          <button
                            type="button"
                            onClick={() => updateProductQty(prod, -1)}
                            aria-label={`Quitar ${prod.name}`}
                            className="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition"
                          >
                            -
                          </button>
                          <span className="tabular-nums">{qty}</span>
                          <button
                            type="button"
                            onClick={() => updateProductQty(prod, 1)}
                            aria-label={`Agregar ${prod.name}`}
                            className="w-6 h-6 rounded-full bg-[#FFFFFF] hover:bg-neutral-200 text-[#0B0B0D] flex items-center justify-center transition"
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
          </section>
        )}

        {/* Staff selector if > 1 */}
        {staff.length > 1 && (
          <section className="space-y-3 pt-8 border-t border-white/[0.08]">
            <h2 className="text-base font-bold tracking-tight text-white">
              {staffStepNum}. Con quién te atiendes
            </h2>
            <div className="flex flex-wrap gap-2">
              {staff.map((st) => {
                const active = selectedStaffId === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStaffId(st.id)}
                    className={`rounded-full px-4 py-2 text-xs border transition ${
                      active
                        ? 'bg-[#FFFFFF] text-[#0B0B0D] border-white font-semibold'
                        : 'bg-[#141417] text-neutral-300 border-white/[0.08] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {st.displayName}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Step: Date Carousel */}
        <section className="space-y-3 pt-8 border-t border-white/[0.08]">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-neutral-400" /> {dateStepNum}. Elige el día
            </h2>
            <div className="hidden sm:flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Ver días anteriores"
                onClick={() => scrollDateCarousel(-1)}
                className="w-8 h-8 rounded-full border border-white/[0.1] bg-[#141417] hover:border-white/25 text-neutral-300 hover:text-white flex items-center justify-center transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Ver días siguientes"
                onClick={() => scrollDateCarousel(1)}
                className="w-8 h-8 rounded-full border border-white/[0.1] bg-[#141417] hover:border-white/25 text-neutral-300 hover:text-white flex items-center justify-center transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={dateCarouselRef}
            className="flex gap-2.5 overflow-x-auto px-0 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden snap-x snap-mandatory"
          >
            {dateChips.map((dc) => {
              const active = !dc.isClosed && dc.date === selectedDate;
              return (
                <button
                  key={dc.date}
                  type="button"
                  disabled={dc.isClosed}
                  onClick={
                    dc.isClosed
                      ? undefined
                      : () => {
                          autoAdvancePendingRef.current = false;
                          setAutoSkippedToday(false);
                          setSelectedDate(dc.date);
                        }
                  }
                  className={`shrink-0 snap-start w-[calc((100%-30px)/4)] sm:w-[calc((100%-40px)/5)] md:w-[calc((100%-50px)/6)] rounded-2xl border py-3 px-2 min-h-[72px] flex flex-col items-center justify-center text-center transition ${
                    dc.isClosed
                      ? 'bg-[#141417]/40 text-neutral-500 border-white/[0.05] opacity-40 cursor-not-allowed'
                      : active
                        ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                        : 'bg-[#141417] text-white border-white/[0.08] hover:border-white/25'
                  }`}
                >
                  <div className="text-xs font-bold leading-tight">{dc.label}</div>
                  <div
                    className={`text-[11px] mt-0.5 tabular-nums ${
                      active ? 'text-[#0B0B0D]/70' : dc.isClosed ? 'text-neutral-500' : 'text-neutral-400'
                    }`}
                  >
                    {dc.sub}
                  </div>
                  {dc.isClosed && (
                    <div className="text-[10px] font-medium text-neutral-500 mt-1">Cerrado</div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Step: Time Slots */}
        <section className="space-y-3 pt-8 border-t border-white/[0.08]">
          <h2 className="text-base font-bold tracking-tight text-white">
            {slotsStepNum}. Horarios disponibles
          </h2>
          {autoSkippedToday && !slotsLoading && slots.length > 0 && (
            <p className="text-xs text-neutral-400">
              Hoy ya no tiene horarios disponibles — mostramos el próximo día libre.
            </p>
          )}
          {slotsLoading ? (
            <div className="text-xs text-neutral-400 py-3">Calculando espacios libres...</div>
          ) : slots.length === 0 ? (
            <div className="p-4 rounded-2xl bg-[#141417] border border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-neutral-400">
                {closedReason === 'CLOSED_TODAY_OVERRIDE'
                  ? 'El barbero cerró agenda por el resto del día de hoy. Prueba seleccionando mañana.'
                  : closedReason === 'SCHEDULE_CLOSED'
                    ? 'Este negocio no abre este día de la semana. Elige otro día arriba.'
                    : 'Ya no quedan horarios disponibles este día. Selecciona otro día en el calendario.'}
              </p>
              {nextOpenDate && (
                <button
                  type="button"
                  onClick={() => {
                    autoAdvancePendingRef.current = false;
                    setAutoSkippedToday(false);
                    setSelectedDate(nextOpenDate.date);
                  }}
                  className="self-start sm:self-auto shrink-0 rounded-full bg-[#FFFFFF] hover:bg-neutral-200 text-[#0B0B0D] px-4 py-2 text-xs font-semibold transition cursor-pointer"
                >
                  {nextOpenDate.date === tomorrowDate
                    ? 'Ver horarios de mañana'
                    : `Ver horarios del ${nextOpenDate.label} ${nextOpenDate.sub}`}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
              {slots.map((sl) => {
                const active = sl.startTime === selectedTime;
                return (
                  <button
                    key={sl.startTime}
                    type="button"
                    onClick={() => setSelectedTime(sl.startTime)}
                    className={`py-2.5 px-3 rounded-full border text-xs font-semibold tabular-nums transition ${
                      active
                        ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                        : 'bg-[#141417] text-neutral-200 border-white/[0.08] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {sl.label}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Step: Client Account Session */}
        <section className="space-y-4 pt-8 border-t border-white/[0.08]">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-base font-bold tracking-tight text-white">
              {isDemoMode ? `${accountStepNum}. Cliente de prueba` : `${accountStepNum}. Tu cuenta de cliente`}
            </h2>
            <span className="text-xs text-neutral-500">
              {isDemoMode ? 'Simulación sin registro' : 'Para confirmaciones y sumar visitas'}
            </span>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-[#141417] border border-white/[0.08] space-y-4">
            {isDemoMode ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3 text-xs text-neutral-300">
                  <div className="w-8 h-8 rounded-full bg-white/[0.08] border border-white/[0.08] flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-white">
                      Cliente de prueba · Modo demostración
                    </div>
                    <p className="text-neutral-400">
                      No necesitas crear cuenta para probar la reserva.
                    </p>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                    Tu nombre (opcional)
                  </label>
                  <input
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Ej. Carlos Pérez"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B0D] text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/30 text-sm transition"
                  />
                </div>
              </div>
            ) : clientMe ? (
              <div className="flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 text-neutral-300 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-white/[0.08] border border-white/[0.08] flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4 text-white" />
                  </div>
                  <span className="truncate">
                    Agendando como <strong className="text-white">{clientMe.fullName}</strong>{' '}
                    {clientMe.phone ? `(${clientMe.phone})` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setClientToken(null);
                    setClientMe(null);
                  }}
                  className="font-medium text-neutral-300 hover:text-white underline underline-offset-2 shrink-0 transition"
                >
                  Cambiar cuenta
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex rounded-full bg-[#0B0B0D] border border-white/[0.08] p-1">
                    <button
                      type="button"
                      onClick={() => setAuthTab('register')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                        authTab === 'register'
                          ? 'bg-[#FFFFFF] text-[#0B0B0D]'
                          : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      Soy nuevo (Cuenta rápida)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthTab('login')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                        authTab === 'login'
                          ? 'bg-[#FFFFFF] text-[#0B0B0D]'
                          : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      Ya tengo cuenta
                    </button>
                  </div>
                </div>

                {authTab === 'register' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                        Tu nombre
                      </label>
                      <input
                        type="text"
                        required
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        placeholder="Ej. Carlos Pérez"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B0D] text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/30 text-sm transition"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                        Celular (10 dígitos)
                      </label>
                      <input
                        type="tel"
                        required
                        value={clientPhone}
                        onChange={(e) => setClientPhone(e.target.value)}
                        placeholder="33 1234 5678"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B0D] text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/30 text-sm transition"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                        Crea una contraseña
                      </label>
                      <input
                        type="password"
                        required
                        value={clientPassword}
                        onChange={(e) => setClientPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B0D] text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/30 text-sm transition"
                      />
                      <PasswordChecklist password={clientPassword} layout="grid" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                        Correo (opcional)
                      </label>
                      <input
                        type="email"
                        value={clientEmail}
                        onChange={(e) => setClientEmail(e.target.value)}
                        placeholder="tu@correo.com"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B0D] text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/30 text-sm transition"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                        Celular o Correo
                      </label>
                      <input
                        type="text"
                        required
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder="tu@correo.com o 33 1234 5678"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B0D] text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/30 text-sm transition"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-400 mb-1.5">
                        Contraseña
                      </label>
                      <input
                        type="password"
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B0D] text-white placeholder:text-neutral-600 focus:outline-none focus:border-white/30 text-sm transition"
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="pt-3 border-t border-white/[0.08]">
              <label className="block text-xs font-medium text-neutral-400 mb-1.5">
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.08] bg-[#0B0B0D] text-white placeholder:text-neutral-500 text-sm focus:outline-none focus:border-white/30 transition"
              />
            </div>
          </div>
        </section>

        {error && (
          <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs text-red-200 font-medium">
            {error}
          </div>
        )}

        {/* Fixed Floating Bottom Action Bar */}
        {shop.isClaimed === false ? (
          <div className="fixed bottom-0 inset-x-0 z-40 backdrop-blur-md bg-[#0B0B0D]/95 border-t border-white/[0.08] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <div className="max-w-3xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="inline-flex items-center bg-white/[0.08] text-white/80 text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0">
                    Vista previa
                  </span>
                  {selectedService && (
                    <span className="text-sm font-bold tracking-tight text-white tabular-nums truncate">
                      ${totalQuotedMxn} MXN
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-white/60">
                  Citas en línea listas al activar tu página
                </p>
              </div>

              <div className="w-full sm:w-auto shrink-0">
                <Link
                  to={`/registro?claim=${encodeURIComponent(shop.slug)}`}
                  className="inline-flex items-center justify-center min-h-[44px] w-full sm:w-auto px-5 rounded-full bg-white hover:bg-neutral-200 text-[#0B0B0D] font-semibold text-sm transition"
                >
                  Activar mi página
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="fixed bottom-0 inset-x-0 z-40 bg-[#0B0B0D]/95 backdrop-blur-md border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)]">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 sm:gap-4">
              <div className="min-w-0 flex-1">
                {selectedService ? (
                  <>
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-base sm:text-lg font-extrabold tracking-tight text-white tabular-nums">
                        ${totalQuotedMxn} MXN
                      </span>
                      {effectivePromo && comboSavingsMxn > 0 && (
                        <span className="text-xs line-through text-neutral-500 tabular-nums">
                          ${regularTotalMxn}
                        </span>
                      )}
                      <span className="text-[11px] text-neutral-400">Pagas en el local</span>
                    </div>
                    <div className="text-[11px] text-neutral-400 flex items-center gap-2 flex-wrap min-w-0">
                      <span className="truncate min-w-0">
                        {effectivePromo ? effectivePromo.title : selectedService.name}
                        {selectedTime ? ` · ${formatTime12(selectedTime)}` : ' · Elige un horario'}
                        {extraProductsQty > 0 ? ` · +${extraProductsQty} prod. extra` : ''}
                      </span>
                      {effectivePromo && comboSavingsMxn > 0 ? (
                        <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 px-2 py-0.5 text-[10px] font-semibold shrink-0 tabular-nums">
                          Ahorras ${comboSavingsMxn} con combo
                        </span>
                      ) : suggestedPromo ? (
                        <button
                          type="button"
                          onClick={() => applyPromotion(suggestedPromo)}
                          className="rounded-full border border-emerald-400/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 px-2.5 py-0.5 text-[10px] font-semibold shrink-0 transition cursor-pointer tabular-nums"
                        >
                          Aplicar combo · ahorra $
                          {Math.max(
                            0,
                            Number((suggestedPromo.regularPriceMxn - suggestedPromo.promoPriceMxn).toFixed(2))
                          )}
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-neutral-400">Selecciona un servicio</div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedTime}
                className={
                  submitting || !selectedTime
                    ? 'rounded-full bg-white/10 text-neutral-500 border border-white/[0.08] px-5 sm:px-6 py-3 min-h-[44px] text-sm font-semibold shrink-0 cursor-not-allowed whitespace-nowrap'
                    : 'rounded-full bg-[#FFFFFF] text-[#0B0B0D] hover:bg-neutral-200 px-5 sm:px-6 py-3 min-h-[44px] text-sm font-bold transition shrink-0 cursor-pointer whitespace-nowrap'
                }
              >
                {submitting ? 'Enviando...' : 'Solicitar cita'}
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Weekly Hours Summary */}
      <section className="pt-8 border-t border-white/[0.08] text-xs space-y-3">
        <h3 className="text-sm font-bold tracking-tight text-white">Horario habitual</h3>
        <div className="rounded-2xl bg-[#141417] border border-white/[0.08] divide-y divide-white/[0.08] px-4 sm:px-5 text-neutral-400">
          {[...schedules]
            .sort((a, b) => {
              const order = [1, 2, 3, 4, 5, 6, 0];
              return order.indexOf(a.day_of_week) - order.indexOf(b.day_of_week);
            })
            .map((sc) => {
            const isToday = todayDow === sc.day_of_week;
            return (
              <div
                key={sc.day_of_week}
                className="flex items-center justify-between gap-4 py-2.5"
              >
                <span className="font-medium text-white inline-flex items-center gap-2">
                  <span>{DAY_NAMES_ES[sc.day_of_week]}</span>
                  {isToday && (
                    <span className="rounded-full bg-white/10 border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-neutral-200">
                      Hoy
                    </span>
                  )}
                </span>
                <span
                  className={`shrink-0 tabular-nums ${
                    sc.is_closed ? 'text-neutral-600' : 'text-neutral-400'
                  }`}
                >
                  {sc.is_closed
                    ? 'Cerrado'
                    : `${formatTime12(sc.open_time)} – ${formatTime12(sc.close_time)}`}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Discreet Kortea signature on FREE claimed shops only (hidden on BASIC and PRO) */}
      {showDiscreetKorteaSignature && (
        <div className="pt-2 text-center">
          <Link
            to="/registro"
            className="inline-block text-[11px] text-neutral-500 hover:text-neutral-300 transition"
          >
            Agenda impulsada por Kortea · ¿Tienes negocio? Regístralo gratis →
          </Link>
        </div>
      )}

      {detailProduct && typeof document !== 'undefined' && (() => {
        const modalQty = productCart[detailProduct.id] || 0;
        return createPortal(
          <div
            className="fixed inset-0 z-[60] bg-[#0B0B0D]/85 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4 text-white antialiased"
            style={{ fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" }}
            onClick={() => setDetailProduct(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="product-detail-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-[#141417] border border-white/[0.10] rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl max-h-[90vh] flex flex-col"
            >
              <div className="relative aspect-square sm:aspect-[4/3] w-full bg-[#0B0B0D] flex items-center justify-center overflow-hidden shrink-0">
                {detailProduct.imageUrl ? (
                  <img
                    src={detailProduct.imageUrl}
                    alt={detailProduct.name}
                    className="w-full h-full object-cover object-center"
                  />
                ) : (
                  <ShoppingBag className="w-12 h-12 text-neutral-600" />
                )}
                <button
                  type="button"
                  onClick={() => setDetailProduct(null)}
                  aria-label="Cerrar detalle de producto"
                  className="absolute top-3 right-3 w-10 h-10 rounded-full bg-[#0B0B0D]/75 border border-white/15 text-white hover:bg-[#0B0B0D] flex items-center justify-center transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
                <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-wider">
                  <span className="text-neutral-400 font-semibold">
                    {PRODUCT_CAT_LABELS[detailProduct.category] || detailProduct.category}
                  </span>
                  <span
                    className={
                      detailProduct.outOfStock
                        ? 'px-2.5 py-0.5 rounded-full bg-red-950/60 border border-red-700/50 text-red-300 font-semibold'
                        : 'px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.08] text-neutral-300 font-semibold tabular-nums'
                    }
                  >
                    {detailProduct.outOfStock
                      ? 'Agotado'
                      : detailProduct.trackInventory && detailProduct.stockQty !== null
                        ? `${detailProduct.stockQty} disponibles`
                        : 'Disponible en local'}
                  </span>
                </div>

                <div className="space-y-1">
                  <h3
                    id="product-detail-title"
                    className="text-lg sm:text-xl font-bold text-white leading-snug"
                  >
                    {detailProduct.name}
                  </h3>
                  <div className="text-base font-extrabold text-white tabular-nums">
                    ${detailProduct.priceMxn}{' '}
                    <span className="text-xs font-medium text-neutral-400">
                      MXN · Pagas en el local
                    </span>
                  </div>
                </div>

                <p className="text-sm text-neutral-300 leading-relaxed whitespace-pre-line">
                  {detailProduct.description?.trim() ||
                    `Disponible para apartar y recoger en ${shop.name} el día de tu cita.`}
                </p>

                <div className="pt-1">
                  {detailProduct.outOfStock ? (
                    <button
                      type="button"
                      disabled
                      className="w-full min-h-[48px] rounded-full bg-white/[0.06] text-neutral-500 border border-white/[0.08] px-5 py-3 text-sm font-semibold cursor-not-allowed"
                    >
                      Agotado por el momento
                    </button>
                  ) : modalQty === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        updateProductQty(detailProduct, 1);
                        setDetailProduct(null);
                      }}
                      className="w-full min-h-[48px] rounded-full bg-[#FFFFFF] text-[#0B0B0D] hover:bg-neutral-200 px-5 py-3 text-sm font-bold transition"
                    >
                      + Apartar para mi cita
                    </button>
                  ) : (
                    <div className="flex items-center gap-2.5">
                      <div className="rounded-full bg-[#0B0B0D] border border-white/25 px-1.5 py-1 flex items-center gap-2 text-sm font-bold text-white shrink-0">
                        <button
                          type="button"
                          onClick={() => updateProductQty(detailProduct, -1)}
                          aria-label={`Quitar ${detailProduct.name}`}
                          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition"
                        >
                          -
                        </button>
                        <span className="min-w-[20px] text-center tabular-nums">{modalQty}</span>
                        <button
                          type="button"
                          onClick={() => updateProductQty(detailProduct, 1)}
                          aria-label={`Agregar ${detailProduct.name}`}
                          className="w-9 h-9 rounded-full bg-[#FFFFFF] hover:bg-neutral-200 text-[#0B0B0D] flex items-center justify-center transition"
                        >
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDetailProduct(null)}
                        className="flex-1 min-h-[48px] rounded-full bg-[#FFFFFF] text-[#0B0B0D] hover:bg-neutral-200 px-5 py-3 text-sm font-bold transition"
                      >
                        Listo ({modalQty} en tu cita)
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {activeLightboxIdx !== null && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Galería de ${shop.name}`}
          className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-sm flex items-center justify-center select-none touch-pan-y text-white antialiased"
          style={{ fontFamily: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" }}
          onClick={handleLightboxBackdropClick}
          onTouchStart={handleLightboxTouchStart}
          onTouchMove={handleLightboxTouchMove}
          onTouchEnd={handleLightboxTouchEnd}
          onTouchCancel={handleLightboxTouchCancel}
        >
          <div
            aria-live="polite"
            className="absolute top-4 left-4 z-20 px-3 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-white tabular-nums"
          >
            {activeLightboxIdx + 1} / {galleryPhotos.length}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              closeLightbox();
            }}
            className="absolute top-4 right-4 z-20 p-2.5 rounded-full bg-white/10 border border-white/15 text-white hover:bg-white/20 transition cursor-pointer"
            aria-label="Cerrar foto"
          >
            <X className="w-5 h-5" />
          </button>

          {galleryPhotos.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Foto anterior"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrevLightbox();
                }}
                className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/10 border border-white/15 text-white hover:bg-white/20 items-center justify-center transition cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Foto siguiente"
                onClick={(e) => {
                  e.stopPropagation();
                  goNextLightbox();
                }}
                className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/10 border border-white/15 text-white hover:bg-white/20 items-center justify-center transition cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          <div className="w-full h-full overflow-hidden">
            <div
              className={`flex h-full w-full ${
                lightboxDragging
                  ? ''
                  : 'transition-transform duration-300 ease-out motion-reduce:transition-none'
              }`}
              style={{
                transform: `translate3d(calc(-${activeLightboxIdx * 100}% + ${lightboxDragX}px), 0, 0)`
              }}
            >
              {galleryPhotos.map((url, idx) => (
                <div
                  key={`${url}-${idx}`}
                  className="w-full h-full shrink-0 flex items-center justify-center px-4 sm:px-16 py-16"
                >
                  <img
                    src={url}
                    alt={`Trabajo ${idx + 1} de ${shop.name}`}
                    draggable={false}
                    className="max-w-full max-h-[82vh] rounded-2xl object-contain shadow-2xl border border-white/[0.08]"
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
              ))}
            </div>
          </div>

          {galleryPhotos.length > 1 && (
            <div
              className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
              role="tablist"
              aria-label={`Fotos de galería de ${shop.name}`}
            >
              {galleryPhotos.map((url, idx) => (
                <button
                  key={`${url}-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={idx === activeLightboxIdx}
                  aria-label={`Ver foto ${idx + 1} de ${galleryPhotos.length}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxIdx(idx);
                  }}
                  className="group/bar py-1.5 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/60 rounded-sm"
                >
                  <span
                    className={`block h-1 rounded-full transition-all duration-300 motion-reduce:transition-none ${
                      idx === activeLightboxIdx
                        ? 'w-6 bg-white'
                        : 'w-3 bg-white/30 group-hover/bar:bg-white/60'
                    }`}
                  />
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body
      )}
      <ConfirmModal
        open={confirmBookOpen}
        variant="confirm"
        title="Repaso de tu cita"
        summaryItems={(() => {
          const items: ConfirmSummaryItem[] = [
            {
              label: 'Servicio',
              value: effectivePromo
                ? `${effectivePromo.title} (Combo)`
                : selectedService?.name || ''
            }
          ];
          if (cartItems.length > 0) {
            items.push({
              label: 'Productos apartados',
              value: cartItems.map((i) => `${i.product.name} ×${i.qty}`).join(', ')
            });
          }
          items.push(
            {
              label: 'Barbero',
              value:
                staff.find((s) => s.id === selectedStaffId)?.displayName ||
                staff[0]?.displayName ||
                'Cualquier barbero disponible'
            },
            {
              label: 'Fecha y hora',
              value: `${formatDateFriendly(selectedDate, todayGdl)} · ${formatTime12(selectedTime)}`
            }
          );
          if (comboSavingsMxn > 0) {
            items.push({ label: 'Ahorro combo', value: `-$${comboSavingsMxn} MXN` });
          }
          items.push({
            label: 'Total',
            value: `$${totalQuotedMxn} MXN (pagas en el local)`
          });
          return items;
        })()}
        confirmLabel={isDemoMode ? 'Confirmar cita demo' : 'Confirmar cita'}
        loading={submitting}
        onConfirm={executeBooking}
        onCancel={() => setConfirmBookOpen(false)}
      />
      {demoConfirmedBooking && typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
            onClick={() => setDemoConfirmedBooking(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="demo-booking-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl bg-[#141417] border border-white/[0.12] shadow-2xl p-6 space-y-5 text-white relative"
            >
              <button
                type="button"
                onClick={() => setDemoConfirmedBooking(null)}
                aria-label="Cerrar confirmación de demostración"
                className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] flex items-center justify-center text-neutral-300 hover:text-white transition"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-start gap-3 pr-8">
                <div className="w-10 h-10 rounded-xl bg-white/[0.08] border border-white/[0.12] text-white flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2
                    id="demo-booking-title"
                    className="text-lg font-bold tracking-tight text-white leading-snug"
                  >
                    Cita de demostración
                  </h2>
                  <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
                    Cita de demostración · En tu página real esta reserva llega directo a tu Agenda
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] divide-y divide-white/[0.06] text-xs sm:text-sm">
                <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-[#9A9AA3] shrink-0">Barbería</span>
                  <span className="text-right font-semibold text-white">
                    {demoConfirmedBooking.shopName}
                  </span>
                </div>
                {demoConfirmedBooking.clientName && (
                  <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                    <span className="text-[#9A9AA3] shrink-0">Cliente</span>
                    <span className="text-right font-semibold text-white">
                      {demoConfirmedBooking.clientName}
                    </span>
                  </div>
                )}
                <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-[#9A9AA3] shrink-0">Servicio</span>
                  <span className="text-right font-semibold text-white">
                    {demoConfirmedBooking.serviceLabel}
                  </span>
                </div>
                {demoConfirmedBooking.productsLabel && (
                  <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                    <span className="text-[#9A9AA3] shrink-0">Productos</span>
                    <span className="text-right font-semibold text-white">
                      {demoConfirmedBooking.productsLabel}
                    </span>
                  </div>
                )}
                <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-[#9A9AA3] shrink-0">Barbero</span>
                  <span className="text-right font-semibold text-white">
                    {demoConfirmedBooking.staffLabel}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-[#9A9AA3] shrink-0">Fecha y hora</span>
                  <span className="text-right font-semibold text-white tabular-nums">
                    {demoConfirmedBooking.dateTimeLabel}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                  <span className="font-bold text-white shrink-0">Total</span>
                  <span className="text-right font-bold text-white tabular-nums">
                    ${demoConfirmedBooking.totalMxn} MXN
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setDemoConfirmedBooking(null)}
                  className="flex-1 inline-flex items-center justify-center rounded-full bg-[#FFFFFF] hover:bg-neutral-200 text-[#0B0B0D] px-5 py-2.5 text-sm font-semibold transition"
                >
                  Seguir probando
                </button>
                <Link
                  to="/demos"
                  className="flex-1 inline-flex items-center justify-center rounded-full bg-[#0B0B0D] hover:bg-[#1C1C21] border border-white/[0.12] text-white px-5 py-2.5 text-sm font-medium transition"
                >
                  ← Volver a Explorar
                </Link>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
