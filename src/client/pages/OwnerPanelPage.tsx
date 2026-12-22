import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Calendar,
  Check,
  Clock,
  Copy,
  Crosshair,
  Crown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessageCircle,
  Pencil,
  Plus,
  Power,
  Printer,
  QrCode,
  RotateCcw,
  Scissors,
  Send,
  ShoppingBag,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wallet,
  X
} from 'lucide-react';
import { apiRequest, formatDateFriendly, formatTime12, getAuthToken, setAuthToken } from '../api.js';
import { uploadCompressedImage } from '../imageCompress.js';
import {
  getActivePushEndpoint,
  isPushSupported,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush
} from '../pwa.js';
import { extractCoordsFromMapsUrl } from '../../shared/geo.js';
import { DAY_NAMES_ES, ZMG_ZONES } from '../../shared/zmgZones.js';

function getShopInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w && w !== '&' && w.toLowerCase() !== 'de' && w.toLowerCase() !== 'la');
  if (words.length === 0) return 'K';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

const PLAN_RANK: Record<'FREE' | 'BASIC' | 'PRO', number> = {
  FREE: 0,
  BASIC: 1,
  PRO: 2
};

interface PlanCapabilities {
  maxStaff: number;
  maxProducts: number;
  allowInventory: boolean;
  allowPromotions: boolean;
  cashPeriods: Array<'today' | 'week' | 'month' | 'year'>;
  allowStaffCommissions: boolean;
  allowCsvExport: boolean;
  allowNoShowDetector: boolean;
  showAds: boolean;
}

interface ReservedProductRow {
  productId: string;
  productName: string;
  qty: number;
  unitPriceMxn: number;
}

interface ApptRow {
  id: string;
  clientName: string;
  clientPhone: string;
  clientNotes: string | null;
  date: string;
  startTime: string;
  endTime: string;
  quotedTotalMxn: number;
  status: string;
  proposedDate?: string | null;
  proposedStartTime?: string | null;
  rejectionReason?: string | null;
  serviceName: string;
  serviceDuration: number;
  staffName: string;
  promoTitle?: string | null;
  reservedProducts?: ReservedProductRow[];
  createdAt?: string;
  isRegisteredClient?: boolean;
  completedVisitsCount?: number;
  noShowCount?: number;
  noShowHint?: boolean;
  isPhoneBlocked?: boolean;
}

interface AdBannerData {
  id: string;
  sponsorName: string;
  headline: string;
  subtext: string | null;
  ctaLabel: string;
  imageUrl: string | null;
  clickUrl: string;
}

interface OverviewData {
  todayGdl: string;
  selectedDate: string;
  shop: {
    id: string;
    slug: string;
    name: string;
    category: string;
    planTier: 'FREE' | 'BASIC' | 'PRO';
    storedPlanTier?: string;
    planExpiresAt?: string | null;
    graceEndsAt?: string | null;
    inGracePeriod?: boolean;
    isExpiredDowngrade?: boolean;
    capabilities: PlanCapabilities;
    isVerified: boolean;
    municipality: string;
    neighborhood: string;
    addressLine: string;
    mapsUrl: string | null;
    phoneWhatsapp: string;
    description: string | null;
    slotIntervalMin: number;
    isClosedRestOfToday: boolean;
    telegramConnected: boolean;
    telegramBotUsername: string | null;
    loyaltyTargetVisits: number;
    loyaltyEnabled: boolean;
    loyaltyRewardText: string;
    latitude: number | null;
    longitude: number | null;
    dailyGoalMxn: number;
    galleryUrls?: string[];
    logoUrl?: string | null;
  };
  adBanner: AdBannerData | null;
  qr: {
    code: string | null;
    scansCount: number;
    publicUrl: string;
    qrTargetUrl: string;
    qrDataUrl: string;
  };
  pendingAppointments: ApptRow[];
  dayAppointments: ApptRow[];
}

interface ServiceRow {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  priceMxn: number;
  isActive: boolean;
}

interface ProductRow {
  id: string;
  name: string;
  category: string;
  description: string | null;
  imageUrl: string | null;
  priceMxn: number;
  costMxn: number | null;
  trackInventory: boolean;
  stockQty: number;
  lowStockAlert: number;
  isActive: boolean;
  lowStock: boolean;
}

interface PromotionRow {
  id: string;
  title: string;
  description: string | null;
  serviceId: string;
  serviceName: string;
  includedProductId: string | null;
  includedProductName: string | null;
  regularPriceMxn: number;
  promoPriceMxn: number;
  validUntil: string | null;
  isActive: boolean;
}

interface StaffRow {
  id: string;
  displayName: string;
  isOwnerChair: boolean;
  isActive: boolean;
  pinCode: string;
  commissionPct: number;
}

interface BlockedPhoneRow {
  phone: string;
  reason: string | null;
  created_at: string;
}

interface ScheduleRow {
  day_of_week: number;
  open_time: string;
  close_time: string;
  break_start: string | null;
  break_end: string | null;
  is_closed: boolean;
}

interface CashMovementRow {
  id: string;
  staffId?: string | null;
  staffName?: string | null;
  appointmentId?: string | null;
  type: 'IN' | 'OUT';
  category: string;
  concept: string;
  amountMxn: number;
  paymentMethod: string;
  occurredAt: string;
  occurredTimeGdl?: string;
  localDate: string;
}

interface CashSummary {
  date: string;
  period: 'today' | 'week' | 'month' | 'year';
  startDate: string;
  endDate: string;
  totalIn: number;
  totalOut: number;
  netCash: number;
  cashInDrawer: number;
  clientsCount: number;
  byMethod: { CASH: number; TRANSFER: number; CARD: number };
  outByMethod: { CASH: number; TRANSFER: number; CARD: number };
  weekMovementsCount: number;
  movements: CashMovementRow[];
  dailySeries: Array<{
    date: string;
    totalIn: number;
    totalOut: number;
    netCash: number;
    movementsCount: number;
  }>;
  staffBreakdown: Array<{
    staffId: string;
    displayName: string;
    isOwnerChair: boolean;
    commissionPct: number;
    grossInMxn: number;
    servicesCount: number;
    commissionPayableMxn: number;
    shopRetainedMxn: number;
  }>;
  expenseByCategory: Array<{ category: string; amountMxn: number }>;
  topProducts: Array<{ name: string; qtySold: number; revenueMxn: number }>;
}

const CASH_CATEGORY_LABELS: Record<string, string> = {
  APPOINTMENT: 'Cita',
  WALK_IN_SERVICE: 'Corte sin cita',
  PRODUCT_SALE: 'Producto',
  SUPPLIES: 'Insumos',
  RENT_UTILITIES: 'Renta / Servicios',
  STAFF_PAY: 'Pago personal',
  OTHER_EXPENSE: 'Otro gasto'
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: 'Efectivo',
  TRANSFER: 'SPEI',
  CARD: 'Tarjeta'
};

const PRODUCT_CAT_LABELS: Record<string, string> = {
  STYLING: 'Cera / Gel / Pomada',
  BEARD: 'Cuidado de Barba',
  HAIR: 'Cabello / Shampoo',
  SKINCARE: 'Cuidado Facial',
  OTHER: 'Otro'
};

const MX_AGENDA_DATE_FMT = new Intl.DateTimeFormat('es-MX', {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric'
});

function formatAgendaDateMx(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return dateStr;
  const [year, month, day] = parts;
  const formatted = MX_AGENDA_DATE_FMT.format(new Date(year, month - 1, day)).replace(/\./g, '');
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

const MX_SHORT_DATE_FMT = new Intl.DateTimeFormat('es-MX', {
  day: '2-digit',
  month: 'short',
  year: 'numeric'
});

function formatCashDateMx(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return dateStr;
  const [year, month, day] = parts;
  return MX_SHORT_DATE_FMT.format(new Date(year, month - 1, day)).replace(/\./g, '');
}

export function OwnerPanelPage() {
  const navigate = useNavigate();
  const agendaDateInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<
    'AGENDA' | 'CASH' | 'STORE' | 'SERVICES' | 'TEAM' | 'SCHEDULES' | 'QR'
  >('AGENDA');
  const [selectedDate, setSelectedDate] = useState('');
  const [cashPeriod, setCashPeriod] = useState<'today' | 'week' | 'month' | 'year'>('today');

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [cashSummary, setCashSummary] = useState<CashSummary | null>(null);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [promotions, setPromotions] = useState<PromotionRow[]>([]);
  const [staffList, setStaffList] = useState<StaffRow[]>([]);
  const [blockedPhones, setBlockedPhones] = useState<BlockedPhoneRow[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pngQrDataUrl, setPngQrDataUrl] = useState('');
  const [tgBusy, setTgBusy] = useState(false);
  const [tgPendingLink, setTgPendingLink] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Quick reject / counter-propose / charge controls per appointment id
  const [counterId, setCounterId] = useState<string | null>(null);
  const [counterTime, setCounterTime] = useState('18:00');
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('Hoy cerramos temprano');
  const [rejectCloseToday, setRejectCloseToday] = useState(false);
  const [chargeId, setChargeId] = useState<string | null>(null);
  const [chargeAmount, setChargeAmount] = useState<number>(150);
  const [chargeMethod, setChargeMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');
  const [chargeExtra, setChargeExtra] = useState('');
  const [chargeExtraProducts, setChargeExtraProducts] = useState<
    Array<{ productId: string; name: string; priceMxn: number; qty: number }>
  >([]);

  // Cash register quick forms (including registered product selection)
  const [walkInCategory, setWalkInCategory] = useState<'WALK_IN_SERVICE' | 'PRODUCT_SALE'>(
    'WALK_IN_SERVICE'
  );
  const [walkInProductId, setWalkInProductId] = useState<string>('');
  const [walkInQty, setWalkInQty] = useState<number>(1);
  const [walkInStaffId, setWalkInStaffId] = useState<string>('');
  const [walkInConcept, setWalkInConcept] = useState('Corte sin cita');
  const [walkInAmount, setWalkInAmount] = useState<number>(150);
  const [walkInMethod, setWalkInMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');

  const [expConcept, setExpConcept] = useState('');
  const [expAmount, setExpAmount] = useState<number>(0);
  const [expCategory, setExpCategory] = useState<
    'SUPPLIES' | 'RENT_UTILITIES' | 'STAFF_PAY' | 'OTHER_EXPENSE'
  >('SUPPLIES');
  const [expMethod, setExpMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');

  // Mi Tienda product & promo forms
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState('STYLING');
  const [prodPrice, setProdPrice] = useState(140);
  const [prodCost, setProdCost] = useState<string>('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodImageUrl, setProdImageUrl] = useState('');
  const [prodTrackInv, setProdTrackInv] = useState(true);
  const [prodStockQty, setProdStockQty] = useState(6);
  const [prodLowAlert, setProdLowAlert] = useState(2);
  const [uploadingProdImg, setUploadingProdImg] = useState(false);

  const [promoTitle, setPromoTitle] = useState('');
  const [promoServiceId, setPromoServiceId] = useState('');
  const [promoProductId, setPromoProductId] = useState('');
  const [promoPrice, setPromoPrice] = useState(240);
  const [promoUntil, setPromoUntil] = useState('');

  // Staff form
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [newStaffComm, setNewStaffComm] = useState(50);

  // New service form
  const [newSvcName, setNewSvcName] = useState('');
  const [newSvcDuration, setNewSvcDuration] = useState(30);
  const [newSvcPrice, setNewSvcPrice] = useState(150);

  // Edit modals & PIN visibility
  const [editingSvc, setEditingSvc] = useState<{
    id: string;
    name: string;
    description: string;
    durationMin: number;
    priceMxn: number;
    isActive: boolean;
  } | null>(null);
  const [editingStaff, setEditingStaff] = useState<{
    id: string;
    displayName: string;
    isOwnerChair: boolean;
    commissionPct: number;
    pinCode: string;
    isActive: boolean;
  } | null>(null);
  const [revealedPins, setRevealedPins] = useState<Record<string, boolean>>({});
  const [copiedPinId, setCopiedPinId] = useState<string | null>(null);

  // Editable profile fields
  const [profName, setProfName] = useState('');
  const [profCategory, setProfCategory] = useState('BARBERSHOP');
  const [profMunicipality, setProfMunicipality] = useState('Guadalajara');
  const [profNeighborhood, setProfNeighborhood] = useState('');
  const [profAddress, setProfAddress] = useState('');
  const [profMapsUrl, setProfMapsUrl] = useState('');
  const [profLat, setProfLat] = useState<number | null>(null);
  const [profLng, setProfLng] = useState<number | null>(null);
  const [profDailyGoal, setProfDailyGoal] = useState<number>(1500);
  const [geoBusy, setGeoBusy] = useState(false);
  const [pushSupported] = useState(() => isPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [profPhone, setProfPhone] = useState('');
  const [profDesc, setProfDesc] = useState('');
  const [profSlotInterval, setProfSlotInterval] = useState(30);
  const [profLoyaltyEnabled, setProfLoyaltyEnabled] = useState(false);
  const [profLoyaltyTarget, setProfLoyaltyTarget] = useState(9);
  const [profLoyaltyReward, setProfLoyaltyReward] = useState('10° corte gratis');
  const [profGalleryUrls, setProfGalleryUrls] = useState<string[]>([]);
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [profLogoUrl, setProfLogoUrl] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);

  useEffect(() => {
    void getActivePushEndpoint().then((ep) => setPushSubscribed(Boolean(ep)));
  }, []);

  async function loadAll(dateOverride?: string, periodOverride?: typeof cashPeriod) {
    if (!getAuthToken()) {
      navigate('/acceso');
      return;
    }
    try {
      const qDate = dateOverride || selectedDate;
      const targetPeriod = periodOverride || cashPeriod;
      const ov = await apiRequest<OverviewData>(
        `/api/panel/overview${qDate ? `?date=${encodeURIComponent(qDate)}` : ''}`,
        {},
        true
      );
      setOverview(ov);
      if (!selectedDate) setSelectedDate(ov.todayGdl);

      setProfName(ov.shop.name);
      setProfCategory(ov.shop.category || 'BARBERSHOP');
      setProfMunicipality(ov.shop.municipality);
      setProfNeighborhood(ov.shop.neighborhood);
      setProfAddress(ov.shop.addressLine);
      setProfMapsUrl(ov.shop.mapsUrl || '');
      setProfLat(ov.shop.latitude ?? null);
      setProfLng(ov.shop.longitude ?? null);
      setProfDailyGoal(ov.shop.dailyGoalMxn || 1500);
      setProfPhone(ov.shop.phoneWhatsapp);
      setProfDesc(ov.shop.description || '');
      setProfSlotInterval(ov.shop.slotIntervalMin || 30);
      setProfLoyaltyEnabled(ov.shop.loyaltyEnabled);
      setProfGalleryUrls(ov.shop.galleryUrls || []);
      setProfLogoUrl(ov.shop.logoUrl || null);
      setProfLoyaltyTarget(ov.shop.loyaltyTargetVisits || 9);
      setProfLoyaltyReward(ov.shop.loyaltyRewardText || '10° corte gratis');

      const allowedPeriod = ov.shop.capabilities.cashPeriods.includes(targetPeriod)
        ? targetPeriod
        : 'today';
      if (allowedPeriod !== cashPeriod) setCashPeriod(allowedPeriod);

      const [svRes, scRes, cashRes, prRes, promoRes, stRes, blkRes] = await Promise.all([
        apiRequest<{ services: ServiceRow[] }>('/api/panel/services', {}, true),
        apiRequest<{ schedules: ScheduleRow[] }>('/api/panel/schedules', {}, true),
        apiRequest<CashSummary>(`/api/panel/cash/summary?period=${allowedPeriod}`, {}, true),
        apiRequest<{ products: ProductRow[] }>('/api/panel/products', {}, true),
        apiRequest<{ promotions: PromotionRow[] }>('/api/panel/promotions', {}, true),
        apiRequest<{ staff: StaffRow[] }>('/api/panel/staff', {}, true),
        apiRequest<{ blockedPhones: BlockedPhoneRow[] }>('/api/panel/blocked-phones', {}, true)
      ]);
      setServices(svRes.services);
      if (!promoServiceId && svRes.services[0]) setPromoServiceId(svRes.services[0].id);
      setSchedules(scRes.schedules);
      setCashSummary(cashRes);
      setProducts(prRes.products);
      setPromotions(promoRes.promotions);
      setStaffList(stRes.staff);
      if (!walkInStaffId && stRes.staff[0]) setWalkInStaffId(stRes.staff[0].id);
      setBlockedPhones(blkRes.blockedPhones);
      setError('');
    } catch (err) {
      const m = err instanceof Error ? err.message : 'Sesión inválida';
      if (m.toLowerCase().includes('sesión')) {
        setAuthToken(null);
        navigate('/acceso');
        return;
      }
      setError(m);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    const targetUrl = overview?.qr.qrTargetUrl;
    if (!targetUrl) {
      setPngQrDataUrl('');
      return;
    }
    let cancelled = false;
    import('qrcode')
      .then((mod) => {
        const QRCode = (mod.default || mod) as typeof import('qrcode');
        return QRCode.toDataURL(targetUrl, {
          width: 520,
          margin: 2,
          color: { dark: '#1c1917', light: '#ffffff' }
        });
      })
      .then((url) => {
        if (!cancelled) setPngQrDataUrl(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [overview?.qr.qrTargetUrl]);

  async function decide(id: string, body: Record<string, unknown>, toast: string) {
    try {
      await apiRequest(
        `/api/panel/appointments/${id}/decision`,
        {
          method: 'PATCH',
          body: JSON.stringify(body)
        },
        true
      );
      setCounterId(null);
      setRejectId(null);
      setChargeId(null);
      setChargeExtra('');
      setChargeExtraProducts([]);
      setMsg(toast);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al procesar cita.');
    }
  }

  function addExtraProductToCharge(prod: ProductRow) {
    setChargeExtraProducts((prev) => {
      const existing = prev.find((p) => p.productId === prod.id);
      if (existing) {
        return prev.map((p) => (p.productId === prod.id ? { ...p, qty: p.qty + 1 } : p));
      }
      return [...prev, { productId: prod.id, name: prod.name, priceMxn: prod.priceMxn, qty: 1 }];
    });
    setChargeAmount((prev) => Number((prev + prod.priceMxn).toFixed(2)));
  }

  async function completeCharge(id: string) {
    try {
      await apiRequest(
        `/api/panel/appointments/${id}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({
            finalAmountMxn: chargeAmount,
            paymentMethod: chargeMethod,
            extraNote: chargeExtra.trim() || undefined,
            extraProducts: chargeExtraProducts.map((p) => ({
              productId: p.productId,
              qty: p.qty
            }))
          })
        },
        true
      );
      setChargeId(null);
      setChargeExtra('');
      setChargeExtraProducts([]);
      setMsg(`+$${chargeAmount} MXN cobrados y sumados a la Caja del Día.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cobrar la cita.');
    }
  }

  async function toggleCloseToday() {
    try {
      const res = await apiRequest<{ isClosedRestOfToday: boolean }>(
        '/api/panel/toggle-close-today',
        { method: 'POST' },
        true
      );
      setMsg(
        res.isClosedRestOfToday
          ? 'Agenda cerrada por el resto de hoy. Mañana abre normal.'
          : 'Reabriste tu agenda para hoy.'
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el estado.');
    }
  }

  async function blockClientPhone(phone: string) {
    try {
      await apiRequest(
        '/api/panel/blocked-phones',
        {
          method: 'POST',
          body: JSON.stringify({ phone, reason: 'Bloqueado desde Agenda Kortea' })
        },
        true
      );
      setMsg(`Teléfono ${phone} bloqueado para futuras solicitudes.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo bloquear el número.');
    }
  }

  async function unblockPhone(phone: string) {
    try {
      await apiRequest(`/api/panel/blocked-phones/${phone}`, { method: 'DELETE' }, true);
      setMsg(`Teléfono ${phone} desbloqueado.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo desbloquear.');
    }
  }

  async function changeCashPeriod(nextPeriod: typeof cashPeriod) {
    try {
      const data = await apiRequest<CashSummary>(
        `/api/panel/cash/summary?period=${nextPeriod}`,
        {},
        true
      );
      setCashPeriod(nextPeriod);
      setCashSummary(data);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Actualiza tu plan para ver este periodo.');
    }
  }

  async function downloadCashCsv() {
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/panel/cash/export.csv?period=${cashPeriod}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || 'No se pudo exportar CSV.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kortea-caja-${overview?.shop.slug || 'local'}-${cashPeriod}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg('Archivo CSV descargado para Excel.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al exportar CSV.');
    }
  }

  async function addWalkIn(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ stockRemaining?: number | null }>(
        '/api/panel/cash/walk-in',
        {
          method: 'POST',
          body: JSON.stringify({
            concept: walkInConcept,
            amountMxn: Number(walkInAmount),
            paymentMethod: walkInMethod,
            category: walkInCategory,
            productId: walkInCategory === 'PRODUCT_SALE' && walkInProductId ? walkInProductId : undefined,
            qty: walkInCategory === 'PRODUCT_SALE' && walkInProductId ? walkInQty : 1,
            staffId: walkInStaffId || undefined
          })
        },
        true
      );
      setMsg(
        `+$${walkInAmount} MXN registrados en Caja del Día.${
          res.stockRemaining !== null && res.stockRemaining !== undefined
            ? ` (Quedan ${res.stockRemaining} pzas en stock)`
            : ''
        }`
      );
      setWalkInProductId('');
      setWalkInQty(1);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la venta.');
    }
  }

  async function addExpense(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/panel/cash/expense',
        {
          method: 'POST',
          body: JSON.stringify({
            concept: expConcept,
            amountMxn: Number(expAmount),
            category: expCategory,
            paymentMethod: expMethod
          })
        },
        true
      );
      setExpConcept('');
      setExpAmount(0);
      setMsg('Gasto descontado de la Caja del Día.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el gasto.');
    }
  }

  async function deleteCashMovement(id: string) {
    try {
      await apiRequest(`/api/panel/cash/${id}`, { method: 'DELETE' }, true);
      setMsg('Movimiento eliminado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el movimiento.');
    }
  }

  // --- MI TIENDA (Products & Promotions) ---
  async function handleProductPhoto(file: File) {
    setUploadingProdImg(true);
    setError('');
    try {
      const up = await uploadCompressedImage(file, 'owner', {
        maxWidth: 640,
        maxHeight: 640,
        squareCrop: true
      });
      setProdImageUrl(up.url);
      setMsg(`Foto optimizada a ${(up.sizeBytes / 1024).toFixed(1)} KB (.webp).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al comprimir/subir foto.');
    } finally {
      setUploadingProdImg(false);
    }
  }

  async function addProduct(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/panel/products',
        {
          method: 'POST',
          body: JSON.stringify({
            name: prodName,
            category: prodCategory,
            description: prodDesc,
            imageUrl: prodImageUrl || undefined,
            priceMxn: Number(prodPrice),
            costMxn: prodCost ? Number(prodCost) : undefined,
            trackInventory: prodTrackInv,
            stockQty: Number(prodStockQty),
            lowStockAlert: Number(prodLowAlert)
          })
        },
        true
      );
      setProdName('');
      setProdDesc('');
      setProdCost('');
      setProdImageUrl('');
      setMsg('Producto guardado en Mi Tienda y ya disponible en Caja.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el producto.');
    }
  }

  async function adjustProductStock(id: string, delta: number) {
    try {
      await apiRequest(
        `/api/panel/products/${id}/stock`,
        { method: 'PATCH', body: JSON.stringify({ delta }) },
        true
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ajustar inventario.');
    }
  }

  async function deleteProduct(id: string) {
    try {
      await apiRequest(`/api/panel/products/${id}`, { method: 'DELETE' }, true);
      setMsg('Producto pausado / eliminado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar.');
    }
  }

  async function reactivateProduct(id: string) {
    try {
      await apiRequest(
        `/api/panel/products/${id}`,
        { method: 'PUT', body: JSON.stringify({ isActive: true }) },
        true
      );
      setMsg('Producto reactivado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo reactivar.');
    }
  }

  async function addPromotion(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/panel/promotions',
        {
          method: 'POST',
          body: JSON.stringify({
            title: promoTitle,
            serviceId: promoServiceId,
            includedProductId: promoProductId || null,
            promoPriceMxn: Number(promoPrice),
            validUntil: promoUntil || null
          })
        },
        true
      );
      setPromoTitle('');
      setPromoUntil('');
      setMsg('Combo promocional activado en tu perfil público.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el combo.');
    }
  }

  async function deletePromotion(id: string) {
    try {
      await apiRequest(`/api/panel/promotions/${id}`, { method: 'DELETE' }, true);
      setMsg('Promoción eliminada.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al eliminar combo.');
    }
  }

  // --- STAFF CHAIRS ---
  async function addStaffMember(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/panel/staff',
        {
          method: 'POST',
          body: JSON.stringify({
            displayName: newStaffName,
            pinCode: newStaffPin || undefined,
            commissionPct: Number(newStaffComm)
          })
        },
        true
      );
      setNewStaffName('');
      setNewStaffPin('');
      setMsg('Nueva silla / barbero agregado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar barbero.');
    }
  }

  async function deleteStaffMember(id: string) {
    try {
      await apiRequest(`/api/panel/staff/${id}`, { method: 'DELETE' }, true);
      setMsg('Silla pausada / eliminada.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar.');
    }
  }

  async function saveEditedStaff(e: FormEvent) {
    e.preventDefault();
    if (!editingStaff) return;
    try {
      await apiRequest(
        `/api/panel/staff/${editingStaff.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            displayName: editingStaff.displayName.trim(),
            commissionPct: Number(editingStaff.commissionPct),
            pinCode: editingStaff.isOwnerChair ? undefined : editingStaff.pinCode.trim(),
            isActive: editingStaff.isActive
          })
        },
        true
      );
      setEditingStaff(null);
      setMsg('Silla / barbero actualizado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la silla.');
    }
  }

  function toggleRevealPin(id: string) {
    setRevealedPins((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function copyStaffPin(id: string, pin: string) {
    navigator.clipboard.writeText(pin).catch(() => undefined);
    setCopiedPinId(id);
    setTimeout(() => setCopiedPinId((curr) => (curr === id ? null : curr)), 1800);
  }

  // --- SERVICES / SCHEDULES / PROFILE / TELEGRAM ---
  async function addService(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/panel/services',
        {
          method: 'POST',
          body: JSON.stringify({
            name: newSvcName,
            durationMin: Number(newSvcDuration),
            priceMxn: Number(newSvcPrice)
          })
        },
        true
      );
      setNewSvcName('');
      setMsg('Servicio agregado a tu catálogo.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al agregar servicio.');
    }
  }

  async function saveEditedService(e: FormEvent) {
    e.preventDefault();
    if (!editingSvc) return;
    try {
      await apiRequest(
        `/api/panel/services/${editingSvc.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            name: editingSvc.name.trim(),
            description: editingSvc.description.trim(),
            durationMin: Number(editingSvc.durationMin),
            priceMxn: Number(editingSvc.priceMxn),
            isActive: editingSvc.isActive
          })
        },
        true
      );
      setEditingSvc(null);
      setMsg('Servicio actualizado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el servicio.');
    }
  }

  async function deleteService(id: string) {
    try {
      await apiRequest(`/api/panel/services/${id}`, { method: 'DELETE' }, true);
      setMsg('Servicio eliminado/pausado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar.');
    }
  }

  async function reactivateService(id: string) {
    try {
      await apiRequest(
        `/api/panel/services/${id}`,
        { method: 'PUT', body: JSON.stringify({ isActive: true }) },
        true
      );
      setMsg('Servicio reactivado en tu catálogo.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo reactivar.');
    }
  }

  async function saveSchedules() {
    try {
      await apiRequest(
        '/api/panel/schedules',
        { method: 'PUT', body: JSON.stringify({ schedules }) },
        true
      );
      setMsg('Horarios semanales guardados correctamente.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar horarios.');
    }
  }

  function handleMapsUrlChange(val: string) {
    setProfMapsUrl(val);
    const parsed = extractCoordsFromMapsUrl(val);
    if (parsed) {
      setProfLat(parsed.lat);
      setProfLng(parsed.lng);
    }
  }

  function captureShopGps() {
    if (!navigator.geolocation) {
      setError('Tu navegador no soporta geolocalización GPS.');
      return;
    }
    setGeoBusy(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setProfLat(lat);
        setProfLng(lng);
        if (!profMapsUrl.trim()) {
          setProfMapsUrl(`https://www.google.com/maps?q=${lat},${lng}`);
        }
        setGeoBusy(false);
        setMsg(`Ubicación GPS capturada (${lat}, ${lng}). Guarda cambios para publicar.`);
      },
      () => {
        setGeoBusy(false);
        setError('No se pudo obtener tu GPS. Revisa los permisos de ubicación.');
      },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  async function enableOwnerPush() {
    const token = getAuthToken();
    if (!token) return;
    setPushBusy(true);
    setError('');
    const res = await subscribeBrowserToPush({ token, scope: 'OWNER' });
    setPushBusy(false);
    if (res.ok) {
      setPushSubscribed(true);
      setMsg('Alertas Push en vivo activadas en este dispositivo.');
    } else if (res.error) {
      setError(res.error);
    }
  }

  async function disableOwnerPush() {
    const token = getAuthToken();
    if (!token) return;
    setPushBusy(true);
    await unsubscribeBrowserFromPush(token);
    setPushBusy(false);
    setPushSubscribed(false);
    setMsg('Alertas Push desactivadas en este dispositivo.');
  }

  async function testOwnerPush() {
    setPushBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ sent: number; total: number }>(
        '/api/panel/push/test',
        { method: 'POST' },
        true
      );
      setMsg(
        res.sent > 0
          ? `Notificación de prueba enviada (${res.sent} dispositivo${res.sent === 1 ? '' : 's'}).`
          : 'No se pudo entregar al dispositivo suscrito; prueba re-activar alertas.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al probar notificación push.');
    } finally {
      setPushBusy(false);
    }
  }

  async function handleLogoUpload(file: File) {
    setLogoUploading(true);
    setError('');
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
        true
      );
      setProfLogoUrl(up.url);
      setMsg(`Logo actualizado (${Math.round(up.sizeBytes / 1024)} KB).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir el logo.');
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleRemoveLogo() {
    setLogoUploading(true);
    setError('');
    try {
      await apiRequest(
        '/api/panel/profile',
        {
          method: 'PUT',
          body: JSON.stringify({ logoUrl: null })
        },
        true
      );
      setProfLogoUrl(null);
      setMsg('Logo eliminado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo quitar el logo.');
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleGalleryUpload(file: File) {
    if (!overview || overview.shop.planTier === 'FREE') return;
    if (profGalleryUrls.length >= 6) {
      setError('Máximo 6 fotos permitidas en la galería de trabajos.');
      return;
    }
    setGalleryUploading(true);
    setError('');
    try {
      const up = await uploadCompressedImage(file, 'owner', {
        maxWidth: 720,
        maxHeight: 720,
        squareCrop: true
      });
      const next = [...profGalleryUrls, up.url].slice(0, 6);
      await apiRequest(
        '/api/panel/profile',
        {
          method: 'PUT',
          body: JSON.stringify({ galleryUrls: next })
        },
        true
      );
      setProfGalleryUrls(next);
      setMsg(`Foto agregada a la galería (${Math.round(up.sizeBytes / 1024)} KB).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir la foto a la galería.');
    } finally {
      setGalleryUploading(false);
    }
  }

  async function removeGalleryPhoto(urlToRemove: string) {
    if (!overview || overview.shop.planTier === 'FREE') return;
    setGalleryUploading(true);
    setError('');
    try {
      const next = profGalleryUrls.filter((u) => u !== urlToRemove);
      await apiRequest(
        '/api/panel/profile',
        {
          method: 'PUT',
          body: JSON.stringify({ galleryUrls: next })
        },
        true
      );
      setProfGalleryUrls(next);
      setMsg('Foto eliminada de la galería.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar la foto.');
    } finally {
      setGalleryUploading(false);
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    try {
      const payload: Record<string, unknown> = {
        name: profName,
        category: profCategory,
        municipality: profMunicipality,
        neighborhood: profNeighborhood,
        addressLine: profAddress,
        mapsUrl: profMapsUrl,
        phoneWhatsapp: profPhone,
        description: profDesc,
        slotIntervalMin: Number(profSlotInterval),
        loyaltyEnabled: profLoyaltyEnabled,
        loyaltyTargetVisits: Number(profLoyaltyTarget),
        loyaltyRewardText: profLoyaltyReward,
        latitude: profLat,
        longitude: profLng,
        dailyGoalMxn: Number(profDailyGoal) || 1500,
        logoUrl: profLogoUrl
      };
      if (overview && overview.shop.planTier !== 'FREE') {
        payload.galleryUrls = profGalleryUrls;
      }
      await apiRequest(
        '/api/panel/profile',
        {
          method: 'PUT',
          body: JSON.stringify(payload)
        },
        true
      );
      setMsg('Perfil y preferencias actualizadas.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar.');
    }
  }

  function openWhatsAppClose() {
    if (!overview || !cashSummary) return;
    const phone = overview.shop.phoneWhatsapp.replace(/\D/g, '').slice(-10);
    const lines = [
      `*CIERRE DE CAJA - ${overview.shop.name.toUpperCase()}*`,
      `Fecha: ${cashSummary.date} (GDL)`,
      `------------------------`,
      `Entradas: +$${cashSummary.totalIn} MXN`,
      `  • Efectivo: $${cashSummary.byMethod.CASH}`,
      `  • Transferencia SPEI: $${cashSummary.byMethod.TRANSFER}`,
      `  • Tarjeta: $${cashSummary.byMethod.CARD}`,
      `Salidas / Gastos: -$${cashSummary.totalOut} MXN`,
      `*DINERO LIBRE: $${cashSummary.netCash} MXN*`,
      `Efectivo fisico en cajon: $${cashSummary.cashInDrawer} MXN`,
      `Clientes atendidos: ${cashSummary.clientsCount}`,
      `------------------------`,
      `Registrado con Kortea`
    ].join('\n');
    const target = phone.length === 10 ? `521${phone}` : '';
    window.open(`https://wa.me/${target}?text=${encodeURIComponent(lines)}`, '_blank', 'noopener');
  }

  async function downloadDailyPdf() {
    if (!overview || !cashSummary) return;
    setPdfBusy(true);
    try {
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ unit: 'pt', format: 'a4' });
      const marginX = 42;
      const pageWidth = doc.internal.pageSize.getWidth();
      const contentWidth = pageWidth - marginX * 2;
      let y = 48;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(28, 25, 23);
      doc.text(overview.shop.name, marginX, y);
      y += 18;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(87, 83, 78);
      doc.text(
        `Kortea GDL • Corte de Caja (${cashSummary.startDate} al ${cashSummary.endDate})`,
        marginX,
        y
      );
      y += 22;

      const boxGap = 10;
      const boxW = (contentWidth - boxGap * 3) / 4;
      const boxH = 54;
      const summaryCards = [
        { label: 'Entradas', val: `+$${cashSummary.totalIn} MXN` },
        { label: 'Salidas / Gastos', val: `-$${cashSummary.totalOut} MXN` },
        { label: 'Dinero Libre', val: `$${cashSummary.netCash} MXN` },
        { label: 'Clientes Atendidos', val: `${cashSummary.clientsCount}` }
      ];
      summaryCards.forEach((card, idx) => {
        const bx = marginX + idx * (boxW + boxGap);
        doc.setDrawColor(214, 211, 209);
        doc.setFillColor(idx === 2 ? 28 : 250, idx === 2 ? 25 : 250, idx === 2 ? 23 : 249);
        doc.roundedRect(bx, y, boxW, boxH, 6, 6, 'FD');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(idx === 2 ? 214 : 87, idx === 2 ? 211 : 83, idx === 2 ? 209 : 78);
        doc.text(card.label, bx + 10, y + 18);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(idx === 2 ? 251 : 28, idx === 2 ? 191 : 25, idx === 2 ? 36 : 23);
        doc.text(card.val, bx + 10, y + 39);
      });
      y += boxH + 18;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(68, 64, 60);
      doc.text(
        `Entradas por metodo -> Efectivo: $${cashSummary.byMethod.CASH}  |  SPEI: $${cashSummary.byMethod.TRANSFER}  |  Tarjeta: $${cashSummary.byMethod.CARD}`,
        marginX,
        y
      );
      y += 22;

      const drawTableHeader = (currY: number) => {
        doc.setFillColor(245, 245, 244);
        doc.rect(marginX, currY, contentWidth, 22, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(28, 25, 23);
        doc.text('Fecha/Hora', marginX + 6, currY + 15);
        doc.text('Tipo', marginX + 74, currY + 15);
        doc.text('Categoria', marginX + 122, currY + 15);
        doc.text('Concepto', marginX + 205, currY + 15);
        doc.text('Metodo', marginX + 400, currY + 15);
        doc.text('Monto', marginX + contentWidth - 6, currY + 15, { align: 'right' });
        return currY + 26;
      };

      y = drawTableHeader(y);
      if (cashSummary.movements.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.text('Sin movimientos registrados.', marginX + 6, y + 12);
      } else {
        for (const m of cashSummary.movements) {
          const conceptLines = doc.splitTextToSize(m.concept, 185) as string[];
          const rowH = Math.max(20, conceptLines.length * 12 + 8);
          if (y + rowH > 785) {
            doc.addPage();
            y = 48;
            y = drawTableHeader(y);
          }
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.setTextColor(68, 64, 60);
          doc.text(
            `${m.localDate.slice(5)} ${m.occurredTimeGdl ? formatTime12(m.occurredTimeGdl) : ''}`,
            marginX + 6,
            y + 12
          );
          doc.text(m.type === 'IN' ? 'Entrada' : 'Salida', marginX + 74, y + 12);
          doc.text(CASH_CATEGORY_LABELS[m.category] || m.category, marginX + 122, y + 12);
          doc.text(conceptLines, marginX + 205, y + 12);
          doc.text(PAYMENT_METHOD_LABELS[m.paymentMethod] || 'Efectivo', marginX + 400, y + 12);

          doc.setFont('helvetica', 'bold');
          if (m.type === 'IN') doc.setTextColor(4, 120, 87);
          else doc.setTextColor(185, 28, 28);
          doc.text(`${m.type === 'IN' ? '+' : '-'}$${m.amountMxn}`, marginX + contentWidth - 6, y + 12, {
            align: 'right'
          });
          doc.setDrawColor(231, 229, 228);
          doc.line(marginX, y + rowH - 2, marginX + contentWidth, y + rowH - 2);
          y += rowH;
        }
      }

      doc.save(`kortea-cierre-${overview.shop.slug}-${cashSummary.date}.pdf`);
      setMsg('PDF descargado.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el PDF.');
    } finally {
      setPdfBusy(false);
    }
  }

  function printDailyPdf() {
    if (!overview || !cashSummary) return;
    const win = window.open('', '_blank', 'width=800,height=900');
    if (!win) {
      setError('Tu navegador bloqueó la ventana de impresión. Usa "Descargar PDF".');
      return;
    }
    const rowsHtml = cashSummary.movements
      .map(
        (m) => `
        <tr>
          <td>${m.occurredTimeGdl ? formatTime12(m.occurredTimeGdl) : '-'}</td>
          <td>${m.type === 'IN' ? 'Entrada' : 'Salida'}</td>
          <td>${CASH_CATEGORY_LABELS[m.category] || m.category}</td>
          <td>${m.concept.replace(/</g, '&lt;')}</td>
          <td>${PAYMENT_METHOD_LABELS[m.paymentMethod] || 'Efectivo'}</td>
          <td style="text-align:right;font-weight:bold;color:${m.type === 'IN' ? '#047857' : '#b91c1c'}">
            ${m.type === 'IN' ? '+' : '-'}$${m.amountMxn}
          </td>
        </tr>`
      )
      .join('');

    win.document.write(`<!doctype html><html><head><title>Cierre ${cashSummary.date}</title>
      <style>
        body{font-family:system-ui,sans-serif;padding:28px;color:#1c1917;max-width:760px;margin:auto}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th,td{border-bottom:1px solid #e7e5e4;padding:8px 6px;text-align:left}
        th{background:#f5f5f4}
      </style></head><body>
      <h1>${overview.shop.name.replace(/</g, '&lt;')}</h1>
      <p>Corte (${cashSummary.startDate} → ${cashSummary.endDate}) • Libre: $${cashSummary.netCash} MXN</p>
      <table><thead><tr><th>Hora</th><th>Tipo</th><th>Categoría</th><th>Concepto</th><th>Método</th><th style="text-align:right">Monto</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="6">Sin movimientos.</td></tr>'}</tbody></table>
      <script>window.onload=function(){window.print();}</script></body></html>`);
    win.document.close();
  }

  async function connectTelegram() {
    setTgBusy(true);
    setError('');
    try {
      const res = await apiRequest<{
        token: string;
        botUsername: string | null;
        deepLink: string | null;
      }>('/api/panel/telegram/link-token', { method: 'POST' }, true);

      if (res.deepLink) {
        setTgPendingLink(res.deepLink);
        window.open(res.deepLink, '_blank', 'noopener');
        setMsg(
          'Se abrió Telegram. Toca "Iniciar / Start" en el chat del bot y luego presiona "Ya vinculé mi Telegram".'
        );
      } else {
        setMsg(`Token generado (${res.token}), falta TELEGRAM_BOT_USERNAME en servidor.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar enlace de Telegram.');
    } finally {
      setTgBusy(false);
    }
  }

  async function disconnectTelegram() {
    setTgBusy(true);
    setError('');
    try {
      await apiRequest('/api/panel/telegram/disconnect', { method: 'POST' }, true);
      setTgPendingLink(null);
      setMsg('Telegram desvinculado de tu negocio.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo desvincular.');
    } finally {
      setTgBusy(false);
    }
  }

  function logout() {
    setAuthToken(null);
    navigate('/');
  }

  if (loading || !overview) {
    return (
      <div className="py-12 text-center text-sm text-[#A1A1AA]">
        Cargando panel de tu negocio...
      </div>
    );
  }

  const caps = overview.shop.capabilities;
  const activeProducts = products.filter((p) => p.isActive);
  const neighborhoods =
    ZMG_ZONES.find((z) => z.municipality === profMunicipality)?.neighborhoods || [];

  return (
    <div className="space-y-5">
      {/* Owner Top Summary + Emergency Close Today */}
      <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold text-[#FFFFFF]">{overview.shop.name}</h1>
            <button
              type="button"
              onClick={() => setTab('TEAM')}
              className={`text-xs px-2.5 py-0.5 rounded-full font-bold border ${
                overview.shop.planTier === 'PRO'
                  ? 'bg-[#1E1E24] text-[#FFFFFF] border-[#A1A1AA]/60'
                  : overview.shop.planTier === 'BASIC'
                    ? 'bg-amber-950/60 text-amber-300 border-amber-700/60'
                    : 'bg-[#0A0A0C] text-[#A1A1AA] border-[#2C2C35]'
              }`}
            >
              Plan{' '}
              {overview.shop.planTier === 'PRO'
                ? 'Pro ($150)'
                : overview.shop.planTier === 'BASIC'
                  ? 'Básico ($50)'
                  : 'Gratis ($0)'}
            </button>
            {overview.shop.inGracePeriod && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-950/50 border border-amber-700/60 text-amber-300">
                Vencido (3 días de gracia hasta {overview.shop.graceEndsAt})
              </span>
            )}
            {overview.shop.isExpiredDowngrade && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-950/60 border border-red-700/60 text-red-300">
                Modo Gratis por renovación pendiente (datos guardados)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-[#A1A1AA]">
            <Link
              to={`/${overview.shop.slug}`}
              className="inline-flex items-center gap-1 font-semibold text-amber-300 hover:underline"
            >
              Ver mi página pública <ExternalLink className="w-3 h-3" />
            </Link>
            <span>•</span>
            <span>{overview.shop.neighborhood}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {overview.shop.telegramConnected ? (
            <button
              type="button"
              onClick={() => setTab('QR')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-emerald-700/60 bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60 transition"
            >
              <Send className="w-3.5 h-3.5" /> Telegram activo
            </button>
          ) : (
            <button
              type="button"
              disabled={tgBusy}
              onClick={connectTelegram}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-sky-600 bg-sky-700 text-[#FFFFFF] hover:bg-sky-600 disabled:opacity-60 transition"
            >
              <Send className="w-3.5 h-3.5" /> {tgBusy ? 'Conectando...' : 'Conectar Telegram'}
            </button>
          )}

          <button
            type="button"
            onClick={toggleCloseToday}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
              overview.shop.isClosedRestOfToday
                ? 'bg-red-700 text-[#FFFFFF] border-red-700'
                : 'bg-[#141418] text-[#FFFFFF] border-[#2C2C35] hover:border-[#A1A1AA]'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {overview.shop.isClosedRestOfToday
              ? 'Cerrado hoy (Toca para reabrir)'
              : 'Cerrar resto de hoy'}
          </button>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#2C2C35] text-xs font-medium text-[#A1A1AA] hover:text-[#FFFFFF]"
          >
            <LogOut className="w-3.5 h-3.5" /> Salir
          </button>
        </div>
      </div>

      {/* Sponsored Owner Banner ONLY on FREE Tier */}
      {caps.showAds && overview.adBanner && (
        <a
          href={overview.adBanner.clickUrl}
          target="_blank"
          rel="noreferrer"
          className="block rounded-2xl bg-amber-950/50 border border-amber-700/60 hover:border-amber-500 p-3.5 transition"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-950/50 text-amber-300 flex items-center justify-center shrink-0">
                <Megaphone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  Patrocinado GDL ({overview.adBanner.sponsorName}) • Se quita en Básico/Pro
                </div>
                <div className="text-xs font-bold text-[#FFFFFF] truncate">
                  {overview.adBanner.headline}
                </div>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] text-xs font-semibold shrink-0">
              {overview.adBanner.ctaLabel} →
            </span>
          </div>
        </a>
      )}

      {tgPendingLink && !overview.shop.telegramConnected && (
        <div className="p-3.5 rounded-xl bg-sky-950/60 border border-sky-700/60 text-xs text-sky-300 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong>Paso final en Telegram:</strong> Abre el bot, presiona{' '}
            <strong>Iniciar / Start</strong> y luego actualiza aquí.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={tgPendingLink}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-sky-700 text-[#FFFFFF] font-semibold"
            >
              Abrir bot en Telegram
            </a>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="px-3 py-1.5 rounded-lg border border-sky-700/60 bg-[#141418] font-semibold text-sky-300"
            >
              Ya presioné Iniciar
            </button>
          </div>
        </div>
      )}

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-700/60 text-xs font-semibold text-emerald-300 flex justify-between items-center">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="text-emerald-300 underline">
            OK
          </button>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-xs font-semibold text-red-300">
          {error}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[
          {
            id: 'AGENDA',
            label: `Agenda (${overview.pendingAppointments.length})`,
            icon: Calendar
          },
          { id: 'CASH', label: `Caja ($${cashSummary?.netCash ?? 0})`, icon: Wallet },
          { id: 'STORE', label: `Mi Tienda (${activeProducts.length})`, icon: ShoppingBag },
          { id: 'SERVICES', label: 'Servicios', icon: Scissors },
          { id: 'TEAM', label: `Equipo y Plan`, icon: Users },
          { id: 'SCHEDULES', label: 'Horarios', icon: Clock },
          { id: 'QR', label: 'Perfil y QR', icon: QrCode }
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition ${
                active
                  ? 'bg-[#DC2626] text-[#FFFFFF] border-[#DC2626]'
                  : 'bg-[#141418] text-[#A1A1AA] border-[#2C2C35] hover:border-[#A1A1AA]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: AGENDA & APPROVALS */}
      {tab === 'AGENDA' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Pending Queue */}
          <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#FFFFFF]">
              Solicitudes por responder ({overview.pendingAppointments.length})
            </h2>

            {overview.pendingAppointments.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-xs text-[#A1A1AA] text-center">
                No tienes solicitudes pendientes. Comparte tu link o QR para recibir citas aquí.
              </div>
            ) : (
              <div className="space-y-3">
                {overview.pendingAppointments.map((a) => {
                  const visits = a.completedVisitsCount || 0;
                  const target = overview.shop.loyaltyTargetVisits || 9;
                  const hitsReward =
                    overview.shop.loyaltyEnabled && visits > 0 && visits % target === 0;
                  return (
                    <div
                      key={a.id}
                      className="p-4 rounded-xl border border-amber-700/60 bg-amber-950/40 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm text-[#FFFFFF]">
                            {a.clientName} • {formatDateFriendly(a.date, overview.todayGdl)}{' '}
                            {formatTime12(a.startTime)}
                          </div>
                          <div className="text-xs text-[#A1A1AA]">
                            {a.serviceName} ({a.serviceDuration} min) • {a.staffName} • Tel:{' '}
                            {a.clientPhone}
                          </div>
                          <div className="text-[11px] font-semibold text-amber-300 mt-0.5">
                            {a.isRegisteredClient ? 'Cuenta verificada' : 'Sin cuenta'} •{' '}
                            {overview.shop.loyaltyEnabled
                              ? `${visits} / ${target} cortes (${overview.shop.loyaltyRewardText})`
                              : `Cliente ha venido ${visits} ${visits === 1 ? 'vez' : 'veces'}`}
                          </div>
                          {a.promoTitle && (
                            <div className="inline-block mt-1 mr-1 px-2 py-0.5 rounded-full bg-amber-950/50 border border-amber-700/60 text-amber-300 text-[10px] font-bold">
                              ✨ Combo: {a.promoTitle}
                            </div>
                          )}
                          {a.reservedProducts && a.reservedProducts.length > 0 && (
                            <div className="text-xs font-semibold text-emerald-300 mt-1">
                              🛍️ Apartó:{' '}
                              {a.reservedProducts
                                .map((rp) => `${rp.productName} x${rp.qty}`)
                                .join(', ')}
                            </div>
                          )}
                          {hitsReward && (
                            <div className="inline-block mt-1 px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 text-[10px] font-bold">
                              🎁 ¡Toca premio: {overview.shop.loyaltyRewardText}!
                            </div>
                          )}
                          {caps.allowNoShowDetector && (a.noShowCount || 0) > 0 && (
                            <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full bg-red-950/60 border border-red-700/60 text-red-300 text-[10px] font-bold">
                              <AlertTriangle className="w-3 h-3" /> Alerta No-Show: {a.noShowCount}{' '}
                              inasistencia(s)
                            </div>
                          )}
                          {!caps.allowNoShowDetector && a.noShowHint && (
                            <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full bg-[#1E1E24]/50 text-[#A1A1AA] text-[10px] font-semibold">
                              <Lock className="w-3 h-3" /> Historial No-Show (Pro)
                            </div>
                          )}
                          {a.clientNotes && (
                            <div className="text-xs text-[#A1A1AA] mt-1 italic">
                              "{a.clientNotes}"
                            </div>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-bold text-sm text-[#FFFFFF] block">
                            ${a.quotedTotalMxn}
                          </span>
                          {caps.allowNoShowDetector && !a.isPhoneBlocked && (
                            <button
                              type="button"
                              onClick={() => void blockClientPhone(a.clientPhone)}
                              className="text-[10px] text-red-300 hover:underline mt-1"
                            >
                              Bloquear tel.
                            </button>
                          )}
                        </div>
                      </div>

                      {a.status === 'COUNTER_PROPOSED' ? (
                        <div className="text-xs font-medium text-sky-300 bg-sky-950/60 border border-sky-700/60 p-2.5 rounded-lg">
                          Contrapropuesta enviada ({formatTime12(a.proposedStartTime || '')}).
                          Esperando clic del cliente.
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              decide(a.id, { action: 'ACCEPT' }, `Cita de ${a.clientName} confirmada.`)
                            }
                            className="py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-[#FFFFFF] text-xs font-bold inline-flex items-center justify-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> Aceptar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCounterId(counterId === a.id ? null : a.id);
                              setRejectId(null);
                            }}
                            className="py-2 rounded-xl bg-[#141418] border border-[#2C2C35] text-[#FFFFFF] text-xs font-semibold"
                          >
                            Otra hora
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectId(rejectId === a.id ? null : a.id);
                              setCounterId(null);
                            }}
                            className="py-2 rounded-xl bg-[#141418] border border-red-700/60 text-red-300 text-xs font-semibold inline-flex items-center justify-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" /> Rechazar
                          </button>
                        </div>
                      )}

                      {counterId === a.id && (
                        <div
                          onClick={() => setCounterId(null)}
                          className="max-md:fixed max-md:inset-0 max-md:z-40 max-md:bg-black/50 max-md:backdrop-blur-[1px] max-md:flex max-md:items-end"
                        >
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="w-full p-3 max-md:p-5 max-md:pb-7 rounded-xl max-md:rounded-b-none max-md:rounded-t-3xl bg-[#141418] border border-[#2C2C35] max-md:shadow-2xl space-y-2.5 text-xs kortea-mobile-sheet"
                          >
                            <div className="md:hidden w-10 h-1 bg-[#2C2C35] rounded-full mx-auto mb-1" />
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-semibold text-[#FFFFFF] max-md:text-sm">
                                Sugerir nueva hora para {formatDateFriendly(a.date, overview.todayGdl)}:
                              </div>
                              <button
                                type="button"
                                onClick={() => setCounterId(null)}
                                className="md:hidden p-1 rounded-lg text-[#A1A1AA] hover:bg-[#1E1E24]/60"
                                aria-label="Cerrar"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <input
                                type="time"
                                value={counterTime}
                                onChange={(e) => setCounterTime(e.target.value)}
                                className="px-3 py-2 md:py-1.5 rounded-lg border border-[#2C2C35] text-xs font-semibold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  decide(
                                    a.id,
                                    {
                                      action: 'COUNTER',
                                      proposedDate: a.date,
                                      proposedStartTime: counterTime
                                    },
                                    `Se sugirió ${formatTime12(counterTime)} a ${a.clientName}.`
                                  )
                                }
                                className="flex-1 md:flex-none px-4 py-2 md:py-1.5 rounded-xl md:rounded-lg bg-[#DC2626] text-[#FFFFFF] font-semibold"
                              >
                                Enviar propuesta
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {rejectId === a.id && (
                        <div
                          onClick={() => setRejectId(null)}
                          className="max-md:fixed max-md:inset-0 max-md:z-40 max-md:bg-black/50 max-md:backdrop-blur-[1px] max-md:flex max-md:items-end"
                        >
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="w-full p-3 max-md:p-5 max-md:pb-7 rounded-xl max-md:rounded-b-none max-md:rounded-t-3xl bg-[#141418] border border-red-700/60 max-md:shadow-2xl space-y-2.5 text-xs kortea-mobile-sheet"
                          >
                            <div className="md:hidden w-10 h-1 bg-[#2C2C35] rounded-full mx-auto mb-1" />
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-semibold text-[#FFFFFF] max-md:text-sm">
                                Motivo rápido:
                              </div>
                              <button
                                type="button"
                                onClick={() => setRejectId(null)}
                                className="md:hidden p-1 rounded-lg text-[#A1A1AA] hover:bg-[#1E1E24]/60"
                                aria-label="Cerrar"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                            <select
                              value={rejectReason}
                              onChange={(e) => setRejectReason(e.target.value)}
                              className="w-full px-2.5 py-2 md:py-1.5 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                            >
                              <option value="Hoy cerramos temprano">Hoy cerramos temprano</option>
                              <option value="Horario ocupado de último minuto">
                                Horario ocupado de último minuto
                              </option>
                              <option value="Imprevisto personal, intenta mañana">
                                Imprevisto personal, intenta mañana
                              </option>
                            </select>
                            <label className="flex items-center gap-2 text-[#A1A1AA]">
                              <input
                                type="checkbox"
                                checked={rejectCloseToday}
                                onChange={(e) => setRejectCloseToday(e.target.checked)}
                              />
                              Cerrar también el resto de hoy para no recibir más citas
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                decide(
                                  a.id,
                                  {
                                    action: 'REJECT',
                                    reason: rejectReason,
                                    closeRestOfToday: rejectCloseToday
                                  },
                                  'Solicitud rechazada.'
                                )
                              }
                              className="w-full py-2.5 md:py-2 rounded-xl md:rounded-lg bg-red-700 hover:bg-red-600 text-[#FFFFFF] font-semibold"
                            >
                              Confirmar rechazo
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Day Agenda */}
          <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#FFFFFF]">Agenda del día</h2>
              <div className="relative inline-flex items-center rounded-lg border border-[#2C2C35] bg-[#141418] hover:border-[#A1A1AA] focus-within:ring-2 focus-within:ring-amber-500 focus-within:border-amber-500 transition">
                <button
                  type="button"
                  tabIndex={-1}
                  aria-hidden="true"
                  onClick={() => {
                    const el = agendaDateInputRef.current;
                    if (!el) return;
                    try {
                      el.showPicker?.();
                    } catch {
                      el.focus();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#FFFFFF] pointer-events-none select-none"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#A1A1AA] shrink-0" />
                  <span>{formatAgendaDateMx(selectedDate || overview.todayGdl)}</span>
                </button>
                <input
                  ref={agendaDateInputRef}
                  type="date"
                  aria-label="Seleccionar fecha de la agenda"
                  value={selectedDate || overview.todayGdl}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.();
                    } catch {
                      // Fallback nativo del navegador
                    }
                  }}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setSelectedDate(e.target.value);
                    void loadAll(e.target.value);
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
              </div>
            </div>

            {overview.dayAppointments.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-xs text-[#A1A1AA] text-center">
                No hay citas registradas para{' '}
                {formatDateFriendly(selectedDate || overview.todayGdl, overview.todayGdl)}.
              </div>
            ) : (
              <div className="space-y-2.5">
                {overview.dayAppointments.map((a) => {
                  const visits = a.completedVisitsCount || 0;
                  const target = overview.shop.loyaltyTargetVisits || 9;
                  const hitsReward =
                    overview.shop.loyaltyEnabled && visits > 0 && visits % target === 0;
                  return (
                    <div
                      key={a.id}
                      className="p-3.5 rounded-xl border border-[#2C2C35] space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-sm text-[#FFFFFF]">
                            {formatTime12(a.startTime)} — {a.clientName}
                          </div>
                          <div className="text-[#A1A1AA]">
                            {a.serviceName} • {a.staffName} • ${a.quotedTotalMxn} • Tel:{' '}
                            {a.clientPhone}
                          </div>
                          {a.reservedProducts && a.reservedProducts.length > 0 && (
                            <div className="text-emerald-300 font-semibold mt-0.5">
                              🛍️ Apartó:{' '}
                              {a.reservedProducts
                                .map((rp) => `${rp.productName} x${rp.qty}`)
                                .join(', ')}
                            </div>
                          )}
                          <div className="text-[11px] font-medium text-[#A1A1AA] mt-0.5">
                            {overview.shop.loyaltyEnabled
                              ? `${visits} / ${target} cortes (${overview.shop.loyaltyRewardText})`
                              : `Historial: Cliente ha venido ${visits} ${visits === 1 ? 'vez' : 'veces'}`}
                          </div>
                          {hitsReward && (
                            <div className="inline-block mt-1 px-2 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 text-[10px] font-bold">
                              🎁 ¡Toca premio: {overview.shop.loyaltyRewardText}!
                            </div>
                          )}
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full font-semibold shrink-0 ${
                            a.status === 'CONFIRMED'
                              ? 'bg-emerald-950/60 text-emerald-300'
                              : a.status === 'PENDING'
                                ? 'bg-amber-950/50 text-amber-300'
                                : a.status === 'COMPLETED'
                                  ? 'bg-[#DC2626] text-amber-300'
                                  : a.status === 'COUNTER_PROPOSED'
                                    ? 'bg-sky-950/60 text-sky-300'
                                    : 'bg-[#1E1E24]/50 text-[#A1A1AA]'
                          }`}
                        >
                          {a.status === 'CONFIRMED'
                            ? 'Confirmada'
                            : a.status === 'PENDING'
                              ? 'Pendiente'
                              : a.status === 'COMPLETED'
                                ? 'Completada ✓'
                                : a.status === 'COUNTER_PROPOSED'
                                  ? 'Propuesta'
                                  : a.status === 'EXPIRED'
                                    ? 'Expirada'
                                    : a.status === 'NO_SHOW'
                                      ? 'No asistió'
                                      : a.status}
                        </span>
                      </div>

                      {a.status === 'CONFIRMED' && (
                        <div className="space-y-2 pt-1 border-t border-[#2C2C35]/50">
                          {chargeId === a.id ? (
                            <div
                              onClick={() => {
                                setChargeId(null);
                                setChargeExtra('');
                                setChargeExtraProducts([]);
                              }}
                              className="max-md:fixed max-md:inset-0 max-md:z-40 max-md:bg-black/50 max-md:backdrop-blur-[1px] max-md:flex max-md:items-end"
                            >
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="w-full p-3 max-md:p-5 max-md:pb-7 rounded-xl max-md:rounded-b-none max-md:rounded-t-3xl bg-[#0A0A0C] max-md:bg-[#141418] border border-[#2C2C35] max-md:shadow-2xl space-y-2.5 kortea-mobile-sheet"
                              >
                                <div className="md:hidden w-10 h-1 bg-[#2C2C35] rounded-full mx-auto mb-1" />
                                <div className="flex items-center justify-between gap-2">
                                  <div className="font-semibold text-[#FFFFFF] max-md:text-sm">
                                    Confirmar cobro a la Caja de Hoy:
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setChargeId(null);
                                      setChargeExtra('');
                                      setChargeExtraProducts([]);
                                    }}
                                    className="md:hidden p-1 rounded-lg text-[#A1A1AA] hover:bg-[#1E1E24]/60"
                                    aria-label="Cerrar"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </div>

                                {/* Quick Upsell Registered Products at Checkout */}
                                {activeProducts.length > 0 && (
                                  <div className="space-y-1">
                                    <div className="text-[11px] font-bold text-[#A1A1AA]">
                                      + Sumar producto de Mi Tienda en silla:
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {activeProducts.map((p) => {
                                        const out =
                                          caps.allowInventory && p.trackInventory && p.stockQty <= 0;
                                        return (
                                          <button
                                            key={p.id}
                                            type="button"
                                            disabled={out}
                                            onClick={() => addExtraProductToCharge(p)}
                                            className="px-2 py-1 rounded-lg border border-[#2C2C35] bg-[#141418] hover:border-[#A1A1AA] disabled:opacity-40 text-[11px] font-semibold"
                                          >
                                            + {p.name} (${p.priceMxn})
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {chargeExtraProducts.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-emerald-300 font-semibold">
                                    <span>
                                      Extras:{' '}
                                      {chargeExtraProducts
                                        .map((ep) => `${ep.name} x${ep.qty}`)
                                        .join(', ')}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setChargeExtraProducts([]);
                                        setChargeAmount(a.quotedTotalMxn);
                                      }}
                                      className="text-red-300 underline"
                                    >
                                      Limpiar
                                    </button>
                                  </div>
                                )}

                                <div className="flex flex-wrap gap-2 items-center">
                                  <input
                                    type="number"
                                    min={1}
                                    value={chargeAmount}
                                    onChange={(e) => setChargeAmount(Number(e.target.value))}
                                    className="w-24 px-2.5 py-2 md:py-1.5 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-xs font-bold text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                                  />
                                  <select
                                    value={chargeMethod}
                                    onChange={(e) =>
                                      setChargeMethod(
                                        e.target.value as 'CASH' | 'TRANSFER' | 'CARD'
                                      )
                                    }
                                    className="px-2.5 py-2 md:py-1.5 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-xs text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                                  >
                                    <option value="CASH">Efectivo</option>
                                    <option value="TRANSFER">Transferencia SPEI</option>
                                    <option value="CARD">Tarjeta</option>
                                  </select>
                                  <input
                                    type="text"
                                    value={chargeExtra}
                                    onChange={(e) => setChargeExtra(e.target.value)}
                                    placeholder="Nota extra (ej. ceja)"
                                    className="flex-1 min-w-[120px] px-2.5 py-2 md:py-1.5 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-xs text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                                  />
                                </div>
                                <div className="flex flex-wrap gap-2 items-center pt-1">
                                  <button
                                    type="button"
                                    onClick={() => void completeCharge(a.id)}
                                    className="flex-1 md:flex-none px-4 py-2.5 md:py-1.5 rounded-xl md:rounded-lg bg-emerald-700 hover:bg-emerald-600 text-[#FFFFFF] font-semibold"
                                  >
                                    Confirmar ${chargeAmount}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setChargeId(null);
                                      setChargeExtra('');
                                      setChargeExtraProducts([]);
                                    }}
                                    className="px-3 py-2 md:py-1.5 text-[#A1A1AA] underline"
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setChargeId(a.id);
                                  setChargeAmount(a.quotedTotalMxn);
                                  setChargeMethod('CASH');
                                  setChargeExtra('');
                                  setChargeExtraProducts([]);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] font-semibold"
                              >
                                ✓ Cobrar y completar (${a.quotedTotalMxn})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  decide(
                                    a.id,
                                    { action: 'NO_SHOW' },
                                    `${a.clientName} marcado como No Asistió.`
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg border border-[#2C2C35] text-[#A1A1AA] hover:text-red-300 font-medium"
                              >
                                No asistió
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CASH REGISTER (Diario FREE, Semanal BASIC, Mensual/Anual/Comisiones/CSV PRO + Productos en Caja) */}
      {tab === 'CASH' && cashSummary && (
        <div className="space-y-5">
          {/* Period Selector + Export Actions */}
          <div className="p-3.5 rounded-2xl bg-amber-950/50 border border-amber-700/60 text-xs text-amber-300 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'today', label: 'Hoy', minTier: 'FREE' },
                  { id: 'week', label: '7 días (Básico+)', minTier: 'BASIC' },
                  { id: 'month', label: '30 días (Pro)', minTier: 'PRO' },
                  { id: 'year', label: 'Año (Pro)', minTier: 'PRO' }
                ] as const
              ).map((p) => {
                const allowed = caps.cashPeriods.includes(p.id);
                const active = cashPeriod === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void changeCashPeriod(p.id)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold border transition ${
                      active
                        ? 'bg-[#DC2626] text-amber-400 border-[#DC2626]'
                        : allowed
                          ? 'bg-[#141418] text-[#FFFFFF] border-amber-700/60 hover:border-[#A1A1AA]'
                          : 'bg-amber-950/50 text-amber-300/80 border-amber-700/60'
                    }`}
                  >
                    {!allowed && <Lock className="w-3 h-3" />}
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={openWhatsAppClose}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-[#FFFFFF] font-bold"
              >
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => void downloadDailyPdf()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] disabled:bg-[#1E1E24]/60 text-[#FFFFFF] font-bold"
              >
                <FileText className="w-3.5 h-3.5" /> {pdfBusy ? 'PDF...' : 'PDF'}
              </button>
              <button
                type="button"
                onClick={printDailyPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141418] border border-amber-700/60 text-[#FFFFFF] font-semibold"
              >
                <Printer className="w-3.5 h-3.5" /> Imprimir
              </button>
              {caps.allowCsvExport && (
                <button
                  type="button"
                  onClick={() => void downloadCashCsv()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] font-bold"
                >
                  <Download className="w-3.5 h-3.5" /> CSV Excel
                </button>
              )}
            </div>
          </div>

          {/* 4 Live Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4">
              <div className="text-xs text-[#A1A1AA]">
                Entradas ({cashPeriod === 'today' ? 'Hoy' : `${cashSummary.startDate} →`})
              </div>
              <div className="text-xl font-extrabold text-emerald-300 mt-1">
                +${cashSummary.totalIn}
              </div>
              <div className="text-[11px] text-[#A1A1AA] mt-1">
                Efec: ${cashSummary.byMethod.CASH} • SPEI: ${cashSummary.byMethod.TRANSFER} • Tarj:
                ${cashSummary.byMethod.CARD}
              </div>
            </div>
            <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4">
              <div className="text-xs text-[#A1A1AA]">Salidas / Gastos</div>
              <div className="text-xl font-extrabold text-red-300 mt-1">
                -${cashSummary.totalOut}
              </div>
              <div className="text-[11px] text-[#A1A1AA] mt-1">
                Efec: ${cashSummary.outByMethod?.CASH ?? cashSummary.totalOut} • Otros: $
                {(cashSummary.outByMethod?.TRANSFER ?? 0) + (cashSummary.outByMethod?.CARD ?? 0)}
              </div>
            </div>
            <div className="bg-[#1E1E24] border border-[#2C2C35] text-[#FFFFFF] rounded-2xl p-4">
              <div className="text-xs text-[#A1A1AA]">Dinero Libre</div>
              <div className="text-xl font-extrabold text-amber-300 mt-1">
                ${cashSummary.netCash} MXN
              </div>
              <div className="text-[11px] text-[#A1A1AA] mt-1">
                Efectivo en cajón: ${cashSummary.cashInDrawer} • {formatCashDateMx(cashSummary.date)}
              </div>
            </div>
            <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4">
              <div className="text-xs text-[#A1A1AA]">Clientes Atendidos</div>
              <div className="text-xl font-extrabold text-[#FFFFFF] mt-1">
                {cashSummary.clientsCount}
              </div>
              <div className="text-[11px] text-[#A1A1AA] mt-1">Citas + cortes sin cita</div>
            </div>
          </div>

          {cashPeriod === 'today' &&
            (() => {
              const goal = Math.max(100, Number(overview?.shop.dailyGoalMxn) || 1500);
              const current = Number(cashSummary.totalIn || 0);
              const pct = Math.min(100, Math.round((current / goal) * 100));
              const reached = current >= goal;
              return (
                <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 space-y-2.5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-bold text-[#FFFFFF]">
                      <Sparkles
                        className={`w-4 h-4 ${reached ? 'text-emerald-300' : 'text-amber-300'}`}
                      />
                      <span>
                        Meta de Hoy: ${current} / ${goal} MXN
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                          reached
                            ? 'bg-emerald-950/60 text-emerald-300'
                            : 'bg-amber-950/50 text-amber-300'
                        }`}
                      >
                        {reached ? `¡Meta superada! (${pct}%)` : `${pct}% completado`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setTab('QR')}
                        className="text-[11px] font-semibold text-[#A1A1AA] hover:text-[#FFFFFF] underline"
                      >
                        Ajustar meta
                      </button>
                    </div>
                  </div>
                  <div className="relative h-3 w-full rounded-full bg-[#1E1E24]/50 overflow-hidden border border-[#2C2C35]/70">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ease-out relative overflow-hidden ${
                        reached
                          ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                          : 'bg-gradient-to-r from-amber-500 via-amber-600 to-emerald-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    >
                      {pct > 8 && (
                        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-goal-shine" />
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

          {/* Quick Walk-In (with Registered Shop Products!) & Expense Forms */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <form
              onSubmit={addWalkIn}
              className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-sm font-bold text-[#FFFFFF]">+ Venta Rápida en Caja</div>
                <div className="inline-flex rounded-lg bg-[#1E1E24]/50 p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setWalkInCategory('WALK_IN_SERVICE');
                      setWalkInProductId('');
                      if (walkInConcept === '' || walkInConcept === 'Venta de producto') {
                        setWalkInConcept('Corte sin cita');
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md transition ${
                      walkInCategory === 'WALK_IN_SERVICE'
                        ? 'bg-[#141418] text-[#FFFFFF] shadow-sm'
                        : 'text-[#A1A1AA]'
                    }`}
                  >
                    Servicio sin cita
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWalkInCategory('PRODUCT_SALE');
                      if (walkInConcept.includes('Sin cita') || walkInConcept === 'Corte sin cita') {
                        setWalkInConcept('Venta de producto');
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md transition ${
                      walkInCategory === 'PRODUCT_SALE'
                        ? 'bg-[#141418] text-[#FFFFFF] shadow-sm'
                        : 'text-[#A1A1AA]'
                    }`}
                  >
                    Venta de producto
                  </button>
                </div>
              </div>

              {/* Registered Products Quick Grid ALWAYS accessible in Caja */}
              {activeProducts.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-700/60 space-y-1.5">
                  <div className="text-[11px] font-bold text-amber-300 flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1">
                      <ShoppingBag className="w-3.5 h-3.5 text-amber-300" /> Productos registrados en
                      tu barbería (1 clic):
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab('STORE')}
                      className="text-amber-300 underline font-semibold"
                    >
                      + Tienda
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeProducts.map((p) => {
                      const out = caps.allowInventory && p.trackInventory && p.stockQty <= 0;
                      const selected = walkInCategory === 'PRODUCT_SALE' && walkInProductId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={out}
                          onClick={() => {
                            setWalkInCategory('PRODUCT_SALE');
                            setWalkInProductId(p.id);
                            setWalkInQty(1);
                            setWalkInConcept(p.name);
                            setWalkInAmount(p.priceMxn);
                          }}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
                            selected
                              ? 'bg-[#DC2626] text-amber-400 border-[#DC2626]'
                              : out
                                ? 'bg-[#1E1E24]/50 text-[#A1A1AA]/70 border-[#2C2C35]'
                                : 'bg-[#141418] text-[#FFFFFF] border-amber-700/60 hover:border-[#A1A1AA]'
                          }`}
                        >
                          {p.name} (${p.priceMxn})
                          {caps.allowInventory && p.trackInventory
                            ? out
                              ? ' • Agotado'
                              : ` [${p.stockQty}]`
                            : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {walkInCategory === 'WALK_IN_SERVICE' ? (
                <div className="flex flex-wrap gap-1.5">
                  {services
                    .filter((s) => s.isActive)
                    .map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setWalkInProductId('');
                          setWalkInConcept(`${s.name} (Sin cita)`);
                          setWalkInAmount(s.priceMxn);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] hover:border-[#A1A1AA] text-[11px] font-semibold"
                      >
                        {s.name} (${s.priceMxn})
                      </button>
                    ))}
                </div>
              ) : (
                activeProducts.length === 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { name: 'Cera / Pomada', price: 140 },
                      { name: 'Aceite de Barba', price: 180 },
                      { name: 'Shampoo / Minoxidil', price: 220 }
                    ].map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => {
                          setWalkInConcept(p.name);
                          setWalkInAmount(p.price);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] hover:border-[#A1A1AA] text-[11px] font-semibold"
                      >
                        {p.name} (${p.price})
                      </button>
                    ))}
                  </div>
                )
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  required
                  value={walkInConcept}
                  onChange={(e) => {
                    setWalkInConcept(e.target.value);
                    if (walkInProductId) setWalkInProductId('');
                  }}
                  placeholder="Concepto de servicio o producto"
                  className="sm:col-span-9 px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
                {walkInProductId ? (
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={walkInQty}
                    onChange={(e) => {
                      const q = Math.max(1, Number(e.target.value) || 1);
                      setWalkInQty(q);
                      const prod = activeProducts.find((p) => p.id === walkInProductId);
                      if (prod) setWalkInAmount(Number((prod.priceMxn * q).toFixed(2)));
                    }}
                    title="Cantidad"
                    className="sm:col-span-3 px-2.5 py-2 rounded-xl border border-[#2C2C35] text-xs font-bold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                  />
                ) : (
                  <div className="sm:col-span-3 text-[11px] text-[#A1A1AA]/70 flex items-center justify-center">
                    1 pza/serv
                  </div>
                )}

                {staffList.filter((s) => s.isActive).length > 1 && (
                  <select
                    value={walkInStaffId}
                    onChange={(e) => setWalkInStaffId(e.target.value)}
                    className="sm:col-span-12 px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                  >
                    {staffList
                      .filter((s) => s.isActive)
                      .map((st) => (
                        <option key={st.id} value={st.id}>
                          Atendió / Vendió: {st.displayName}
                        </option>
                      ))}
                  </select>
                )}

                <input
                  type="number"
                  required
                  min={1}
                  value={walkInAmount}
                  onChange={(e) => setWalkInAmount(Number(e.target.value))}
                  placeholder="Monto"
                  className="sm:col-span-4 px-3 py-2 rounded-xl border border-[#2C2C35] text-xs font-bold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
                <select
                  value={walkInMethod}
                  onChange={(e) => setWalkInMethod(e.target.value as 'CASH' | 'TRANSFER' | 'CARD')}
                  className="sm:col-span-4 px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                >
                  <option value="CASH">Efectivo</option>
                  <option value="TRANSFER">SPEI</option>
                  <option value="CARD">Tarjeta</option>
                </select>
                <button
                  type="submit"
                  className="sm:col-span-4 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-[#FFFFFF] text-xs font-bold"
                >
                  + Registrar
                </button>
              </div>
            </form>

            <form
              onSubmit={addExpense}
              className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 space-y-3"
            >
              <div className="text-sm font-bold text-[#FFFFFF]">- Registrar Gasto / Salida</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Navajas / papel cuello', cat: 'SUPPLIES' as const },
                  { label: 'Garrafón / limpieza', cat: 'SUPPLIES' as const },
                  { label: 'Comida / personal', cat: 'STAFF_PAY' as const }
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      setExpConcept(chip.label);
                      setExpCategory(chip.cat);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] hover:border-[#A1A1AA] text-[11px] font-semibold"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as typeof expCategory)}
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                >
                  <option value="SUPPLIES">Insumos (navajas, alcohol, papel)</option>
                  <option value="RENT_UTILITIES">Renta / Luz / Agua</option>
                  <option value="STAFF_PAY">Pago / Adelanto barbero</option>
                  <option value="OTHER_EXPENSE">Otros gastos</option>
                </select>
                <select
                  value={expMethod}
                  onChange={(e) => setExpMethod(e.target.value as 'CASH' | 'TRANSFER' | 'CARD')}
                  className="px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                >
                  <option value="CASH">Efectivo</option>
                  <option value="TRANSFER">SPEI</option>
                  <option value="CARD">Tarjeta</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  required
                  value={expConcept}
                  onChange={(e) => setExpConcept(e.target.value)}
                  placeholder="Ej. Caja de navajas y garrafón"
                  className="sm:col-span-6 px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
                <input
                  type="number"
                  required
                  min={1}
                  value={expAmount || ''}
                  onChange={(e) => setExpAmount(Number(e.target.value))}
                  placeholder="Monto ($)"
                  className="sm:col-span-3 px-3 py-2 rounded-xl border border-[#2C2C35] text-xs font-bold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
                <button
                  type="submit"
                  className="sm:col-span-3 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-600 text-[#FFFFFF] text-xs font-bold"
                >
                  - Descontar
                </button>
              </div>
            </form>
          </div>

          {/* Weekly/Monthly Daily Series + PRO Commissions Breakdown */}
          {cashPeriod !== 'today' && cashSummary.dailySeries.length > 0 && (
            <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 space-y-2.5">
              <div className="text-sm font-bold text-[#FFFFFF]">Desglose por día del periodo</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 text-xs">
                {cashSummary.dailySeries.slice(-14).map((d) => (
                  <div key={d.date} className="p-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35]">
                    <div className="font-bold text-[#FFFFFF]">{d.date.slice(5)}</div>
                    <div className="text-emerald-300 font-semibold">+${d.totalIn}</div>
                    {d.totalOut > 0 && <div className="text-red-300">-${d.totalOut}</div>}
                    <div className="font-extrabold text-[#FFFFFF] border-t border-[#2C2C35] mt-1 pt-1">
                      ${d.netCash}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {caps.allowStaffCommissions && cashSummary.staffBreakdown.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 space-y-2.5">
                <div className="text-sm font-bold text-[#FFFFFF]">
                  Comisiones por Barbero / Silla (PRO)
                </div>
                <div className="divide-y divide-[#2C2C35]/50 text-xs">
                  {cashSummary.staffBreakdown.map((st) => (
                    <div key={st.staffId} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#FFFFFF]">{st.displayName}</div>
                        <div className="text-[#A1A1AA]">
                          {st.servicesCount} cobros • Esquema {st.commissionPct}%
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-[#FFFFFF]">${st.grossInMxn} bruto</div>
                        <div className="text-emerald-300 font-semibold">
                          Barbero: ${st.commissionPayableMxn} • Local: ${st.shopRetainedMxn}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 space-y-2.5">
                <div className="text-sm font-bold text-[#FFFFFF]">
                  Productos más vendidos (PRO)
                </div>
                {cashSummary.topProducts.length === 0 ? (
                  <div className="text-xs text-[#A1A1AA] py-3">
                    Aún no se registran ventas de productos en este periodo.
                  </div>
                ) : (
                  <div className="divide-y divide-[#2C2C35]/50 text-xs">
                    {cashSummary.topProducts.map((tp) => (
                      <div key={tp.name} className="py-2 flex justify-between gap-2">
                        <span className="font-semibold text-[#FFFFFF]">
                          {tp.name} ({tp.qtySold} pzas)
                        </span>
                        <span className="font-bold text-emerald-300">${tp.revenueMxn} MXN</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Movements List */}
          <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-4 space-y-2.5">
            <div className="text-sm font-bold text-[#FFFFFF]">
              Movimientos ({cashSummary.movements.length})
            </div>
            {cashSummary.movements.length === 0 ? (
              <div className="text-xs text-[#A1A1AA] py-4 text-center">
                Aún no hay movimientos en este rango. Cobra una cita o usa "+ Venta Rápida".
              </div>
            ) : (
              <div className="divide-y divide-[#2C2C35]/50">
                {cashSummary.movements.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-[#FFFFFF] truncate">{m.concept}</div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#A1A1AA]">
                        <span>{m.localDate}</span>
                        {m.occurredTimeGdl && <span>{formatTime12(m.occurredTimeGdl)}</span>}
                        <span className="px-1.5 py-0.5 rounded bg-[#1E1E24]/50 text-[#A1A1AA] font-medium">
                          {CASH_CATEGORY_LABELS[m.category] || m.category}
                        </span>
                        {m.staffName && <span>• {m.staffName}</span>}
                        <span>• {PAYMENT_METHOD_LABELS[m.paymentMethod] || 'Efectivo'}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-bold text-sm ${
                          m.type === 'IN' ? 'text-emerald-300' : 'text-red-300'
                        }`}
                      >
                        {m.type === 'IN' ? '+' : '-'}${m.amountMxn}
                      </span>
                      {m.localDate === overview.todayGdl && (
                        <button
                          type="button"
                          onClick={() => void deleteCashMovement(m.id)}
                          className="p-1.5 text-[#A1A1AA]/70 hover:text-red-300"
                          title="Borrar movimiento de hoy"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {overview.shop.planTier === 'FREE' && (
            <div className="p-4 rounded-2xl bg-[#1E1E24]/50 border border-[#2C2C35] text-xs text-[#A1A1AA] flex flex-wrap items-center justify-between gap-2">
              <span>
                Esta semana llevas <strong>{cashSummary.weekMovementsCount}</strong> movimiento
                {cashSummary.weekMovementsCount === 1 ? '' : 's'}. Desbloquea resumen de 7 días y Mi
                Tienda en <strong>Plan Básico ($50 MXN/mes)</strong>.
              </span>
              <button
                type="button"
                onClick={() => setTab('TEAM')}
                className="px-3 py-1.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] font-bold"
              >
                Ver planes
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MI TIENDA (Productos + Stock PRO + Promociones PRO) */}
      {tab === 'STORE' && (
        <div className="space-y-5">
          {caps.maxProducts <= 0 ? (
            <div className="bg-[#141418] border border-amber-700/60 rounded-2xl p-6 text-center space-y-3">
              <ShoppingBag className="w-8 h-8 text-amber-300 mx-auto" />
              <h2 className="text-base font-bold text-[#FFFFFF]">
                Vitrina de Productos y Ventas en Caja ("Mi Tienda")
              </h2>
              <p className="text-xs text-[#A1A1AA] max-w-lg mx-auto">
                Sube tus ceras, geles, pomadas y aceites para que tus clientes los aparten al agendar
                cita y aparezcan en 1 clic en tu Caja del Día. Disponible desde{' '}
                <strong>Plan Básico ($50/mes • hasta 5 productos)</strong> y{' '}
                <strong>Plan Pro ($150/mes • ilimitados + control automático de stock)</strong>.
              </p>
              <button
                type="button"
                onClick={() => setTab('TEAM')}
                className="px-4 py-2.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] text-xs font-bold"
              >
                Ver cómo subir a Plan Básico o Pro
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                <form
                  onSubmit={addProduct}
                  className="md:col-span-5 bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-3 h-fit"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-1.5">
                      <Plus className="w-4 h-4" /> Nuevo producto en tienda
                    </h2>
                    <span className="text-[11px] font-semibold text-[#A1A1AA]">
                      {activeProducts.length} /{' '}
                      {caps.maxProducts >= 900 ? '∞' : caps.maxProducts}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                      Foto cuadrada (comprimida auto a .webp &lt;80 KB)
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#2C2C35] text-xs font-semibold cursor-pointer hover:bg-[#1E1E24]/40">
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingProdImg ? 'Subiendo...' : 'Subir foto'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleProductPhoto(f);
                          }}
                        />
                      </label>
                      {prodImageUrl && (
                        <img
                          src={prodImageUrl}
                          alt="Vista previa"
                          className="w-10 h-10 rounded-lg object-cover border border-[#2C2C35]"
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                      Nombre del producto
                    </label>
                    <input
                      type="text"
                      required
                      value={prodName}
                      onChange={(e) => setProdName(e.target.value)}
                      placeholder="Ej. Cera Mate Fijación Fuerte"
                      className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                        Categoría
                      </label>
                      <select
                        value={prodCategory}
                        onChange={(e) => setProdCategory(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                      >
                        {Object.entries(PRODUCT_CAT_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                        Precio Venta (MXN)
                      </label>
                      <input
                        type="number"
                        required
                        min={0}
                        value={prodPrice}
                        onChange={(e) => setProdPrice(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm font-bold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                      />
                    </div>
                  </div>

                  <input
                    type="text"
                    value={prodDesc}
                    onChange={(e) => setProdDesc(e.target.value)}
                    placeholder="Descripción breve (opcional)"
                    className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                  />

                  {caps.allowInventory && (
                    <div className="p-3 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] space-y-2 text-xs">
                      <label className="flex items-center justify-between gap-2 font-semibold text-[#FFFFFF]">
                        <span>Controlar inventario automático (PRO)</span>
                        <input
                          type="checkbox"
                          checked={prodTrackInv}
                          onChange={(e) => setProdTrackInv(e.target.checked)}
                          className="w-4 h-4 accent-[#DC2626]"
                        />
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] text-[#A1A1AA]">Piezas hoy</label>
                          <input
                            type="number"
                            min={0}
                            disabled={!prodTrackInv}
                            value={prodStockQty}
                            onChange={(e) => setProdStockQty(Number(e.target.value))}
                            className="w-full px-2 py-1.5 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] font-bold text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#A1A1AA]">Alerta en</label>
                          <input
                            type="number"
                            min={0}
                            disabled={!prodTrackInv}
                            value={prodLowAlert}
                            onChange={(e) => setProdLowAlert(Number(e.target.value))}
                            className="w-full px-2 py-1.5 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#A1A1AA]">Costo ($)</label>
                          <input
                            type="number"
                            min={0}
                            value={prodCost}
                            onChange={(e) => setProdCost(e.target.value)}
                            placeholder="Opcional"
                            className="w-full px-2 py-1.5 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] text-xs font-bold"
                  >
                    Guardar producto
                  </button>
                </form>

                {/* Active & Archived Products List */}
                <div className="md:col-span-7 bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#FFFFFF]">
                      Productos en mostrador ({activeProducts.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('CASH')}
                      className="text-xs font-bold text-emerald-300 hover:underline"
                    >
                      Ir a vender en Caja →
                    </button>
                  </div>

                  {activeProducts.length === 0 ? (
                    <div className="p-5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-xs text-[#A1A1AA] text-center">
                      Aún no agregas productos. Registra ceras, geles o aceites para venderlos en 1
                      clic desde Caja.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {activeProducts.map((p) => (
                        <div
                          key={p.id}
                          className="p-3 rounded-xl border border-[#2C2C35] flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {p.imageUrl ? (
                              <img
                                src={p.imageUrl}
                                alt={p.name}
                                className="w-12 h-12 rounded-lg object-cover border border-[#2C2C35] bg-[#1E1E24] shrink-0 block"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-[#1E1E24] border border-[#2C2C35] text-[#A1A1AA] flex items-center justify-center shrink-0">
                                <ShoppingBag className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-[#FFFFFF] truncate">
                                {p.name}
                              </div>
                              <div className="text-[#A1A1AA]">
                                ${p.priceMxn} MXN • {PRODUCT_CAT_LABELS[p.category] || p.category}
                                {p.costMxn !== null && ` • Ganancia: $${p.priceMxn - p.costMxn}`}
                              </div>
                              {caps.allowInventory && p.trackInventory && (
                                <div
                                  className={`text-[11px] font-bold mt-0.5 ${
                                    p.stockQty <= 0
                                      ? 'text-red-300'
                                      : p.lowStock
                                        ? 'text-amber-300'
                                        : 'text-emerald-300'
                                  }`}
                                >
                                  {p.stockQty <= 0
                                    ? 'Agotado (0 pzas)'
                                    : p.lowStock
                                      ? `⚠️ Stock bajo: ${p.stockQty} pzas`
                                      : `Stock: ${p.stockQty} pzas`}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {caps.allowInventory && p.trackInventory && (
                              <div className="inline-flex items-center gap-1 border border-[#2C2C35] rounded-lg p-0.5">
                                <button
                                  type="button"
                                  onClick={() => void adjustProductStock(p.id, -1)}
                                  className="w-6 h-6 rounded bg-[#1E1E24]/50 hover:bg-[#1E1E24] font-bold"
                                >
                                  -
                                </button>
                                <span className="px-2 font-bold">{p.stockQty}</span>
                                <button
                                  type="button"
                                  onClick={() => void adjustProductStock(p.id, 1)}
                                  className="w-6 h-6 rounded bg-[#DC2626] text-[#FFFFFF] font-bold"
                                >
                                  +
                                </button>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => void deleteProduct(p.id)}
                              className="p-2 text-[#A1A1AA]/70 hover:text-red-300"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {products.some((p) => !p.isActive) && (
                    <div className="pt-3 border-t border-[#2C2C35]/50 space-y-2">
                      <div className="text-[11px] font-bold text-[#A1A1AA] uppercase">
                        Productos pausados
                      </div>
                      {products
                        .filter((p) => !p.isActive)
                        .map((p) => (
                          <div
                            key={p.id}
                            className="p-2.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] flex justify-between items-center text-xs"
                          >
                            <span className="font-semibold text-[#A1A1AA]">
                              {p.name} (${p.priceMxn})
                            </span>
                            <button
                              type="button"
                              onClick={() => void reactivateProduct(p.id)}
                              className="px-2.5 py-1 rounded-lg bg-[#141418] border border-[#2C2C35] font-semibold"
                            >
                              Reactivar
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Combos / Promociones (Exclusive PRO) */}
              <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h2 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-300" /> Promociones y Combos (Plan Pro)
                  </h2>
                  {!caps.allowPromotions && (
                    <span className="text-xs font-bold text-amber-300 bg-amber-950/50 border border-amber-700/60 px-2.5 py-1 rounded-full">
                      Exclusivo Plan Pro ($150/mes)
                    </span>
                  )}
                </div>

                {caps.allowPromotions && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <form onSubmit={addPromotion} className="lg:col-span-5 space-y-2.5 text-xs">
                      <input
                        type="text"
                        required
                        value={promoTitle}
                        onChange={(e) => setPromoTitle(e.target.value)}
                        placeholder="Ej. Combo Corte + Barba + Cera"
                        className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                      />
                      <select
                        value={promoServiceId}
                        onChange={(e) => setPromoServiceId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                      >
                        {services
                          .filter((s) => s.isActive)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              Servicio base: {s.name} (${s.priceMxn})
                            </option>
                          ))}
                      </select>
                      <select
                        value={promoProductId}
                        onChange={(e) => setPromoProductId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                      >
                        <option value="">Sin producto incluido (solo descuento servicio)</option>
                        {activeProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            + Incluir producto: {p.name} (${p.priceMxn})
                          </option>
                        ))}
                      </select>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          required
                          min={0}
                          value={promoPrice}
                          onChange={(e) => setPromoPrice(Number(e.target.value))}
                          placeholder="Precio Promo MXN"
                          className="px-3 py-2 rounded-xl border border-[#2C2C35] font-bold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                        />
                        <input
                          type="date"
                          value={promoUntil}
                          onChange={(e) => setPromoUntil(e.target.value)}
                          className="px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                        />
                      </div>
                      <button
                        type="submit"
                        className="w-full py-2.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] font-bold"
                      >
                        Crear combo promocional
                      </button>
                    </form>

                    <div className="lg:col-span-7 space-y-2 text-xs">
                      {promotions.length === 0 ? (
                        <div className="p-4 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-[#A1A1AA]">
                          Aún no creas combos. Combina un servicio + cera o gel a precio especial.
                        </div>
                      ) : (
                        promotions.map((pr) => (
                          <div
                            key={pr.id}
                            className="p-3 rounded-xl border border-amber-700/60 bg-amber-950/40 flex justify-between items-center gap-3"
                          >
                            <div>
                              <div className="font-bold text-[#FFFFFF]">{pr.title}</div>
                              <div className="text-[#A1A1AA]">
                                {pr.serviceName}
                                {pr.includedProductName ? ` + ${pr.includedProductName}` : ''} •{' '}
                                <span className="line-through">${pr.regularPriceMxn}</span>{' '}
                                <strong className="text-emerald-300">${pr.promoPriceMxn}</strong>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void deletePromotion(pr.id)}
                              className="p-1.5 text-[#A1A1AA]/70 hover:text-red-300"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: SERVICES */}
      {tab === 'SERVICES' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <form
            onSubmit={addService}
            className="md:col-span-5 bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-3 h-fit"
          >
            <h2 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Agregar servicio nuevo
            </h2>
            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Nombre del servicio
              </label>
              <input
                type="text"
                required
                value={newSvcName}
                onChange={(e) => setNewSvcName(e.target.value)}
                placeholder="Ej. Fade + Ceja con navaja"
                className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Duración (min)
                </label>
                <select
                  value={newSvcDuration}
                  onChange={(e) => setNewSvcDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                >
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                  <option value={45}>45 min</option>
                  <option value={60}>60 min</option>
                  <option value={90}>90 min</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Precio (MXN)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={newSvcPrice}
                  onChange={(e) => setNewSvcPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] text-xs font-semibold"
            >
              Guardar servicio
            </button>
          </form>

          <div className="md:col-span-7 bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-4">
            <div className="space-y-2.5">
              <h2 className="text-sm font-bold text-[#FFFFFF]">Catálogo actual</h2>
              {services.filter((s) => s.isActive).length === 0 ? (
                <div className="p-4 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-xs text-[#A1A1AA]">
                  No tienes servicios activos visibles al público. Agrega uno nuevo o reactiva alguno
                  abajo.
                </div>
              ) : (
                services
                  .filter((s) => s.isActive)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-xl border border-[#2C2C35] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-[#FFFFFF]">{s.name}</div>
                        {s.description && (
                          <div className="text-[#A1A1AA] text-[11px] truncate">{s.description}</div>
                        )}
                        <div className="text-[#A1A1AA]">
                          {s.durationMin} min • ${s.priceMxn} MXN
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingSvc({
                              id: s.id,
                              name: s.name,
                              description: s.description || '',
                              durationMin: s.durationMin,
                              priceMxn: s.priceMxn,
                              isActive: s.isActive
                            })
                          }
                          aria-label={`Editar ${s.name}`}
                          title="Editar servicio"
                          className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-[#1E1E24]/60"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteService(s.id)}
                          aria-label={`Eliminar ${s.name}`}
                          title="Eliminar servicio"
                          className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#A1A1AA]/70 hover:text-red-300 hover:bg-red-950"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>

            {services.some((s) => !s.isActive) && (
              <div className="pt-3 border-t border-[#2C2C35]/50 space-y-2.5">
                <h3 className="text-xs font-bold text-[#A1A1AA] uppercase tracking-wide">
                  Servicios pausados / archivados
                </h3>
                {services
                  .filter((s) => !s.isActive)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-xl border border-[#2C2C35] bg-[#0A0A0C] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="opacity-75 min-w-0">
                        <div className="font-bold text-sm text-[#FFFFFF]">{s.name}</div>
                        <div className="text-[#A1A1AA]">
                          {s.durationMin} min • ${s.priceMxn} MXN
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingSvc({
                              id: s.id,
                              name: s.name,
                              description: s.description || '',
                              durationMin: s.durationMin,
                              priceMxn: s.priceMxn,
                              isActive: s.isActive
                            })
                          }
                          aria-label={`Editar ${s.name}`}
                          className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-[#141418]"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void reactivateService(s.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#141418] border border-[#2C2C35] hover:border-[#A1A1AA] text-[#FFFFFF] font-semibold"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Reactivar
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: TEAM (/silla) & PLANS ($0 / $50 / $150) */}
      {tab === 'TEAM' && (
        <div className="space-y-5">
          {/* Staff / Chairs */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            <form
              onSubmit={addStaffMember}
              className="md:col-span-5 bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-3 h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-1.5">
                  <Users className="w-4 h-4" /> Barberos / Sillas
                </h2>
                <span className="text-[11px] font-semibold text-[#A1A1AA]">
                  {staffList.filter((s) => s.isActive).length} /{' '}
                  {caps.maxStaff >= 900 ? '∞' : caps.maxStaff}
                </span>
              </div>
              <p className="text-xs text-[#A1A1AA]">
                Cada silla secundaria puede iniciar sesión por PIN en{' '}
                <Link
                  to={`/silla?shop=${overview.shop.slug}`}
                  className="font-bold text-amber-300 underline"
                >
                  /silla?shop={overview.shop.slug}
                </Link>
                .
              </p>

              <input
                type="text"
                required
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                placeholder="Ej. Miguel (Silla 2)"
                className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[#A1A1AA] mb-1">
                    PIN acceso /silla (4-6 díg.)
                  </label>
                  <input
                    type="text"
                    value={newStaffPin}
                    onChange={(e) => setNewStaffPin(e.target.value)}
                    placeholder="1234"
                    className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-xs bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#A1A1AA] mb-1">Comisión (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newStaffComm}
                    onChange={(e) => setNewStaffComm(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-xs font-bold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] text-xs font-bold"
              >
                + Agregar silla / barbero
              </button>
            </form>

            <div className="md:col-span-7 bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#FFFFFF]">Equipo configurado</h2>
              <div className="space-y-2 text-xs">
                {staffList.map((st) => {
                  const isRevealed = Boolean(revealedPins[st.id]);
                  const hasPin = Boolean(st.pinCode);
                  return (
                    <div
                      key={st.id}
                      className="p-3 rounded-xl border border-[#2C2C35] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="font-bold text-[#FFFFFF]">{st.displayName}</div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#A1A1AA]">
                          {st.isOwnerChair ? (
                            <span>Silla Titular</span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <span>
                                PIN: {hasPin ? (isRevealed ? st.pinCode : '••••') : 'Sin PIN'}
                              </span>
                              {hasPin && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => toggleRevealPin(st.id)}
                                    aria-label={isRevealed ? 'Ocultar PIN' : 'Mostrar PIN'}
                                    title={isRevealed ? 'Ocultar PIN' : 'Mostrar PIN'}
                                    className="p-1 rounded-md text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-[#1E1E24]/60"
                                  >
                                    {isRevealed ? (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => copyStaffPin(st.id, st.pinCode)}
                                    aria-label="Copiar PIN"
                                    title="Copiar PIN"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-semibold text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-[#1E1E24]/60"
                                  >
                                    <Copy className="w-3 h-3" />
                                    {copiedPinId === st.id ? 'Copiado' : 'Copiar'}
                                  </button>
                                </>
                              )}
                            </span>
                          )}
                          <span>• Comisión: {st.commissionPct}%</span>
                          <span>• {st.isActive ? 'Activa' : 'Pausada'}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingStaff({
                              id: st.id,
                              displayName: st.displayName,
                              isOwnerChair: st.isOwnerChair,
                              commissionPct: st.commissionPct,
                              pinCode: st.pinCode || '',
                              isActive: st.isActive
                            })
                          }
                          aria-label={`Editar ${st.displayName}`}
                          title="Editar silla"
                          className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-[#1E1E24]/60"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {!st.isOwnerChair && (
                          <button
                            type="button"
                            onClick={() => void deleteStaffMember(st.id)}
                            aria-label={`Eliminar ${st.displayName}`}
                            title="Pausar/eliminar silla"
                            className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#A1A1AA]/70 hover:text-red-300 hover:bg-red-950"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {blockedPhones.length > 0 && (
                <div className="pt-3 border-t border-[#2C2C35]/50 space-y-2 text-xs">
                  <div className="font-bold text-[#A1A1AA]">Teléfonos bloqueados anti-spam</div>
                  {blockedPhones.map((bp) => (
                    <div
                      key={bp.phone}
                      className="p-2.5 rounded-xl bg-red-950/50 border border-red-700/60 flex justify-between items-center"
                    >
                      <span>{bp.phone}</span>
                      <button
                        type="button"
                        onClick={() => void unblockPhone(bp.phone)}
                        className="text-red-300 font-semibold underline"
                      >
                        Desbloquear
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 3-Tier Plan Comparison */}
          <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-1.5">
                <Crown className="w-4 h-4 text-amber-300" /> Planes Kortea GDL ($0 / $50 / $150 MXN)
              </h2>
              {overview.shop.planExpiresAt && (
                <span className="text-xs text-[#A1A1AA]">
                  Vigencia actual hasta: <strong>{overview.shop.planExpiresAt}</strong>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              {(
                [
                  {
                    tier: 'FREE' as const,
                    title: 'Plan Gratis — $0/mes',
                    bullets: [
                      '1 barbero / silla',
                      'Buscador ZMG, link y QR espejo',
                      'Caja del Día + PDF/WhatsApp + Bot Telegram',
                      '1 banner discreto patrocinado'
                    ]
                  },
                  {
                    tier: 'BASIC' as const,
                    title: 'Plan Básico — $50 MXN/mes',
                    bullets: [
                      'Hasta 2 barberos / sillas (+ acceso /silla)',
                      'Cero anuncios',
                      'Mi Tienda: hasta 5 productos apartables y en Caja',
                      'Resumen de Caja diario y semanal (7 días)'
                    ],
                    speiText:
                      'Hola, quiero activar Plan Básico ($50/mes o $135 por 3 meses SPEI) para ' +
                      overview.shop.name
                  },
                  {
                    tier: 'PRO' as const,
                    title: 'Plan Pro — $150 MXN/mes',
                    bullets: [
                      'Barberos ilimitados + Comisiones por silla',
                      'Productos ilimitados + inventario automático',
                      'Promociones/Combos + Detector No-Show y bloqueo',
                      'Caja Mensual/Anual + Exportar CSV Excel + Verificado'
                    ],
                    speiText:
                      'Hola, quiero activar Plan Pro ($150/mes o $400 por 3 meses SPEI) para ' +
                      overview.shop.name
                  }
                ]
              ).map((card) => {
                const currentRank = PLAN_RANK[overview.shop.planTier];
                const cardRank = PLAN_RANK[card.tier];
                const isCurrent = cardRank === currentRank;
                const isIncluded = cardRank < currentRank;
                const isUpgrade = cardRank > currentRank;
                return (
                  <div
                    key={card.tier}
                    className={`p-4 rounded-2xl border space-y-3 flex flex-col justify-between ${
                      isCurrent
                        ? 'border-[#A1A1AA] bg-[#1E1E24] text-[#FFFFFF]'
                        : 'border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm">{card.title}</span>
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded-full bg-[#DC2626] text-[#FFFFFF] text-[10px] font-bold shrink-0">
                            Tu plan actual
                          </span>
                        )}
                      </div>
                      <ul className="space-y-1">
                        {card.bullets.map((b) => (
                          <li key={b} className="flex items-start gap-1.5">
                            <span>•</span>
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {isCurrent && (
                      <div className="text-center py-2 px-3 rounded-xl bg-[#0A0A0C]/60 text-[#A1A1AA] font-bold">
                        ✓ Tu plan actual
                      </div>
                    )}
                    {isIncluded && (
                      <div className="text-center py-2 px-3 rounded-xl bg-[#1E1E24]/60 text-[#A1A1AA] font-semibold">
                        {overview.shop.planTier === 'PRO'
                          ? 'Incluido en tu Plan Pro'
                          : 'Incluido en tu Plan Básico'}
                      </div>
                    )}
                    {isUpgrade && card.speiText && (
                      <a
                        href={`https://wa.me/5213314001122?text=${encodeURIComponent(card.speiText)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="block text-center py-2 px-3 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] font-bold"
                      >
                        Activar por transferencia SPEI →
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: SCHEDULES */}
      {tab === 'SCHEDULES' && (
        <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-[#FFFFFF]">Horarios habituales de la semana</h2>
            <button
              type="button"
              onClick={saveSchedules}
              className="px-4 py-2 rounded-xl bg-[#DC2626] text-[#FFFFFF] text-xs font-semibold"
            >
              Guardar cambios
            </button>
          </div>
          <div className="space-y-2">
            {schedules.map((sc, idx) => {
              const hasBreak = Boolean(sc.break_start && sc.break_end);
              return (
                <div
                  key={sc.day_of_week}
                  className="p-3 rounded-xl border border-[#2C2C35] space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-[140px]">
                      <input
                        type="checkbox"
                        checked={!sc.is_closed}
                        onChange={(e) => {
                          const next = [...schedules];
                          next[idx] = { ...sc, is_closed: !e.target.checked };
                          setSchedules(next);
                        }}
                        className="w-4 h-4 accent-[#DC2626]"
                      />
                      <span className="font-bold text-[#FFFFFF]">
                        {DAY_NAMES_ES[sc.day_of_week]}
                      </span>
                    </div>

                    {sc.is_closed ? (
                      <span className="text-[#A1A1AA]/70 font-medium">Cerrado este día</span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-[#A1A1AA]">Abre:</label>
                        <input
                          type="time"
                          value={sc.open_time}
                          onChange={(e) => {
                            const next = [...schedules];
                            next[idx] = { ...sc, open_time: e.target.value };
                            setSchedules(next);
                          }}
                          className="px-2 py-1 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                        />
                        <label className="text-[#A1A1AA]">Cierra:</label>
                        <input
                          type="time"
                          value={sc.close_time}
                          onChange={(e) => {
                            const next = [...schedules];
                            next[idx] = { ...sc, close_time: e.target.value };
                            setSchedules(next);
                          }}
                          className="px-2 py-1 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                        />
                      </div>
                    )}
                  </div>

                  {!sc.is_closed && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#2C2C35]/50">
                      <label className="inline-flex items-center gap-2 text-[#A1A1AA] font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={hasBreak}
                          onChange={(e) => {
                            const next = [...schedules];
                            next[idx] = {
                              ...sc,
                              break_start: e.target.checked ? sc.break_start || '14:00' : null,
                              break_end: e.target.checked ? sc.break_end || '15:00' : null
                            };
                            setSchedules(next);
                          }}
                          className="w-4 h-4 accent-[#DC2626]"
                        />
                        Hora de comida / descanso
                      </label>

                      {hasBreak && (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-[#A1A1AA]">Comida:</label>
                          <input
                            type="time"
                            value={sc.break_start || '14:00'}
                            onChange={(e) => {
                              const next = [...schedules];
                              next[idx] = { ...sc, break_start: e.target.value };
                              setSchedules(next);
                            }}
                            className="px-2 py-1 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                          />
                          <span className="text-[#A1A1AA]/70">a</span>
                          <input
                            type="time"
                            value={sc.break_end || '15:00'}
                            onChange={(e) => {
                              const next = [...schedules];
                              next[idx] = { ...sc, break_end: e.target.value };
                              setSchedules(next);
                            }}
                            className="px-2 py-1 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 7: PROFILE & QR */}
      {tab === 'QR' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          <div className="md:col-span-5 space-y-5">
            <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-4 text-center">
              <h2 className="text-sm font-bold text-[#FFFFFF]">Tu Código QR para el Espejo</h2>
              <img
                src={pngQrDataUrl || overview.qr.qrDataUrl}
                alt="Código QR Kortea"
                className="w-48 h-48 mx-auto rounded-xl border border-[#2C2C35] p-2 bg-white"
              />
              <div className="text-xs space-y-1 text-[#A1A1AA]">
                {overview.qr.code && (
                  <div>
                    Sticker asignado: <strong>#{overview.qr.code}</strong> • Escaneos:{' '}
                    <strong>{overview.qr.scansCount}</strong>
                  </div>
                )}
                <div className="font-mono text-[11px] bg-[#0A0A0C] p-2 rounded-lg break-all border border-[#2C2C35]">
                  {overview.qr.publicUrl}
                </div>
              </div>
              <a
                href={pngQrDataUrl || overview.qr.qrDataUrl}
                download={`kortea-qr-${overview.shop.slug}.${pngQrDataUrl ? 'png' : 'svg'}`}
                className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" /> Descargar imagen QR para imprimir
              </a>
            </div>

            <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#FFFFFF] flex items-center gap-1.5">
                  <Send className="w-4 h-4 text-sky-300" /> Bot de Telegram
                </h2>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                    overview.shop.telegramConnected
                      ? 'bg-emerald-950/60 text-emerald-300'
                      : 'bg-[#1E1E24]/50 text-[#A1A1AA]'
                  }`}
                >
                  {overview.shop.telegramConnected ? 'Conectado' : 'Sin conectar'}
                </span>
              </div>
              <p className="text-xs text-[#A1A1AA]">
                Recibe nuevas citas al instante con botones para <strong>Aceptar</strong>,{' '}
                <strong>Mover +30 min</strong> o <strong>Rechazar</strong> sin abrir el navegador.
              </p>

              {overview.shop.telegramConnected ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={tgBusy}
                    onClick={connectTelegram}
                    className="flex-1 py-2 px-3 rounded-xl border border-[#2C2C35] text-xs font-semibold text-[#A1A1AA] hover:bg-[#1E1E24]/40"
                  >
                    Re-vincular otro chat
                  </button>
                  <button
                    type="button"
                    disabled={tgBusy}
                    onClick={disconnectTelegram}
                    className="py-2 px-3 rounded-xl border border-red-700/60 text-xs font-semibold text-red-300 hover:bg-red-950"
                  >
                    Desconectar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={connectTelegram}
                  className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-sky-700 hover:bg-sky-600 text-[#FFFFFF] text-xs font-semibold disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />{' '}
                  {tgBusy ? 'Generando enlace...' : 'Conectar Telegram en 1 clic'}
                </button>
              )}

              <div className="p-3 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] text-[11px] text-[#A1A1AA] space-y-1">
                <div className="font-bold text-[#FFFFFF]">Comandos rápidos en el chat:</div>
                <div>
                  <code>/hoy</code> • Agenda del día
                </div>
                <div>
                  <code>/caja</code> • Resumen de entradas/salidas
                </div>
                <div>
                  <code>/venta 150 Corte</code> • Venta rápida sin cita
                </div>
                <div>
                  <code>/gasto 80 Navajas</code> • Registrar gasto
                </div>
                <div>
                  <code>/cerrar</code> y <code>/abrir</code> • Cierre de emergencia
                </div>
              </div>
            </div>

            {/* Web Push VAPID Card */}
            <div className="bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-bold text-[#FFFFFF] flex items-center gap-1.5">
                  <Bell className="w-4 h-4 text-amber-300" /> Alertas Push en Vivo
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    pushSubscribed
                      ? 'bg-emerald-950/60 text-emerald-300'
                      : 'bg-[#1E1E24]/50 text-[#A1A1AA]'
                  }`}
                >
                  {pushSubscribed ? 'Activas' : 'Inactivas'}
                </span>
              </div>
              <p className="text-xs text-[#A1A1AA]">
                Recibe notificaciones instantáneas gratis en tu celular o navegador cada vez que un
                cliente pida cita, aunque no tengas abierta la app.
              </p>
              {pushSupported ? (
                <div className="flex flex-wrap gap-2">
                  {pushSubscribed ? (
                    <>
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={() => void testOwnerPush()}
                        className="flex-1 py-2 px-3 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-xs font-semibold disabled:opacity-60"
                      >
                        {pushBusy ? 'Enviando...' : 'Probar notificación'}
                      </button>
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={() => void disableOwnerPush()}
                        className="py-2 px-3 rounded-xl border border-red-700/60 text-red-300 hover:bg-red-950 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <BellOff className="w-3.5 h-3.5" /> Desactivar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void enableOwnerPush()}
                      className="w-full py-2.5 px-3 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      {pushBusy ? 'Activando...' : 'Activar notificaciones en este dispositivo'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-[#A1A1AA] bg-[#0A0A0C] border border-[#2C2C35] rounded-xl p-2.5">
                  Instala Kortea en tu pantalla de inicio (Android Chrome o Safari iOS 16.4+) para
                  activar alertas push en segundo plano.
                </div>
              )}
            </div>
          </div>

          <form
            onSubmit={saveProfile}
            className="md:col-span-7 bg-[#141418] border border-[#2C2C35] rounded-2xl p-5 space-y-3"
          >
            <h2 className="text-sm font-bold text-[#FFFFFF]">Datos del negocio</h2>
            <div className="p-3 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] space-y-2.5">
              <div className="text-xs font-bold text-[#FFFFFF]">Logo del negocio</div>
              <div className="flex flex-wrap items-center gap-3.5">
                {profLogoUrl ? (
                  <img
                    src={profLogoUrl}
                    alt={`Logo de ${profName || overview.shop.name}`}
                    className="w-20 h-20 rounded-xl object-cover border border-[#2C2C35] bg-[#141418] shrink-0"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="w-20 h-20 rounded-xl border border-[#2C2C35] bg-[#1E1E24] text-[#FFFFFF] font-display font-extrabold text-xl flex items-center justify-center shrink-0 tracking-wide"
                  >
                    {getShopInitials(profName || overview.shop.name)}
                  </div>
                )}
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-xs font-semibold cursor-pointer transition">
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {logoUploading
                          ? 'Subiendo...'
                          : profLogoUrl
                            ? 'Cambiar logo'
                            : 'Subir logo'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={logoUploading}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void handleLogoUpload(file);
                        }}
                      />
                    </label>
                    {profLogoUrl && (
                      <button
                        type="button"
                        disabled={logoUploading}
                        onClick={() => void handleRemoveLogo()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-700/60 bg-red-950/60 text-red-300 hover:bg-red-950 text-xs font-semibold disabled:opacity-60 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Quitar
                      </button>
                    )}
                  </div>
                  <div className="text-[11px] text-[#A1A1AA]">1:1 .webp &lt;80 KB automático</div>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Nombre público
                </label>
                <input
                  type="text"
                  required
                  value={profName}
                  onChange={(e) => setProfName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Giro</label>
                <select
                  value={profCategory}
                  onChange={(e) => setProfCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                >
                  <option value="BARBERSHOP">Barbería</option>
                  <option value="SALON">Estética / Salón</option>
                  <option value="UNISEX">Unisex</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Municipio</label>
                <select
                  value={profMunicipality}
                  onChange={(e) => {
                    setProfMunicipality(e.target.value);
                    const first =
                      ZMG_ZONES.find((z) => z.municipality === e.target.value)?.neighborhoods[0] ||
                      '';
                    setProfNeighborhood(first);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                >
                  {ZMG_ZONES.map((z) => (
                    <option key={z.municipality} value={z.municipality}>
                      {z.municipality}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Colonia</label>
                <select
                  value={profNeighborhood}
                  onChange={(e) => setProfNeighborhood(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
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
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">Dirección</label>
              <input
                type="text"
                value={profAddress}
                onChange={(e) => setProfAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
              />
            </div>
            <div className="space-y-2 p-3 rounded-xl bg-[#0A0A0C] border border-[#2C2C35]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-[#FFFFFF]">
                  Ubicación y Google Maps (para aparecer en “Cerca de mí”)
                </label>
                <button
                  type="button"
                  disabled={geoBusy}
                  onClick={captureShopGps}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-[11px] font-semibold disabled:opacity-60"
                >
                  <Crosshair className="w-3.5 h-3.5 text-amber-400" />
                  {geoBusy ? 'Obteniendo GPS...' : 'Usar mi ubicación GPS aquí'}
                </button>
              </div>
              <input
                type="url"
                value={profMapsUrl}
                onChange={(e) => handleMapsUrlChange(e.target.value)}
                placeholder="Pega enlace de Google Maps (ej. https://maps.google.com/?q=20.67,-103.36)"
                className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] bg-[#0A0A0C] text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
              />
              {profLat !== null && profLng !== null ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-300 bg-emerald-950/60 border border-emerald-700/60 px-2.5 py-1.5 rounded-lg">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <MapPin className="w-3.5 h-3.5" />
                    Coordenadas listas: {profLat.toFixed(4)}, {profLng.toFixed(4)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setProfLat(null);
                      setProfLng(null);
                    }}
                    className="text-[#A1A1AA] hover:text-red-300 underline"
                  >
                    Limpiar GPS
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-[#A1A1AA]">
                  Al presionar el botón GPS en tu local o pegar un enlace completo de Google Maps,
                  extraemos tus coordenadas automáticamente sin costo.
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">WhatsApp</label>
                <input
                  type="tel"
                  value={profPhone}
                  onChange={(e) => setProfPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Intervalo de bloques
                </label>
                <select
                  value={profSlotInterval}
                  onChange={(e) => setProfSlotInterval(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                >
                  <option value={15}>Cada 15 minutos</option>
                  <option value={30}>Cada 30 minutos</option>
                  <option value={60}>Cada 60 minutos</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                  Meta diaria Caja ($ MXN)
                </label>
                <input
                  type="number"
                  min={100}
                  max={500000}
                  step={50}
                  value={profDailyGoal}
                  onChange={(e) => setProfDailyGoal(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#A1A1AA] mb-1">
                Descripción breve
              </label>
              <textarea
                rows={2}
                value={profDesc}
                onChange={(e) => setProfDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
              />
            </div>

            {/* Galería de trabajos (Básico y Pro) */}
            <div className="p-3.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="font-bold text-[#FFFFFF]">
                    Galería de trabajos ({profGalleryUrls.length}/6)
                  </div>
                  <p className="text-[11px] text-[#A1A1AA]">
                    Muestra tus mejores cortes o peinados en tu perfil público (se comprimen a .webp
                    automáticamente).
                  </p>
                </div>
                {overview.shop.planTier !== 'FREE' && profGalleryUrls.length < 6 && (
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-[11px] font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-amber-400" />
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

              {overview.shop.planTier === 'FREE' ? (
                <div className="flex items-center gap-2 text-[11px] text-amber-300 bg-amber-950/50 border border-amber-700/60 rounded-lg px-3 py-2">
                  <Lock className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                  <span>
                    Disponible desde <strong>Plan Básico ($50/mes)</strong> y{' '}
                    <strong>Plan Pro ($150/mes)</strong>. Actívalo en la pestaña Equipo y Plan.
                  </span>
                </div>
              ) : profGalleryUrls.length === 0 ? (
                <div className="text-[11px] text-[#A1A1AA] bg-[#141418] border border-dashed border-[#2C2C35] rounded-lg p-3 text-center">
                  Aún no subes fotos de trabajos. Agrega hasta 6 fotos para aumentar tus reservas.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {profGalleryUrls.map((url, idx) => (
                    <div
                      key={url}
                      className="relative aspect-square rounded-lg overflow-hidden border border-[#2C2C35] bg-[#141418] group"
                    >
                      <img
                        src={url}
                        alt={`Trabajo ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        disabled={galleryUploading}
                        onClick={() => void removeGalleryPhoto(url)}
                        title="Eliminar foto"
                        className="absolute top-1 right-1 p-1 rounded-md bg-black/70 text-[#FFFFFF] hover:bg-red-500 transition"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#0A0A0C] border border-[#2C2C35] space-y-2.5 text-xs">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="font-bold text-[#FFFFFF]">
                  Tarjeta de Lealtad para clientes (Opcional)
                </span>
                <input
                  type="checkbox"
                  checked={profLoyaltyEnabled}
                  onChange={(e) => setProfLoyaltyEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#DC2626]"
                />
              </label>
              <p className="text-[#A1A1AA]">
                Si la activas, tus clientes verán una tarjeta de sellos en "Mis Citas". Si la dejas
                apagada, solo tú verás cuántas veces han venido.
              </p>
              {profLoyaltyEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block font-medium text-[#A1A1AA] mb-1">
                      Cortes para premio
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={30}
                      value={profLoyaltyTarget}
                      onChange={(e) => setProfLoyaltyTarget(Number(e.target.value))}
                      className="w-full px-3 py-1.5 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#A1A1AA] mb-1">
                      Beneficio / Premio
                    </label>
                    <input
                      type="text"
                      value={profLoyaltyReward}
                      onChange={(e) => setProfLoyaltyReward(e.target.value)}
                      placeholder="Ej. 10° corte gratis"
                      className="w-full px-3 py-1.5 rounded-lg border border-[#2C2C35] bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-[#DC2626] text-[#FFFFFF] text-xs font-semibold"
            >
              Guardar perfil
            </button>
          </form>
        </div>
      )}

      {/* Modal / Mobile Bottom Sheet: Editar Servicio */}
      {editingSvc && (
        <div
          onClick={() => setEditingSvc(null)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-[1px] flex items-end md:items-center justify-center md:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveEditedService}
            className="w-full md:max-w-md bg-[#141418] border border-[#2C2C35] rounded-t-3xl md:rounded-2xl p-5 pb-7 md:pb-5 shadow-2xl space-y-3 text-xs kortea-mobile-sheet"
          >
            <div className="md:hidden w-10 h-1 bg-[#2C2C35] rounded-full mx-auto mb-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#FFFFFF]">Editar servicio</h3>
              <button
                type="button"
                onClick={() => setEditingSvc(null)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-[#A1A1AA] hover:bg-[#1E1E24]/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-medium text-[#A1A1AA] mb-1">Nombre</label>
              <input
                type="text"
                required
                value={editingSvc.name}
                onChange={(e) => setEditingSvc({ ...editingSvc, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
              />
            </div>
            <div>
              <label className="block font-medium text-[#A1A1AA] mb-1">Descripción (opcional)</label>
              <input
                type="text"
                value={editingSvc.description}
                onChange={(e) => setEditingSvc({ ...editingSvc, description: e.target.value })}
                placeholder="Ej. Incluye toalla caliente y navaja"
                className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-[#A1A1AA] mb-1">Duración (min)</label>
                <input
                  type="number"
                  required
                  min={10}
                  max={240}
                  value={editingSvc.durationMin}
                  onChange={(e) =>
                    setEditingSvc({ ...editingSvc, durationMin: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm font-bold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {[15, 30, 45, 60, 90].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setEditingSvc({ ...editingSvc, durationMin: m })}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${
                        editingSvc.durationMin === m
                          ? 'bg-[#DC2626] text-[#FFFFFF] border-[#DC2626]'
                          : 'bg-[#0A0A0C] text-[#A1A1AA] border-[#2C2C35]'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-medium text-[#A1A1AA] mb-1">Precio (MXN)</label>
                <input
                  type="number"
                  required
                  min={0}
                  step="any"
                  value={editingSvc.priceMxn}
                  onChange={(e) =>
                    setEditingSvc({ ...editingSvc, priceMxn: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm font-bold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-[#A1A1AA] font-medium cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={editingSvc.isActive}
                onChange={(e) => setEditingSvc({ ...editingSvc, isActive: e.target.checked })}
                className="w-4 h-4 accent-[#DC2626]"
              />
              Visible al público en mi perfil
            </label>
            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] font-bold"
              >
                Guardar cambios
              </button>
              <button
                type="button"
                onClick={() => setEditingSvc(null)}
                className="px-4 py-2.5 rounded-xl border border-[#2C2C35] text-[#A1A1AA] font-semibold"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal / Mobile Bottom Sheet: Editar Silla / Barbero */}
      {editingStaff && (
        <div
          onClick={() => setEditingStaff(null)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-[1px] flex items-end md:items-center justify-center md:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveEditedStaff}
            className="w-full md:max-w-md bg-[#141418] border border-[#2C2C35] rounded-t-3xl md:rounded-2xl p-5 pb-7 md:pb-5 shadow-2xl space-y-3 text-xs kortea-mobile-sheet"
          >
            <div className="md:hidden w-10 h-1 bg-[#2C2C35] rounded-full mx-auto mb-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#FFFFFF]">Editar silla / barbero</h3>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-[#A1A1AA] hover:bg-[#1E1E24]/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-medium text-[#A1A1AA] mb-1">Nombre visible</label>
              <input
                type="text"
                required
                value={editingStaff.displayName}
                onChange={(e) => setEditingStaff({ ...editingStaff, displayName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-[#A1A1AA] mb-1">Comisión (%)</label>
                <input
                  type="number"
                  required
                  min={0}
                  max={100}
                  value={editingStaff.commissionPct}
                  onChange={(e) =>
                    setEditingStaff({ ...editingStaff, commissionPct: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm font-bold bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                />
              </div>
              {!editingStaff.isOwnerChair && (
                <div>
                  <label className="block font-medium text-[#A1A1AA] mb-1">
                    PIN /silla (4-6 díg.)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={editingStaff.pinCode}
                    onChange={(e) => setEditingStaff({ ...editingStaff, pinCode: e.target.value })}
                    placeholder="Ej. 1234"
                    className="w-full px-3 py-2 rounded-xl border border-[#2C2C35] text-sm font-mono bg-[#0A0A0C] text-[#FFFFFF] placeholder:text-[#A1A1AA]/60"
                  />
                </div>
              )}
            </div>
            {!editingStaff.isOwnerChair && (
              <label className="flex items-center gap-2 text-[#A1A1AA] font-medium cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={editingStaff.isActive}
                  onChange={(e) => setEditingStaff({ ...editingStaff, isActive: e.target.checked })}
                  className="w-4 h-4 accent-[#DC2626]"
                />
                Silla activa en agenda
              </label>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] font-bold"
              >
                Guardar cambios
              </button>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="px-4 py-2.5 rounded-xl border border-[#2C2C35] text-[#A1A1AA] font-semibold"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
