import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellOff,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Crosshair,
  Crown,
  Download,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Lock,
  MapPin,
  MessageCircle,
  Minus,
  Pencil,
  Plus,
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
import {
  apiRequest,
  clearAllSessions,
  formatDateFriendly,
  formatTime12,
  getAuthToken,
  getSavedOwnerShop,
  isAuthError,
  setAuthToken
} from '../api.js';
import { uploadCompressedImage } from '../imageCompress.js';
import {
  getActivePushEndpoint,
  isPushSupported,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush
} from '../pwa.js';
import { extractCoordsFromMapsUrl, extractFirstUrl, isAllowedGoogleMapsUrl } from '../../shared/geo.js';
import { DAY_NAMES_ES, matchZmgNeighborhood, ZMG_ZONES } from '../../shared/zmgZones.js';
import { isLaunchProPromoDate } from '../../shared/promo.js';
import { ConfirmModal, type ConfirmSummaryItem } from '../../components/ConfirmModal.js';
import { DeleteShopModal } from '../../components/DeleteShopModal.js';
import { KorteaPromoBanner } from '../../components/KorteaPromoBanner.js';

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
  staffId?: string;
  serviceId?: string;
  durationMin?: number;
  promoTitle?: string | null;
  reservedProducts?: ReservedProductRow[];
  createdAt?: string;
  isRegisteredClient?: boolean;
  completedVisitsCount?: number;
  noShowCount?: number;
  noShowHint?: boolean;
  isPhoneBlocked?: boolean;
}

interface PanelSlotItem {
  startTime: string;
  endTime: string;
  label: string;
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
    isLaunchPromo?: boolean;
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
    instagramUrl?: string | null;
    tiktokUrl?: string | null;
    onboardingCompleted?: boolean;
    onboarding_completed?: number;
  };
  qr: {
    code: string | null;
    scansCount: number;
    publicUrl: string;
    qrTargetUrl: string;
    qrDataUrl: string;
  };
  pendingAppointments: ApptRow[];
  dayAppointments: ApptRow[];
  products?: ProductRow[];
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

interface CartItem {
  type: 'service' | 'product' | 'promo';
  id: string;
  name: string;
  price: number;
  qty: number;
}

interface StaffRow {
  id: string;
  displayName: string;
  isOwnerChair: boolean;
  isActive: boolean;
  pinCode: string;
  commissionPct: number;
  canCollect: boolean;
  can_collect?: number;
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
  staffCanCollect?: boolean;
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
  partnerSummary?: {
    totalIn: number;
    clientsCount: number;
    movementsCount: number;
    byMethod: { CASH: number; TRANSFER: number; CARD: number };
  };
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
    canCollect?: boolean;
    can_collect?: number;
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
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return dateStr;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return MX_SHORT_DATE_FMT.format(new Date(year, month - 1, day)).replace(/\./g, '');
}

export function OwnerPanelPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const panelView: 'MAIN' | 'STORE' | 'PROMOS' | 'SETTINGS' =
    location.pathname === '/panel/tienda'
      ? 'STORE'
      : location.pathname === '/panel/promociones'
        ? 'PROMOS'
        : location.pathname === '/panel/ajustes'
          ? 'SETTINGS'
          : 'MAIN';
  const isMainRoute = panelView === 'MAIN';
  const isStoreRoute = panelView === 'STORE';
  const isPromosRoute = panelView === 'PROMOS';
  const isSettingsRoute = panelView === 'SETTINGS';
  const agendaDateInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<'AGENDA' | 'CASH'>('AGENDA');
  const [settingsTab, setSettingsTab] = useState<'SERVICES' | 'TEAM' | 'SCHEDULES' | 'QR'>(
    'SERVICES'
  );
  const [cashSummaryOpen, setCashSummaryOpen] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);

  function openMainTab(target: 'AGENDA' | 'CASH') {
    setTab(target);
    navigate('/panel', { state: { mainTab: target } });
  }

  function openSettings(sub: 'SERVICES' | 'TEAM' | 'SCHEDULES' | 'QR') {
    setSettingsTab(sub);
    navigate('/panel/ajustes', { state: { settingsTab: sub } });
  }

  useEffect(() => {
    const navState = location.state as {
      settingsTab?: 'SERVICES' | 'TEAM' | 'SCHEDULES' | 'QR';
      mainTab?: 'AGENDA' | 'CASH';
    } | null;
    if (isSettingsRoute && navState?.settingsTab) {
      setSettingsTab(navState.settingsTab);
    }
    if (isMainRoute && navState?.mainTab) {
      setTab(navState.mainTab);
    }
  }, [isSettingsRoute, isMainRoute, location.state]);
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
  const [showWelcomeCard, setShowWelcomeCard] = useState(false);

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

  // Free slots + manual booking + reschedule modals
  const [freeSlotsOpen, setFreeSlotsOpen] = useState(true);
  const [freeSlotsStaffId, setFreeSlotsStaffId] = useState('');
  const [freeSlots, setFreeSlots] = useState<PanelSlotItem[]>([]);
  const [freeSlotsClosedReason, setFreeSlotsClosedReason] = useState<
    'NONE' | 'SCHEDULE_CLOSED' | 'CLOSED_TODAY_OVERRIDE' | 'PAST_DATE'
  >('NONE');
  const [freeSlotsLoading, setFreeSlotsLoading] = useState(false);
  const [freeSlotsError, setFreeSlotsError] = useState('');
  const [agendaSlotsTick, setAgendaSlotsTick] = useState(0);

  const [manualModal, setManualModal] = useState<{
    date: string;
    time: string;
    label: string;
    serviceId: string;
    staffId: string;
    clientName: string;
    clientPhone: string;
    note: string;
    showExtras: boolean;
  } | null>(null);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState('');
  const manualNameInputRef = useRef<HTMLInputElement | null>(null);

  const [reschedModal, setReschedModal] = useState<{
    appointment: ApptRow;
    date: string;
    staffId: string;
    time: string;
  } | null>(null);
  const [reschedSlots, setReschedSlots] = useState<PanelSlotItem[]>([]);
  const [reschedClosedReason, setReschedClosedReason] = useState<string>('NONE');
  const [reschedSlotsLoading, setReschedSlotsLoading] = useState(false);
  const [reschedBusy, setReschedBusy] = useState(false);
  const [reschedError, setReschedError] = useState('');

  // Cash register cumulative cart state
  const [walkInCategory, setWalkInCategory] = useState<'WALK_IN_SERVICE' | 'PRODUCT_SALE' | 'PROMO'>(
    'WALK_IN_SERVICE'
  );
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [manualConcept, setManualConcept] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [cashBusy, setCashBusy] = useState(false);
  const [movementsScope, setMovementsScope] = useState<'MAIN' | 'PARTNERS'>('MAIN');
  const [walkInStaffId, setWalkInStaffId] = useState<string>('');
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
  const [prodPrice, setProdPrice] = useState<string>('');
  const [prodCost, setProdCost] = useState<string>('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodImageUrl, setProdImageUrl] = useState('');
  const [prodTrackInv, setProdTrackInv] = useState(true);
  const [prodStockQty, setProdStockQty] = useState<string>('');
  const [prodLowAlert, setProdLowAlert] = useState(2);
  const [uploadingProdImg, setUploadingProdImg] = useState(false);

  const [promoTitle, setPromoTitle] = useState('');
  const [promoServiceId, setPromoServiceId] = useState('');
  const [promoProductId, setPromoProductId] = useState('');
  const [promoPrice, setPromoPrice] = useState<string>('');
  const [promoUntil, setPromoUntil] = useState('');
  const [editingPromoId, setEditingPromoId] = useState<string | null>(null);
  const [promoFormError, setPromoFormError] = useState('');

  // Staff form
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [newStaffCommInput, setNewStaffCommInput] = useState('50');
  const [newStaffCanCollect, setNewStaffCanCollect] = useState(false);

  // New service form
  const [newSvcName, setNewSvcName] = useState('');
  const [newSvcDesc, setNewSvcDesc] = useState('');
  const [newSvcDuration, setNewSvcDuration] = useState(30);
  const [newSvcPrice, setNewSvcPrice] = useState<string>('');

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
    commissionInput: string;
    pinCode: string;
    isActive: boolean;
    canCollect: boolean;
  } | null>(null);
  const [editingProduct, setEditingProduct] = useState<{
    id: string;
    name: string;
    category: string;
    description: string;
    imageUrl: string;
    priceMxn: number;
    costMxn: string;
    trackInventory: boolean;
    stockQty: number;
    lowStockAlert: number;
    isActive: boolean;
  } | null>(null);
  const [uploadingEditProdImg, setUploadingEditProdImg] = useState(false);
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
  const [mapsResolving, setMapsResolving] = useState(false);
  const [mapsStatus, setMapsStatus] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const [pushSupported] = useState(() => isPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [profPhone, setProfPhone] = useState('');
  const [profDesc, setProfDesc] = useState('');
  const [profInstagramUrl, setProfInstagramUrl] = useState('');
  const [profTiktokUrl, setProfTiktokUrl] = useState('');
  const [profSlotInterval, setProfSlotInterval] = useState(30);
  const [profLoyaltyEnabled, setProfLoyaltyEnabled] = useState(false);
  const [profLoyaltyTarget, setProfLoyaltyTarget] = useState(9);
  const [profLoyaltyReward, setProfLoyaltyReward] = useState('10° corte gratis');
  const [profGalleryUrls, setProfGalleryUrls] = useState<string[]>([]);
  const [galleryUploading, setGalleryUploading] = useState(false);
  const [profLogoUrl, setProfLogoUrl] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);

  const [pendingConfirm, setPendingConfirm] = useState<{
    variant: 'danger' | 'confirm';
    title: string;
    summaryItems?: ConfirmSummaryItem[];
    warningText?: string;
    confirmLabel: string;
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [deleteShopModalOpen, setDeleteShopModalOpen] = useState(false);

  async function handleExecuteConfirm() {
    if (!pendingConfirm || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await pendingConfirm.action();
    } finally {
      setConfirmBusy(false);
      setPendingConfirm(null);
    }
  }

  useEffect(() => {
    void getActivePushEndpoint().then((ep) => setPushSubscribed(Boolean(ep)));
  }, []);

  async function loadAll(
    dateOverride?: string,
    periodOverride?: typeof cashPeriod,
    notifyHeader = false
  ) {
    if (!getAuthToken()) {
      setLoading(false);
      navigate('/acceso');
      return;
    }
    const cachedShop = getSavedOwnerShop();
    if (
      cachedShop &&
      (cachedShop.onboardingCompleted === false ||
        (cachedShop.onboarding_completed !== undefined &&
          Number(cachedShop.onboarding_completed) === 0))
    ) {
      navigate('/panel/bienvenida', { replace: true });
      return;
    }
    let redirecting = false;
    try {
      const qDate = dateOverride || selectedDate;
      const targetPeriod = periodOverride || cashPeriod;
      const ov = await apiRequest<OverviewData>(
        `/api/panel/overview${qDate ? `?date=${encodeURIComponent(qDate)}` : ''}`,
        {},
        true
      );
      if (
        Number(ov.shop.onboarding_completed) === 0 ||
        ov.shop.onboardingCompleted === false
      ) {
        redirecting = true;
        navigate('/panel/bienvenida', { replace: true });
        return;
      }
      try {
        if (localStorage.getItem(`kortea_panel_welcome_${ov.shop.id}`) === 'pending') {
          setShowWelcomeCard(true);
        }
      } catch {
        // ignore storage errors
      }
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
      setProfInstagramUrl(ov.shop.instagramUrl || '');
      setProfTiktokUrl(ov.shop.tiktokUrl || '');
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
      if (!promoServiceId && svRes.services.length > 0) {
        setPromoServiceId((svRes.services.find((s) => s.isActive) || svRes.services[0]).id);
      }
      const weekOrder = [1, 2, 3, 4, 5, 6, 0];
      setSchedules(
        [...scRes.schedules].sort(
          (a, b) => weekOrder.indexOf(a.day_of_week) - weekOrder.indexOf(b.day_of_week)
        )
      );
      setCashSummary(cashRes);
      setProducts(prRes.products);
      setPromotions(promoRes.promotions);
      setStaffList(stRes.staff);
      if (!walkInStaffId) {
        const defaultStaff =
          stRes.staff.find((s) => s.isOwnerChair && s.isActive) ||
          stRes.staff.find((s) => !s.canCollect && s.isActive) ||
          stRes.staff[0];
        if (defaultStaff) setWalkInStaffId(defaultStaff.id);
      }
      setBlockedPhones(blkRes.blockedPhones);
      setAgendaSlotsTick((n) => n + 1);
      setError('');
      if (notifyHeader) {
        window.dispatchEvent(
          new CustomEvent('kortea-shop-updated', { detail: { source: 'panel-retry' } })
        );
      }
    } catch (err) {
      const m = err instanceof Error ? err.message : 'Sesión inválida';
      if (isAuthError(err) || m.toLowerCase().includes('sesión')) {
        setAuthToken(null);
        navigate('/acceso');
        return;
      }
      setError('No pudimos cargar la información en este momento');
    } finally {
      if (!redirecting) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const loadAllRef = useRef(loadAll);
  loadAllRef.current = loadAll;

  useEffect(() => {
    const onShopUpdated = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          isClosedRestOfToday?: boolean;
          cancelledAppointmentsCount?: number;
          source?: string;
        }>
      ).detail;
      if (detail?.source === 'panel') return;
      if (typeof detail?.isClosedRestOfToday === 'boolean') {
        const cancelledCount = detail.cancelledAppointmentsCount ?? 0;
        if (detail.isClosedRestOfToday && cancelledCount > 0) {
          setMsg(
            `Agenda cerrada por el resto de hoy y se cancelaron ${cancelledCount} ${
              cancelledCount === 1 ? 'cita pendiente' : 'citas pendientes'
            } de hoy.`
          );
        } else if (detail.isClosedRestOfToday) {
          setMsg(
            'Agenda cerrada por el resto de hoy. Tus citas ya agendadas se mantienen intactas.'
          );
        } else {
          setMsg('Reabriste tu agenda para hoy.');
        }
      }
      void loadAllRef.current();
    };
    window.addEventListener('kortea-shop-updated', onShopUpdated);
    return () => window.removeEventListener('kortea-shop-updated', onShopUpdated);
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

  const agendaPrimaryServiceId = (services.find((s) => s.isActive) || services[0])?.id || '';
  const isManualModalOpen = Boolean(manualModal);
  const reschedApptId = reschedModal?.appointment.id || '';
  const reschedApptDate = reschedModal?.appointment.date || '';
  const reschedApptStart = reschedModal?.appointment.startTime || '';
  const reschedApptStaffId = reschedModal?.appointment.staffId || '';
  const reschedApptDuration =
    reschedModal?.appointment.durationMin || reschedModal?.appointment.serviceDuration || 30;
  const reschedDate = reschedModal?.date || '';
  const reschedStaffId = reschedModal?.staffId || '';

  useEffect(() => {
    if (!isMainRoute || tab !== 'AGENDA' || !overview?.shop.id) return;
    const targetDate = selectedDate || overview.todayGdl;
    if (!targetDate) return;
    let cancelled = false;
    setFreeSlotsLoading(true);
    setFreeSlotsError('');

    const qs = new URLSearchParams({ date: targetDate });
    if (freeSlotsStaffId) qs.set('staffId', freeSlotsStaffId);
    if (agendaPrimaryServiceId) qs.set('serviceId', agendaPrimaryServiceId);

    apiRequest<{
      date: string;
      staffId: string | null;
      durationMin: number;
      slots: PanelSlotItem[];
      closedReason: 'NONE' | 'SCHEDULE_CLOSED' | 'CLOSED_TODAY_OVERRIDE' | 'PAST_DATE';
    }>(`/api/panel/slots?${qs.toString()}`, {}, true)
      .then((res) => {
        if (cancelled) return;
        setFreeSlots(res.slots || []);
        setFreeSlotsClosedReason(res.closedReason || 'NONE');
      })
      .catch((err) => {
        if (cancelled) return;
        setFreeSlots([]);
        setFreeSlotsClosedReason('NONE');
        setFreeSlotsError(
          err instanceof Error ? err.message : 'No pudimos cargar los horarios libres.'
        );
      })
      .finally(() => {
        if (!cancelled) setFreeSlotsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isMainRoute,
    tab,
    overview?.shop.id,
    overview?.todayGdl,
    selectedDate,
    freeSlotsStaffId,
    agendaPrimaryServiceId,
    agendaSlotsTick
  ]);

  useEffect(() => {
    if (!isManualModalOpen) return;
    const timer = window.setTimeout(() => {
      manualNameInputRef.current?.focus();
    }, 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !manualBusy) {
        setManualModal(null);
        setManualError('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isManualModalOpen, manualBusy]);

  useEffect(() => {
    if (!reschedApptId || !reschedDate) return;
    let cancelled = false;
    setReschedSlotsLoading(true);
    setReschedError('');

    const qs = new URLSearchParams({
      date: reschedDate,
      durationMin: String(Math.max(15, reschedApptDuration)),
      excludeAppointmentId: reschedApptId
    });
    if (reschedStaffId) qs.set('staffId', reschedStaffId);

    apiRequest<{
      slots: PanelSlotItem[];
      closedReason: string;
    }>(`/api/panel/slots?${qs.toString()}`, {}, true)
      .then((res) => {
        if (cancelled) return;
        const nextSlots = res.slots || [];
        setReschedSlots(nextSlots);
        setReschedClosedReason(res.closedReason || 'NONE');
        setReschedModal((prev) => {
          if (!prev) return prev;
          const keepCurrent =
            prev.time &&
            (nextSlots.some((s) => s.startTime === prev.time) ||
              (prev.date === reschedApptDate &&
                prev.staffId !== reschedApptStaffId &&
                prev.time === reschedApptStart));
          if (keepCurrent) return prev;
          if (
            prev.date === reschedApptDate &&
            prev.staffId !== reschedApptStaffId &&
            nextSlots.some((s) => s.startTime === reschedApptStart)
          ) {
            return { ...prev, time: reschedApptStart };
          }
          return { ...prev, time: '' };
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setReschedSlots([]);
        setReschedClosedReason('NONE');
        setReschedError(
          err instanceof Error ? err.message : 'No pudimos cargar horarios disponibles.'
        );
      })
      .finally(() => {
        if (!cancelled) setReschedSlotsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    reschedApptId,
    reschedDate,
    reschedStaffId,
    reschedApptDuration,
    reschedApptDate,
    reschedApptStart,
    reschedApptStaffId
  ]);

  useEffect(() => {
    if (!reschedApptId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !reschedBusy) {
        setReschedModal(null);
        setReschedError('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reschedApptId, reschedBusy]);

  async function handleCreateManualAppointment(e: FormEvent) {
    e.preventDefault();
    if (!manualModal || manualBusy) return;
    const clientName = manualModal.clientName.trim();
    if (!clientName) {
      setManualError('Escribe el nombre de quien apartó o el motivo del bloqueo.');
      manualNameInputRef.current?.focus();
      return;
    }
    setManualBusy(true);
    setManualError('');
    try {
      const isBlockOnly = !manualModal.serviceId || manualModal.serviceId === '__BLOCK__';
      await apiRequest(
        '/api/panel/appointments/manual',
        {
          method: 'POST',
          body: JSON.stringify({
            clientName,
            date: manualModal.date,
            time: manualModal.time,
            staffId: manualModal.staffId || undefined,
            serviceId: isBlockOnly ? undefined : manualModal.serviceId,
            durationMin: isBlockOnly ? 30 : undefined,
            clientPhone: manualModal.clientPhone.trim() || undefined,
            note: manualModal.note.trim() || undefined
          })
        },
        true
      );
      const bookedDate = manualModal.date;
      const bookedLabel = manualModal.label;
      setManualModal(null);
      setMsg(
        isBlockOnly
          ? `Horario bloqueado (${bookedLabel}) para ${clientName}.`
          : `Horario apartado (${bookedLabel}) para ${clientName}.`
      );
      await loadAll(bookedDate);
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'No se pudo apartar el horario.');
    } finally {
      setManualBusy(false);
    }
  }

  async function handleSaveReschedule(e: FormEvent) {
    e.preventDefault();
    if (!reschedModal || reschedBusy) return;
    if (!reschedModal.date || !reschedModal.time) {
      setReschedError('Elige una fecha y un horario disponible.');
      return;
    }
    setReschedBusy(true);
    setReschedError('');
    try {
      await apiRequest(
        `/api/panel/appointments/${reschedModal.appointment.id}/reschedule`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            date: reschedModal.date,
            time: reschedModal.time,
            staffId: reschedModal.staffId || undefined
          })
        },
        true
      );
      const clientName = reschedModal.appointment.clientName;
      const nextDate = reschedModal.date;
      const nextTime = reschedModal.time;
      setReschedModal(null);
      setMsg(
        `Cita de ${clientName} reagendada para ${formatDateFriendly(nextDate, overview?.todayGdl)} · ${formatTime12(nextTime)}.`
      );
      await loadAll(selectedDate || overview?.todayGdl);
    } catch (err) {
      setReschedError(err instanceof Error ? err.message : 'No se pudo reagendar la cita.');
    } finally {
      setReschedBusy(false);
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

  function addToCart(item: Omit<CartItem, 'qty'>, maxStock?: number) {
    setCartItems((prev) => {
      const idx = prev.findIndex((it) => it.type === item.type && it.id === item.id);
      if (idx >= 0) {
        const current = prev[idx];
        if (maxStock !== undefined && current.qty >= maxStock) {
          setError(`Solo hay ${maxStock} pzas en stock de "${item.name}".`);
          return prev;
        }
        if (current.qty >= 50) return prev;
        const next = [...prev];
        next[idx] = { ...current, qty: current.qty + 1 };
        return next;
      }
      if (maxStock !== undefined && maxStock <= 0) {
        setError(`"${item.name}" está agotado.`);
        return prev;
      }
      return [...prev, { ...item, qty: 1 }];
    });
  }

  function updateCartQty(type: CartItem['type'], id: string, delta: number) {
    setCartItems((prev) => {
      const idx = prev.findIndex((it) => it.type === type && it.id === id);
      if (idx < 0) return prev;
      const item = prev[idx];
      const nextQty = item.qty + delta;
      if (nextQty <= 0) {
        return prev.filter((_, i) => i !== idx);
      }
      if (delta > 0 && type === 'product' && !id.startsWith('fallback-') && !id.startsWith('custom-')) {
        const prod = products.find((p) => p.id === id);
        if (prod && caps.allowInventory && prod.trackInventory && nextQty > prod.stockQty) {
          setError(`Solo hay ${prod.stockQty} pzas en stock de "${prod.name}".`);
          return prev;
        }
      }
      if (nextQty > 50) return prev;
      const next = [...prev];
      next[idx] = { ...item, qty: nextQty };
      return next;
    });
  }

  function removeCartItem(type: CartItem['type'], id: string) {
    setCartItems((prev) => prev.filter((it) => !(it.type === type && it.id === id)));
  }

  function addManualCartItem() {
    const cleanName = manualConcept.trim();
    const parsedPrice = Number(manualAmount);
    if (!cleanName || manualAmount.trim() === '' || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setError('Escribe un concepto libre y un monto mayor a $0 para agregar.');
      return;
    }
    const itemType: CartItem['type'] =
      walkInCategory === 'PRODUCT_SALE'
        ? 'product'
        : walkInCategory === 'PROMO'
          ? 'promo'
          : 'service';
    setCartItems((prev) => [
      ...prev,
      {
        type: itemType,
        id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName.slice(0, 80),
        price: Number(parsedPrice.toFixed(2)),
        qty: 1
      }
    ]);
    setManualConcept('');
    setManualAmount('');
    setError('');
  }

  async function executeCartSale(totalAmount: number) {
    setCashBusy(true);
    try {
      const res = await apiRequest<{ stockDeductedCount?: number; amountMxn?: number }>(
        '/api/panel/cash/walk-in',
        {
          method: 'POST',
          body: JSON.stringify({
            items: cartItems,
            paymentMethod: walkInMethod,
            staffId: walkInStaffId || undefined
          })
        },
        true
      );
      const chargedStaff = staffList.find((s) => s.id === walkInStaffId);
      const isPartner = Boolean(chargedStaff?.canCollect && !chargedStaff?.isOwnerChair);
      const deducted = Number(res.stockDeductedCount || 0);
      setMsg(
        `+$${res.amountMxn ?? totalAmount} MXN cobrados${
          isPartner ? ` en cuenta aparte de ${chargedStaff?.displayName}` : ' en Caja Principal'
        }.${deducted > 0 ? ` (${deducted} pza${deducted === 1 ? '' : 's'} descontada${deducted === 1 ? '' : 's'} de stock)` : ''}`
      );
      setCartItems([]);
      setManualConcept('');
      setManualAmount('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la venta.');
    } finally {
      setCashBusy(false);
    }
  }

  function submitCartSale(e: FormEvent) {
    e.preventDefault();
    if (cartItems.length === 0) {
      setError('Agrega al menos un servicio, producto o promo al carrito.');
      return;
    }
    const totalAmount = Number(
      cartItems.reduce((sum, it) => sum + it.price * it.qty, 0).toFixed(2)
    );
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      setError('El total del carrito debe ser mayor a $0.');
      return;
    }
    const chargedStaff = staffList.find((s) => s.id === walkInStaffId);
    const isPartner = Boolean(chargedStaff?.canCollect && !chargedStaff?.isOwnerChair);
    const methodLabel =
      walkInMethod === 'TRANSFER'
        ? 'Transferencia / SPEI'
        : PAYMENT_METHOD_LABELS[walkInMethod] || walkInMethod;
    const summaryItems: ConfirmSummaryItem[] = [
      ...cartItems.map((it) => ({
        label: `${it.qty}× ${it.name}`,
        value: `$${Number((it.price * it.qty).toFixed(2))} MXN`
      })),
      {
        label: 'Barbero / Silla',
        value: chargedStaff
          ? `${chargedStaff.displayName}${isPartner ? ' (Socio)' : ''}`
          : 'Caja principal'
      },
      { label: 'Método de pago', value: methodLabel },
      { label: 'Total', value: `$${totalAmount} MXN` }
    ];
    setPendingConfirm({
      variant: 'confirm',
      title: 'Repaso del cobro en Caja',
      summaryItems,
      confirmLabel: 'Confirmar cobro',
      action: () => executeCartSale(totalAmount)
    });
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
      setExpenseModalOpen(false);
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
      setMsg('Foto subida y optimizada automáticamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al comprimir/subir foto.');
    } finally {
      setUploadingProdImg(false);
    }
  }

  async function executeAddProduct(parsedPrice: number) {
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
            priceMxn: parsedPrice,
            costMxn: prodCost ? Number(prodCost) : undefined,
            trackInventory: prodTrackInv,
            stockQty: prodStockQty.trim() === '' ? 0 : Number(prodStockQty),
            lowStockAlert: Number(prodLowAlert)
          })
        },
        true
      );
      setProdName('');
      setProdDesc('');
      setProdPrice('');
      setProdStockQty('');
      setProdCost('');
      setProdImageUrl('');
      setMsg('Producto guardado en Mi Tienda y ya disponible en Caja.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el producto.');
    }
  }

  function addProduct(e: FormEvent) {
    e.preventDefault();
    const parsedPrice = Number(prodPrice);
    if (prodPrice.trim() === '' || !Number.isFinite(parsedPrice) || parsedPrice < 0) return;
    const summaryItems: ConfirmSummaryItem[] = [
      { label: 'Producto', value: prodName.trim() },
      { label: 'Categoría', value: PRODUCT_CAT_LABELS[prodCategory] || prodCategory },
      { label: 'Precio venta', value: `$${parsedPrice} MXN` },
      {
        label: 'Stock inicial',
        value:
          caps.allowInventory && prodTrackInv
            ? `${prodStockQty.trim() === '' ? 0 : Number(prodStockQty)} pzas`
            : 'Sin control de stock'
      }
    ];
    if (prodCost.trim()) {
      summaryItems.push({ label: 'Costo', value: `$${Number(prodCost)} MXN` });
    }
    setPendingConfirm({
      variant: 'confirm',
      title: 'Confirmar nuevo producto',
      summaryItems,
      confirmLabel: 'Confirmar y guardar',
      action: () => executeAddProduct(parsedPrice)
    });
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

  async function handleEditProductPhoto(file: File) {
    setUploadingEditProdImg(true);
    setError('');
    try {
      const up = await uploadCompressedImage(file, 'owner', {
        maxWidth: 640,
        maxHeight: 640,
        squareCrop: true
      });
      setEditingProduct((prev) => (prev ? { ...prev, imageUrl: up.url } : prev));
      setMsg('Foto subida y optimizada automáticamente.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al comprimir/subir foto.');
    } finally {
      setUploadingEditProdImg(false);
    }
  }

  async function saveEditedProduct(e: FormEvent) {
    e.preventDefault();
    if (!editingProduct) return;
    try {
      await apiRequest(
        `/api/panel/products/${editingProduct.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            name: editingProduct.name.trim(),
            category: editingProduct.category,
            description: editingProduct.description.trim() || null,
            imageUrl: editingProduct.imageUrl.trim() || null,
            priceMxn: Number(editingProduct.priceMxn),
            costMxn: editingProduct.costMxn.trim() ? Number(editingProduct.costMxn) : null,
            trackInventory: editingProduct.trackInventory,
            stockQty: Number(editingProduct.stockQty),
            lowStockAlert: Number(editingProduct.lowStockAlert),
            isActive: editingProduct.isActive
          })
        },
        true
      );
      setEditingProduct(null);
      setMsg('Producto actualizado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el producto.');
    }
  }

  function resetPromoForm() {
    setEditingPromoId(null);
    setPromoTitle('');
    setPromoProductId('');
    setPromoPrice('');
    setPromoUntil('');
    setPromoFormError('');
    const firstActiveSvc = services.find((s) => s.isActive) || services[0];
    setPromoServiceId(firstActiveSvc ? firstActiveSvc.id : '');
  }

  function startEditPromotion(pr: PromotionRow) {
    setEditingPromoId(pr.id);
    setPromoTitle(pr.title);
    setPromoServiceId(pr.serviceId);
    setPromoProductId(pr.includedProductId || '');
    setPromoPrice(String(pr.promoPriceMxn));
    setPromoUntil(pr.validUntil || '');
    setPromoFormError('');
    setError('');
  }

  async function executeSavePromotion(targetPromoId: string | null) {
    try {
      await apiRequest(
        targetPromoId ? `/api/panel/promotions/${targetPromoId}` : '/api/panel/promotions',
        {
          method: targetPromoId ? 'PUT' : 'POST',
          body: JSON.stringify({
            title: promoTitle.trim(),
            serviceId: promoServiceId,
            includedProductId: promoProductId || null,
            promoPriceMxn: Number(promoPrice.trim()),
            validUntil: promoUntil || null
          })
        },
        true
      );
      resetPromoForm();
      setMsg(
        targetPromoId
          ? 'Promoción actualizada.'
          : 'Combo promocional activado en tu perfil público.'
      );
      await loadAll();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : targetPromoId
            ? 'No se pudo actualizar la promoción.'
            : 'No se pudo crear el combo.';
      setError(msg);
      setPromoFormError(msg);
    }
  }

  function addPromotion(e: FormEvent) {
    e.preventDefault();
    setPromoFormError('');
    setError('');
    const trimmedTitle = promoTitle.trim();
    const baseSvc = services.find((s) => s.id === promoServiceId);
    const incProd = promoProductId ? products.find((p) => p.id === promoProductId) : undefined;
    const trimmedPrice = promoPrice.trim();
    const parsedPromoPrice = Number(trimmedPrice);

    if (!trimmedTitle) {
      const warning = 'Escribe el nombre de la promoción.';
      setPromoFormError(warning);
      setError(warning);
      return;
    }
    if (!baseSvc) {
      const warning = 'Selecciona un servicio incluido.';
      setPromoFormError(warning);
      setError(warning);
      return;
    }
    if (trimmedPrice === '' || !Number.isFinite(parsedPromoPrice) || parsedPromoPrice <= 0) {
      const warning = 'Ingresa un precio del combo válido mayor a $0 MXN.';
      setPromoFormError(warning);
      setError(warning);
      return;
    }
    const regularPrice = Number((baseSvc.priceMxn + (incProd?.priceMxn || 0)).toFixed(2));
    if (parsedPromoPrice >= regularPrice) {
      const warning = `El precio del combo ($${parsedPromoPrice} MXN) debe ser menor al precio regular ($${regularPrice} MXN).`;
      setPromoFormError(warning);
      setError(warning);
      return;
    }

    const savings = Number((regularPrice - parsedPromoPrice).toFixed(2));
    const targetPromoId = editingPromoId;
    setPendingConfirm({
      variant: 'confirm',
      title: targetPromoId ? 'Confirmar cambios en promoción' : 'Confirmar nueva promoción',
      summaryItems: [
        { label: 'Promoción', value: trimmedTitle },
        {
          label: 'Servicio incluido',
          value: `${baseSvc.name} ($${baseSvc.priceMxn})`
        },
        {
          label: 'Producto incluido',
          value: incProd ? `${incProd.name} ($${incProd.priceMxn})` : 'Ninguno (solo servicio)'
        },
        { label: 'Precio regular', value: `$${regularPrice} MXN` },
        { label: 'Precio del combo', value: `$${parsedPromoPrice} MXN` },
        { label: 'Ahorro', value: `$${savings} MXN` },
        { label: 'Vigente hasta', value: promoUntil || 'Sin fecha límite' }
      ],
      confirmLabel: targetPromoId ? 'Guardar cambios' : 'Confirmar y guardar',
      action: () => executeSavePromotion(targetPromoId)
    });
  }

  async function deletePromotion(id: string) {
    try {
      await apiRequest(`/api/panel/promotions/${id}`, { method: 'DELETE' }, true);
      if (editingPromoId === id) resetPromoForm();
      setMsg('Promoción eliminada.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al eliminar combo.');
    }
  }

  // --- STAFF CHAIRS ---
  async function executeAddStaffMember(parsedComm: number) {
    try {
      await apiRequest(
        '/api/panel/staff',
        {
          method: 'POST',
          body: JSON.stringify({
            displayName: newStaffName,
            pinCode: newStaffPin || undefined,
            commissionPct: parsedComm,
            canCollect: newStaffCanCollect,
            can_collect: newStaffCanCollect ? 1 : 0
          })
        },
        true
      );
      setNewStaffName('');
      setNewStaffPin('');
      setNewStaffCommInput('50');
      setNewStaffCanCollect(false);
      setMsg('Nueva silla / barbero agregado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar barbero.');
    }
  }

  function addStaffMember(e: FormEvent) {
    e.preventDefault();
    const trimmedComm = newStaffCommInput.trim();
    const parsedComm = trimmedComm === '' ? 0 : Number(trimmedComm);
    if (!Number.isFinite(parsedComm) || parsedComm < 0 || parsedComm > 100) {
      setError('La comisión debe estar entre 0% y 100%.');
      return;
    }
    setPendingConfirm({
      variant: 'confirm',
      title: 'Confirmar nueva silla',
      summaryItems: [
        { label: 'Nombre / Silla', value: newStaffName.trim() },
        { label: 'Comisión', value: `${parsedComm}%` },
        {
          label: 'Socio independiente',
          value: newStaffCanCollect ? 'Sí (cobra en /silla)' : 'No (cobra en Caja)'
        },
        { label: 'PIN /silla', value: newStaffPin.trim() || 'Sin PIN' }
      ],
      confirmLabel: 'Confirmar y guardar',
      action: () => executeAddStaffMember(parsedComm)
    });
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
    const trimmedComm = editingStaff.commissionInput.trim();
    const parsedComm = trimmedComm === '' ? 0 : Number(trimmedComm);
    if (!Number.isFinite(parsedComm) || parsedComm < 0 || parsedComm > 100) {
      setError('La comisión debe estar entre 0% y 100%.');
      return;
    }
    const nextCanCollect = editingStaff.isOwnerChair ? false : editingStaff.canCollect;
    try {
      await apiRequest(
        `/api/panel/staff/${editingStaff.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            displayName: editingStaff.displayName.trim(),
            commissionPct: parsedComm,
            pinCode: editingStaff.isOwnerChair ? undefined : editingStaff.pinCode.trim(),
            isActive: editingStaff.isActive,
            canCollect: nextCanCollect,
            can_collect: nextCanCollect ? 1 : 0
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
  async function executeAddService() {
    try {
      await apiRequest(
        '/api/panel/services',
        {
          method: 'POST',
          body: JSON.stringify({
            name: newSvcName.trim(),
            description: newSvcDesc.trim() || undefined,
            durationMin: Number(newSvcDuration),
            priceMxn: Number(newSvcPrice)
          })
        },
        true
      );
      setNewSvcName('');
      setNewSvcDesc('');
      setNewSvcPrice('');
      setMsg('Servicio agregado a tu catálogo.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al agregar servicio.');
    }
  }

  function addService(e: FormEvent) {
    e.preventDefault();
    if (!newSvcName.trim() || newSvcPrice.trim() === '') return;
    const summaryItems: ConfirmSummaryItem[] = [
      { label: 'Servicio', value: newSvcName.trim() },
      { label: 'Duración', value: `${Number(newSvcDuration)} min` },
      { label: 'Precio', value: `$${Number(newSvcPrice)} MXN` }
    ];
    if (newSvcDesc.trim()) {
      summaryItems.push({ label: 'Descripción', value: newSvcDesc.trim() });
    }
    setPendingConfirm({
      variant: 'confirm',
      title: 'Confirmar nuevo servicio',
      summaryItems,
      confirmLabel: 'Confirmar y guardar',
      action: executeAddService
    });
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
    setMapsStatus(null);
    const parsed = extractCoordsFromMapsUrl(val);
    if (parsed) {
      setProfLat(parsed.lat);
      setProfLng(parsed.lng);
    }
  }

  async function resolveProfileMapsLink(overrideUrl?: string) {
    const target = (overrideUrl ?? profMapsUrl).trim();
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
    try {
      const res = await apiRequest<{
        ok?: boolean;
        name?: string;
        address?: string;
        neighborhood?: string;
        municipality?: string | null;
        lat: number;
        lng: number;
        mapsUrl: string;
        warning?: string;
      }>('/api/public/resolve-maps-link', {
        method: 'POST',
        body: JSON.stringify({ url: target })
      });
      if (res.mapsUrl) setProfMapsUrl(res.mapsUrl);
      if (Number.isFinite(res.lat) && Number.isFinite(res.lng)) {
        setProfLat(res.lat);
        setProfLng(res.lng);
      }
      const targetMunicipality = res.municipality || profMunicipality;
      if (res.municipality) {
        setProfMunicipality(res.municipality);
      }
      if (res.neighborhood) {
        setProfNeighborhood(matchZmgNeighborhood(targetMunicipality, res.neighborhood));
      } else if (res.municipality && res.municipality !== profMunicipality) {
        const first =
          ZMG_ZONES.find((z) => z.municipality === res.municipality)?.neighborhoods[0] || '';
        setProfNeighborhood(first);
      }
      if (res.address) {
        setProfAddress(res.address);
      }
      if (res.name && !profName.trim()) {
        setProfName(res.name);
      }
      setMapsStatus(
        res.warning
          ? { type: 'warn', text: res.warning }
          : { type: 'ok', text: 'Ubicación detectada. Revisa y guarda cambios para publicar.' }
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
      setMsg('Logo actualizado y optimizado automáticamente.');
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
      setMsg('Foto agregada a la galería.');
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
        instagramUrl: profInstagramUrl,
        tiktokUrl: profTiktokUrl,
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
      window.dispatchEvent(
        new CustomEvent('kortea-shop-updated', { detail: { source: 'panel' } })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar.');
    }
  }

  function openWhatsAppClose() {
    if (!overview || !cashSummary) return;
    const phone = overview.shop.phoneWhatsapp.replace(/\D/g, '').slice(-10);
    const partnerTotal = Number(cashSummary.partnerSummary?.totalIn || 0);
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
      ...(partnerTotal > 0 ? [`Socios independientes (cobro aparte): $${partnerTotal} MXN`] : []),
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
      const partnerTotal = Number(cashSummary.partnerSummary?.totalIn || 0);
      doc.text(
        `Entradas por metodo -> Efectivo: $${cashSummary.byMethod.CASH}  |  SPEI: $${cashSummary.byMethod.TRANSFER}  |  Tarjeta: $${cashSummary.byMethod.CARD}`,
        marginX,
        y
      );
      if (partnerTotal > 0) {
        y += 14;
        doc.text(
          `Socios independientes (cobro aparte, fuera de cajon principal): $${partnerTotal} MXN`,
          marginX,
          y
        );
      }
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

      const mainMovs = cashSummary.movements.filter((m) => !m.staffCanCollect);
      y = drawTableHeader(y);
      if (mainMovs.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.text('Sin movimientos registrados.', marginX + 6, y + 12);
      } else {
        for (const m of mainMovs) {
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
    const partnerTotal = Number(cashSummary.partnerSummary?.totalIn || 0);
    const rowsHtml = cashSummary.movements
      .filter((m) => !m.staffCanCollect)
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
      <p>Corte (${cashSummary.startDate} → ${cashSummary.endDate}) • Libre: $${cashSummary.netCash} MXN${
        partnerTotal > 0 ? ` • Socios aparte: $${partnerTotal} MXN` : ''
      }</p>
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

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-[#A1A1AA]">
        Cargando panel de tu negocio...
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="max-w-md mx-auto mt-8 bg-[#141417] border border-white/[0.08] rounded-2xl p-8 text-center space-y-4">
        <div className="font-display font-bold text-lg text-[#FAFAFA]">
          No pudimos cargar la información en este momento
        </div>
        <p className="text-sm text-[#9A9AA3]">
          {error || 'Ocurrió un problema temporal al cargar el panel de tu negocio.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setError('');
              void loadAll(undefined, undefined, true);
            }}
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold transition"
          >
            Reintentar
          </button>
          <Link
            to="/"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-[#FAFAFA] text-sm font-semibold transition"
          >
            Ir al inicio
          </Link>
        </div>
      </div>
    );
  }

  const caps = overview.shop.capabilities;
  const activeOpTab: 'AGENDA' | 'CASH' = tab === 'CASH' ? 'CASH' : 'AGENDA';
  const activeProducts = products.filter((p) => p.isActive);
  const activeServices = services.filter((s) => s.isActive);
  const primaryService = activeServices[0] || services[0] || null;
  const activeStaffChairs = staffList.filter((s) => s.isActive).slice(0, caps.maxStaff);
  const activePromotions = promotions.filter(
    (pr) => pr.isActive && (!pr.validUntil || pr.validUntil >= overview.todayGdl)
  );
  const neighborhoods =
    ZMG_ZONES.find((z) => z.municipality === profMunicipality)?.neighborhoods || [];

  const isLaunchProPromo =
    overview.shop.planTier === 'PRO' &&
    (Boolean(overview.shop.isLaunchPromo) || isLaunchProPromoDate(overview.shop.planExpiresAt));

  return (
    <div className="space-y-5">

      {/* Billing Grace / Expiry Notice */}
      {(overview.shop.inGracePeriod || overview.shop.isExpiredDowngrade) && (
        <button
          type="button"
          onClick={() => openSettings('TEAM')}
          className={`w-full text-left px-4 py-3 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-2 transition ${
            overview.shop.inGracePeriod
              ? 'bg-amber-950/40 border-amber-700/60 text-amber-300'
              : 'bg-red-950/40 border-red-700/60 text-red-300'
          }`}
        >
          <span>
            {overview.shop.inGracePeriod
              ? `Vencido (3 días de gracia hasta ${overview.shop.graceEndsAt})`
              : 'Modo Gratis por renovación pendiente (datos guardados)'}
          </span>
          <span className="underline shrink-0">Ver plan</span>
        </button>
      )}

      {isLaunchProPromo && isMainRoute && (
        <div className="px-4 py-2.5 rounded-2xl bg-[#141417] border border-white/[0.10] text-xs text-[#D4D4D8] flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[#FAFAFA] shrink-0" />
            <span>
              Plan Pro de lanzamiento · Gratis hasta el 28 de feb. Después eliges Gratis ($0), Básico ($50) o Pro ($150)
            </span>
          </span>
          <button
            type="button"
            onClick={() => openSettings('TEAM')}
            className="text-[11px] font-semibold text-[#FAFAFA] hover:text-white underline underline-offset-4 shrink-0 cursor-pointer"
          >
            Ver planes
          </button>
        </div>
      )}

      {/* Rotating Kortea Promo Banner on FREE / BASIC accounts (hidden on PRO) */}
      {['FREE', 'BASIC'].includes((overview.shop.planTier || 'FREE').trim().toUpperCase()) && (
        <KorteaPromoBanner
          variant="panel"
          onCtaClick={() => setSettingsTab('TEAM')}
        />
      )}

      {tgPendingLink && !overview.shop.telegramConnected && (
        <div className="p-3.5 rounded-2xl bg-sky-950/50 border border-sky-700/60 text-xs text-sky-300 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong>Paso final en Telegram:</strong> Abre el bot, presiona{' '}
            <strong>Iniciar / Start</strong> y luego actualiza aquí.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={tgPendingLink}
              target="_blank"
              rel="noreferrer"
              className="min-h-[44px] inline-flex items-center px-4 rounded-full bg-sky-600 text-[#FFFFFF] font-semibold"
            >
              Abrir bot en Telegram
            </a>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="min-h-[44px] inline-flex items-center px-4 rounded-full border border-sky-700/60 bg-[#0B0B0D] font-semibold text-sky-300"
            >
              Ya presioné Iniciar
            </button>
          </div>
        </div>
      )}

      {msg && (
        <div className="px-4 py-3 rounded-2xl bg-emerald-950/50 border border-emerald-700/60 text-xs font-semibold text-emerald-300 flex justify-between items-center gap-2">
          <span>{msg}</span>
          <button
            type="button"
            onClick={() => setMsg('')}
            className="min-h-[36px] px-2.5 rounded-full text-emerald-200 underline shrink-0"
          >
            OK
          </button>
        </div>
      )}
      {error && (
        <div className="px-4 py-3 rounded-2xl bg-red-950/50 border border-red-700/60 text-xs font-semibold text-red-300">
          {error}
        </div>
      )}

      {isMainRoute && showWelcomeCard && (
        <div className="rounded-2xl bg-[#141417] border border-white/[0.14] p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#FAFAFA]">
                ¡Listo! Así funciona tu panel
              </h2>
              <p className="text-xs text-[#9A9AA3] mt-0.5">
                Las 3 áreas principales para operar tu negocio todos los días:
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.setItem(`kortea_panel_welcome_${overview.shop.id}`, 'dismissed');
                } catch {
                  // ignore storage errors
                }
                setShowWelcomeCard(false);
              }}
              className="min-h-[40px] px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold shrink-0 transition"
            >
              Entendido
            </button>
          </div>
          <div className="grid sm:grid-cols-3 gap-2 text-xs">
            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3">
              <div className="font-bold text-[#FAFAFA]">Agenda</div>
              <p className="text-[#9A9AA3] mt-0.5">Tus citas y solicitudes por confirmar.</p>
            </div>
            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3">
              <div className="font-bold text-[#FAFAFA]">Caja</div>
              <p className="text-[#9A9AA3] mt-0.5">Cobros del día y corte rápido.</p>
            </div>
            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3">
              <div className="font-bold text-[#FAFAFA]">Menú ☰ arriba a la derecha</div>
              <p className="text-[#9A9AA3] mt-0.5">
                Tienda, Promociones, Ajustes y Ver mi página.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Main Navigation — 2 Primary Tabs on /panel, compact back header on sub-routes */}
      {!isMainRoute ? (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-1">
          <Link
            to="/panel"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#9A9AA3] hover:text-[#FAFAFA] transition w-fit"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Volver a Mi Panel</span>
          </Link>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#FAFAFA] truncate">
            {isStoreRoute ? 'Tienda' : isPromosRoute ? 'Promociones' : 'Ajustes'}
          </h1>
        </div>
      ) : (
        <nav
          aria-label="Navegación principal del panel"
          className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-[#141417] border border-white/[0.08]"
        >
          {(
            [
              {
                id: 'AGENDA' as const,
                label: 'Agenda',
                icon: Calendar,
                badge:
                  overview.pendingAppointments.length > 0
                    ? overview.pendingAppointments.length
                    : null
              },
              { id: 'CASH' as const, label: 'Caja', icon: Wallet, badge: null }
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeOpTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`min-h-[52px] px-3 sm:px-4 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold transition ${
                  active
                    ? 'bg-[#FFFFFF] text-[#0B0B0D] font-bold shadow-sm'
                    : 'text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{t.label}</span>
                {t.badge !== null && (
                  <span
                    className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold inline-flex items-center justify-center ${
                      active ? 'bg-[#0B0B0D] text-[#FFFFFF]' : 'bg-[#FFFFFF] text-[#0B0B0D]'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* TAB 1: AGENDA & APPROVALS */}
      {isMainRoute && activeOpTab === 'AGENDA' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#FAFAFA] tracking-tight">Agenda</h2>
              <p className="text-xs text-[#9A9AA3]">
                {formatAgendaDateMx(selectedDate || overview.todayGdl)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTab('CASH');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="min-h-[48px] px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] active:scale-[0.99] text-[#0B0B0D] text-sm font-bold tracking-tight inline-flex items-center justify-center gap-1.5 transition shrink-0"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              Cobrar rápido
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Pending Queue */}
            <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#FAFAFA]">
                Solicitudes por responder ({overview.pendingAppointments.length})
              </h2>

              {overview.pendingAppointments.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-xs text-[#9A9AA3] text-center">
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
                        className="p-4 rounded-xl border border-amber-700/60 bg-amber-950/35 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-sm text-[#FAFAFA]">
                              {a.clientName} • {formatDateFriendly(a.date, overview.todayGdl)}{' '}
                              {formatTime12(a.startTime)}
                            </div>
                            <div className="text-xs text-[#9A9AA3]">
                              {a.serviceName} ({a.serviceDuration} min) • {a.staffName}
                              {a.clientPhone ? ` • Tel: ${a.clientPhone}` : ''}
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
                              <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full bg-[#1E1E24]/70 text-[#9A9AA3] text-[10px] font-semibold">
                                <Lock className="w-3 h-3" /> Historial No-Show (Pro)
                              </div>
                            )}
                            {a.clientNotes && (
                              <div className="text-xs text-[#9A9AA3] mt-1 italic">
                                "{a.clientNotes}"
                              </div>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <span className="font-bold text-sm text-[#FAFAFA] block">
                              ${a.quotedTotalMxn}
                            </span>
                            {caps.allowNoShowDetector && a.clientPhone && !a.isPhoneBlocked && (
                              <button
                                type="button"
                                onClick={() => void blockClientPhone(a.clientPhone)}
                                className="min-h-[32px] text-[10px] text-red-300 hover:underline mt-1"
                              >
                                Bloquear tel.
                              </button>
                            )}
                          </div>
                        </div>

                        {a.status === 'COUNTER_PROPOSED' ? (
                          <div className="text-xs font-medium text-sky-300 bg-sky-950/50 border border-sky-700/60 p-3 rounded-xl">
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
                              className="min-h-[48px] px-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-[#FFFFFF] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1 transition"
                            >
                              <Check className="w-4 h-4 shrink-0" /> Aceptar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCounterId(counterId === a.id ? null : a.id);
                                setRejectId(null);
                              }}
                              className="min-h-[48px] px-2 rounded-xl bg-[#0B0B0D] border border-white/[0.12] hover:border-white/[0.25] text-[#FAFAFA] text-xs sm:text-sm font-semibold transition"
                            >
                              Otra hora
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectId(rejectId === a.id ? null : a.id);
                                setCounterId(null);
                              }}
                              className="min-h-[48px] px-2 rounded-xl bg-[#0B0B0D] border border-red-700/60 hover:bg-red-950/40 text-red-300 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1 transition"
                            >
                              <X className="w-4 h-4 shrink-0" /> Rechazar
                            </button>
                          </div>
                        )}

                        {counterId === a.id && (
                          <div
                            onClick={() => setCounterId(null)}
                            className="max-md:fixed max-md:inset-0 max-md:z-40 max-md:bg-black/60 max-md:backdrop-blur-[1px] max-md:flex max-md:items-end"
                          >
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="w-full p-3.5 max-md:p-5 max-md:pb-7 rounded-xl max-md:rounded-b-none max-md:rounded-t-3xl bg-[#141417] border border-white/[0.12] max-md:shadow-2xl space-y-3 text-xs kortea-mobile-sheet"
                            >
                              <div className="md:hidden w-10 h-1 bg-white/[0.15] rounded-full mx-auto mb-1" />
                              <div className="flex items-center justify-between gap-2">
                                <div className="font-semibold text-[#FAFAFA] max-md:text-sm">
                                  Sugerir nueva hora para {formatDateFriendly(a.date, overview.todayGdl)}:
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setCounterId(null)}
                                  className="md:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:bg-white/[0.06]"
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
                                  className="min-h-[48px] px-3.5 rounded-xl border border-white/[0.12] text-sm font-semibold bg-[#0B0B0D] text-[#FAFAFA]"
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
                                  className="flex-1 md:flex-none min-h-[48px] px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs sm:text-sm font-bold transition"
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
                            className="max-md:fixed max-md:inset-0 max-md:z-40 max-md:bg-black/60 max-md:backdrop-blur-[1px] max-md:flex max-md:items-end"
                          >
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="w-full p-3.5 max-md:p-5 max-md:pb-7 rounded-xl max-md:rounded-b-none max-md:rounded-t-3xl bg-[#141417] border border-red-700/60 max-md:shadow-2xl space-y-3 text-xs kortea-mobile-sheet"
                            >
                              <div className="md:hidden w-10 h-1 bg-white/[0.15] rounded-full mx-auto mb-1" />
                              <div className="flex items-center justify-between gap-2">
                                <div className="font-semibold text-[#FAFAFA] max-md:text-sm">
                                  Motivo rápido:
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setRejectId(null)}
                                  className="md:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:bg-white/[0.06]"
                                  aria-label="Cerrar"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                              <div className="relative">
                                <select
                                  value={rejectReason}
                                  onChange={(e) => setRejectReason(e.target.value)}
                                  className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-sm text-[#FAFAFA]"
                                >
                                  <option value="Hoy cerramos temprano">Hoy cerramos temprano</option>
                                  <option value="Horario ocupado de último minuto">
                                    Horario ocupado de último minuto
                                  </option>
                                  <option value="Imprevisto personal, intenta mañana">
                                    Imprevisto personal, intenta mañana
                                  </option>
                                </select>
                                <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
                              </div>
                              <label className="flex items-center gap-2.5 min-h-[36px] text-[#9A9AA3]">
                                <input
                                  type="checkbox"
                                  checked={rejectCloseToday}
                                  onChange={(e) => setRejectCloseToday(e.target.checked)}
                                  className="w-4 h-4 accent-[#FFFFFF]"
                                />
                                Cerrar también el resto de hoy para no recibir más citas
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  const summaryItems: ConfirmSummaryItem[] = [
                                    { label: 'Cliente', value: a.clientName },
                                    { label: 'Servicio', value: a.serviceName },
                                    {
                                      label: 'Fecha y hora',
                                      value: `${formatDateFriendly(a.date, overview.todayGdl)} · ${formatTime12(a.startTime)}`
                                    },
                                    { label: 'Motivo', value: rejectReason }
                                  ];
                                  if (rejectCloseToday) {
                                    summaryItems.push({
                                      label: 'Cierre de hoy',
                                      value: 'Bloquear reservas del resto del día'
                                    });
                                  }
                                  setPendingConfirm({
                                    variant: 'danger',
                                    title: '¿Cancelar y rechazar cita?',
                                    summaryItems,
                                    warningText:
                                      'Se liberará el horario en tu agenda, se notificará al cliente y la cancelación es permanente.',
                                    confirmLabel: 'Sí, rechazar cita',
                                    action: () =>
                                      decide(
                                        a.id,
                                        {
                                          action: 'REJECT',
                                          reason: rejectReason,
                                          closeRestOfToday: rejectCloseToday
                                        },
                                        'Solicitud rechazada.'
                                      )
                                  });
                                }}
                                className="w-full min-h-[48px] rounded-full bg-red-600 hover:bg-red-500 text-[#FFFFFF] text-sm font-bold transition"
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
            <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#FAFAFA]">Agenda del día</h2>
                <div className="relative inline-flex items-center min-h-[44px] rounded-full border border-white/[0.12] bg-[#0B0B0D] hover:border-white/[0.25] focus-within:ring-2 focus-within:ring-white/30 transition">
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
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 text-xs font-semibold text-[#FAFAFA] pointer-events-none select-none"
                  >
                    <Calendar className="w-3.5 h-3.5 text-[#9A9AA3] shrink-0" />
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
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer bg-[#0B0B0D] text-[#FAFAFA]"
                  />
                </div>
              </div>

              {/* Collapsible Free Slots for quick manual booking / blocking */}
              {(() => {
                const activeAgendaDate = selectedDate || overview.todayGdl;
                const friendlyAgenda = formatDateFriendly(activeAgendaDate, overview.todayGdl);
                const freeSlotsTitle =
                  friendlyAgenda === 'Hoy'
                    ? 'Horarios libres hoy'
                    : friendlyAgenda === 'Mañana'
                      ? 'Horarios libres mañana'
                      : `Horarios libres · ${formatAgendaDateMx(activeAgendaDate)}`;
                return (
                  <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setFreeSlotsOpen((prev) => !prev)}
                      aria-expanded={freeSlotsOpen}
                      className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition"
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Clock className="w-4 h-4 text-[#9A9AA3] shrink-0" />
                        <span className="text-xs sm:text-sm font-bold text-[#FAFAFA] truncate">
                          {freeSlotsTitle}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-2 shrink-0">
                        <span className="px-2.5 py-0.5 rounded-full bg-white/[0.08] text-[11px] font-semibold text-[#D4D4D8] tabular-nums">
                          {freeSlotsLoading ? '...' : `${freeSlots.length} libres`}
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`w-4 h-4 text-[#9A9AA3] transition-transform ${
                            freeSlotsOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </span>
                    </button>

                    {freeSlotsOpen && (
                      <div className="px-3.5 pb-3.5 pt-2 border-t border-white/[0.06] space-y-2.5">
                        {activeStaffChairs.length > 1 && (
                          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                            <button
                              type="button"
                              onClick={() => setFreeSlotsStaffId('')}
                              className={`min-h-[36px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap border transition ${
                                freeSlotsStaffId === ''
                                  ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                                  : 'bg-[#141417] text-[#9A9AA3] border-white/[0.10] hover:text-[#FAFAFA]'
                              }`}
                            >
                              Todas
                            </button>
                            {activeStaffChairs.map((st) => (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => setFreeSlotsStaffId(st.id)}
                                className={`min-h-[36px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap border transition ${
                                  freeSlotsStaffId === st.id
                                    ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                                    : 'bg-[#141417] text-[#9A9AA3] border-white/[0.10] hover:text-[#FAFAFA]'
                                }`}
                              >
                                {st.displayName}
                              </button>
                            ))}
                          </div>
                        )}

                        {freeSlotsLoading ? (
                          <div className="py-3 flex items-center justify-center gap-2 text-xs text-[#9A9AA3]">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Cargando horarios libres...</span>
                          </div>
                        ) : freeSlotsError ? (
                          <p className="py-2 text-xs text-red-300 text-center">{freeSlotsError}</p>
                        ) : freeSlots.length === 0 ? (
                          <p className="py-2 text-xs text-[#9A9AA3] text-center">
                            {freeSlotsClosedReason === 'PAST_DATE'
                              ? 'Esta fecha ya pasó.'
                              : freeSlotsClosedReason === 'CLOSED_TODAY_OVERRIDE'
                                ? 'Tu agenda está cerrada por el resto de hoy.'
                                : freeSlotsClosedReason === 'SCHEDULE_CLOSED'
                                  ? 'Tu negocio no abre este día.'
                                  : 'Sin horarios libres para este día.'}
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            <p className="text-[11px] text-[#9A9AA3]">
                              Toca un horario para apartar o bloquear en segundos:
                            </p>
                            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                              {freeSlots.map((slot) => (
                                <button
                                  key={slot.startTime}
                                  type="button"
                                  onClick={() => {
                                    setManualError('');
                                    setManualModal({
                                      date: activeAgendaDate,
                                      time: slot.startTime,
                                      label: slot.label,
                                      serviceId: primaryService?.id || '__BLOCK__',
                                      staffId:
                                        freeSlotsStaffId || activeStaffChairs[0]?.id || '',
                                      clientName: '',
                                      clientPhone: '',
                                      note: '',
                                      showExtras: false
                                    });
                                  }}
                                  className="min-h-[44px] px-2.5 rounded-xl border border-white/[0.12] bg-[#141417] hover:border-white/40 hover:bg-[#1C1C21] active:scale-[0.98] text-xs font-bold text-[#FAFAFA] tabular-nums transition"
                                >
                                  {slot.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {overview.dayAppointments.length === 0 ? (
                (() => {
                  const rawLabel = formatDateFriendly(
                    selectedDate || overview.todayGdl,
                    overview.todayGdl
                  );
                  const dateLabel =
                    rawLabel === 'Hoy' ? 'hoy' : rawLabel === 'Mañana' ? 'mañana' : rawLabel;
                  return (
                    <div className="p-6 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-xs text-[#9A9AA3] text-center">
                      No hay citas registradas para {dateLabel}.
                    </div>
                  );
                })()
              ) : (
                <div className="space-y-2.5">
                  {overview.dayAppointments.map((a) => {
                    const visits = a.completedVisitsCount || 0;
                    const target = overview.shop.loyaltyTargetVisits || 9;
                    const hitsReward =
                      overview.shop.loyaltyEnabled &&
                      Boolean(a.clientPhone || a.isRegisteredClient) &&
                      visits > 0 &&
                      visits % target === 0;
                    const isBlockOnly = a.quotedTotalMxn === 0;
                    const isActiveAppt =
                      a.status === 'CONFIRMED' ||
                      a.status === 'PENDING' ||
                      a.status === 'COUNTER_PROPOSED';
                    const defaultStaffId =
                      a.staffId ||
                      activeStaffChairs.find((s) => s.displayName === a.staffName)?.id ||
                      activeStaffChairs[0]?.id ||
                      '';
                    const openRescheduleModal = () => {
                      setReschedError('');
                      setReschedSlots([]);
                      setReschedClosedReason('NONE');
                      setReschedModal({
                        appointment: a,
                        date: a.date >= overview.todayGdl ? a.date : overview.todayGdl,
                        staffId: defaultStaffId,
                        time: ''
                      });
                    };
                    const openCancelConfirm = () => {
                      setPendingConfirm({
                        variant: 'danger',
                        title: '¿Cancelar esta cita?',
                        summaryItems: [
                          { label: 'Cliente', value: a.clientName },
                          {
                            label: isBlockOnly ? 'Bloqueo' : 'Servicio',
                            value: isBlockOnly
                              ? `Solo bloqueo (${a.durationMin || 30} min)`
                              : a.serviceName
                          },
                          {
                            label: 'Fecha y hora',
                            value: `${formatDateFriendly(a.date, overview.todayGdl)} · ${formatTime12(a.startTime)}`
                          },
                          { label: 'Silla', value: a.staffName }
                        ],
                        warningText:
                          'La cancelación es permanente y liberará este horario de inmediato para nuevas reservas.',
                        confirmLabel: 'Sí, cancelar cita',
                        action: () =>
                          decide(
                            a.id,
                            { action: 'CANCEL' },
                            `Cita de ${a.clientName} cancelada y horario liberado.`
                          )
                      });
                    };
                    return (
                      <div
                        key={a.id}
                        className="p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-[#FAFAFA]">
                              {formatTime12(a.startTime)} — {a.clientName}
                            </div>
                            <div className="text-[#9A9AA3]">
                              {isBlockOnly
                                ? `Bloqueo (${a.durationMin || 30} min) • ${a.staffName}`
                                : `${a.serviceName} • ${a.staffName} • $${a.quotedTotalMxn}`}
                              {a.clientPhone ? ` • Tel: ${a.clientPhone}` : ''}
                            </div>
                            {a.clientNotes && (
                              <div className="text-[11px] text-[#9A9AA3] mt-0.5 italic">
                                "{a.clientNotes}"
                              </div>
                            )}
                            {a.reservedProducts && a.reservedProducts.length > 0 && (
                              <div className="text-emerald-300 font-semibold mt-0.5">
                                🛍️ Apartó:{' '}
                                {a.reservedProducts
                                  .map((rp) => `${rp.productName} x${rp.qty}`)
                                  .join(', ')}
                              </div>
                            )}
                            {(a.clientPhone || a.isRegisteredClient) && (
                              <div className="text-[11px] font-medium text-[#9A9AA3] mt-0.5">
                                {overview.shop.loyaltyEnabled
                                  ? `${visits} / ${target} cortes (${overview.shop.loyaltyRewardText})`
                                  : `Historial: Cliente ha venido ${visits} ${visits === 1 ? 'vez' : 'veces'}`}
                              </div>
                            )}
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
                                    ? 'bg-white/[0.12] text-[#FAFAFA]'
                                    : a.status === 'COUNTER_PROPOSED'
                                      ? 'bg-sky-950/60 text-sky-300'
                                      : a.status === 'CANCELLED' || a.status === 'REJECTED'
                                        ? 'bg-red-950/50 text-red-300'
                                        : 'bg-white/[0.06] text-[#9A9AA3]'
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
                                    : a.status === 'CANCELLED'
                                      ? 'Cancelada'
                                      : a.status === 'REJECTED'
                                        ? 'Rechazada'
                                        : a.status === 'EXPIRED'
                                          ? 'Expirada'
                                          : a.status === 'NO_SHOW'
                                            ? 'No asistió'
                                            : a.status}
                          </span>
                        </div>

                        {a.status === 'CONFIRMED' && (
                          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                            {chargeId === a.id ? (
                              <div
                                onClick={() => {
                                  setChargeId(null);
                                  setChargeExtra('');
                                  setChargeExtraProducts([]);
                                }}
                                className="max-md:fixed max-md:inset-0 max-md:z-40 max-md:bg-black/65 max-md:backdrop-blur-[1px] max-md:flex max-md:items-end"
                              >
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="w-full p-3.5 max-md:p-5 max-md:pb-7 rounded-xl max-md:rounded-b-none max-md:rounded-t-3xl bg-[#141417] border border-white/[0.12] max-md:shadow-2xl space-y-3 kortea-mobile-sheet"
                                >
                                  <div className="md:hidden w-10 h-1 bg-white/[0.15] rounded-full mx-auto mb-1" />
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="font-semibold text-[#FAFAFA] max-md:text-sm">
                                      Confirmar cobro a la Caja de Hoy:
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setChargeId(null);
                                        setChargeExtra('');
                                        setChargeExtraProducts([]);
                                      }}
                                      className="md:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:bg-white/[0.06]"
                                      aria-label="Cerrar"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>

                                  {/* Quick Upsell Registered Products at Checkout */}
                                  {activeProducts.length > 0 && (
                                    <div className="space-y-1.5">
                                      <div className="text-[11px] font-bold text-[#9A9AA3]">
                                        + Sumar producto de Tienda en silla:
                                      </div>
                                      <div className="flex flex-wrap gap-2">
                                        {activeProducts.map((p) => {
                                          const out =
                                            caps.allowInventory && p.trackInventory && p.stockQty <= 0;
                                          return (
                                            <button
                                              key={p.id}
                                              type="button"
                                              disabled={out}
                                              onClick={() => addExtraProductToCharge(p)}
                                              className="min-h-[44px] px-3 rounded-xl border border-white/[0.12] bg-[#0B0B0D] hover:border-white/[0.25] disabled:opacity-40 text-xs font-semibold text-[#FAFAFA] transition"
                                            >
                                              + {p.name} (${p.priceMxn})
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  {chargeExtraProducts.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-300 font-semibold">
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
                                          setChargeAmount(
                                            a.quotedTotalMxn > 0
                                              ? a.quotedTotalMxn
                                              : primaryService?.priceMxn || 150
                                          );
                                        }}
                                        className="min-h-[36px] text-red-300 underline"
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
                                      className="w-28 min-h-[48px] px-3 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-sm font-bold text-[#FAFAFA]"
                                    />
                                    <div className="relative">
                                      <select
                                        value={chargeMethod}
                                        onChange={(e) =>
                                          setChargeMethod(
                                            e.target.value as 'CASH' | 'TRANSFER' | 'CARD'
                                          )
                                        }
                                        className="min-h-[48px] appearance-none pl-3 pr-9 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-sm text-[#FAFAFA]"
                                      >
                                        <option value="CASH">Efectivo</option>
                                        <option value="TRANSFER">Transferencia SPEI</option>
                                        <option value="CARD">Tarjeta</option>
                                      </select>
                                      <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
                                    </div>
                                    <input
                                      type="text"
                                      value={chargeExtra}
                                      onChange={(e) => setChargeExtra(e.target.value)}
                                      placeholder="Nota extra (ej. ceja)"
                                      className="flex-1 min-w-[140px] min-h-[48px] px-3 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                                    />
                                  </div>
                                  <div className="flex flex-wrap gap-2 items-center pt-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const methodLabel =
                                          chargeMethod === 'TRANSFER'
                                            ? 'Transferencia / SPEI'
                                            : PAYMENT_METHOD_LABELS[chargeMethod] || chargeMethod;
                                        const summaryItems: ConfirmSummaryItem[] = [
                                          { label: 'Cliente', value: a.clientName },
                                          { label: 'Servicio', value: a.serviceName }
                                        ];
                                        if (chargeExtraProducts.length > 0) {
                                          summaryItems.push({
                                            label: 'Productos extra',
                                            value: chargeExtraProducts
                                              .map((ep) => `${ep.name} ×${ep.qty}`)
                                              .join(', ')
                                          });
                                        }
                                        if (chargeExtra.trim()) {
                                          summaryItems.push({
                                            label: 'Nota extra',
                                            value: chargeExtra.trim()
                                          });
                                        }
                                        summaryItems.push(
                                          {
                                            label: 'Barbero',
                                            value: a.staffName || 'Caja principal'
                                          },
                                          { label: 'Método de pago', value: methodLabel },
                                          { label: 'Total', value: `$${chargeAmount} MXN` }
                                        );
                                        setPendingConfirm({
                                          variant: 'confirm',
                                          title: 'Repaso del cobro de cita',
                                          summaryItems,
                                          confirmLabel: 'Confirmar cobro',
                                          action: () => completeCharge(a.id)
                                        });
                                      }}
                                      className="flex-1 md:flex-none min-h-[48px] px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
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
                                      className="min-h-[44px] px-3 text-[#9A9AA3] hover:text-[#FAFAFA] underline text-xs font-semibold"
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
                                    setChargeAmount(
                                      a.quotedTotalMxn > 0
                                        ? a.quotedTotalMxn
                                        : primaryService?.priceMxn || 150
                                    );
                                    setChargeMethod('CASH');
                                    setChargeExtra('');
                                    setChargeExtraProducts([]);
                                  }}
                                  className="min-h-[44px] px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs sm:text-sm font-bold transition"
                                >
                                  {a.quotedTotalMxn > 0
                                    ? `✓ Cobrar y completar ($${a.quotedTotalMxn})`
                                    : '✓ Cobrar y completar'}
                                </button>
                                <button
                                  type="button"
                                  onClick={openRescheduleModal}
                                  className="min-h-[44px] px-3.5 rounded-full border border-white/[0.14] bg-[#141417] hover:border-white/[0.3] text-[#FAFAFA] text-xs font-semibold inline-flex items-center gap-1.5 transition"
                                >
                                  <Calendar className="w-3.5 h-3.5 text-[#9A9AA3]" />
                                  Reagendar
                                </button>
                                <button
                                  type="button"
                                  onClick={openCancelConfirm}
                                  className="min-h-[44px] px-3.5 rounded-full border border-red-700/60 bg-[#0B0B0D] hover:bg-red-950/40 text-red-300 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingConfirm({
                                      variant: 'danger',
                                      title: '¿Cancelar cita por inasistencia?',
                                      summaryItems: [
                                        { label: 'Cliente', value: a.clientName },
                                        { label: 'Servicio', value: a.serviceName },
                                        { label: 'Hora', value: formatTime12(a.startTime) }
                                      ],
                                      warningText:
                                        'Se marcará como No asistió, se liberará el horario y la cancelación es permanente.',
                                      confirmLabel: 'Confirmar No asistió',
                                      action: () =>
                                        decide(
                                          a.id,
                                          { action: 'NO_SHOW' },
                                          `${a.clientName} marcado como No Asistió.`
                                        )
                                    })
                                  }
                                  className="min-h-[44px] px-3.5 rounded-full border border-white/[0.12] bg-[#0B0B0D] text-[#9A9AA3] hover:text-red-300 text-xs font-semibold transition"
                                >
                                  No asistió
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {isActiveAppt && a.status !== 'CONFIRMED' && (
                          <div className="flex flex-wrap gap-2 pt-2 border-t border-white/[0.08]">
                            <button
                              type="button"
                              onClick={openRescheduleModal}
                              className="min-h-[44px] px-3.5 rounded-full border border-white/[0.14] bg-[#141417] hover:border-white/[0.3] text-[#FAFAFA] text-xs font-semibold inline-flex items-center gap-1.5 transition"
                            >
                              <Calendar className="w-3.5 h-3.5 text-[#9A9AA3]" />
                              Reagendar
                            </button>
                            <button
                              type="button"
                              onClick={openCancelConfirm}
                              className="min-h-[44px] px-3.5 rounded-full border border-red-700/60 bg-[#0B0B0D] hover:bg-red-950/40 text-red-300 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                            >
                              <X className="w-3.5 h-3.5" />
                              Cancelar
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CASH REGISTER — Cumulative Cart "Cobro Rápido" + collapsible "Resumen y cierre" */}
      {isMainRoute && activeOpTab === 'CASH' && cashSummary && (() => {
        const cartTotal = Number(
          cartItems.reduce((sum, it) => sum + it.price * it.qty, 0).toFixed(2)
        );
        const cartItemsCount = cartItems.reduce((sum, it) => sum + it.qty, 0);
        const activeStaff = staffList.filter((s) => s.isActive);
        const partnerTotal = Number(cashSummary.partnerSummary?.totalIn || 0);
        const hasPartnerChairs = cashSummary.staffBreakdown.some((s) => s.canCollect);
        const mainMovements = cashSummary.movements.filter((m) => !m.staffCanCollect);
        const partnerMovements = cashSummary.movements.filter((m) => m.staffCanCollect);
        const displayedMovements =
          partnerMovements.length > 0 && movementsScope === 'PARTNERS'
            ? partnerMovements
            : mainMovements;
        const typeLabels: Record<CartItem['type'], string> = {
          service: 'Servicio',
          product: 'Producto',
          promo: 'Promo'
        };

        return (
        <div className="space-y-4">
          {/* BLOCK 1 (TOP): Cobro Rápido con carrito acumulativo */}
          <form
            onSubmit={submitCartSale}
            className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#FAFAFA] tracking-tight">Cobro Rápido</h2>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setExpenseModalOpen(true);
                }}
                className="min-h-[44px] px-3.5 rounded-full border border-white/[0.12] bg-[#0B0B0D] hover:border-white/[0.25] text-xs font-semibold text-[#D4D4D8] hover:text-[#FFFFFF] inline-flex items-center gap-1.5 transition shrink-0"
              >
                <Minus className="w-3.5 h-3.5 text-red-400" />
                Registrar Gasto
              </button>
            </div>

            {/* Mode Switch: Servicios | Productos | Promos (preserves cartItems) */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-full bg-[#0B0B0D] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setWalkInCategory('WALK_IN_SERVICE')}
                className={`min-h-[46px] rounded-full text-xs sm:text-sm font-semibold transition ${
                  walkInCategory === 'WALK_IN_SERVICE'
                    ? 'bg-[#FFFFFF] text-[#0B0B0D] font-bold shadow-sm'
                    : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
                }`}
              >
                Servicios
              </button>
              <button
                type="button"
                onClick={() => setWalkInCategory('PRODUCT_SALE')}
                className={`min-h-[46px] rounded-full text-xs sm:text-sm font-semibold transition ${
                  walkInCategory === 'PRODUCT_SALE'
                    ? 'bg-[#FFFFFF] text-[#0B0B0D] font-bold shadow-sm'
                    : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
                }`}
              >
                Productos
              </button>
              <button
                type="button"
                onClick={() => setWalkInCategory('PROMO')}
                className={`min-h-[46px] rounded-full text-xs sm:text-sm font-semibold transition ${
                  walkInCategory === 'PROMO'
                    ? 'bg-[#FFFFFF] text-[#0B0B0D] font-bold shadow-sm'
                    : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
                }`}
              >
                Promos
              </button>
            </div>

            {/* Active-Mode Chips — each tap adds to the shared cart */}
            {walkInCategory === 'WALK_IN_SERVICE' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {services
                  .filter((s) => s.isActive)
                  .map((s) => {
                    const inCartQty =
                      cartItems.find((it) => it.type === 'service' && it.id === s.id)?.qty || 0;
                    const selected = inCartQty > 0;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() =>
                          addToCart({
                            type: 'service',
                            id: s.id,
                            name: s.name,
                            price: Number(s.priceMxn)
                          })
                        }
                        className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                          selected
                            ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                            : 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.10] hover:border-white/[0.25]'
                        }`}
                      >
                        <span className="text-xs sm:text-sm font-semibold truncate">{s.name}</span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {inCartQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#0B0B0D] text-[#FFFFFF] text-[10px] font-bold tabular-nums">
                              ×{inCartQty}
                            </span>
                          )}
                          <span
                            className={`text-xs sm:text-sm font-bold tabular-nums ${
                              selected ? 'text-[#0B0B0D]' : 'text-[#9A9AA3]'
                            }`}
                          >
                            ${s.priceMxn}
                          </span>
                        </span>
                      </button>
                    );
                  })}
              </div>
            ) : walkInCategory === 'PROMO' ? (
              activePromotions.length > 0 ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activePromotions.map((pr) => {
                      const inCartQty =
                        cartItems.find((it) => it.type === 'promo' && it.id === pr.id)?.qty || 0;
                      const selected = inCartQty > 0;
                      return (
                        <button
                          key={pr.id}
                          type="button"
                          onClick={() =>
                            addToCart({
                              type: 'promo',
                              id: pr.id,
                              name: pr.title,
                              price: Number(pr.promoPriceMxn)
                            })
                          }
                          className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                            selected
                              ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                              : 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.10] hover:border-white/[0.25]'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block text-xs sm:text-sm font-semibold truncate">
                              {pr.title}
                            </span>
                            <span
                              className={`block text-[10px] font-medium truncate ${
                                selected ? 'text-[#0B0B0D]/70' : 'text-[#9A9AA3]'
                              }`}
                            >
                              {pr.serviceName}
                              {pr.includedProductName ? ` + ${pr.includedProductName}` : ''}
                            </span>
                          </span>
                          <span className="shrink-0 flex items-center gap-1.5">
                            {inCartQty > 0 && (
                              <span className="px-1.5 py-0.5 rounded-full bg-[#0B0B0D] text-[#FFFFFF] text-[10px] font-bold tabular-nums">
                                ×{inCartQty}
                              </span>
                            )}
                            <span className="text-right">
                              {pr.regularPriceMxn > pr.promoPriceMxn && (
                                <span
                                  className={`block text-[10px] line-through tabular-nums ${
                                    selected ? 'text-[#0B0B0D]/55' : 'text-[#9A9AA3]/70'
                                  }`}
                                >
                                  ${pr.regularPriceMxn}
                                </span>
                              )}
                              <span
                                className={`block text-xs sm:text-sm font-bold tabular-nums ${
                                  selected ? 'text-[#0B0B0D]' : 'text-[#FAFAFA]'
                                }`}
                              >
                                ${pr.promoPriceMxn}
                              </span>
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => navigate('/panel/promociones')}
                      className="min-h-[36px] text-xs font-medium text-[#9A9AA3] hover:text-[#FFFFFF] underline underline-offset-4 transition"
                    >
                      + Administrar Promociones
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-center space-y-2">
                  <p className="text-xs text-[#9A9AA3]">
                    No tienes promociones o combos activos.
                  </p>
                  {caps.allowPromotions ? (
                    <button
                      type="button"
                      onClick={() => navigate('/panel/promociones')}
                      className="min-h-[40px] px-4 rounded-full border border-white/[0.12] bg-[#141417] hover:border-white/[0.25] text-xs font-semibold text-[#FAFAFA] transition"
                    >
                      Crear combo en Promociones
                    </button>
                  ) : (
                    <p className="text-[11px] text-[#9A9AA3]/80">
                      Disponible en Plan Pro ($150/mes).
                    </p>
                  )}
                </div>
              )
            ) : activeProducts.length > 0 ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                  {activeProducts.map((p) => {
                    const tracked = caps.allowInventory && p.trackInventory;
                    const out = tracked && p.stockQty <= 0;
                    const inCartQty =
                      cartItems.find((it) => it.type === 'product' && it.id === p.id)?.qty || 0;
                    const selected = inCartQty > 0;
                    const reachedMax = tracked && inCartQty >= p.stockQty;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={out || reachedMax}
                        onClick={() =>
                          addToCart(
                            {
                              type: 'product',
                              id: p.id,
                              name: p.name,
                              price: Number(p.priceMxn)
                            },
                            tracked ? p.stockQty : undefined
                          )
                        }
                        className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                          selected
                            ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                            : out
                              ? 'bg-[#0B0B0D]/60 text-[#9A9AA3]/50 border-white/[0.05] cursor-not-allowed'
                              : 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.10] hover:border-white/[0.25]'
                        } disabled:opacity-60 disabled:cursor-not-allowed`}
                      >
                        <span className="min-w-0">
                          <span className="block text-xs sm:text-sm font-semibold truncate">
                            {p.name}
                          </span>
                          {tracked && (
                            <span
                              className={`block text-[10px] font-medium ${
                                selected
                                  ? 'text-[#0B0B0D]/70'
                                  : out
                                    ? 'text-red-400/70'
                                    : 'text-[#9A9AA3]'
                              }`}
                            >
                              {out ? 'Agotado' : `Stock: ${p.stockQty}`}
                            </span>
                          )}
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {inCartQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#0B0B0D] text-[#FFFFFF] text-[10px] font-bold tabular-nums">
                              ×{inCartQty}
                            </span>
                          )}
                          <span
                            className={`text-xs sm:text-sm font-bold tabular-nums ${
                              selected ? 'text-[#0B0B0D]' : 'text-[#9A9AA3]'
                            }`}
                          >
                            ${p.priceMxn}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => navigate('/panel/tienda')}
                    className="min-h-[36px] text-xs font-medium text-[#9A9AA3] hover:text-[#FFFFFF] underline underline-offset-4 transition"
                  >
                    + Administrar en Tienda
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { id: 'fallback-cera', name: 'Cera / Pomada', price: 140 },
                  { id: 'fallback-aceite', name: 'Aceite de Barba', price: 180 },
                  { id: 'fallback-shampoo', name: 'Shampoo / Minoxidil', price: 220 }
                ].map((p) => {
                  const inCartQty =
                    cartItems.find((it) => it.type === 'product' && it.id === p.id)?.qty || 0;
                  const selected = inCartQty > 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        addToCart({
                          type: 'product',
                          id: p.id,
                          name: p.name,
                          price: p.price
                        })
                      }
                      className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                        selected
                          ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                          : 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.10] hover:border-white/[0.25]'
                      }`}
                    >
                      <span className="text-xs sm:text-sm font-semibold truncate">{p.name}</span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {inCartQty > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#0B0B0D] text-[#FFFFFF] text-[10px] font-bold tabular-nums">
                            ×{inCartQty}
                          </span>
                        )}
                        <span
                          className={`text-xs sm:text-sm font-bold tabular-nums ${
                            selected ? 'text-[#0B0B0D]' : 'text-[#9A9AA3]'
                          }`}
                        >
                          ${p.price}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Cumulative Cart Ticket Summary */}
            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#FAFAFA] flex items-center gap-1.5">
                  <ShoppingBag className="w-3.5 h-3.5 text-[#9A9AA3]" />
                  <span>
                    Carrito ({cartItemsCount} {cartItemsCount === 1 ? 'ítem' : 'ítems'})
                  </span>
                </div>
                {cartItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCartItems([])}
                    className="text-[11px] font-semibold text-[#9A9AA3] hover:text-red-300 underline underline-offset-2 transition"
                  >
                    Vaciar
                  </button>
                )}
              </div>

              {cartItems.length === 0 ? (
                <p className="text-xs text-[#9A9AA3] py-1">
                  Toca servicios, productos o promos para sumarlos al mismo cobro (cambiar de
                  pestaña no borra el carrito).
                </p>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {cartItems.map((it) => (
                    <div
                      key={`${it.type}-${it.id}`}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9A9AA3] text-[10px] font-semibold">
                            {typeLabels[it.type]}
                          </span>
                          <span className="font-semibold text-[#FAFAFA] truncate">{it.name}</span>
                        </div>
                        <div className="text-[11px] text-[#9A9AA3] tabular-nums mt-0.5">
                          ${it.price} c/u
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Quitar uno de ${it.name}`}
                          onClick={() => updateCartQty(it.type, it.id, -1)}
                          className="w-8 h-8 rounded-lg border border-white/[0.12] bg-[#141417] hover:border-white/[0.25] text-[#FAFAFA] font-bold inline-flex items-center justify-center transition"
                        >
                          -
                        </button>
                        <span className="min-w-[20px] text-center font-bold text-[#FAFAFA] tabular-nums">
                          {it.qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Sumar uno de ${it.name}`}
                          onClick={() => updateCartQty(it.type, it.id, 1)}
                          className="w-8 h-8 rounded-lg border border-white/[0.12] bg-[#141417] hover:border-white/[0.25] text-[#FAFAFA] font-bold inline-flex items-center justify-center transition"
                        >
                          +
                        </button>
                        <span className="min-w-[54px] text-right font-bold text-emerald-300 tabular-nums">
                          ${Number((it.price * it.qty).toFixed(2))}
                        </span>
                        <button
                          type="button"
                          aria-label={`Eliminar ${it.name}`}
                          onClick={() => removeCartItem(it.type, it.id)}
                          className="w-8 h-8 rounded-lg text-[#9A9AA3] hover:text-red-300 hover:bg-red-950/40 inline-flex items-center justify-center transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Optional manual concept adder */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-white/[0.06]">
                <input
                  type="text"
                  value={manualConcept}
                  onChange={(e) => setManualConcept(e.target.value)}
                  placeholder="Concepto libre (opcional)"
                  className="sm:col-span-6 min-h-[42px] px-3 rounded-xl border border-white/[0.10] text-xs bg-[#141417] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:border-white/[0.3] focus:outline-none"
                />
                <div className="sm:col-span-3 relative">
                  <span
                    aria-hidden="true"
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[#9A9AA3]"
                  >
                    $
                  </span>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    placeholder="Monto"
                    aria-label="Monto libre en pesos"
                    className="w-full min-h-[42px] pl-6 pr-2.5 rounded-xl border border-white/[0.10] text-xs font-bold bg-[#141417] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 focus:border-white/[0.3] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={addManualCartItem}
                  className="sm:col-span-3 min-h-[42px] px-3 rounded-xl border border-white/[0.12] bg-[#141417] hover:border-white/[0.25] text-xs font-semibold text-[#FAFAFA] transition"
                >
                  + Agregar
                </button>
              </div>

              {cartItems.length > 0 && (
                <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                  <span className="text-xs font-semibold text-[#9A9AA3]">Total a cobrar</span>
                  <span className="text-lg font-extrabold text-[#FAFAFA] tabular-nums">
                    ${cartTotal} MXN
                  </span>
                </div>
              )}
            </div>

            {activeStaff.length > 1 && (
              <div className="relative">
                <select
                  value={walkInStaffId}
                  onChange={(e) => setWalkInStaffId(e.target.value)}
                  className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] focus:border-white/[0.3] focus:outline-none"
                >
                  {activeStaff.map((st) => (
                    <option key={st.id} value={st.id}>
                      Atendió / Vendió: {st.displayName}
                      {st.canCollect && !st.isOwnerChair ? ' (Socio · cobro aparte)' : ''}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2"
                />
              </div>
            )}

            {/* Payment Method Selector — 3 Large Touch Buttons */}
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'CASH' as const, label: 'Efectivo' },
                  { id: 'CARD' as const, label: 'Tarjeta' },
                  { id: 'TRANSFER' as const, label: 'Transferencia' }
                ] as const
              ).map((pm) => {
                const active = walkInMethod === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setWalkInMethod(pm.id)}
                    className={`min-h-[48px] px-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center transition ${
                      active
                        ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF] font-bold'
                        : 'bg-[#0B0B0D] text-[#9A9AA3] border-white/[0.10] hover:text-[#FAFAFA] hover:border-white/[0.25]'
                    }`}
                  >
                    {pm.label}
                  </button>
                );
              })}
            </div>

            {/* Giant White Pill Submit CTA */}
            <button
              type="submit"
              disabled={cartItems.length === 0 || cartTotal <= 0 || cashBusy}
              className="w-full min-h-[52px] px-6 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] active:scale-[0.99] text-[#0B0B0D] text-base font-extrabold tracking-tight transition shadow-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-[#FFFFFF]"
            >
              {cashBusy ? 'Cobrando...' : `Cobrar $${cartTotal}`}
            </button>
          </form>

          {/* BLOCK 2: Collapsible "Resumen y cierre" */}
          <div className="bg-[#141417] border border-white/[0.08] rounded-2xl overflow-hidden">
            <button
              type="button"
              aria-expanded={cashSummaryOpen}
              onClick={() => setCashSummaryOpen((v) => !v)}
              className="w-full min-h-[54px] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition"
            >
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#FAFAFA]">Resumen y cierre</div>
                <div className="text-xs text-[#9A9AA3] truncate">
                  Neto ${cashSummary.netCash} MXN · {cashSummary.clientsCount}{' '}
                  {cashSummary.clientsCount === 1 ? 'cliente' : 'clientes'} · Cajón $
                  {cashSummary.cashInDrawer}
                  {partnerTotal > 0 ? ` · Socios aparte $${partnerTotal}` : ''}
                </div>
              </div>
              <ChevronDown
                className={`w-5 h-5 text-[#9A9AA3] shrink-0 transition-transform duration-200 ${
                  cashSummaryOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {cashSummaryOpen && (
              <div className="px-4 sm:px-5 pb-5 pt-4 border-t border-white/[0.08] space-y-4">
                {/* Period Selector (hides upsell labels when already included in plan) */}
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: 'today', label: 'Hoy', lockedLabel: 'Hoy' },
                      { id: 'week', label: '7 días', lockedLabel: '7 días (Básico+)' },
                      { id: 'month', label: '30 días', lockedLabel: '30 días (Pro)' },
                      { id: 'year', label: 'Año', lockedLabel: 'Año (Pro)' }
                    ] as const
                  ).map((p) => {
                    const allowed = caps.cashPeriods.includes(p.id);
                    const active = cashPeriod === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => void changeCashPeriod(p.id)}
                        className={`min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-full text-xs font-semibold border transition ${
                          active
                            ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF] font-bold'
                            : allowed
                              ? 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.10] hover:border-white/[0.25]'
                              : 'bg-[#0B0B0D]/60 text-[#9A9AA3]/60 border-white/[0.06]'
                        }`}
                      >
                        {!allowed && <Lock className="w-3 h-3" />}
                        {allowed ? p.label : p.lockedLabel}
                      </button>
                    );
                  })}
                </div>

                {/* 4 Live Summary Cards (Owner's main drawer only) */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-[#0B0B0D] border border-white/[0.08] rounded-2xl p-4">
                    <div className="text-xs text-[#9A9AA3]">
                      Entradas ({cashPeriod === 'today' ? 'Hoy' : `${cashSummary.startDate} →`})
                    </div>
                    <div className="text-xl font-extrabold text-emerald-300 mt-1">
                      +${cashSummary.totalIn}
                    </div>
                    <div className="text-[11px] text-[#9A9AA3] mt-1">
                      Efec: ${cashSummary.byMethod.CASH} • SPEI: ${cashSummary.byMethod.TRANSFER} •
                      Tarj: ${cashSummary.byMethod.CARD}
                    </div>
                  </div>
                  <div className="bg-[#0B0B0D] border border-white/[0.08] rounded-2xl p-4">
                    <div className="text-xs text-[#9A9AA3]">Salidas / Gastos</div>
                    <div className="text-xl font-extrabold text-red-300 mt-1">
                      -${cashSummary.totalOut}
                    </div>
                    <div className="text-[11px] text-[#9A9AA3] mt-1">
                      Efec: ${cashSummary.outByMethod?.CASH ?? cashSummary.totalOut} • Otros: $
                      {(cashSummary.outByMethod?.TRANSFER ?? 0) +
                        (cashSummary.outByMethod?.CARD ?? 0)}
                    </div>
                  </div>
                  <div className="bg-[#0B0B0D] border border-white/[0.12] rounded-2xl p-4">
                    <div className="text-xs text-[#9A9AA3]">Dinero Libre</div>
                    <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
                      ${cashSummary.netCash} MXN
                    </div>
                    <div className="text-[11px] text-[#9A9AA3] mt-1">
                      Efectivo en cajón: ${cashSummary.cashInDrawer} •{' '}
                      {formatCashDateMx(cashSummary.date)}
                    </div>
                  </div>
                  <div className="bg-[#0B0B0D] border border-white/[0.08] rounded-2xl p-4">
                    <div className="text-xs text-[#9A9AA3]">Clientes Atendidos</div>
                    <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
                      {cashSummary.clientsCount}
                    </div>
                    <div className="text-[11px] text-[#9A9AA3] mt-1">Citas + cortes sin cita</div>
                  </div>
                </div>

                {/* Separated card for Partner chairs (can_collect === 1) */}
                {(hasPartnerChairs || partnerTotal > 0) && (
                  <div className="bg-[#0B0B0D] border border-amber-500/25 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-[#FAFAFA]">
                          Cobros aparte · Socios independientes
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
                          Socio · cobro aparte
                        </span>
                      </div>
                      <div className="text-[11px] text-[#9A9AA3] mt-1">
                        Separado del cajón principal del dueño • Efec: $
                        {cashSummary.partnerSummary?.byMethod.CASH ?? 0} • SPEI: $
                        {cashSummary.partnerSummary?.byMethod.TRANSFER ?? 0} • Tarj: $
                        {cashSummary.partnerSummary?.byMethod.CARD ?? 0}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-extrabold text-amber-300 tabular-nums">
                        +${partnerTotal} MXN
                      </div>
                      <div className="text-[11px] text-[#9A9AA3]">
                        {cashSummary.partnerSummary?.movementsCount ?? 0} cobros
                      </div>
                    </div>
                  </div>
                )}

                {/* Daily Goal */}
                {cashPeriod === 'today' &&
                  (() => {
                    const goal = Math.max(100, Number(overview?.shop.dailyGoalMxn) || 1500);
                    const current = Number(cashSummary.totalIn || 0);
                    const pct = Math.min(100, Math.round((current / goal) * 100));
                    const reached = current >= goal;
                    return (
                      <div className="bg-[#0B0B0D] border border-white/[0.08] rounded-2xl p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 font-bold text-[#FAFAFA]">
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
                              onClick={() => openSettings('QR')}
                              className="min-h-[36px] text-[11px] font-semibold text-[#9A9AA3] hover:text-[#FFFFFF] underline"
                            >
                              Ajustar meta
                            </button>
                          </div>
                        </div>
                        <div className="relative h-3 w-full rounded-full bg-[#141417] overflow-hidden border border-white/[0.08]">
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

                {/* Export Actions */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={openWhatsAppClose}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 rounded-full bg-emerald-700 hover:bg-emerald-600 text-[#FFFFFF] text-xs font-bold transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                  </button>
                  <button
                    type="button"
                    disabled={pdfBusy}
                    onClick={() => void downloadDailyPdf()}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] disabled:opacity-50 text-[#0B0B0D] text-xs font-bold transition"
                  >
                    <FileText className="w-3.5 h-3.5" /> {pdfBusy ? 'PDF...' : 'PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={printDailyPdf}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 rounded-full bg-[#0B0B0D] border border-white/[0.12] hover:border-white/[0.25] text-[#FAFAFA] text-xs font-semibold transition"
                  >
                    <Printer className="w-3.5 h-3.5" /> Imprimir
                  </button>
                  {caps.allowCsvExport && (
                    <button
                      type="button"
                      onClick={() => void downloadCashCsv()}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 rounded-full bg-[#0B0B0D] border border-white/[0.12] hover:border-white/[0.25] text-[#FAFAFA] text-xs font-semibold transition"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV Excel
                    </button>
                  )}
                </div>

                {/* Weekly/Monthly Daily Series */}
                {cashPeriod !== 'today' && cashSummary.dailySeries.length > 0 && (
                  <div className="bg-[#0B0B0D] border border-white/[0.08] rounded-2xl p-4 space-y-2.5">
                    <div className="text-sm font-bold text-[#FAFAFA]">
                      Desglose por día del periodo
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 text-xs">
                      {cashSummary.dailySeries.slice(-14).map((d) => (
                        <div
                          key={d.date}
                          className="p-2.5 rounded-xl bg-[#141417] border border-white/[0.08]"
                        >
                          <div className="font-bold text-[#FAFAFA]">{d.date.slice(5)}</div>
                          <div className="text-emerald-300 font-semibold">+${d.totalIn}</div>
                          {d.totalOut > 0 && <div className="text-red-300">-${d.totalOut}</div>}
                          <div className="font-extrabold text-[#FAFAFA] border-t border-white/[0.08] mt-1 pt-1">
                            ${d.netCash}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Staff Breakdown (shows partner chairs on BASIC+ and commissions on PRO) & Top Products */}
                {(caps.allowStaffCommissions || hasPartnerChairs) &&
                  cashSummary.staffBreakdown.length > 0 && (
                  <div className={`grid grid-cols-1 ${caps.allowStaffCommissions ? 'md:grid-cols-2' : ''} gap-4 items-start`}>
                    <div className="bg-[#0B0B0D] border border-white/[0.08] rounded-2xl p-4 space-y-2.5">
                      <div className="text-sm font-bold text-[#FAFAFA]">
                        {caps.allowStaffCommissions
                          ? 'Comisiones por Barbero / Silla'
                          : 'Desglose por Barbero / Silla'}
                      </div>
                      <div className="divide-y divide-white/[0.06] text-xs">
                        {cashSummary.staffBreakdown.map((st) => (
                          <div
                            key={st.staffId}
                            className="py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-[#FAFAFA]">{st.displayName}</span>
                                {st.canCollect && (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
                                    Socio · cobro aparte
                                  </span>
                                )}
                              </div>
                              <div className="text-[#9A9AA3]">
                                {st.servicesCount === 1 ? '1 cobro' : `${st.servicesCount} cobros`} •{' '}
                                {st.canCollect
                                  ? 'Cobro independiente'
                                  : `Esquema ${st.commissionPct}%`}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              {st.canCollect ? (
                                <>
                                  <div className="font-bold text-amber-300">
                                    ${st.grossInMxn} aparte
                                  </div>
                                  <div className="text-[#9A9AA3]">
                                    No suma a cajón principal
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div className="font-bold text-[#FAFAFA]">
                                    ${st.grossInMxn} bruto
                                  </div>
                                  <div className="text-emerald-300 font-semibold">
                                    Barbero: ${st.commissionPayableMxn} • Local: ${st.shopRetainedMxn}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {caps.allowStaffCommissions && (
                      <div className="bg-[#0B0B0D] border border-white/[0.08] rounded-2xl p-4 space-y-2.5">
                        <div className="text-sm font-bold text-[#FAFAFA]">
                          Productos más vendidos
                        </div>
                        {cashSummary.topProducts.length === 0 ? (
                          <div className="text-xs text-[#9A9AA3] py-3">
                            Aún no se registran ventas de productos en este periodo.
                          </div>
                        ) : (
                          <div className="divide-y divide-white/[0.06] text-xs">
                            {cashSummary.topProducts.map((tp) => (
                              <div key={tp.name} className="py-2 flex justify-between gap-2">
                                <span className="font-semibold text-[#FAFAFA]">
                                  {tp.name} ({tp.qtySold} pzas)
                                </span>
                                <span className="font-bold text-emerald-300">
                                  ${tp.revenueMxn} MXN
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* BLOCK 3: Movements List (split when partner movements exist) */}
          <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-[#FAFAFA]">
                Movimientos ({displayedMovements.length})
              </div>
              {partnerMovements.length > 0 && (
                <div className="inline-flex p-0.5 rounded-full bg-[#0B0B0D] border border-white/[0.08] text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setMovementsScope('MAIN')}
                    className={`px-3 py-1 rounded-full transition ${
                      movementsScope === 'MAIN'
                        ? 'bg-[#FFFFFF] text-[#0B0B0D] font-bold'
                        : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
                    }`}
                  >
                    Cajón principal ({mainMovements.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementsScope('PARTNERS')}
                    className={`px-3 py-1 rounded-full transition ${
                      movementsScope === 'PARTNERS'
                        ? 'bg-amber-500/20 text-amber-300 font-bold'
                        : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
                    }`}
                  >
                    Socios aparte ({partnerMovements.length})
                  </button>
                </div>
              )}
            </div>
            {displayedMovements.length === 0 ? (
              <div className="text-xs text-[#9A9AA3] py-4 text-center">
                {movementsScope === 'PARTNERS' && partnerMovements.length > 0
                  ? 'Sin movimientos de socios independientes en este rango.'
                  : 'Aún no hay movimientos en este rango. Cobra una cita o usa Cobro Rápido arriba.'}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {displayedMovements.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-[#FAFAFA] truncate">{m.concept}</div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9A9AA3]">
                        <span>
                          {m.type === 'IN' ? 'Cobrado' : 'Registrado'} {m.localDate}
                          {m.occurredTimeGdl ? ` ${formatTime12(m.occurredTimeGdl)}` : ''}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[#D4D4D8] font-medium">
                          {CASH_CATEGORY_LABELS[m.category] || m.category}
                        </span>
                        {m.staffCanCollect && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
                            Socio · cobro aparte
                          </span>
                        )}
                        {m.staffName && <span>• {m.staffName}</span>}
                        <span>• {PAYMENT_METHOD_LABELS[m.paymentMethod] || 'Efectivo'}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-bold text-sm ${
                          m.type === 'IN'
                            ? m.staffCanCollect
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                            : 'text-red-300'
                        }`}
                      >
                        {m.type === 'IN' ? '+' : '-'}${m.amountMxn}
                      </span>
                      {m.localDate === overview.todayGdl && (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              variant: 'danger',
                              title: '¿Eliminar movimiento de caja?',
                              summaryItems: [
                                { label: 'Concepto', value: m.concept },
                                {
                                  label: 'Monto',
                                  value: `${m.type === 'IN' ? '+' : '-'}$${m.amountMxn} MXN`
                                }
                              ],
                              warningText:
                                'Se eliminará este registro del resumen de Caja del día. Esta acción es permanente.',
                              confirmLabel: 'Eliminar movimiento',
                              action: () => deleteCashMovement(m.id)
                            })
                          }
                          className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-red-300 hover:bg-red-950/40 transition"
                          title="Borrar movimiento de hoy"
                          aria-label={`Borrar ${m.concept}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {overview.shop.planTier === 'FREE' && (
            <div className="p-4 rounded-2xl bg-[#141417] border border-white/[0.08] text-xs text-[#9A9AA3] flex flex-wrap items-center justify-between gap-3">
              <span>
                Esta semana llevas <strong>{cashSummary.weekMovementsCount}</strong> movimiento
                {cashSummary.weekMovementsCount === 1 ? '' : 's'}. Desbloquea resumen de 7 días y
                Tienda en <strong className="text-[#FAFAFA]">Plan Básico ($50 MXN/mes)</strong>.
              </span>
              <button
                type="button"
                onClick={() => openSettings('TEAM')}
                className="min-h-[44px] px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] font-bold transition"
              >
                Ver planes
              </button>
            </div>
          )}
        </div>
        );
      })()}

      {/* ROUTE: /panel/tienda (Productos + Stock) */}
      {isStoreRoute && (
        <div className="space-y-5">
          {caps.maxProducts <= 0 ? (
            <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-6 text-center space-y-3">
              <ShoppingBag className="w-8 h-8 text-amber-300 mx-auto" />
              <h2 className="text-base font-bold text-[#FAFAFA]">
                Vitrina de Productos y Ventas en Caja ("Mi Tienda")
              </h2>
              <p className="text-xs text-[#9A9AA3] max-w-lg mx-auto">
                Sube tus ceras, geles, pomadas y aceites para que tus clientes los aparten al agendar
                cita y aparezcan en 1 clic en tu Caja del Día. Disponible desde{' '}
                <strong className="text-[#FAFAFA]">Plan Básico ($50/mes • hasta 5 productos)</strong>{' '}
                y{' '}
                <strong className="text-[#FAFAFA]">
                  Plan Pro ($150/mes • ilimitados + control automático de stock)
                </strong>
                .
              </p>
              <button
                type="button"
                onClick={() => openSettings('TEAM')}
                className="min-h-[48px] px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
              >
                Ver cómo subir a Plan Básico o Pro
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                <form
                  onSubmit={addProduct}
                  className="md:col-span-5 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3 h-fit"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#FAFAFA] flex items-center gap-1.5">
                      <Plus className="w-4 h-4" /> Nuevo producto en tienda
                    </h2>
                    <span className="text-[11px] font-semibold text-[#9A9AA3]">
                      {caps.maxProducts >= 900
                        ? `${activeProducts.length} ${activeProducts.length === 1 ? 'producto' : 'productos'} · Ilimitados`
                        : `${activeProducts.length} / ${caps.maxProducts}`}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                      Foto cuadrada (Se optimiza automáticamente)
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-xs font-semibold text-[#FAFAFA] cursor-pointer hover:border-white/[0.25] transition">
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
                          className="w-11 h-11 rounded-lg object-cover border border-white/[0.12]"
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                      Nombre del producto
                    </label>
                    <input
                      type="text"
                      required
                      value={prodName}
                      onChange={(e) => setProdName(e.target.value)}
                      placeholder="Ej. Cera Mate Fijación Fuerte"
                      className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                        Categoría
                      </label>
                      <div className="relative">
                        <select
                          value={prodCategory}
                          onChange={(e) => setProdCategory(e.target.value)}
                          className="w-full min-h-[48px] appearance-none pl-3 pr-9 rounded-xl border border-white/[0.10] text-xs sm:text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                        >
                          {Object.entries(PRODUCT_CAT_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                        <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                        Precio Venta (MXN)
                      </label>
                      <input
                        type="number"
                        required
                        min={0}
                        value={prodPrice}
                        onChange={(e) => setProdPrice(e.target.value)}
                        placeholder="Ej. 140"
                        className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA] placeholder:font-normal placeholder:text-[#9A9AA3]/60"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                      Descripción corta (visible al cliente)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={280}
                      value={prodDesc}
                      onChange={(e) => setProdDesc(e.target.value)}
                      placeholder="Ej. Acabado mate sin brillo, fijación todo el día para fade o crop. (Opcional)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 resize-none"
                    />
                  </div>

                  {caps.allowInventory && (
                    <div className="p-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-2.5 text-xs">
                      <label className="flex items-center justify-between gap-2 min-h-[36px] font-semibold text-[#FAFAFA] cursor-pointer">
                        <span>Controlar inventario automático</span>
                        <input
                          type="checkbox"
                          checked={prodTrackInv}
                          onChange={(e) => setProdTrackInv(e.target.checked)}
                          className="w-4 h-4 accent-[#FFFFFF]"
                        />
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] text-[#9A9AA3] mb-1">Piezas hoy</label>
                          <input
                            type="number"
                            min={0}
                            disabled={!prodTrackInv}
                            value={prodStockQty}
                            onChange={(e) => setProdStockQty(e.target.value)}
                            placeholder="Ej. 6"
                            className="w-full min-h-[44px] px-2.5 rounded-xl border border-white/[0.10] bg-[#141417] font-bold text-[#FAFAFA] placeholder:font-normal placeholder:text-[#9A9AA3]/60"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#9A9AA3] mb-1">Alerta en</label>
                          <input
                            type="number"
                            min={0}
                            disabled={!prodTrackInv}
                            value={prodLowAlert}
                            onChange={(e) => setProdLowAlert(Number(e.target.value))}
                            className="w-full min-h-[44px] px-2.5 rounded-xl border border-white/[0.10] bg-[#141417] text-[#FAFAFA]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#9A9AA3] mb-1">Costo ($)</label>
                          <input
                            type="number"
                            min={0}
                            value={prodCost}
                            onChange={(e) => setProdCost(e.target.value)}
                            placeholder="Opcional"
                            className="w-full min-h-[44px] px-2.5 rounded-xl border border-white/[0.10] bg-[#141417] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
                  >
                    Guardar producto
                  </button>
                </form>

                {/* Active & Archived Products List */}
                <div className="md:col-span-7 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#FAFAFA]">
                      Productos en mostrador ({activeProducts.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => openMainTab('CASH')}
                      className="min-h-[36px] text-xs font-bold text-[#FAFAFA] hover:underline"
                    >
                      Ir a vender en Caja →
                    </button>
                  </div>

                  {activeProducts.length === 0 ? (
                    <div className="p-5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-xs text-[#9A9AA3] text-center">
                      Aún no agregas productos. Registra ceras, geles o aceites para venderlos en 1
                      clic desde Caja.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {activeProducts.map((p) => (
                        <div
                          key={p.id}
                          className="p-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {p.imageUrl ? (
                              <img
                                src={p.imageUrl}
                                alt={p.name}
                                className="w-12 h-12 rounded-lg object-cover border border-white/[0.08] bg-[#141417] shrink-0 block"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-lg bg-[#141417] border border-white/[0.08] text-[#9A9AA3] flex items-center justify-center shrink-0">
                                <ShoppingBag className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-[#FAFAFA] truncate">
                                {p.name}
                              </div>
                              <div className="text-[#9A9AA3]">
                                ${p.priceMxn} MXN • {PRODUCT_CAT_LABELS[p.category] || p.category}
                                {p.costMxn !== null && ` • Ganancia: $${p.priceMxn - p.costMxn}`}
                              </div>
                              {p.description && (
                                <div className="text-[11px] text-[#9A9AA3] line-clamp-1 mt-0.5">
                                  {p.description}
                                </div>
                              )}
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
                              <div className="inline-flex items-center gap-1 border border-white/[0.12] rounded-xl p-0.5 bg-[#141417]">
                                <button
                                  type="button"
                                  aria-label={`Restar stock de ${p.name}`}
                                  onClick={() => void adjustProductStock(p.id, -1)}
                                  className="min-w-[44px] min-h-[44px] rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#FAFAFA] font-bold inline-flex items-center justify-center"
                                >
                                  -
                                </button>
                                <span className="min-w-[28px] text-center font-bold text-[#FAFAFA]">
                                  {p.stockQty}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Sumar stock de ${p.name}`}
                                  onClick={() => void adjustProductStock(p.id, 1)}
                                  className="min-w-[44px] min-h-[44px] rounded-lg bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] font-bold inline-flex items-center justify-center"
                                >
                                  +
                                </button>
                              </div>
                            )}
                            <button
                              type="button"
                              aria-label={`Editar ${p.name}`}
                              title="Editar producto"
                              onClick={() =>
                                setEditingProduct({
                                  id: p.id,
                                  name: p.name,
                                  category: p.category,
                                  description: p.description || '',
                                  imageUrl: p.imageUrl || '',
                                  priceMxn: p.priceMxn,
                                  costMxn: p.costMxn !== null ? String(p.costMxn) : '',
                                  trackInventory: p.trackInventory,
                                  stockQty: p.stockQty,
                                  lowStockAlert: p.lowStockAlert,
                                  isActive: p.isActive
                                })
                              }
                              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06]"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Eliminar ${p.name}`}
                              onClick={() => {
                                const summaryItems: ConfirmSummaryItem[] = [
                                  { label: 'Producto', value: p.name },
                                  { label: 'Precio', value: `$${p.priceMxn} MXN` }
                                ];
                                if (p.trackInventory) {
                                  summaryItems.push({
                                    label: 'Stock',
                                    value: `${p.stockQty} pzas`
                                  });
                                }
                                setPendingConfirm({
                                  variant: 'danger',
                                  title: '¿Eliminar producto?',
                                  summaryItems,
                                  warningText:
                                    'Se perderá su stock y precio de catálogo, y dejará de estar disponible en Mi Tienda y Caja. Esta acción es permanente.',
                                  confirmLabel: 'Eliminar producto',
                                  action: () => deleteProduct(p.id)
                                });
                              }}
                              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-red-300 hover:bg-red-950/40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {products.some((p) => !p.isActive) && (
                    <div className="pt-3 border-t border-white/[0.08] space-y-2">
                      <div className="text-[11px] font-bold text-[#9A9AA3] uppercase">
                        Productos pausados
                      </div>
                      {products
                        .filter((p) => !p.isActive)
                        .map((p) => (
                          <div
                            key={p.id}
                            className="p-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08] flex justify-between items-center text-xs gap-2"
                          >
                            <span className="font-semibold text-[#9A9AA3]">
                              {p.name} (${p.priceMxn})
                            </span>
                            <button
                              type="button"
                              onClick={() => void reactivateProduct(p.id)}
                              className="min-h-[44px] px-4 rounded-full bg-[#141417] border border-white/[0.12] hover:border-white/[0.25] text-[#FAFAFA] font-semibold"
                            >
                              Reactivar
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ROUTE: /panel/promociones (Combos y Promociones) */}
      {isPromosRoute && (
        <div className="space-y-5">
          {!caps.allowPromotions ? (
            <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-6 text-center space-y-3">
              <Sparkles className="w-8 h-8 text-amber-300 mx-auto" />
              <h2 className="text-base font-bold text-[#FAFAFA]">
                Promociones y Combos (Plan Pro)
              </h2>
              <p className="text-xs text-[#9A9AA3] max-w-lg mx-auto">
                Crea combos de servicio + producto con precio especial para aumentar tu ticket
                promedio y mostrarlos en tu página pública y Caja. Exclusivo de{' '}
                <strong className="text-[#FAFAFA]">Plan Pro ($150/mes)</strong>.
              </p>
              <button
                type="button"
                onClick={() => openSettings('TEAM')}
                className="min-h-[48px] px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
              >
                Ver cómo subir a Plan Pro
              </button>
            </div>
          ) : (
            (() => {
              const selectedPromoService = services.find((s) => s.id === promoServiceId) || null;
              const selectedPromoProduct = promoProductId
                ? products.find((p) => p.id === promoProductId) || null
                : null;
              const promoRegularPrice = Number(
                (
                  (selectedPromoService?.priceMxn || 0) + (selectedPromoProduct?.priceMxn || 0)
                ).toFixed(2)
              );
              const trimmedPromoPrice = promoPrice.trim();
              const parsedPromoPrice = trimmedPromoPrice === '' ? NaN : Number(trimmedPromoPrice);
              const isPromoPriceValidNumber =
                trimmedPromoPrice !== '' &&
                Number.isFinite(parsedPromoPrice) &&
                parsedPromoPrice > 0;
              const promoSavings = isPromoPriceValidNumber
                ? Number((promoRegularPrice - parsedPromoPrice).toFixed(2))
                : null;
              const isPromoPriceTooHigh =
                isPromoPriceValidNumber &&
                promoRegularPrice > 0 &&
                parsedPromoPrice >= promoRegularPrice;

              return (
                <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h2 className="text-sm font-bold text-[#FAFAFA] flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-300" /> Promociones y Combos
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <form onSubmit={addPromotion} className="lg:col-span-5 space-y-3 text-xs">
                      {editingPromoId && (
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-950/40 border border-amber-700/60 text-amber-200">
                          <span className="font-semibold">Editando promoción</span>
                          <button
                            type="button"
                            onClick={resetPromoForm}
                            className="text-xs font-semibold underline underline-offset-2 text-amber-100 hover:text-white"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="promo-title"
                          className="block text-xs font-medium text-[#9A9AA3] mb-1"
                        >
                          Nombre de la promoción
                        </label>
                        <input
                          id="promo-title"
                          type="text"
                          required
                          value={promoTitle}
                          onChange={(e) => {
                            setPromoTitle(e.target.value);
                            setPromoFormError('');
                          }}
                          placeholder="Ej. Combo Corte + Barba + Cera"
                          className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] bg-[#0B0B0D] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="promo-service"
                          className="block text-xs font-medium text-[#9A9AA3] mb-1"
                        >
                          Servicio incluido
                        </label>
                        <div className="relative">
                          <select
                            id="promo-service"
                            value={promoServiceId}
                            onChange={(e) => {
                              setPromoServiceId(e.target.value);
                              setPromoFormError('');
                            }}
                            className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.10] bg-[#0B0B0D] text-sm text-[#FAFAFA]"
                          >
                            {services
                              .filter((s) => s.isActive || s.id === promoServiceId)
                              .map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} (${s.priceMxn} MXN)
                                </option>
                              ))}
                          </select>
                          <ChevronDown
                            aria-hidden="true"
                            className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="promo-product"
                          className="block text-xs font-medium text-[#9A9AA3] mb-1"
                        >
                          Producto incluido (opcional)
                        </label>
                        <div className="relative">
                          <select
                            id="promo-product"
                            value={promoProductId}
                            onChange={(e) => {
                              setPromoProductId(e.target.value);
                              setPromoFormError('');
                            }}
                            className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.10] bg-[#0B0B0D] text-sm text-[#FAFAFA]"
                          >
                            <option value="">Ninguno (solo descuento en servicio)</option>
                            {products
                              .filter((p) => p.isActive || p.id === promoProductId)
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} (${p.priceMxn} MXN)
                                </option>
                              ))}
                          </select>
                          <ChevronDown
                            aria-hidden="true"
                            className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label
                            htmlFor="promo-price"
                            className="block text-xs font-medium text-[#9A9AA3] mb-1"
                          >
                            Precio del combo (MXN)
                          </label>
                          <input
                            id="promo-price"
                            type="number"
                            inputMode="decimal"
                            required
                            min={1}
                            step="any"
                            value={promoPrice}
                            onChange={(e) => {
                              setPromoPrice(e.target.value);
                              setPromoFormError('');
                            }}
                            placeholder="Ej. 250"
                            className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA] placeholder:font-normal placeholder:text-[#9A9AA3]/60"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="promo-until"
                            className="block text-xs font-medium text-[#9A9AA3] mb-1"
                          >
                            Vigente hasta (opcional)
                          </label>
                          <input
                            id="promo-until"
                            type="date"
                            value={promoUntil}
                            onChange={(e) => setPromoUntil(e.target.value)}
                            className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                          />
                          <p className="mt-1 text-[11px] text-[#9A9AA3]">
                            Fecha de vencimiento (déjalo vacío si no caduca)
                          </p>
                        </div>
                      </div>

                      {promoRegularPrice > 0 &&
                        (isPromoPriceTooHigh ? (
                          <div
                            role="alert"
                            className="px-3 py-2.5 rounded-xl bg-red-950/50 border border-red-700/60 text-xs text-red-200 font-medium"
                          >
                            Precio regular: ${promoRegularPrice} MXN · El precio del combo debe ser
                            menor al precio regular.
                          </div>
                        ) : isPromoPriceValidNumber && promoSavings !== null ? (
                          <div className="px-3 py-2.5 rounded-xl bg-emerald-950/40 border border-emerald-700/50 text-xs text-emerald-200 font-medium">
                            Precio regular: ${promoRegularPrice} MXN · Ahorro: ${promoSavings} MXN
                          </div>
                        ) : trimmedPromoPrice !== '' ? (
                          <div
                            role="alert"
                            className="px-3 py-2.5 rounded-xl bg-red-950/50 border border-red-700/60 text-xs text-red-200 font-medium"
                          >
                            Precio regular: ${promoRegularPrice} MXN · Ingresa un precio válido
                            mayor a $0 MXN.
                          </div>
                        ) : (
                          <div className="px-3 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-xs text-[#9A9AA3]">
                            Precio regular: <strong className="text-[#FAFAFA]">${promoRegularPrice} MXN</strong> · Ingresa un precio menor para ver el ahorro
                          </div>
                        ))}

                      {promoFormError && !isPromoPriceTooHigh && (
                        <p role="alert" className="text-xs text-red-300 font-medium">
                          {promoFormError}
                        </p>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          className="flex-1 min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
                        >
                          {editingPromoId ? 'Guardar cambios' : 'Crear combo promocional'}
                        </button>
                        {editingPromoId && (
                          <button
                            type="button"
                            onClick={resetPromoForm}
                            className="min-h-[48px] px-4 rounded-full border border-white/[0.12] text-[#FAFAFA] hover:bg-white/[0.06] text-xs font-semibold transition"
                          >
                            Cancelar edición
                          </button>
                        )}
                      </div>
                    </form>

                    <div className="lg:col-span-7 space-y-2 text-xs">
                      {promotions.length === 0 ? (
                        <div className="p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-[#9A9AA3]">
                          Aún no creas combos. Combina un servicio + cera o gel a precio especial.
                        </div>
                      ) : (
                        promotions.map((pr) => (
                          <div
                            key={pr.id}
                            className={`p-3 rounded-xl border flex justify-between items-center gap-3 ${
                              editingPromoId === pr.id
                                ? 'border-amber-400 bg-amber-950/55'
                                : 'border-amber-700/60 bg-amber-950/35'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-[#FAFAFA] truncate">{pr.title}</div>
                              <div className="text-[#9A9AA3]">
                                {pr.serviceName}
                                {pr.includedProductName ? ` + ${pr.includedProductName}` : ''} •{' '}
                                <span className="line-through">${pr.regularPriceMxn}</span>{' '}
                                <strong className="text-emerald-300">${pr.promoPriceMxn}</strong>
                                {pr.validUntil ? ` · Vigente hasta ${pr.validUntil}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={`Editar promoción ${pr.title}`}
                                title="Editar promoción"
                                onClick={() => startEditPromotion(pr)}
                                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06]"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Eliminar promoción ${pr.title}`}
                                onClick={() =>
                                  setPendingConfirm({
                                    variant: 'danger',
                                    title: '¿Eliminar promoción?',
                                    summaryItems: [
                                      { label: 'Promoción', value: pr.title },
                                      { label: 'Precio promo', value: `$${pr.promoPriceMxn} MXN` }
                                    ],
                                    warningText:
                                      'Esta promoción dejará de aplicar el descuento en tu perfil público y en Caja. Esta acción es permanente.',
                                    confirmLabel: 'Eliminar promoción',
                                    action: () => deletePromotion(pr.id)
                                  })
                                }
                                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-red-300 hover:bg-red-950/40"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* TAB 4: AJUSTES (Sub-tabs: Servicios, Equipo y Plan, Horarios, Perfil y QR) */}
      {isSettingsRoute && (
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Subsecciones de Ajustes"
            className="flex gap-2 overflow-x-auto pb-1"
          >
            {(
              [
                { id: 'SERVICES' as const, label: 'Servicios', icon: Scissors },
                { id: 'TEAM' as const, label: 'Equipo y Plan', icon: Users },
                { id: 'SCHEDULES' as const, label: 'Horarios', icon: Clock },
                { id: 'QR' as const, label: 'Perfil y QR', icon: QrCode }
              ] as const
            ).map((st) => {
              const Icon = st.icon;
              const active = settingsTab === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSettingsTab(st.id)}
                  className={`min-h-[44px] px-4 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap border transition inline-flex items-center gap-1.5 shrink-0 ${
                    active
                      ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF] font-bold'
                      : 'bg-[#141417] text-[#9A9AA3] border-white/[0.08] hover:text-[#FAFAFA] hover:border-white/[0.20]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>

      {/* SUB-TAB: SERVICES */}
      {settingsTab === 'SERVICES' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <form
            onSubmit={addService}
            className="md:col-span-5 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3 h-fit"
          >
            <h2 className="text-sm font-bold text-[#FAFAFA] flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Agregar servicio nuevo
            </h2>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                Nombre del servicio
              </label>
              <input
                type="text"
                required
                value={newSvcName}
                onChange={(e) => setNewSvcName(e.target.value)}
                placeholder="Ej. Fade + Ceja con navaja"
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                Descripción (opcional)
              </label>
              <input
                type="text"
                maxLength={240}
                value={newSvcDesc}
                onChange={(e) => setNewSvcDesc(e.target.value)}
                placeholder="Ej. Incluye toalla caliente y navaja"
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                  Duración (min)
                </label>
                <div className="relative">
                  <select
                    value={newSvcDuration}
                    onChange={(e) => setNewSvcDuration(Number(e.target.value))}
                    className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                  >
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                    <option value={60}>60 min</option>
                    <option value={90}>90 min</option>
                  </select>
                  <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                  Precio (MXN)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={newSvcPrice}
                  onChange={(e) => setNewSvcPrice(e.target.value)}
                  placeholder="Ej. 150"
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA] placeholder:font-normal placeholder:text-[#9A9AA3]/60"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
            >
              Guardar servicio
            </button>
          </form>

          <div className="md:col-span-7 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <div className="space-y-2.5">
              <h2 className="text-sm font-bold text-[#FAFAFA]">Catálogo actual</h2>
              {services.filter((s) => s.isActive).length === 0 ? (
                <div className="p-4 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-xs text-[#9A9AA3]">
                  No tienes servicios activos visibles al público. Agrega uno nuevo o reactiva alguno
                  abajo.
                </div>
              ) : (
                services
                  .filter((s) => s.isActive)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-[#FAFAFA]">{s.name}</div>
                        {s.description && (
                          <div className="text-[#9A9AA3] text-[11px] truncate">{s.description}</div>
                        )}
                        <div className="text-[#9A9AA3]">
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
                          className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06]"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              variant: 'danger',
                              title: '¿Eliminar servicio?',
                              summaryItems: [
                                { label: 'Servicio', value: s.name },
                                { label: 'Duración', value: `${s.durationMin} min` },
                                { label: 'Precio', value: `$${s.priceMxn} MXN` }
                              ],
                              warningText:
                                'Este servicio ya no aparecerá en tu agenda ni en tu perfil público para nuevas citas. Esta acción es permanente.',
                              confirmLabel: 'Eliminar servicio',
                              action: () => deleteService(s.id)
                            })
                          }
                          aria-label={`Eliminar ${s.name}`}
                          title="Eliminar servicio"
                          className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-red-300 hover:bg-red-950/40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>

            {services.some((s) => !s.isActive) && (
              <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                <h3 className="text-xs font-bold text-[#9A9AA3] uppercase tracking-wide">
                  Servicios pausados / archivados
                </h3>
                {services
                  .filter((s) => !s.isActive)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-xl border border-white/[0.08] bg-[#0B0B0D] flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="opacity-75 min-w-0">
                        <div className="font-bold text-sm text-[#FAFAFA]">{s.name}</div>
                        <div className="text-[#9A9AA3]">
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
                          className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06]"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void reactivateService(s.id)}
                          className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-[#141417] border border-white/[0.12] hover:border-white/[0.25] text-[#FAFAFA] font-semibold"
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

      {/* SUB-TAB: TEAM (/silla) & PLANS ($0 / $50 / $150) */}
      {settingsTab === 'TEAM' && (
        <div className="space-y-5">
          {/* Staff / Chairs */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            <form
              onSubmit={addStaffMember}
              className="md:col-span-5 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3 h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#FAFAFA] flex items-center gap-1.5">
                  <Users className="w-4 h-4" /> Barberos / Sillas
                </h2>
                <span className="text-[11px] font-semibold text-[#9A9AA3]">
                  {(() => {
                    const activeChairs = staffList.filter((s) => s.isActive).length;
                    return caps.maxStaff >= 900
                      ? `${activeChairs} ${activeChairs === 1 ? 'silla' : 'sillas'} · Ilimitadas`
                      : `${activeChairs} / ${caps.maxStaff}`;
                  })()}
                </span>
              </div>
              <p className="text-xs text-[#9A9AA3]">
                Cada silla secundaria puede iniciar sesión por PIN en{' '}
                <Link
                  to={`/silla?shop=${overview.shop.slug}`}
                  className="font-bold text-[#FAFAFA] hover:text-white underline underline-offset-2 transition"
                >
                  /silla?shop={overview.shop.slug}
                </Link>
                .
              </p>

              <div>
                <label
                  htmlFor="new-staff-name"
                  className="block text-[11px] text-[#9A9AA3] mb-1"
                >
                  Nombre del barbero / silla
                </label>
                <input
                  id="new-staff-name"
                  type="text"
                  required
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  placeholder="Ej. Miguel (Silla 2)"
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-[#9A9AA3] mb-1">
                    PIN acceso /silla (4-6 díg.)
                  </label>
                  <input
                    type="text"
                    value={newStaffPin}
                    onChange={(e) => setNewStaffPin(e.target.value)}
                    placeholder="1234"
                    className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#9A9AA3] mb-1">Comisión (%)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    required
                    min={0}
                    max={100}
                    placeholder="0 - 100"
                    value={newStaffCommInput}
                    onChange={(e) => setNewStaffCommInput(e.target.value.replace(/^0+(?=\d)/, ''))}
                    onBlur={() => {
                      if (newStaffCommInput.trim() === '') setNewStaffCommInput('0');
                    }}
                    className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA] placeholder:font-normal placeholder:text-[#9A9AA3]/60"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2.5 min-h-[40px] text-xs text-[#D4D4D8] font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={newStaffCanCollect}
                  onChange={(e) => setNewStaffCanCollect(e.target.checked)}
                  className="w-4 h-4 accent-[#FFFFFF] shrink-0"
                />
                <span>Socio independiente (puede cobrar en su /silla)</span>
              </label>
              <button
                type="submit"
                className="w-full min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
              >
                + Agregar silla / barbero
              </button>
            </form>

            <div className="md:col-span-7 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#FAFAFA]">Equipo configurado</h2>
              <div className="space-y-2 text-xs">
                {staffList.map((st) => {
                  const isRevealed = Boolean(revealedPins[st.id]);
                  const hasPin = Boolean(st.pinCode);
                  return (
                    <div
                      key={st.id}
                      className="p-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-[#FAFAFA]">{st.displayName}</span>
                          {st.canCollect && !st.isOwnerChair && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
                              Socio · cobro aparte
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#9A9AA3]">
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
                                    className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06]"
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
                                    className="min-h-[36px] inline-flex items-center gap-1 px-2 rounded-lg text-[11px] font-semibold text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06]"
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
                              commissionInput: String(st.commissionPct ?? 0),
                              pinCode: st.pinCode || '',
                              isActive: st.isActive,
                              canCollect: Boolean(st.canCollect) && !st.isOwnerChair
                            })
                          }
                          aria-label={`Editar ${st.displayName}`}
                          title="Editar silla"
                          className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06]"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {!st.isOwnerChair && (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingConfirm({
                                variant: 'danger',
                                title: '¿Eliminar silla / barbero?',
                                summaryItems: [
                                  { label: 'Barbero / Silla', value: st.displayName },
                                  { label: 'Comisión', value: `${st.commissionPct}%` }
                                ],
                                warningText:
                                  'Esta silla perderá su PIN de acceso en /silla y dejará de estar disponible para citas. Esta acción es permanente.',
                                confirmLabel: 'Eliminar silla',
                                action: () => deleteStaffMember(st.id)
                              })
                            }
                            aria-label={`Eliminar ${st.displayName}`}
                            title="Pausar/eliminar silla"
                            className="min-w-[48px] min-h-[48px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-red-300 hover:bg-red-950/40"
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
                <div className="pt-3 border-t border-white/[0.08] space-y-2 text-xs">
                  <div className="font-bold text-[#9A9AA3]">Teléfonos bloqueados anti-spam</div>
                  {blockedPhones.map((bp) => (
                    <div
                      key={bp.phone}
                      className="p-3 rounded-xl bg-red-950/40 border border-red-700/60 flex justify-between items-center gap-2"
                    >
                      <span>{bp.phone}</span>
                      <button
                        type="button"
                        onClick={() => void unblockPhone(bp.phone)}
                        className="min-h-[36px] text-red-300 font-semibold underline"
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
          <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#FAFAFA] flex items-center gap-1.5">
                <Crown className="w-4 h-4 text-[#9A9AA3]" /> Planes Kortea GDL ($0 / $50 / $150 MXN)
              </h2>
              {overview.shop.planExpiresAt && (
                <span className="text-xs text-[#9A9AA3]">
                  Vigencia actual hasta: <strong className="text-[#FAFAFA]">{formatCashDateMx(overview.shop.planExpiresAt)}</strong>
                </span>
              )}
            </div>

            {isLaunchProPromo && (
              <div className="px-3.5 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.10] text-xs text-[#D4D4D8] flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-[#FAFAFA] shrink-0" />
                <span>
                  Plan Pro de lanzamiento · Gratis hasta el 28 de feb. Después eliges Gratis ($0), Básico ($50) o Pro ($150)
                </span>
              </div>
            )}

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
                        ? 'border-white/[0.35] bg-[#1C1C21] text-[#FAFAFA]'
                        : 'border-white/[0.08] bg-[#0B0B0D] text-[#FAFAFA]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm">{card.title}</span>
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FFFFFF] text-[#0B0B0D] text-[10px] font-bold shrink-0">
                            Tu plan actual
                          </span>
                        )}
                      </div>
                      <ul className="space-y-1 text-[#D4D4D8]">
                        {card.bullets.map((b) => (
                          <li key={b} className="flex items-start gap-1.5">
                            <span>•</span>
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {isCurrent && (
                      <div className="min-h-[44px] flex items-center justify-center px-3 rounded-full bg-[#0B0B0D] text-[#9A9AA3] font-bold">
                        ✓ Tu plan actual
                      </div>
                    )}
                    {isIncluded && (
                      <div className="min-h-[44px] flex items-center justify-center px-3 rounded-full bg-white/[0.06] text-[#9A9AA3] font-semibold">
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
                        className="min-h-[48px] flex items-center justify-center px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] font-bold transition"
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

      {/* SUB-TAB: SCHEDULES */}
      {settingsTab === 'SCHEDULES' && (
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-[#FAFAFA]">Horarios habituales de la semana</h2>
            <button
              type="button"
              onClick={saveSchedules}
              className="min-h-[48px] px-5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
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
                  className="p-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex items-center gap-3 min-w-[140px] min-h-[44px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!sc.is_closed}
                        onChange={(e) => {
                          const next = [...schedules];
                          next[idx] = { ...sc, is_closed: !e.target.checked };
                          setSchedules(next);
                        }}
                        className="w-5 h-5 accent-[#FFFFFF]"
                      />
                      <span className="font-bold text-sm text-[#FAFAFA]">
                        {DAY_NAMES_ES[sc.day_of_week]}
                      </span>
                    </label>

                    {sc.is_closed ? (
                      <span className="text-[#9A9AA3] font-medium">Cerrado este día</span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-[#9A9AA3]">Abre:</label>
                        <input
                          type="time"
                          value={sc.open_time}
                          onChange={(e) => {
                            const next = [...schedules];
                            next[idx] = { ...sc, open_time: e.target.value };
                            setSchedules(next);
                          }}
                          className="min-h-[44px] px-3 rounded-xl border border-white/[0.12] bg-[#141417] text-sm text-[#FAFAFA]"
                        />
                        <label className="text-[#9A9AA3]">Cierra:</label>
                        <input
                          type="time"
                          value={sc.close_time}
                          onChange={(e) => {
                            const next = [...schedules];
                            next[idx] = { ...sc, close_time: e.target.value };
                            setSchedules(next);
                          }}
                          className="min-h-[44px] px-3 rounded-xl border border-white/[0.12] bg-[#141417] text-sm text-[#FAFAFA]"
                        />
                      </div>
                    )}
                  </div>

                  {!sc.is_closed && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                      <label className="inline-flex items-center gap-2.5 min-h-[44px] text-[#9A9AA3] font-medium cursor-pointer">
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
                          className="w-4 h-4 accent-[#FFFFFF]"
                        />
                        Hora de comida / descanso
                      </label>

                      {hasBreak && (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-[#9A9AA3]">Comida:</label>
                          <input
                            type="time"
                            value={sc.break_start || '14:00'}
                            onChange={(e) => {
                              const next = [...schedules];
                              next[idx] = { ...sc, break_start: e.target.value };
                              setSchedules(next);
                            }}
                            className="min-h-[44px] px-3 rounded-xl border border-white/[0.12] bg-[#141417] text-sm text-[#FAFAFA]"
                          />
                          <span className="text-[#9A9AA3]">a</span>
                          <input
                            type="time"
                            value={sc.break_end || '15:00'}
                            onChange={(e) => {
                              const next = [...schedules];
                              next[idx] = { ...sc, break_end: e.target.value };
                              setSchedules(next);
                            }}
                            className="min-h-[44px] px-3 rounded-xl border border-white/[0.12] bg-[#141417] text-sm text-[#FAFAFA]"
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

      {/* SUB-TAB: PROFILE & QR */}
      {settingsTab === 'QR' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          <div className="md:col-span-5 space-y-5">
            <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-4 text-center">
              <h2 className="text-sm font-bold text-[#FAFAFA]">Tu Código QR para el Espejo</h2>
              <img
                src={pngQrDataUrl || overview.qr.qrDataUrl}
                alt="Código QR Kortea"
                className="w-48 h-48 mx-auto rounded-xl border border-white/[0.12] p-2 bg-white"
              />
              <div className="text-xs space-y-1 text-[#9A9AA3]">
                {overview.qr.code && (
                  <div>
                    Sticker asignado: <strong className="text-[#FAFAFA]">#{overview.qr.code}</strong> • Escaneos:{' '}
                    <strong className="text-[#FAFAFA]">{overview.qr.scansCount}</strong>
                  </div>
                )}
                <div className="font-mono text-[11px] bg-[#0B0B0D] p-2.5 rounded-xl break-all border border-white/[0.08]">
                  {overview.qr.publicUrl}
                </div>
              </div>
              <a
                href={pngQrDataUrl || overview.qr.qrDataUrl}
                download={`kortea-qr-${overview.shop.slug}.${pngQrDataUrl ? 'png' : 'svg'}`}
                className="inline-flex items-center justify-center gap-1.5 w-full min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
              >
                <Download className="w-4 h-4" /> Descargar imagen QR para imprimir
              </a>
            </div>

            <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#FAFAFA] flex items-center gap-1.5">
                  <Send className="w-4 h-4 text-sky-300" /> Bot de Telegram
                </h2>
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                    overview.shop.telegramConnected
                      ? 'bg-emerald-950/60 text-emerald-300'
                      : 'bg-white/[0.06] text-[#9A9AA3]'
                  }`}
                >
                  {overview.shop.telegramConnected ? 'Conectado' : 'Sin conectar'}
                </span>
              </div>
              <p className="text-xs text-[#9A9AA3]">
                Recibe nuevas citas al instante con botones para <strong className="text-[#FAFAFA]">Aceptar</strong>,{' '}
                <strong className="text-[#FAFAFA]">Mover +30 min</strong> o <strong className="text-[#FAFAFA]">Rechazar</strong> sin abrir el navegador.
              </p>

              {overview.shop.telegramConnected ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={tgBusy}
                      onClick={connectTelegram}
                      className="flex-1 min-h-[44px] px-3 rounded-full border border-white/[0.12] bg-[#0B0B0D] text-xs font-semibold text-[#FAFAFA] hover:border-white/[0.25] transition"
                    >
                      Re-vincular otro chat
                    </button>
                    <button
                      type="button"
                      disabled={tgBusy}
                      onClick={disconnectTelegram}
                      className="min-h-[44px] px-4 rounded-full border border-red-700/60 bg-[#0B0B0D] text-xs font-semibold text-red-300 hover:bg-red-950/40 transition disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-[#0B0B0D]"
                    >
                      Desconectar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={connectTelegram}
                  className="inline-flex items-center justify-center gap-1.5 w-full min-h-[48px] rounded-full bg-sky-600 hover:bg-sky-500 text-[#FFFFFF] text-sm font-bold disabled:opacity-60 transition"
                >
                  <Send className="w-4 h-4" />{' '}
                  {tgBusy ? 'Generando enlace...' : 'Conectar Telegram en 1 clic'}
                </button>
              )}

              <div className="p-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-[11px] text-[#9A9AA3] space-y-1">
                <div className="font-bold text-[#FAFAFA]">Comandos rápidos en el chat:</div>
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
                  <code className="mr-0.5">/cerrar</code>{' '}y{' '}<code className="ml-0.5">/abrir</code> • Cierre de emergencia
                </div>
              </div>
            </div>

            {/* Web Push VAPID Card */}
            <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-bold text-[#FAFAFA] flex items-center gap-1.5">
                  <Bell className="w-4 h-4 text-amber-300" /> Alertas Push en Vivo
                </div>
                <span
                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                    pushSubscribed
                      ? 'bg-emerald-950/60 text-emerald-300'
                      : 'bg-white/[0.06] text-[#9A9AA3]'
                  }`}
                >
                  {pushSubscribed ? 'Activas' : 'Inactivas'}
                </span>
              </div>
              <p className="text-xs text-[#9A9AA3]">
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
                        className="flex-1 min-h-[44px] px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold disabled:opacity-60 transition"
                      >
                        {pushBusy ? 'Enviando...' : 'Probar notificación'}
                      </button>
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={() => void disableOwnerPush()}
                        className="min-h-[44px] px-4 rounded-full border border-red-700/60 bg-[#0B0B0D] text-red-300 hover:bg-red-950/40 text-xs font-semibold inline-flex items-center gap-1 transition"
                      >
                        <BellOff className="w-3.5 h-3.5" /> Desactivar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void enableOwnerPush()}
                      className="w-full min-h-[48px] px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 transition"
                    >
                      <Bell className="w-4 h-4" />
                      {pushBusy ? 'Activando...' : 'Activar notificaciones en este dispositivo'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-[#9A9AA3] bg-[#0B0B0D] border border-white/[0.08] rounded-xl p-3">
                  Instala Kortea en tu pantalla de inicio (Android Chrome o Safari iOS 16.4+) para
                  activar alertas push en segundo plano.
                </div>
              )}
            </div>
          </div>

          <form
            onSubmit={saveProfile}
            className="md:col-span-7 bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3.5"
          >
            <h2 className="text-sm font-bold text-[#FAFAFA]">Datos del negocio</h2>
            <div className="p-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-2.5">
              <div className="text-xs font-bold text-[#FAFAFA]">Logo del negocio</div>
              <div className="flex flex-wrap items-center gap-3.5">
                {profLogoUrl ? (
                  <img
                    src={profLogoUrl}
                    alt={`Logo de ${profName || overview.shop.name}`}
                    className="w-20 h-20 rounded-xl object-cover border border-white/[0.12] bg-[#141417] shrink-0"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="w-20 h-20 rounded-xl border border-white/[0.12] bg-[#141417] text-[#FAFAFA] font-display font-extrabold text-xl flex items-center justify-center shrink-0 tracking-wide"
                  >
                    {getShopInitials(profName || overview.shop.name)}
                  </div>
                )}
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold cursor-pointer transition">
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
                        className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-full border border-red-700/60 bg-red-950/40 text-red-300 hover:bg-red-950 text-xs font-semibold disabled:opacity-60 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Quitar
                      </button>
                    )}
                  </div>
                  <div className="text-[11px] text-[#9A9AA3]">Se optimiza automáticamente</div>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                  Nombre público
                </label>
                <input
                  type="text"
                  required
                  value={profName}
                  onChange={(e) => setProfName(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Giro</label>
                <div className="relative">
                  <select
                    value={profCategory}
                    onChange={(e) => setProfCategory(e.target.value)}
                    className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                  >
                    <option value="BARBERSHOP">Barbería</option>
                    <option value="SALON">Estética / Salón</option>
                    <option value="UNISEX">Unisex</option>
                  </select>
                  <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>
            </div>
            <div className="space-y-2.5 p-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-[#FAFAFA]">
                  Pega el link de tu negocio en Google Maps (opcional)
                </label>
                <button
                  type="button"
                  disabled={geoBusy}
                  onClick={captureShopGps}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] text-[#FAFAFA] text-xs font-semibold disabled:opacity-60 transition"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {geoBusy ? 'Obteniendo GPS...' : 'Usar mi ubicación GPS aquí'}
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  inputMode="url"
                  value={profMapsUrl}
                  onChange={(e) => handleMapsUrlChange(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text').trim();
                    const extracted = extractFirstUrl(pasted);
                    if (extracted && isAllowedGoogleMapsUrl(extracted)) {
                      e.preventDefault();
                      setProfMapsUrl(extracted);
                      void resolveProfileMapsLink(pasted);
                    }
                  }}
                  placeholder="https://maps.app.goo.gl/... o https://www.google.com/maps/..."
                  className="flex-1 min-w-0 min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] bg-[#141417] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                />
                <button
                  type="button"
                  disabled={mapsResolving || !profMapsUrl.trim()}
                  onClick={() => void resolveProfileMapsLink()}
                  className="min-h-[48px] inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold whitespace-nowrap disabled:opacity-50 transition cursor-pointer shrink-0"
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
                  className={`text-[11px] px-3 py-2 rounded-xl border ${
                    mapsStatus.type === 'ok'
                      ? 'text-emerald-300 bg-emerald-950/40 border-emerald-700/50'
                      : 'text-amber-200 bg-amber-950/30 border-amber-700/50'
                  }`}
                >
                  {mapsStatus.text}
                </div>
              )}
              {profLat !== null && profLng !== null ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-300 bg-emerald-950/50 border border-emerald-700/60 px-3 py-2 rounded-xl">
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
                    className="min-h-[32px] text-[#9A9AA3] hover:text-red-300 underline"
                  >
                    Limpiar GPS
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-[#9A9AA3]">
                  Pega el link de Google Maps para rellenar calle, colonia y municipio (y el nombre
                  si está vacío), o usa el botón GPS en tu local.
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Municipio</label>
                <div className="relative">
                  <select
                    value={profMunicipality}
                    onChange={(e) => {
                      setProfMunicipality(e.target.value);
                      const first =
                        ZMG_ZONES.find((z) => z.municipality === e.target.value)?.neighborhoods[0] ||
                        '';
                      setProfNeighborhood(first);
                    }}
                    className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                  >
                    {ZMG_ZONES.map((z) => (
                      <option key={z.municipality} value={z.municipality}>
                        {z.municipality}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Colonia</label>
                <div className="relative">
                  <select
                    value={profNeighborhood}
                    onChange={(e) => setProfNeighborhood(e.target.value)}
                    className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                  >
                    {profNeighborhood && !neighborhoods.includes(profNeighborhood) && (
                      <option value={profNeighborhood}>{profNeighborhood}</option>
                    )}
                    {neighborhoods.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1">Dirección</label>
              <input
                type="text"
                value={profAddress}
                onChange={(e) => setProfAddress(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">WhatsApp</label>
                <input
                  type="tel"
                  value={profPhone}
                  onChange={(e) => setProfPhone(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                  Intervalo de bloques
                </label>
                <div className="relative">
                  <select
                    value={profSlotInterval}
                    onChange={(e) => setProfSlotInterval(Number(e.target.value))}
                    className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                  >
                    <option value={15}>Cada 15 minutos</option>
                    <option value={30}>Cada 30 minutos</option>
                    <option value={60}>Cada 60 minutos</option>
                  </select>
                  <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                  Meta diaria Caja ($ MXN)
                </label>
                <input
                  type="number"
                  min={100}
                  max={500000}
                  step={50}
                  value={profDailyGoal}
                  onChange={(e) => setProfDailyGoal(Number(e.target.value))}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1">
                Descripción breve
              </label>
              <textarea
                rows={2}
                value={profDesc}
                onChange={(e) => setProfDesc(e.target.value)}
                className="w-full min-h-[72px] px-3.5 py-2.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="prof-instagram-url"
                  className="block text-xs font-medium text-[#9A9AA3] mb-1"
                >
                  Instagram (@usuario o link)
                </label>
                <input
                  id="prof-instagram-url"
                  type="text"
                  value={profInstagramUrl}
                  onChange={(e) => setProfInstagramUrl(e.target.value)}
                  placeholder="@mi_barberia"
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#52525B]"
                />
              </div>
              <div>
                <label
                  htmlFor="prof-tiktok-url"
                  className="block text-xs font-medium text-[#9A9AA3] mb-1"
                >
                  TikTok (@usuario o link)
                </label>
                <input
                  id="prof-tiktok-url"
                  type="text"
                  value={profTiktokUrl}
                  onChange={(e) => setProfTiktokUrl(e.target.value)}
                  placeholder="@mi_barberia"
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#52525B]"
                />
              </div>
            </div>

            {/* Galería de trabajos (Básico y Pro) */}
            <div className="p-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="font-bold text-[#FAFAFA]">
                    Galería de trabajos ({profGalleryUrls.length}/6)
                  </div>
                  <p className="text-[11px] text-[#9A9AA3]">
                    Muestra tus mejores cortes o peinados en tu perfil público. Se optimiza
                    automáticamente.
                  </p>
                </div>
                {overview.shop.planTier !== 'FREE' && profGalleryUrls.length < 6 && (
                  <label className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-bold cursor-pointer transition">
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

              {overview.shop.planTier === 'FREE' ? (
                <div className="flex items-center gap-2 text-[11px] text-amber-300 bg-amber-950/40 border border-amber-700/60 rounded-xl px-3 py-2.5">
                  <Lock className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                  <span>
                    Disponible desde <strong>Plan Básico ($50/mes)</strong> y{' '}
                    <strong>Plan Pro ($150/mes)</strong>. Actívalo en la pestaña Equipo y Plan.
                  </span>
                </div>
              ) : profGalleryUrls.length === 0 ? (
                <div className="text-[11px] text-[#9A9AA3] bg-[#141417] border border-dashed border-white/[0.15] rounded-xl p-3 text-center">
                  Aún no subes fotos de trabajos. Agrega hasta 6 fotos para aumentar tus reservas.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {profGalleryUrls.map((url, idx) => (
                    <div
                      key={url}
                      className="relative aspect-square rounded-lg overflow-hidden border border-white/[0.10] bg-[#141417] group"
                    >
                      <img
                        src={url}
                        alt={`Trabajo ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        disabled={galleryUploading}
                        onClick={() =>
                          setPendingConfirm({
                            variant: 'danger',
                            title: '¿Eliminar foto de galería?',
                            summaryItems: [{ label: 'Foto', value: `Trabajo #${idx + 1}` }],
                            warningText:
                              'La foto se eliminará de tu perfil público y los clientes dejarán de verla. Esta acción es permanente.',
                            confirmLabel: 'Eliminar foto',
                            action: () => removeGalleryPhoto(url)
                          })
                        }
                        title="Eliminar foto"
                        aria-label={`Eliminar foto ${idx + 1}`}
                        className="absolute top-1 right-1 min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-md bg-black/75 text-[#FAFAFA] hover:bg-red-600 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-2.5 text-xs">
              <label className="flex items-center justify-between gap-2 min-h-[36px] cursor-pointer">
                <span className="font-bold text-[#FAFAFA]">
                  Tarjeta de Lealtad para clientes (Opcional)
                </span>
                <input
                  type="checkbox"
                  checked={profLoyaltyEnabled}
                  onChange={(e) => setProfLoyaltyEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#FFFFFF]"
                />
              </label>
              <p className="text-[#9A9AA3]">
                Si la activas, tus clientes verán una tarjeta de sellos en "Mis Citas". Si la dejas
                apagada, solo tú verás cuántas veces han venido.
              </p>
              {profLoyaltyEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="block font-medium text-[#9A9AA3] mb-1">
                      Cortes para premio
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={30}
                      value={profLoyaltyTarget}
                      onChange={(e) => setProfLoyaltyTarget(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-white/[0.10] bg-[#141417] text-sm font-bold text-[#FAFAFA]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#9A9AA3] mb-1">
                      Beneficio / Premio
                    </label>
                    <input
                      type="text"
                      value={profLoyaltyReward}
                      onChange={(e) => setProfLoyaltyReward(e.target.value)}
                      placeholder="Ej. 10° corte gratis"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-white/[0.10] bg-[#141417] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full sm:w-auto min-h-[48px] px-6 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
            >
              Guardar perfil
            </button>
          </form>

          <div className="md:col-span-12 bg-[#141417] border border-red-500/20 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <h3 className="text-sm font-bold text-[#FAFAFA] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span>Zona de peligro</span>
              </h3>
              <p className="text-xs text-[#9A9AA3] leading-relaxed">
                Elimina permanentemente tu barbería, perfil, servicios, horarios, sillas, tienda,
                promociones, citas, caja y tu cuenta de dueño. Te enviaremos un código de 6 dígitos
                a tu correo para confirmar.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDeleteShopModalOpen(true)}
              className="min-h-[44px] px-5 rounded-full bg-red-950/50 hover:bg-red-600 border border-red-500/40 hover:border-red-500 text-red-200 hover:text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition shrink-0"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Eliminar mi barbería</span>
            </button>
          </div>
        </div>
      )}
        </div>
      )}

      {/* Modal / Mobile Bottom Sheet: Registrar Gasto Rápido */}
      {expenseModalOpen && (
        <div
          onClick={() => setExpenseModalOpen(false)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-[1px] flex items-end md:items-center justify-center md:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={addExpense}
            className="w-full md:max-w-md bg-[#141417] border border-white/[0.12] rounded-t-3xl md:rounded-2xl p-5 pb-7 md:pb-5 shadow-2xl space-y-3.5 kortea-mobile-sheet"
          >
            <div className="md:hidden w-10 h-1 bg-white/[0.15] rounded-full mx-auto mb-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#FAFAFA]">Registrar Gasto</h3>
              <button
                type="button"
                onClick={() => setExpenseModalOpen(false)}
                aria-label="Cerrar"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-red-950/60 border border-red-700/60 text-xs font-semibold text-red-300">
                {error}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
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
                  className="min-h-[44px] px-3 rounded-xl border border-white/[0.10] bg-[#0B0B0D] hover:border-white/[0.25] text-xs font-semibold text-[#FAFAFA] transition"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value as typeof expCategory)}
                className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
              >
                <option value="SUPPLIES">Insumos (navajas, alcohol, papel)</option>
                <option value="RENT_UTILITIES">Renta / Luz / Agua</option>
                <option value="STAFF_PAY">Pago / Adelanto barbero</option>
                <option value="OTHER_EXPENSE">Otros gastos</option>
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'CASH' as const, label: 'Efectivo' },
                  { id: 'CARD' as const, label: 'Tarjeta' },
                  { id: 'TRANSFER' as const, label: 'Transferencia' }
                ] as const
              ).map((pm) => {
                const active = expMethod === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setExpMethod(pm.id)}
                    className={`min-h-[46px] px-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center transition ${
                      active
                        ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF] font-bold'
                        : 'bg-[#0B0B0D] text-[#9A9AA3] border-white/[0.10] hover:text-[#FAFAFA] hover:border-white/[0.25]'
                    }`}
                  >
                    {pm.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                required
                value={expConcept}
                onChange={(e) => setExpConcept(e.target.value)}
                placeholder="Ej. Caja de navajas y garrafón"
                className="sm:col-span-8 min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
              />
              <input
                type="number"
                required
                min={1}
                value={expAmount || ''}
                onChange={(e) => setExpAmount(Number(e.target.value))}
                placeholder="Monto ($)"
                className="sm:col-span-4 min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 min-h-[48px] px-5 rounded-full bg-red-600 hover:bg-red-500 text-[#FFFFFF] text-sm font-bold transition"
              >
                - Descontar gasto
              </button>
              <button
                type="button"
                onClick={() => setExpenseModalOpen(false)}
                className="min-h-[48px] px-4 rounded-full border border-white/[0.12] text-[#9A9AA3] hover:text-[#FAFAFA] text-sm font-semibold transition"
              >
                Cancelar
              </button>
            </div>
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
            className="w-full md:max-w-md bg-[#141417] border border-white/[0.12] rounded-t-3xl md:rounded-2xl p-5 pb-7 md:pb-5 shadow-2xl space-y-3 text-xs kortea-mobile-sheet"
          >
            <div className="md:hidden w-10 h-1 bg-white/[0.15] rounded-full mx-auto mb-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#FAFAFA]">Editar servicio</h3>
              <button
                type="button"
                onClick={() => setEditingSvc(null)}
                aria-label="Cerrar"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-medium text-[#9A9AA3] mb-1">Nombre</label>
              <input
                type="text"
                required
                value={editingSvc.name}
                onChange={(e) => setEditingSvc({ ...editingSvc, name: e.target.value })}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
              />
            </div>
            <div>
              <label className="block font-medium text-[#9A9AA3] mb-1">Descripción (opcional)</label>
              <input
                type="text"
                value={editingSvc.description}
                onChange={(e) => setEditingSvc({ ...editingSvc, description: e.target.value })}
                placeholder="Ej. Incluye toalla caliente y navaja"
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-[#9A9AA3] mb-1">Duración (min)</label>
                <input
                  type="number"
                  required
                  min={10}
                  max={240}
                  value={editingSvc.durationMin}
                  onChange={(e) =>
                    setEditingSvc({ ...editingSvc, durationMin: Number(e.target.value) })
                  }
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA]"
                />
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {[15, 30, 45, 60, 90].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setEditingSvc({ ...editingSvc, durationMin: m })}
                      className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold ${
                        editingSvc.durationMin === m
                          ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                          : 'bg-[#0B0B0D] text-[#9A9AA3] border-white/[0.10]'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-medium text-[#9A9AA3] mb-1">Precio (MXN)</label>
                <input
                  type="number"
                  required
                  min={0}
                  step="any"
                  value={editingSvc.priceMxn}
                  onChange={(e) =>
                    setEditingSvc({ ...editingSvc, priceMxn: Number(e.target.value) })
                  }
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA]"
                />
              </div>
            </div>
            <label className="flex items-center gap-2.5 min-h-[40px] text-[#9A9AA3] font-medium cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={editingSvc.isActive}
                onChange={(e) => setEditingSvc({ ...editingSvc, isActive: e.target.checked })}
                className="w-4 h-4 accent-[#FFFFFF]"
              />
              Visible al público en mi perfil
            </label>
            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
              >
                Guardar cambios
              </button>
              <button
                type="button"
                onClick={() => setEditingSvc(null)}
                className="min-h-[48px] px-4 rounded-full border border-white/[0.12] text-[#9A9AA3] text-sm font-semibold"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal / Mobile Bottom Sheet: Editar Producto */}
      {editingProduct && (
        <div
          onClick={() => setEditingProduct(null)}
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-[1px] flex items-end md:items-center justify-center md:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveEditedProduct}
            className="w-full md:max-w-md max-h-[90vh] overflow-y-auto bg-[#141417] border border-white/[0.12] rounded-t-3xl md:rounded-2xl p-5 pb-7 md:pb-5 shadow-2xl space-y-3 text-xs kortea-mobile-sheet"
          >
            <div className="md:hidden w-10 h-1 bg-white/[0.15] rounded-full mx-auto mb-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#FAFAFA]">Editar producto</h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                aria-label="Cerrar"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-3">
              {editingProduct.imageUrl ? (
                <img
                  src={editingProduct.imageUrl}
                  alt={editingProduct.name}
                  className="w-14 h-14 rounded-xl object-cover border border-white/[0.12] bg-[#0B0B0D] shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-xl bg-[#0B0B0D] border border-white/[0.12] text-[#9A9AA3] flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-5 h-5" />
                </div>
              )}
              <label className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-xs font-semibold text-[#FAFAFA] cursor-pointer hover:border-white/[0.25] transition">
                <Upload className="w-3.5 h-3.5" />
                {uploadingEditProdImg ? 'Subiendo...' : 'Cambiar foto'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleEditProductPhoto(f);
                  }}
                />
              </label>
            </div>

            <div>
              <label className="block font-medium text-[#9A9AA3] mb-1">Nombre del producto</label>
              <input
                type="text"
                required
                value={editingProduct.name}
                onChange={(e) =>
                  setEditingProduct({ ...editingProduct, name: e.target.value })
                }
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-[#9A9AA3] mb-1">Categoría</label>
                <div className="relative">
                  <select
                    value={editingProduct.category}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, category: e.target.value })
                    }
                    className="w-full min-h-[48px] appearance-none pl-3 pr-9 rounded-xl border border-white/[0.10] text-xs sm:text-sm bg-[#0B0B0D] text-[#FAFAFA]"
                  >
                    {Object.entries(PRODUCT_CAT_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
              </div>
              <div>
                <label className="block font-medium text-[#9A9AA3] mb-1">Precio Venta (MXN)</label>
                <input
                  type="number"
                  required
                  min={0}
                  step="any"
                  value={editingProduct.priceMxn}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, priceMxn: Number(e.target.value) })
                  }
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA]"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#9A9AA3] mb-1">
                Descripción corta (visible al cliente)
              </label>
              <textarea
                rows={2}
                maxLength={280}
                value={editingProduct.description}
                onChange={(e) =>
                  setEditingProduct({ ...editingProduct, description: e.target.value })
                }
                placeholder="Ej. Acabado mate sin brillo, fijación todo el día para fade o crop. (Opcional)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60 resize-none"
              />
            </div>

            {caps.allowInventory && (
              <div className="p-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08] space-y-2.5 text-xs">
                <label className="flex items-center justify-between gap-2 min-h-[36px] font-semibold text-[#FAFAFA] cursor-pointer">
                  <span>Controlar inventario automático</span>
                  <input
                    type="checkbox"
                    checked={editingProduct.trackInventory}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        trackInventory: e.target.checked
                      })
                    }
                    className="w-4 h-4 accent-[#FFFFFF]"
                  />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#9A9AA3] mb-1">Piezas hoy</label>
                    <input
                      type="number"
                      min={0}
                      disabled={!editingProduct.trackInventory}
                      value={editingProduct.stockQty}
                      onChange={(e) =>
                        setEditingProduct({
                          ...editingProduct,
                          stockQty: Number(e.target.value)
                        })
                      }
                      className="w-full min-h-[44px] px-2.5 rounded-xl border border-white/[0.10] bg-[#141417] font-bold text-[#FAFAFA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9A9AA3] mb-1">Alerta en</label>
                    <input
                      type="number"
                      min={0}
                      disabled={!editingProduct.trackInventory}
                      value={editingProduct.lowStockAlert}
                      onChange={(e) =>
                        setEditingProduct({
                          ...editingProduct,
                          lowStockAlert: Number(e.target.value)
                        })
                      }
                      className="w-full min-h-[44px] px-2.5 rounded-xl border border-white/[0.10] bg-[#141417] text-[#FAFAFA]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9A9AA3] mb-1">Costo ($)</label>
                    <input
                      type="number"
                      min={0}
                      value={editingProduct.costMxn}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, costMxn: e.target.value })
                      }
                      placeholder="Opcional"
                      className="w-full min-h-[44px] px-2.5 rounded-xl border border-white/[0.10] bg-[#141417] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
              >
                Guardar cambios
              </button>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="min-h-[48px] px-4 rounded-full border border-white/[0.12] text-[#9A9AA3] text-sm font-semibold"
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
            className="w-full md:max-w-md bg-[#141417] border border-white/[0.12] rounded-t-3xl md:rounded-2xl p-5 pb-7 md:pb-5 shadow-2xl space-y-3 text-xs kortea-mobile-sheet"
          >
            <div className="md:hidden w-10 h-1 bg-white/[0.15] rounded-full mx-auto mb-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#FAFAFA]">Editar silla / barbero</h3>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                aria-label="Cerrar"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#9A9AA3] hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-medium text-[#9A9AA3] mb-1">Nombre visible</label>
              <input
                type="text"
                required
                value={editingStaff.displayName}
                onChange={(e) => setEditingStaff({ ...editingStaff, displayName: e.target.value })}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm bg-[#0B0B0D] text-[#FAFAFA]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-[#9A9AA3] mb-1">Comisión (%)</label>
                <input
                  type="number"
                  inputMode="numeric"
                  required
                  min={0}
                  max={100}
                  placeholder="0 - 100"
                  value={editingStaff.commissionInput}
                  onChange={(e) =>
                    setEditingStaff({
                      ...editingStaff,
                      commissionInput: e.target.value.replace(/^0+(?=\d)/, '')
                    })
                  }
                  onBlur={() => {
                    if (editingStaff.commissionInput.trim() === '') {
                      setEditingStaff((prev) => (prev ? { ...prev, commissionInput: '0' } : prev));
                    }
                  }}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-bold bg-[#0B0B0D] text-[#FAFAFA] placeholder:font-normal placeholder:text-[#9A9AA3]/60"
                />
              </div>
              {!editingStaff.isOwnerChair && (
                <div>
                  <label className="block font-medium text-[#9A9AA3] mb-1">
                    PIN /silla (4-6 díg.)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={editingStaff.pinCode}
                    onChange={(e) => setEditingStaff({ ...editingStaff, pinCode: e.target.value })}
                    placeholder="Ej. 1234"
                    className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.10] text-sm font-mono bg-[#0B0B0D] text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                  />
                </div>
              )}
            </div>
            {!editingStaff.isOwnerChair && (
              <div className="space-y-1 pt-1">
                <label className="flex items-center gap-2.5 min-h-[40px] text-[#9A9AA3] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingStaff.isActive}
                    onChange={(e) => setEditingStaff({ ...editingStaff, isActive: e.target.checked })}
                    className="w-4 h-4 accent-[#FFFFFF]"
                  />
                  Silla activa en agenda
                </label>
                <label className="flex items-center gap-2.5 min-h-[40px] text-[#D4D4D8] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingStaff.canCollect}
                    onChange={(e) =>
                      setEditingStaff({ ...editingStaff, canCollect: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#FFFFFF]"
                  />
                  Socio independiente (puede cobrar en su /silla)
                </label>
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
              >
                Guardar cambios
              </button>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="min-h-[48px] px-4 rounded-full border border-white/[0.12] text-[#9A9AA3] text-sm font-semibold"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mini Modal: Apartado / Bloqueo rápido */}
      {manualModal && (
        <div
          onClick={() => {
            if (!manualBusy) {
              setManualModal(null);
              setManualError('');
            }
          }}
          className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Apartar horario"
            onSubmit={handleCreateManualAppointment}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#141417] border border-white/[0.12] p-5 pb-7 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto text-[#FAFAFA] kortea-mobile-sheet"
          >
            <div className="sm:hidden w-10 h-1 bg-white/[0.15] rounded-full mx-auto -mt-1" />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h2 className="text-base sm:text-lg font-bold text-[#FAFAFA] tracking-tight">
                  Apartar horario
                </h2>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.08] border border-white/[0.12] text-xs font-semibold text-[#FAFAFA] tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-[#9A9AA3]" />
                  {formatDateFriendly(manualModal.date, overview.todayGdl)} · {manualModal.label}
                </span>
              </div>
              <button
                type="button"
                disabled={manualBusy}
                onClick={() => {
                  setManualModal(null);
                  setManualError('');
                }}
                aria-label="Cerrar"
                className="min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06] transition shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label
                htmlFor="manual-client-name"
                className="block text-xs font-semibold text-[#D4D4D8] mb-1.5"
              >
                Nombre de quien apartó
              </label>
              <input
                ref={manualNameInputRef}
                id="manual-client-name"
                type="text"
                autoFocus
                required
                maxLength={80}
                value={manualModal.clientName}
                onChange={(e) => {
                  setManualError('');
                  setManualModal({ ...manualModal, clientName: e.target.value });
                }}
                placeholder="Ej. Juan · WhatsApp o Bloqueo rápido"
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.14] focus:border-white/50 focus:outline-none bg-[#0B0B0D] text-sm font-medium text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
              />
            </div>

            <div>
              <label
                htmlFor="manual-service-select"
                className="block text-xs font-semibold text-[#9A9AA3] mb-1.5"
              >
                Servicio o bloqueo
              </label>
              <div className="relative">
                <select
                  id="manual-service-select"
                  value={manualModal.serviceId}
                  onChange={(e) => setManualModal({ ...manualModal, serviceId: e.target.value })}
                  className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-sm text-[#FAFAFA]"
                >
                  {activeServices.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.durationMin} min · ${s.priceMxn})
                    </option>
                  ))}
                  <option value="__BLOCK__">Solo bloquear 30 min</option>
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2"
                />
              </div>
            </div>

            {activeStaffChairs.length > 1 && (
              <div>
                <label
                  htmlFor="manual-staff-select"
                  className="block text-xs font-semibold text-[#9A9AA3] mb-1.5"
                >
                  Silla / barbero
                </label>
                <div className="relative">
                  <select
                    id="manual-staff-select"
                    value={manualModal.staffId}
                    onChange={(e) => setManualModal({ ...manualModal, staffId: e.target.value })}
                    className="w-full min-h-[48px] appearance-none pl-3.5 pr-9 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-sm text-[#FAFAFA]"
                  >
                    {activeStaffChairs.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.displayName}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none w-4 h-4 text-[#9A9AA3] absolute right-3 top-1/2 -translate-y-1/2"
                  />
                </div>
              </div>
            )}

            <div>
              <button
                type="button"
                onClick={() =>
                  setManualModal({ ...manualModal, showExtras: !manualModal.showExtras })
                }
                className="min-h-[36px] text-xs font-semibold text-[#9A9AA3] hover:text-[#FAFAFA] transition"
              >
                {manualModal.showExtras
                  ? '− Ocultar teléfono y nota'
                  : '+ Teléfono o nota (opcional)'}
              </button>
              {manualModal.showExtras && (
                <div className="mt-2 space-y-2.5">
                  <input
                    type="tel"
                    inputMode="tel"
                    maxLength={15}
                    value={manualModal.clientPhone}
                    onChange={(e) => setManualModal({ ...manualModal, clientPhone: e.target.value })}
                    placeholder="Teléfono (opcional, 10 dígitos)"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                  />
                  <input
                    type="text"
                    maxLength={240}
                    value={manualModal.note}
                    onChange={(e) => setManualModal({ ...manualModal, note: e.target.value })}
                    placeholder="Nota rápida (opcional)"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/[0.12] bg-[#0B0B0D] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3]/60"
                  />
                </div>
              )}
            </div>

            {manualError && (
              <div className="rounded-xl bg-red-950/50 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200">
                {manualError}
              </div>
            )}

            <button
              type="submit"
              disabled={manualBusy}
              className="w-full min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] disabled:opacity-60 active:scale-[0.99] text-[#0B0B0D] text-sm font-bold inline-flex items-center justify-center gap-2 transition"
            >
              {manualBusy && <Loader2 className="w-4 h-4 animate-spin" />}
              Apartar horario
            </button>
          </form>
        </div>
      )}

      {/* Compact Modal: Reagendar / Reasignar */}
      {reschedModal && (() => {
        const appt = reschedModal.appointment;
        const canKeepCurrentTime =
          reschedModal.date === appt.date &&
          Boolean(reschedModal.staffId) &&
          reschedModal.staffId !== (appt.staffId || '') &&
          !reschedSlots.some((s) => s.startTime === appt.startTime);
        const unchanged =
          reschedModal.date === appt.date &&
          reschedModal.time === appt.startTime &&
          (reschedModal.staffId || '') === (appt.staffId || '');
        return (
          <div
            onClick={() => {
              if (!reschedBusy) {
                setReschedModal(null);
                setReschedError('');
              }
            }}
            className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <form
              role="dialog"
              aria-modal="true"
              aria-label="Reagendar cita"
              onSubmit={handleSaveReschedule}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#141417] border border-white/[0.12] p-5 pb-7 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto text-[#FAFAFA] kortea-mobile-sheet"
            >
              <div className="sm:hidden w-10 h-1 bg-white/[0.15] rounded-full mx-auto -mt-1" />
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <h2 className="text-base sm:text-lg font-bold text-[#FAFAFA] tracking-tight">
                    Reagendar cita
                  </h2>
                  <p className="text-xs text-[#9A9AA3] truncate">
                    {appt.clientName} · {formatDateFriendly(appt.date, overview.todayGdl)}{' '}
                    {formatTime12(appt.startTime)} · {appt.staffName}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={reschedBusy}
                  onClick={() => {
                    setReschedModal(null);
                    setReschedError('');
                  }}
                  aria-label="Cerrar"
                  className="min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06] transition shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label
                  htmlFor="resched-date"
                  className="block text-xs font-semibold text-[#D4D4D8] mb-1.5"
                >
                  Nueva fecha
                </label>
                <input
                  id="resched-date"
                  type="date"
                  min={overview.todayGdl}
                  style={{ colorScheme: 'dark' }}
                  value={reschedModal.date}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setReschedModal({ ...reschedModal, date: e.target.value, time: '' });
                  }}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-white/[0.14] bg-[#0B0B0D] text-sm font-semibold text-[#FAFAFA]"
                />
              </div>

              {activeStaffChairs.length > 1 && (
                <div>
                  <span className="block text-xs font-semibold text-[#D4D4D8] mb-1.5">
                    Silla / Barbero
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {activeStaffChairs.map((st) => {
                      const active = reschedModal.staffId === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() =>
                            setReschedModal({ ...reschedModal, staffId: st.id, time: '' })
                          }
                          className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold border transition ${
                            active
                              ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                              : 'bg-[#0B0B0D] text-[#D4D4D8] border-white/[0.12] hover:border-white/[0.3]'
                          }`}
                        >
                          {st.displayName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-[#D4D4D8]">
                  Horarios libres reales
                </span>
                {reschedSlotsLoading ? (
                  <div className="py-5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] flex items-center justify-center gap-2 text-xs text-[#9A9AA3]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Buscando horarios libres...</span>
                  </div>
                ) : reschedSlots.length === 0 && !canKeepCurrentTime ? (
                  <div className="py-4 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-xs text-[#9A9AA3] text-center">
                    {reschedClosedReason === 'PAST_DATE'
                      ? 'No puedes elegir una fecha pasada.'
                      : reschedClosedReason === 'CLOSED_TODAY_OVERRIDE'
                        ? 'Tu agenda está cerrada por el resto de hoy.'
                        : reschedClosedReason === 'SCHEDULE_CLOSED'
                          ? 'Tu negocio no abre este día.'
                          : 'No hay horarios libres para esta fecha y silla.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-0.5">
                    {canKeepCurrentTime && (
                      <button
                        type="button"
                        onClick={() =>
                          setReschedModal({ ...reschedModal, time: appt.startTime })
                        }
                        className={`col-span-3 min-h-[44px] px-3 rounded-xl text-xs font-bold border tabular-nums transition ${
                          reschedModal.time === appt.startTime
                            ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                            : 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.18] hover:border-white/40'
                        }`}
                      >
                        Mantener {formatTime12(appt.startTime)}
                      </button>
                    )}
                    {reschedSlots.map((slot) => {
                      const selected = reschedModal.time === slot.startTime;
                      return (
                        <button
                          key={slot.startTime}
                          type="button"
                          onClick={() =>
                            setReschedModal({ ...reschedModal, time: slot.startTime })
                          }
                          className={`min-h-[44px] px-2.5 rounded-xl text-xs font-bold border tabular-nums transition ${
                            selected
                              ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                              : 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.12] hover:border-white/40'
                          }`}
                        >
                          {slot.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {reschedError && (
                <div className="rounded-xl bg-red-950/50 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-200">
                  {reschedError}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={reschedBusy}
                  onClick={() => {
                    setReschedModal(null);
                    setReschedError('');
                  }}
                  className="min-h-[48px] px-5 rounded-full border border-white/[0.14] text-[#D4D4D8] hover:text-[#FAFAFA] text-sm font-semibold transition"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={reschedBusy || !reschedModal.time || unchanged}
                  className="flex-1 min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] disabled:opacity-40 text-[#0B0B0D] text-sm font-bold inline-flex items-center justify-center gap-2 transition"
                >
                  {reschedBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  Guardar cambio
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      <ConfirmModal
        open={pendingConfirm !== null}
        variant={pendingConfirm?.variant || 'confirm'}
        title={pendingConfirm?.title || ''}
        summaryItems={pendingConfirm?.summaryItems}
        warningText={pendingConfirm?.warningText}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirmar'}
        loading={confirmBusy}
        onConfirm={handleExecuteConfirm}
        onCancel={() => setPendingConfirm(null)}
      />

      <DeleteShopModal
        open={deleteShopModalOpen}
        shopName={overview.shop.name}
        onClose={() => setDeleteShopModalOpen(false)}
        onDeleted={() => {
          try {
            localStorage.removeItem(`kortea_panel_welcome_${overview.shop.id}`);
          } catch {
            // ignore storage errors
          }
          setDeleteShopModalOpen(false);
          clearAllSessions();
          navigate('/', { replace: true });
        }}
      />
    </div>
  );
}
