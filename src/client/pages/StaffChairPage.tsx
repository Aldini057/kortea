import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Check,
  Clock,
  LogOut,
  Scissors,
  Sparkles,
  Trash2,
  UserCheck,
  Wallet,
  X,
  ShoppingBag
} from 'lucide-react';
import {
  apiRequest,
  clearAllSessions,
  formatDateFriendly,
  formatTime12,
  getStaffToken,
  setStaffToken,
  staffApiRequest
} from '../api.js';
import { ConfirmModal, type ConfirmSummaryItem } from '../../components/ConfirmModal.js';

interface ChairOption {
  id: string;
  displayName: string;
  isOwnerChair: boolean;
}

interface StaffAppt {
  id: string;
  clientName: string;
  clientPhone: string;
  clientNotes: string | null;
  date: string;
  startTime: string;
  endTime: string;
  quotedTotalMxn: number;
  status: string;
  proposedStartTime?: string | null;
  serviceName: string;
  serviceDuration: number;
  promoTitle?: string | null;
  reservedProducts?: Array<{
    productId: string;
    productName: string;
    qty: number;
    unitPriceMxn: number;
  }>;
}

interface StaffProduct {
  id: string;
  name: string;
  priceMxn: number;
  trackInventory: boolean;
  stockQty: number;
  outOfStock: boolean;
}

interface StaffService {
  id: string;
  name: string;
  durationMin: number;
  priceMxn: number;
}

interface StaffPromo {
  id: string;
  title: string;
  serviceName: string;
  includedProductName: string | null;
  regularPriceMxn: number;
  promoPriceMxn: number;
}

interface CartItem {
  type: 'service' | 'product' | 'promo';
  id: string;
  name: string;
  price: number;
  qty: number;
}

interface StaffCashSummary {
  date: string;
  period: 'today' | 'week';
  startDate: string;
  endDate: string;
  totalIn: number;
  clientsCount: number;
  byMethod: { CASH: number; TRANSFER: number; CARD: number };
  dailySeries: Array<{ date: string; totalIn: number; movementsCount: number }>;
  movements: Array<{
    id: string;
    appointmentId?: string | null;
    type: 'IN' | 'OUT';
    category: string;
    concept: string;
    amountMxn: number;
    paymentMethod: string;
    occurredAt: string;
    occurredTimeGdl?: string;
    localDate: string;
  }>;
}

interface StaffOverview {
  todayGdl: string;
  selectedDate: string;
  shop: { id: string; slug: string; name: string; planTier: string };
  staff: {
    id: string;
    displayName: string;
    commissionPct: number;
    isOwnerChair: boolean;
    can_collect: number;
    canCollect?: boolean;
  };
  stats: { completedToday: number; grossTodayMxn: number; estimatedCommissionMxn: number };
  products: StaffProduct[];
  services?: StaffService[];
  promotions?: StaffPromo[];
  pendingAppointments: StaffAppt[];
  dayAppointments: StaffAppt[];
}

const METHOD_LABELS: Record<string, string> = {
  CASH: 'Efectivo',
  TRANSFER: 'SPEI',
  CARD: 'Tarjeta'
};

function formatAgendaDateEsMx(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const dateObj = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  return new Intl.DateTimeFormat('es-MX', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(dateObj);
}

function formatChairStatus(status: string): { label: string; className: string } {
  switch (status) {
    case 'CONFIRMED':
      return {
        label: 'Confirmada',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      };
    case 'COMPLETED':
      return {
        label: 'Completada',
        className: 'bg-white/[0.10] text-[#FAFAFA] border-white/[0.16]'
      };
    case 'PENDING':
      return {
        label: 'Pendiente',
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      };
    case 'COUNTER_PROPOSED':
      return {
        label: 'Propuesta',
        className: 'bg-sky-500/15 text-sky-300 border-sky-500/30'
      };
    case 'CANCELLED':
      return {
        label: 'Cancelada',
        className: 'bg-[#141417] text-[#9A9AA3] border-white/[0.10]'
      };
    case 'EXPIRED':
      return {
        label: 'Expirada',
        className: 'bg-[#141417] text-[#9A9AA3] border-white/[0.10]'
      };
    case 'REJECTED':
      return {
        label: 'Rechazada',
        className: 'bg-red-500/15 text-red-300 border-red-500/30'
      };
    case 'NO_SHOW':
      return {
        label: 'No asistió',
        className: 'bg-red-500/15 text-red-300 border-red-500/30'
      };
    default:
      return {
        label: status,
        className: 'bg-[#141417] text-[#9A9AA3] border-white/[0.10]'
      };
  }
}

export function StaffChairPage() {
  const [searchParams] = useSearchParams();
  const [slug, setSlug] = useState(() => searchParams.get('shop') || 'barberia-imperial');
  const [chairs, setChairs] = useState<ChairOption[]>([]);
  const [shopNameHint, setShopNameHint] = useState('');
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [pin, setPin] = useState('');
  const [tokenReady, setTokenReady] = useState(() => Boolean(getStaffToken()));

  const [overview, setOverview] = useState<StaffOverview | null>(null);
  const [selectedDate, setSelectedDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Partner "Mi Caja" states (only used when can_collect === 1)
  const [chairTab, setChairTab] = useState<'AGENDA' | 'CASH'>('AGENDA');
  const [cashPeriod, setCashPeriod] = useState<'today' | 'week'>('today');
  const [staffCash, setStaffCash] = useState<StaffCashSummary | null>(null);
  const [cashCat, setCashCat] = useState<'SERVICE' | 'PRODUCT' | 'PROMO'>('SERVICE');
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartMethod, setCartMethod] = useState<'CASH' | 'CARD' | 'TRANSFER'>('CASH');
  const [cashBusy, setCashBusy] = useState(false);

  // Quick action states
  const [counterId, setCounterId] = useState<string | null>(null);
  const [counterTime, setCounterTime] = useState('18:00');
  const [chargeId, setChargeId] = useState<string | null>(null);
  const [chargeAmount, setChargeAmount] = useState<number>(150);
  const [chargeMethod, setChargeMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');
  const [chargeExtraProducts, setChargeExtraProducts] = useState<
    Array<{ productId: string; name: string; priceMxn: number; qty: number }>
  >([]);
  const [pendingConfirm, setPendingConfirm] = useState<{
    variant: 'danger' | 'confirm';
    title: string;
    summaryItems?: ConfirmSummaryItem[];
    warningText?: string;
    confirmLabel: string;
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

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

  async function lookupChairs(shopSlug: string) {
    if (!shopSlug.trim()) return;
    try {
      const res = await apiRequest<{
        shop: { name: string; effectivePlanTier: string };
        chairs: ChairOption[];
      }>(`/api/staff/shop-chairs?slug=${encodeURIComponent(shopSlug.trim())}`);
      setShopNameHint(res.shop.name);
      setChairs(res.chairs);
      if (res.chairs[0]) setSelectedStaffId(res.chairs[0].id);
      setError('');
    } catch (err) {
      setChairs([]);
      setShopNameHint('');
      setError(err instanceof Error ? err.message : 'No encontramos ese negocio.');
    }
  }

  async function loadStaffCash(period: 'today' | 'week' = cashPeriod) {
    try {
      const summary = await staffApiRequest<StaffCashSummary>(
        `/api/staff/cash/summary?period=${period}`
      );
      setStaffCash(summary);
    } catch {
      setStaffCash(null);
    }
  }

  async function loadOverview(dateOverride?: string, periodOverride?: 'today' | 'week') {
    if (!getStaffToken()) {
      setTokenReady(false);
      return;
    }
    setLoading(true);
    try {
      const d = dateOverride || selectedDate;
      const ov = await staffApiRequest<StaffOverview>(
        `/api/staff/overview${d ? `?date=${encodeURIComponent(d)}` : ''}`
      );
      setOverview(ov);
      if (!selectedDate) setSelectedDate(ov.todayGdl);
      if (ov.staff.can_collect === 1) {
        await loadStaffCash(periodOverride || cashPeriod);
      } else {
        setStaffCash(null);
        setChairTab('AGENDA');
      }
      setError('');
    } catch (err) {
      const m = err instanceof Error ? err.message : 'Sesión expirada.';
      if (m.toLowerCase().includes('pin') || m.toLowerCase().includes('expir')) {
        setStaffToken(null);
        setTokenReady(false);
      }
      setError(m);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (tokenReady) {
      void loadOverview();
    } else {
      void lookupChairs(slug);
    }
  }, [tokenReady]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string }>('/api/staff/login', {
        method: 'POST',
        body: JSON.stringify({
          slug: slug.trim(),
          staffId: selectedStaffId || undefined,
          pin: pin.trim()
        })
      });
      setStaffToken(res.token);
      setTokenReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIN incorrecto.');
    } finally {
      setLoading(false);
    }
  }

  async function loginDemoChair() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string }>('/api/staff/login', {
        method: 'POST',
        body: JSON.stringify({ slug: 'barberia-imperial', pin: '1234' })
      });
      setStaffToken(res.token);
      setTokenReady(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo entrar a la silla demo.');
    } finally {
      setLoading(false);
    }
  }

  async function decide(id: string, body: Record<string, unknown>, toast: string) {
    try {
      await staffApiRequest(`/api/staff/appointments/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify(body)
      });
      setCounterId(null);
      setChargeId(null);
      setChargeExtraProducts([]);
      setMsg(toast);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo procesar la cita.');
    }
  }

  async function completeCharge(id: string) {
    try {
      await staffApiRequest(`/api/staff/appointments/${id}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          finalAmountMxn: chargeAmount,
          paymentMethod: chargeMethod,
          extraProducts: chargeExtraProducts.map((p) => ({
            productId: p.productId,
            qty: p.qty
          }))
        })
      });
      setChargeId(null);
      setChargeExtraProducts([]);
      setMsg(`+$${chargeAmount} MXN registrados en tu caja independiente.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cobrar.');
    }
  }

  function addExtraProductToCheckout(prod: StaffProduct) {
    setChargeExtraProducts((prev) => {
      const existing = prev.find((p) => p.productId === prod.id);
      if (existing) {
        return prev.map((p) => (p.productId === prod.id ? { ...p, qty: p.qty + 1 } : p));
      }
      return [...prev, { productId: prod.id, name: prod.name, priceMxn: prod.priceMxn, qty: 1 }];
    });
    setChargeAmount((prev) => Number((prev + prod.priceMxn).toFixed(2)));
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
      if (nextQty <= 0) return prev.filter((_, i) => i !== idx);
      if (delta > 0 && type === 'product') {
        const prod = overview?.products.find((p) => p.id === id);
        if (prod && prod.trackInventory && nextQty > prod.stockQty) {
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

  async function executeCartSale() {
    setCashBusy(true);
    try {
      const res = await staffApiRequest<{ amountMxn?: number; stockDeductedCount?: number }>(
        '/api/staff/cash/walk-in',
        {
          method: 'POST',
          body: JSON.stringify({
            items: cartItems,
            paymentMethod: cartMethod
          })
        }
      );
      const deducted = Number(res.stockDeductedCount || 0);
      setCartItems([]);
      setMsg(
        `+$${res.amountMxn ?? 0} MXN cobrados en tu caja independiente.${
          deducted > 0 ? ` (${deducted} pza${deducted === 1 ? '' : 's'} descontada${deducted === 1 ? '' : 's'})` : ''
        }`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el cobro.');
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
    const total = Number(cartItems.reduce((sum, it) => sum + it.price * it.qty, 0).toFixed(2));
    if (total <= 0) {
      setError('El total del carrito debe ser mayor a $0.');
      return;
    }
    const methodLabel =
      cartMethod === 'TRANSFER'
        ? 'Transferencia'
        : cartMethod === 'CARD'
          ? 'Tarjeta'
          : 'Efectivo';
    const summaryItems: ConfirmSummaryItem[] = [
      ...cartItems.map((it) => ({
        label: `${it.qty}× ${it.name}`,
        value: `$${Number((it.price * it.qty).toFixed(2))} MXN`
      })),
      { label: 'Barbero', value: overview?.staff.displayName || 'Tu silla' },
      { label: 'Método de pago', value: methodLabel },
      { label: 'Total', value: `$${total} MXN` }
    ];
    setPendingConfirm({
      variant: 'confirm',
      title: 'Repaso del cobro',
      summaryItems,
      confirmLabel: 'Confirmar cobro',
      action: executeCartSale
    });
  }

  async function deletePartnerMovement(id: string) {
    try {
      await staffApiRequest(`/api/staff/cash/${id}`, { method: 'DELETE' });
      setMsg('Cobro eliminado de tu resumen.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el cobro.');
    }
  }

  async function switchCashPeriod(period: 'today' | 'week') {
    setCashPeriod(period);
    await loadStaffCash(period);
  }

  function logout() {
    clearAllSessions();
    setOverview(null);
    setStaffCash(null);
    setCartItems([]);
    setChairTab('AGENDA');
    setTokenReady(false);
    setPin('');
  }

  if (!tokenReady || !overview) {
    return (
      <div className="max-w-md mx-auto space-y-4">
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#FAFAFA]">
            <Sparkles className="w-4 h-4 text-[#FAFAFA]" /> Vista de Barbero / Silla Secundaria
          </div>
          <p className="text-xs text-[#9A9AA3]">
            Prueba en 1 clic la silla de <strong className="text-[#FAFAFA]">Miguel (Silla 2)</strong> en Barbería Imperial (PIN{' '}
            <code className="px-1.5 py-0.5 rounded bg-[#1C1C21] text-[#FAFAFA] border border-white/[0.08]">
              1234
            </code>
            ).
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loginDemoChair()}
            className="w-full py-2.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
          >
            Entrar a Silla Demo (Miguel • PIN 1234)
          </button>
        </div>

        <form
          onSubmit={handleLogin}
          className="bg-[#141417] border border-white/[0.08] rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Scissors className="w-5 h-5 text-[#FAFAFA]" />
            <h1 className="font-display text-lg font-bold text-[#FAFAFA]">Acceso por Silla</h1>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">
              Identificador del negocio (slug)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="barberia-imperial"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
              />
              <button
                type="button"
                onClick={() => void lookupChairs(slug)}
                className="px-3.5 py-2 rounded-xl bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-xs font-semibold text-[#FAFAFA] transition shrink-0"
              >
                Buscar sillas
              </button>
            </div>
            {shopNameHint && (
              <div className="text-[11px] text-emerald-400 font-semibold mt-1">
                Negocio: {shopNameHint}
              </div>
            )}
          </div>

          {chairs.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">Tu silla</label>
              <select
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-sm text-[#FAFAFA] focus:outline-none focus:border-white/30 [color-scheme:dark]"
              >
                {chairs.map((ch) => (
                  <option key={ch.id} value={ch.id} className="bg-[#1C1C21] text-[#FAFAFA]">
                    {ch.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#9A9AA3] mb-1.5">
              PIN de barbero (4-6 dígitos)
            </label>
            <input
              type="password"
              inputMode="numeric"
              required
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="••••"
              className="w-full px-3 py-2 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none focus:border-white/30"
            />
          </div>

          {error && <div className="text-xs text-red-400 font-medium">{error}</div>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold transition"
          >
            {loading ? 'Validando...' : 'Abrir mi agenda de silla'}
          </button>

          <div className="text-center text-xs text-[#9A9AA3]">
            ¿Eres el dueño del local?{' '}
            <Link to="/acceso" className="font-semibold text-[#FAFAFA] underline">
              Entra al Panel completo
            </Link>
          </div>
        </form>
      </div>
    );
  }

  const activeDate = selectedDate || overview.todayGdl;
  const canCollect = overview.staff.can_collect === 1;
  const cartTotal = Number(cartItems.reduce((sum, it) => sum + it.price * it.qty, 0).toFixed(2));
  const cartItemsCount = cartItems.reduce((sum, it) => sum + it.qty, 0);
  const confirmedAppts = overview.dayAppointments.filter((a) => a.status === 'CONFIRMED');
  const servicesList = overview.services || [];
  const promosList = overview.promotions || [];
  const typeLabels: Record<CartItem['type'], string> = {
    service: 'Servicio',
    product: 'Producto',
    promo: 'Promo'
  };

  function renderApptChargePanel(a: StaffAppt) {
    if (chargeId === a.id) {
      return (
        <div className="p-3 rounded-xl bg-[#141417] border border-white/[0.08] space-y-2.5">
          {overview && overview.products.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-[#FAFAFA] flex items-center gap-1">
                <ShoppingBag className="w-3 h-3 text-[#9A9AA3]" /> + Agregar producto en silla:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {overview.products.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={p.outOfStock}
                    onClick={() => addExtraProductToCheckout(p)}
                    className="px-2.5 py-1 rounded-full border border-white/[0.10] bg-[#1C1C21] hover:border-white/30 text-[#FAFAFA] disabled:opacity-40 text-[11px] font-semibold transition"
                  >
                    + {p.name} (${p.priceMxn})
                  </button>
                ))}
              </div>
            </div>
          )}
          {chargeExtraProducts.length > 0 && (
            <div className="text-[11px] text-emerald-300 font-semibold">
              Extras en silla:{' '}
              {chargeExtraProducts.map((ep) => `${ep.name} x${ep.qty}`).join(', ')}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              min={1}
              value={chargeAmount}
              onChange={(e) => setChargeAmount(Number(e.target.value))}
              className="w-24 px-2.5 py-1.5 rounded-lg bg-[#1C1C21] border border-white/[0.12] text-[#FAFAFA] font-bold [color-scheme:dark] focus:outline-none focus:border-white/30"
            />
            <select
              value={chargeMethod}
              onChange={(e) => setChargeMethod(e.target.value as 'CASH' | 'TRANSFER' | 'CARD')}
              className="px-2.5 py-1.5 rounded-lg bg-[#1C1C21] border border-white/[0.12] text-[#FAFAFA] [color-scheme:dark] focus:outline-none focus:border-white/30"
            >
              <option value="CASH" className="bg-[#1C1C21] text-[#FAFAFA]">Efectivo</option>
              <option value="TRANSFER" className="bg-[#1C1C21] text-[#FAFAFA]">SPEI</option>
              <option value="CARD" className="bg-[#1C1C21] text-[#FAFAFA]">Tarjeta</option>
            </select>
            <button
              type="button"
              onClick={() => {
                const methodLabel =
                  chargeMethod === 'TRANSFER'
                    ? 'SPEI'
                    : chargeMethod === 'CARD'
                      ? 'Tarjeta'
                      : 'Efectivo';
                const summaryItems: ConfirmSummaryItem[] = [
                  { label: 'Cliente', value: a.clientName },
                  { label: 'Servicio', value: a.serviceName }
                ];
                if (chargeExtraProducts.length > 0) {
                  summaryItems.push({
                    label: 'Extras',
                    value: chargeExtraProducts.map((ep) => `${ep.name} ×${ep.qty}`).join(', ')
                  });
                }
                summaryItems.push(
                  { label: 'Barbero', value: overview?.staff.displayName || 'Tu silla' },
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
              className="px-3.5 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] font-semibold transition"
            >
              Cobrar ${chargeAmount}
            </button>
            <button
              type="button"
              onClick={() => {
                setChargeId(null);
                setChargeExtraProducts([]);
              }}
              className="text-[#9A9AA3] hover:text-[#FAFAFA] underline transition"
            >
              Cancelar
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setChargeId(a.id);
            setChargeAmount(a.quotedTotalMxn);
            setChargeExtraProducts([]);
          }}
          className="px-3.5 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] font-semibold transition"
        >
          ✓ Cobrar (${a.quotedTotalMxn})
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
                'La cita se cerrará como No asistió, se liberará el horario y la cancelación es permanente.',
              confirmLabel: 'Confirmar No asistió',
              action: () =>
                decide(a.id, { action: 'NO_SHOW' }, `${a.clientName} marcado como No Asistió.`)
            })
          }
          className="px-3.5 py-1.5 rounded-full bg-[#141417] hover:bg-[#27272E] border border-white/[0.10] text-[#9A9AA3] hover:text-[#FAFAFA] font-medium transition"
        >
          No asistió
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#1C1C21] border border-white/[0.10] text-[#FAFAFA] text-[11px] font-bold">
              <UserCheck className="w-3 h-3" /> {overview.staff.displayName}
            </span>
            {canCollect && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
                Socio · cobro aparte
              </span>
            )}
            <h1 className="font-display text-lg font-bold text-[#FAFAFA]">{overview.shop.name}</h1>
          </div>
          <p className="text-xs text-[#9A9AA3] mt-0.5">
            {canCollect
              ? 'Modo socio independiente • Solo ves tus citas, cobros y resumen propio'
              : `Solo ves las citas dirigidas a tu silla • Comisión configurada: ${overview.staff.commissionPct}%`}
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            setPendingConfirm({
              variant: 'confirm',
              title: '¿Cerrar sesión?',
              warningText: 'Tendrás que volver a iniciar sesión para acceder a tu cuenta.',
              confirmLabel: 'Sí, cerrar sesión',
              action: async () => {
                logout();
              }
            })
          }
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-semibold text-[#9A9AA3] hover:text-[#FAFAFA] transition"
        >
          <LogOut className="w-3.5 h-3.5" /> Salir de silla
        </button>
      </div>

      {/* Personal Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4">
          <div className="text-xs text-[#9A9AA3]">Servicios / Ventas Hoy</div>
          <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
            {overview.stats.completedToday}
          </div>
        </div>
        <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4">
          <div className="text-xs text-[#9A9AA3]">
            {canCollect ? 'Cobrado Hoy (Tu Caja)' : 'Generado Hoy en tu Silla'}
          </div>
          <div className="text-xl font-extrabold text-emerald-400 mt-1">
            ${overview.stats.grossTodayMxn} MXN
          </div>
        </div>
        <div className="bg-[#1C1C21] border border-white/[0.12] rounded-2xl p-4">
          <div className="text-xs text-[#9A9AA3] flex items-center gap-1">
            <Wallet className="w-3.5 h-3.5 text-[#FAFAFA]" />
            {canCollect
              ? 'Cobro Independiente'
              : `Tu Comisión Hoy (${overview.staff.commissionPct}%)`}
          </div>
          <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
            ${overview.stats.estimatedCommissionMxn} MXN
          </div>
        </div>
      </div>

      {/* Partner Mode Tabs: Mi Agenda | Mi Caja (ONLY when can_collect === 1) */}
      {canCollect && (
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[#141417] border border-white/[0.08] max-w-sm">
          <button
            type="button"
            onClick={() => setChairTab('AGENDA')}
            className={`min-h-[42px] rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
              chairTab === 'AGENDA'
                ? 'bg-[#FFFFFF] text-[#0B0B0D]'
                : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" /> Mi Agenda
          </button>
          <button
            type="button"
            onClick={() => setChairTab('CASH')}
            className={`min-h-[42px] rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
              chairTab === 'CASH'
                ? 'bg-[#FFFFFF] text-[#0B0B0D]'
                : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" /> Mi Caja
          </button>
        </div>
      )}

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

      {/* TAB: MI CAJA (exclusive to can_collect === 1) */}
      {canCollect && chairTab === 'CASH' ? (
        <div className="space-y-4">
          {/* Own Confirmed Appointments Ready to Charge */}
          <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#FAFAFA]">
              Tus citas por cobrar ({confirmedAppts.length})
            </h2>
            {confirmedAppts.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#1C1C21] border border-white/[0.08] text-xs text-[#9A9AA3] text-center">
                No tienes citas confirmadas pendientes de cobro en {formatAgendaDateEsMx(activeDate)}.
              </div>
            ) : (
              <div className="space-y-2.5">
                {confirmedAppts.map((a) => (
                  <div
                    key={a.id}
                    className="p-3.5 rounded-xl bg-[#1C1C21] border border-white/[0.08] space-y-2 text-xs"
                  >
                    <div className="flex justify-between items-center gap-2">
                      <div>
                        <div className="font-bold text-sm text-[#FAFAFA]">
                          {formatTime12(a.startTime)} — {a.clientName}
                        </div>
                        <div className="text-[#9A9AA3]">
                          {a.serviceName} • ${a.quotedTotalMxn}
                        </div>
                      </div>
                      <span className="font-bold text-sm text-[#FAFAFA]">${a.quotedTotalMxn}</span>
                    </div>
                    <div className="pt-2 border-t border-white/[0.08]">
                      {renderApptChargePanel(a)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Partner Cumulative Cart POS */}
          <form
            onSubmit={submitCartSale}
            className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#FAFAFA]">Cobro Rápido (Tu Silla)</h2>
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
                Solo suma a tu caja
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-full bg-[#0B0B0D] border border-white/[0.08]">
              {(
                [
                  { id: 'SERVICE' as const, label: 'Servicios' },
                  { id: 'PRODUCT' as const, label: 'Productos' },
                  { id: 'PROMO' as const, label: 'Promos' }
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setCashCat(t.id)}
                  className={`min-h-[42px] rounded-full text-xs font-semibold transition ${
                    cashCat === t.id
                      ? 'bg-[#FFFFFF] text-[#0B0B0D] font-bold'
                      : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {cashCat === 'SERVICE' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {servicesList.length === 0 ? (
                  <p className="col-span-full text-xs text-[#9A9AA3] py-2">
                    Sin servicios activos en el catálogo.
                  </p>
                ) : (
                  servicesList.map((sv) => {
                    const inCartQty =
                      cartItems.find((it) => it.type === 'service' && it.id === sv.id)?.qty || 0;
                    return (
                      <button
                        key={sv.id}
                        type="button"
                        onClick={() =>
                          addToCart({
                            type: 'service',
                            id: sv.id,
                            name: sv.name,
                            price: sv.priceMxn
                          })
                        }
                        className={`min-h-[46px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                          inCartQty > 0
                            ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                            : 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.10] hover:border-white/[0.25]'
                        }`}
                      >
                        <span className="text-xs font-semibold truncate">{sv.name}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          {inCartQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#0B0B0D] text-[#FFFFFF] text-[10px] font-bold">
                              ×{inCartQty}
                            </span>
                          )}
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              inCartQty > 0 ? 'text-[#0B0B0D]' : 'text-[#9A9AA3]'
                            }`}
                          >
                            ${sv.priceMxn}
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            ) : cashCat === 'PRODUCT' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {overview.products.length === 0 ? (
                  <p className="col-span-full text-xs text-[#9A9AA3] py-2">
                    Sin productos disponibles en la tienda.
                  </p>
                ) : (
                  overview.products.map((p) => {
                    const inCartQty =
                      cartItems.find((it) => it.type === 'product' && it.id === p.id)?.qty || 0;
                    const reachedMax = p.trackInventory && inCartQty >= p.stockQty;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={p.outOfStock || reachedMax}
                        onClick={() =>
                          addToCart(
                            {
                              type: 'product',
                              id: p.id,
                              name: p.name,
                              price: p.priceMxn
                            },
                            p.trackInventory ? p.stockQty : undefined
                          )
                        }
                        className={`min-h-[46px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed ${
                          inCartQty > 0
                            ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                            : 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.10] hover:border-white/[0.25]'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold truncate">{p.name}</span>
                          {p.trackInventory && (
                            <span
                              className={`block text-[10px] ${
                                inCartQty > 0 ? 'text-[#0B0B0D]/70' : 'text-[#9A9AA3]'
                              }`}
                            >
                              {p.outOfStock ? 'Agotado' : `Stock: ${p.stockQty}`}
                            </span>
                          )}
                        </span>
                        <span className="flex items-center gap-1 shrink-0">
                          {inCartQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#0B0B0D] text-[#FFFFFF] text-[10px] font-bold">
                              ×{inCartQty}
                            </span>
                          )}
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              inCartQty > 0 ? 'text-[#0B0B0D]' : 'text-[#9A9AA3]'
                            }`}
                          >
                            ${p.priceMxn}
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {promosList.length === 0 ? (
                  <p className="col-span-full text-xs text-[#9A9AA3] py-2">
                    Sin promociones activas.
                  </p>
                ) : (
                  promosList.map((pr) => {
                    const inCartQty =
                      cartItems.find((it) => it.type === 'promo' && it.id === pr.id)?.qty || 0;
                    return (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() =>
                          addToCart({
                            type: 'promo',
                            id: pr.id,
                            name: pr.title,
                            price: pr.promoPriceMxn
                          })
                        }
                        className={`min-h-[46px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                          inCartQty > 0
                            ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                            : 'bg-[#0B0B0D] text-[#FAFAFA] border-white/[0.10] hover:border-white/[0.25]'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold truncate">{pr.title}</span>
                          <span
                            className={`block text-[10px] truncate ${
                              inCartQty > 0 ? 'text-[#0B0B0D]/70' : 'text-[#9A9AA3]'
                            }`}
                          >
                            {pr.serviceName}
                            {pr.includedProductName ? ` + ${pr.includedProductName}` : ''}
                          </span>
                        </span>
                        <span className="flex items-center gap-1 shrink-0">
                          {inCartQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#0B0B0D] text-[#FFFFFF] text-[10px] font-bold">
                              ×{inCartQty}
                            </span>
                          )}
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              inCartQty > 0 ? 'text-[#0B0B0D]' : 'text-[#FAFAFA]'
                            }`}
                          >
                            ${pr.promoPriceMxn}
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {/* Cumulative Cart */}
            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#FAFAFA]">
                  Carrito ({cartItemsCount} {cartItemsCount === 1 ? 'ítem' : 'ítems'})
                </span>
                {cartItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCartItems([])}
                    className="text-[11px] font-semibold text-[#9A9AA3] hover:text-red-300 underline"
                  >
                    Vaciar
                  </button>
                )}
              </div>
              {cartItems.length === 0 ? (
                <p className="text-xs text-[#9A9AA3]">
                  Toca servicios, productos o promos para sumarlos al mismo cobro.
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
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9A9AA3] text-[10px]">
                            {typeLabels[it.type]}
                          </span>
                          <span className="font-semibold text-[#FAFAFA] truncate">{it.name}</span>
                        </div>
                        <div className="text-[11px] text-[#9A9AA3]">${it.price} c/u</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateCartQty(it.type, it.id, -1)}
                          className="w-7 h-7 rounded-lg border border-white/[0.12] bg-[#141417] text-[#FAFAFA] font-bold"
                        >
                          -
                        </button>
                        <span className="min-w-[18px] text-center font-bold text-[#FAFAFA] tabular-nums">
                          {it.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateCartQty(it.type, it.id, 1)}
                          className="w-7 h-7 rounded-lg border border-white/[0.12] bg-[#141417] text-[#FAFAFA] font-bold"
                        >
                          +
                        </button>
                        <span className="min-w-[48px] text-right font-bold text-emerald-300 tabular-nums">
                          ${Number((it.price * it.qty).toFixed(2))}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeCartItem(it.type, it.id)}
                          aria-label={`Eliminar ${it.name}`}
                          className="w-7 h-7 rounded-lg text-[#9A9AA3] hover:text-red-300 inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="pt-2 flex items-center justify-between font-bold text-sm text-[#FAFAFA]">
                    <span>Total</span>
                    <span className="tabular-nums">${cartTotal} MXN</span>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'CASH' as const, label: 'Efectivo' },
                  { id: 'CARD' as const, label: 'Tarjeta' },
                  { id: 'TRANSFER' as const, label: 'Transferencia' }
                ] as const
              ).map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setCartMethod(pm.id)}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold transition ${
                    cartMethod === pm.id
                      ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF] font-bold'
                      : 'bg-[#0B0B0D] text-[#9A9AA3] border-white/[0.10] hover:text-[#FAFAFA]'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={cartItems.length === 0 || cartTotal <= 0 || cashBusy}
              className="w-full min-h-[48px] rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-extrabold transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {cashBusy ? 'Cobrando...' : `Cobrar $${cartTotal}`}
            </button>
          </form>

          {/* Own Summary (Hoy | 7 días) */}
          <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#FAFAFA]">Mi Resumen</h2>
              <div className="inline-flex p-0.5 rounded-full bg-[#0B0B0D] border border-white/[0.08] text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => void switchCashPeriod('today')}
                  className={`px-3.5 py-1.5 rounded-full transition ${
                    cashPeriod === 'today'
                      ? 'bg-[#FFFFFF] text-[#0B0B0D] font-bold'
                      : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
                  }`}
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={() => void switchCashPeriod('week')}
                  className={`px-3.5 py-1.5 rounded-full transition ${
                    cashPeriod === 'week'
                      ? 'bg-[#FFFFFF] text-[#0B0B0D] font-bold'
                      : 'text-[#9A9AA3] hover:text-[#FAFAFA]'
                  }`}
                >
                  7 días
                </button>
              </div>
            </div>

            {staffCash ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3.5">
                    <div className="text-[11px] text-[#9A9AA3]">
                      Total cobrado ({cashPeriod === 'today' ? 'Hoy' : '7 días'})
                    </div>
                    <div className="text-xl font-extrabold text-emerald-300 mt-1 tabular-nums">
                      ${staffCash.totalIn} MXN
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3.5">
                    <div className="text-[11px] text-[#9A9AA3]">Por método</div>
                    <div className="text-xs font-semibold text-[#FAFAFA] mt-1.5 space-y-0.5">
                      <div>Efectivo: ${staffCash.byMethod.CASH}</div>
                      <div>
                        Tarjeta: ${staffCash.byMethod.CARD} • SPEI: ${staffCash.byMethod.TRANSFER}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-3.5">
                    <div className="text-[11px] text-[#9A9AA3]">Clientes atendidos</div>
                    <div className="text-xl font-extrabold text-[#FAFAFA] mt-1 tabular-nums">
                      {staffCash.clientsCount}
                    </div>
                  </div>
                </div>

                {cashPeriod === 'week' && staffCash.dailySeries.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 text-xs">
                    {staffCash.dailySeries.map((d) => (
                      <div
                        key={d.date}
                        className="p-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08]"
                      >
                        <div className="font-bold text-[#FAFAFA]">{d.date.slice(5)}</div>
                        <div className="text-emerald-300 font-bold">+${d.totalIn}</div>
                        <div className="text-[10px] text-[#9A9AA3]">{d.movementsCount} movs</div>
                      </div>
                    ))}
                  </div>
                )}

                {staffCash.movements.length === 0 ? (
                  <p className="text-xs text-[#9A9AA3] text-center py-3">
                    Aún no registras cobros en este periodo.
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {staffCash.movements.map((m) => (
                      <div
                        key={m.id}
                        className="py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#FAFAFA] truncate">{m.concept}</div>
                          <div className="text-[11px] text-[#9A9AA3]">
                            {m.localDate}
                            {m.occurredTimeGdl ? ` ${formatTime12(m.occurredTimeGdl)}` : ''} •{' '}
                            {METHOD_LABELS[m.paymentMethod] || 'Efectivo'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-sm text-emerald-300 tabular-nums">
                            +${m.amountMxn}
                          </span>
                          {m.localDate === overview.todayGdl && !m.appointmentId && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingConfirm({
                                  variant: 'danger',
                                  title: '¿Eliminar cobro?',
                                  summaryItems: [
                                    { label: 'Concepto', value: m.concept },
                                    { label: 'Monto', value: `+$${m.amountMxn} MXN` }
                                  ],
                                  warningText:
                                    'Se eliminará este cobro de tu caja independiente. Esta acción es permanente.',
                                  confirmLabel: 'Eliminar cobro',
                                  action: () => deletePartnerMovement(m.id)
                                })
                              }
                              aria-label={`Eliminar ${m.concept}`}
                              className="w-8 h-8 rounded-lg text-[#9A9AA3] hover:text-red-300 hover:bg-red-950/40 inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-[#9A9AA3]">Cargando tu resumen...</p>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Pending for this chair */}
          <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#FAFAFA]">
              Por aprobar en tu silla ({overview.pendingAppointments.length})
            </h2>
            {overview.pendingAppointments.length === 0 ? (
              <div className="p-5 rounded-xl bg-[#1C1C21] border border-white/[0.08] text-xs text-[#9A9AA3] text-center">
                Sin solicitudes pendientes para tu silla.
              </div>
            ) : (
              <div className="space-y-3">
                {overview.pendingAppointments.map((a) => (
                  <div
                    key={a.id}
                    className="p-3.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] space-y-2.5 text-xs"
                  >
                    <div className="flex justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-[#FAFAFA]">
                          {a.clientName} • {formatDateFriendly(a.date, overview.todayGdl)}{' '}
                          {formatTime12(a.startTime)}
                        </div>
                        <div className="text-[#9A9AA3]">
                          {a.serviceName} ({a.serviceDuration} min) • {a.clientPhone}
                        </div>
                        {a.promoTitle && (
                          <div className="text-amber-300 font-semibold mt-0.5">
                            Promo: {a.promoTitle}
                          </div>
                        )}
                        {a.reservedProducts && a.reservedProducts.length > 0 && (
                          <div className="text-emerald-300 font-semibold mt-0.5">
                            Apartó:{' '}
                            {a.reservedProducts
                              .map((rp) => `${rp.productName} x${rp.qty}`)
                              .join(', ')}
                          </div>
                        )}
                      </div>
                      <span className="font-bold text-sm text-[#FAFAFA]">${a.quotedTotalMxn}</span>
                    </div>

                    {a.status === 'COUNTER_PROPOSED' ? (
                      <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/25 text-sky-300 font-medium">
                        Esperando respuesta del cliente ({formatTime12(a.proposedStartTime || '')}).
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void decide(
                              a.id,
                              { action: 'ACCEPT' },
                              `Cita de ${a.clientName} confirmada.`
                            )
                          }
                          className="py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] font-semibold inline-flex items-center justify-center gap-1 transition"
                        >
                          <Check className="w-3.5 h-3.5" /> Aceptar
                        </button>
                        <button
                          type="button"
                          onClick={() => setCounterId(counterId === a.id ? null : a.id)}
                          className="py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-[#FAFAFA] font-semibold transition"
                        >
                          Otra hora
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              variant: 'danger',
                              title: '¿Rechazar y cancelar cita?',
                              summaryItems: [
                                { label: 'Cliente', value: a.clientName },
                                { label: 'Servicio', value: a.serviceName },
                                {
                                  label: 'Fecha y hora',
                                  value: `${formatDateFriendly(a.date, overview.todayGdl)} · ${formatTime12(a.startTime)}`
                                }
                              ],
                              warningText:
                                'Se liberará el horario de tu silla, se notificará al cliente y la cancelación es permanente.',
                              confirmLabel: 'Sí, rechazar cita',
                              action: () =>
                                decide(
                                  a.id,
                                  { action: 'REJECT', reason: 'Silla ocupada en ese horario' },
                                  'Cita rechazada.'
                                )
                            })
                          }
                          className="py-2 rounded-full bg-[#1C1C21] border border-red-500/25 text-red-400 hover:bg-red-500/15 font-semibold inline-flex items-center justify-center gap-1 transition"
                        >
                          <X className="w-3.5 h-3.5" /> Rechazar
                        </button>
                      </div>
                    )}

                    {counterId === a.id && (
                      <div className="p-2.5 rounded-xl bg-[#1C1C21] border border-white/[0.08] flex flex-wrap items-center gap-2">
                        <input
                          type="time"
                          value={counterTime}
                          onChange={(e) => setCounterTime(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#141417] border border-white/[0.12] text-[#FAFAFA] [color-scheme:dark] focus:outline-none focus:border-white/30"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void decide(
                              a.id,
                              {
                                action: 'COUNTER',
                                proposedDate: a.date,
                                proposedStartTime: counterTime
                              },
                              `Nueva hora sugerida a ${a.clientName}.`
                            )
                          }
                          className="px-3.5 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] font-semibold transition"
                        >
                          Enviar propuesta
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Day Agenda for this chair */}
          <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#FAFAFA] flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#9A9AA3]" /> Agenda de tu silla
                </h2>
                <div className="text-xs text-[#9A9AA3] mt-0.5 capitalize">
                  {formatAgendaDateEsMx(activeDate)}
                </div>
              </div>
              <input
                type="date"
                lang="es-MX"
                aria-label="Fecha de agenda"
                value={activeDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  void loadOverview(e.target.value);
                }}
                className="px-3 py-1.5 rounded-xl bg-[#1C1C21] border border-white/[0.10] text-xs text-[#FAFAFA] [color-scheme:dark] focus:outline-none focus:border-white/30"
              />
            </div>

            {overview.dayAppointments.length === 0 ? (
              <div className="p-5 rounded-xl bg-[#1C1C21] border border-white/[0.08] text-xs text-[#9A9AA3] text-center">
                Sin citas para {formatAgendaDateEsMx(activeDate)}.
              </div>
            ) : (
              <div className="space-y-2.5">
                {overview.dayAppointments.map((a) => {
                  const chairStatus = formatChairStatus(a.status);
                  return (
                    <div
                      key={a.id}
                      className="p-3.5 rounded-xl bg-[#1C1C21] border border-white/[0.08] space-y-2 text-xs"
                    >
                      <div className="flex justify-between items-center gap-2">
                        <div>
                          <div className="font-bold text-sm text-[#FAFAFA]">
                            {formatTime12(a.startTime)} — {a.clientName}
                          </div>
                          <div className="text-[#9A9AA3]">
                            {a.serviceName} • ${a.quotedTotalMxn}
                          </div>
                          {a.reservedProducts && a.reservedProducts.length > 0 && (
                            <div className="text-emerald-300 font-semibold">
                              Apartó:{' '}
                              {a.reservedProducts
                                .map((rp) => `${rp.productName} x${rp.qty}`)
                                .join(', ')}
                            </div>
                          )}
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${chairStatus.className}`}
                        >
                          {chairStatus.label}
                        </span>
                      </div>

                      {a.status === 'CONFIRMED' && (
                        <div className="pt-2 border-t border-white/[0.08]">
                          {canCollect ? (
                            renderApptChargePanel(a)
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] text-[#9A9AA3]">
                                Cobro en Caja principal
                              </span>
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
                                      'La cita se cerrará como No asistió, se liberará el horario y la cancelación es permanente.',
                                    confirmLabel: 'Confirmar No asistió',
                                    action: () =>
                                      decide(
                                        a.id,
                                        { action: 'NO_SHOW' },
                                        `${a.clientName} marcado como No Asistió.`
                                      )
                                  })
                                }
                                className="px-3.5 py-1.5 rounded-full bg-[#141417] hover:bg-[#27272E] border border-white/[0.10] text-[#9A9AA3] hover:text-[#FAFAFA] font-medium transition"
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
    </div>
  );
}
