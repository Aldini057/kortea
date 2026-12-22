import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Check,
  Clock,
  LogOut,
  Scissors,
  Sparkles,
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

interface StaffOverview {
  todayGdl: string;
  selectedDate: string;
  shop: { id: string; slug: string; name: string; planTier: string };
  staff: { id: string; displayName: string; commissionPct: number; isOwnerChair: boolean };
  stats: { completedToday: number; grossTodayMxn: number; estimatedCommissionMxn: number };
  products: StaffProduct[];
  pendingAppointments: StaffAppt[];
  dayAppointments: StaffAppt[];
}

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

  // Quick action states
  const [counterId, setCounterId] = useState<string | null>(null);
  const [counterTime, setCounterTime] = useState('18:00');
  const [chargeId, setChargeId] = useState<string | null>(null);
  const [chargeAmount, setChargeAmount] = useState<number>(150);
  const [chargeMethod, setChargeMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');
  const [chargeExtraProducts, setChargeExtraProducts] = useState<
    Array<{ productId: string; name: string; priceMxn: number; qty: number }>
  >([]);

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

  async function loadOverview(dateOverride?: string) {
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
      setMsg(`+$${chargeAmount} MXN registrados en tu silla y Caja del negocio.`);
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

  function logout() {
    clearAllSessions();
    setOverview(null);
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

  return (
    <div className="space-y-5">
      <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#1C1C21] border border-white/[0.10] text-[#FAFAFA] text-[11px] font-bold">
              <UserCheck className="w-3 h-3" /> {overview.staff.displayName}
            </span>
            <h1 className="font-display text-lg font-bold text-[#FAFAFA]">{overview.shop.name}</h1>
          </div>
          <p className="text-xs text-[#9A9AA3] mt-0.5">
            Solo ves las citas dirigidas a tu silla • Comisión configurada:{' '}
            <strong className="text-[#FAFAFA]">{overview.staff.commissionPct}%</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={logout}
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
          <div className="text-xs text-[#9A9AA3]">Generado Hoy en tu Silla</div>
          <div className="text-xl font-extrabold text-emerald-400 mt-1">
            ${overview.stats.grossTodayMxn} MXN
          </div>
        </div>
        <div className="bg-[#1C1C21] border border-white/[0.12] rounded-2xl p-4">
          <div className="text-xs text-[#9A9AA3] flex items-center gap-1">
            <Wallet className="w-3.5 h-3.5 text-[#FAFAFA]" /> Tu Comisión Hoy ({overview.staff.commissionPct}%)
          </div>
          <div className="text-xl font-extrabold text-[#FAFAFA] mt-1">
            ${overview.stats.estimatedCommissionMxn} MXN
          </div>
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
                          void decide(
                            a.id,
                            { action: 'REJECT', reason: 'Silla ocupada en ese horario' },
                            'Cita rechazada.'
                          )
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
                        {chargeId === a.id ? (
                          <div className="p-3 rounded-xl bg-[#141417] border border-white/[0.08] space-y-2.5">
                            {overview.products.length > 0 && (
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
                                {chargeExtraProducts
                                  .map((ep) => `${ep.name} x${ep.qty}`)
                                  .join(', ')}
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
                                onChange={(e) =>
                                  setChargeMethod(e.target.value as 'CASH' | 'TRANSFER' | 'CARD')
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-[#1C1C21] border border-white/[0.12] text-[#FAFAFA] [color-scheme:dark] focus:outline-none focus:border-white/30"
                              >
                                <option value="CASH" className="bg-[#1C1C21] text-[#FAFAFA]">Efectivo</option>
                                <option value="TRANSFER" className="bg-[#1C1C21] text-[#FAFAFA]">SPEI</option>
                                <option value="CARD" className="bg-[#1C1C21] text-[#FAFAFA]">Tarjeta</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => void completeCharge(a.id)}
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
                        ) : (
                          <div className="flex flex-wrap gap-2">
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
                                void decide(
                                  a.id,
                                  { action: 'NO_SHOW' },
                                  `${a.clientName} marcado como No Asistió.`
                                )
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
    </div>
  );
}
