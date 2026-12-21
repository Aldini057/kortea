import { useEffect, useState } from 'react';
import {
  getActivePushEndpoint,
  isPushSupported,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush
} from '../pwa.js';
import { Link, useNavigate } from 'react-router-dom';
import {
  Award,
  Bell,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ExternalLink,
  LogOut,
  MapPin,
  Scissors,
  XCircle
} from 'lucide-react';
import {
  apiRequest,
  clientApiRequest,
  emitAppointmentChange,
  formatDateFriendly,
  formatTime12,
  getClientToken,
  setClientToken
} from '../api.js';
import { downloadAppointmentIcs } from '../ics.js';

interface ClientProfile {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
}

interface ClientAppt {
  id: string;
  status: string;
  hasUnreadUpdate: boolean;
  date: string;
  startTime: string;
  endTime: string;
  quotedTotalMxn: number;
  clientNotes: string | null;
  rejectionReason: string | null;
  proposedDate: string | null;
  proposedStartTime: string | null;
  shopId: string;
  shopName: string;
  shopSlug: string;
  shopAddress: string;
  shopNeighborhood: string;
  serviceName: string;
  serviceDuration: number;
  staffName: string;
}

interface LoyaltyCard {
  shopId: string;
  shopName: string;
  shopSlug: string;
  neighborhood: string;
  targetVisits: number;
  rewardText: string;
  completedVisits: number;
  confirmedUpcoming: number;
  progressInCycle: number;
  rewardsEarned: number;
}

export function ClientDashboardPage() {
  const navigate = useNavigate();
  const [client, setClient] = useState<ClientProfile | null>(null);
  const [appointments, setAppointments] = useState<ClientAppt[]>([]);
  const [loyalty, setLoyalty] = useState<LoyaltyCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pushSupported] = useState(() => isPushSupported());
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const [error, setError] = useState('');

  async function loadDashboard() {
    if (!getClientToken()) {
      navigate('/cliente');
      return;
    }
    try {
      const [meRes, apptsRes] = await Promise.all([
        clientApiRequest<{ client: ClientProfile }>('/api/client/me'),
        clientApiRequest<{ appointments: ClientAppt[]; loyalty: LoyaltyCard[] }>(
          '/api/client/appointments'
        )
      ]);
      setClient(meRes.client);
      setAppointments(apptsRes.appointments);
      setLoyalty(apptsRes.loyalty);
      setError('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sesión expirada';
      if (msg.toLowerCase().includes('sesión')) {
        setClientToken(null);
        navigate('/cliente');
        return;
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  const hasActivePending = appointments.some(
    (a) => a.status === 'PENDING' || a.status === 'COUNTER_PROPOSED'
  );

  useEffect(() => {
    void loadDashboard();
    void getActivePushEndpoint().then((ep) => setPushSubscribed(Boolean(ep)));
  }, []);

  useEffect(() => {
    if (!hasActivePending) return;
    const timer = setInterval(() => {
      if (!document.hidden && getClientToken()) {
        void loadDashboard();
      }
    }, 50_000);
    const onVisibilityChange = () => {
      if (!document.hidden && getClientToken()) {
        void loadDashboard();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [hasActivePending]);

  async function acknowledgeUpdate(appointmentId?: string) {
    try {
      await clientApiRequest('/api/client/notifications/ack', {
        method: 'POST',
        body: JSON.stringify(appointmentId ? { appointmentId } : {})
      });
      await loadDashboard();
      emitAppointmentChange();
    } catch {
      // ignore transient error
    }
  }

  async function respondCounter(id: string, accept: boolean) {
    setBusyId(id);
    try {
      await apiRequest(`/api/public/appointments/${encodeURIComponent(id)}/respond-counter`, {
        method: 'POST',
        body: JSON.stringify({ accept })
      });
      await loadDashboard();
      emitAppointmentChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo responder la propuesta.');
    } finally {
      setBusyId(null);
    }
  }

  async function cancelAppt(id: string) {
    setBusyId(id);
    try {
      await apiRequest(`/api/public/appointments/${encodeURIComponent(id)}/cancel`, {
        method: 'POST'
      });
      await loadDashboard();
      emitAppointmentChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cancelar la cita.');
    } finally {
      setBusyId(null);
    }
  }

  function logout() {
    setClientToken(null);
    navigate('/');
  }

  if (loading) {
    return <div className="py-12 text-center text-sm text-stone-500">Cargando tus citas y visitas...</div>;
  }

  const unreadAlerts = appointments.filter((a) => a.hasUnreadUpdate);

  async function handleToggleClientPush() {
    const token = getClientToken();
    if (!token) return;
    setPushBusy(true);
    setPushMsg('');
    if (pushSubscribed) {
      await unsubscribeBrowserFromPush(token);
      setPushSubscribed(false);
      setPushMsg('Alertas push desactivadas en este dispositivo.');
    } else {
      const res = await subscribeBrowserToPush({ token, scope: 'CLIENT' });
      if (res.ok) {
        setPushSubscribed(true);
        setPushMsg('Alertas push activadas: te avisaremos al instante si confirman o mueven tu cita.');
      } else if (res.error) {
        setPushMsg(res.error);
      }
    }
    setPushBusy(false);
  }

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="bg-white border border-stone-200 rounded-2xl p-5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-amber-700">
              Cuenta de Cliente Kortea
            </span>
            <h1 className="font-display text-xl font-bold text-[#141210]">{client?.fullName}</h1>
            <div className="text-xs text-stone-500">
              Celular: {client?.phone || 'Sin teléfono'}
              {client?.email ? ` • ${client.email}` : ''}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {pushSupported && (
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void handleToggleClientPush()}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                  pushSubscribed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                }`}
              >
                {pushSubscribed ? (
                  <>
                    <Bell className="w-3.5 h-3.5" /> Alertas Push activas
                  </>
                ) : (
                  <>
                    <Bell className="w-3.5 h-3.5" /> {pushBusy ? 'Activando...' : 'Activar alertas Push'}
                  </>
                )}
              </button>
            )}
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#141210] text-white text-xs font-semibold"
            >
              <Scissors className="w-3.5 h-3.5 text-amber-400" /> Agendar nuevo corte
            </Link>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-stone-200 text-xs font-medium text-stone-600 hover:text-stone-900"
            >
              <LogOut className="w-3.5 h-3.5" /> Salir
            </button>
          </div>
        </div>
        {pushMsg && (
          <div className="text-xs text-stone-700 bg-stone-50 border border-stone-200 px-3 py-2 rounded-xl">
            {pushMsg}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {/* Live Alerts / Pending Actions */}
      {unreadAlerts.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-stone-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-600" />
              Avisos nuevos de tus barberías ({unreadAlerts.length})
            </h2>
            {unreadAlerts.some((a) => a.status !== 'COUNTER_PROPOSED') && (
              <button
                type="button"
                onClick={() => acknowledgeUpdate()}
                className="text-xs font-semibold text-stone-600 hover:text-stone-900 underline"
              >
                Marcar confirmaciones como vistas
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {unreadAlerts.map((a) => (
              <div
                key={a.id}
                className={`p-4 rounded-2xl border space-y-2.5 ${
                  a.status === 'CONFIRMED'
                    ? 'bg-emerald-50 border-emerald-200'
                    : a.status === 'COUNTER_PROPOSED'
                      ? 'bg-blue-50 border-blue-200'
                      : 'bg-red-50 border-red-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs space-y-1">
                    <div className="font-bold text-sm text-stone-900">
                      {a.status === 'CONFIRMED' && `✓ ${a.shopName} confirmó tu cita`}
                      {a.status === 'COUNTER_PROPOSED' &&
                        `⚡ ${a.shopName} sugiere cambiar tu hora`}
                      {a.status === 'REJECTED' && `✕ ${a.shopName} no pudo confirmar este horario`}
                    </div>
                    <div className="text-stone-700">
                      {a.serviceName} •{' '}
                      {a.status === 'COUNTER_PROPOSED' ? (
                        <>
                          Nuevo horario propuesto:{' '}
                          <strong>
                            {formatDateFriendly(a.proposedDate || '')}{' '}
                            {formatTime12(a.proposedStartTime || '')}
                          </strong>
                        </>
                      ) : (
                        <>
                          {formatDateFriendly(a.date)} {formatTime12(a.startTime)}
                        </>
                      )}
                    </div>
                    {a.status === 'REJECTED' && a.rejectionReason && (
                      <div className="text-red-800">Motivo: {a.rejectionReason}</div>
                    )}
                  </div>

                  {a.status !== 'COUNTER_PROPOSED' && (
                    <button
                      type="button"
                      onClick={() => acknowledgeUpdate(a.id)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-semibold text-stone-700 shrink-0"
                    >
                      Entendido
                    </button>
                  )}
                </div>

                {a.status === 'COUNTER_PROPOSED' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => respondCounter(a.id, true)}
                      className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
                    >
                      Aceptar {formatTime12(a.proposedStartTime || '')} en 1 toque
                    </button>
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => respondCounter(a.id, false)}
                      className="px-3.5 py-2 rounded-xl bg-white border border-blue-200 text-blue-900 text-xs font-semibold"
                    >
                      No me queda, cancelar
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Loyalty / Visits Tracker per Shop */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-600" /> Mis Visitas por Barbería (Tarjeta de Lealtad)
          </h2>
        </div>

        {loyalty.length === 0 ? (
          <div className="p-5 rounded-2xl bg-white border border-stone-200 text-xs text-stone-500">
            Aquí aparecerán tus tarjetas de sellos únicamente en las barberías que tengan activada una promoción de visitas frecuentes.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {loyalty.map((l) => {
              const stamps = Array.from({ length: l.targetVisits }, (_, idx) => idx < l.progressInCycle);
              return (
                <div key={l.shopId} className="bg-white border border-stone-200 rounded-2xl p-4 space-y-3 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link to={`/${l.shopSlug}`} className="font-bold text-sm text-stone-900 hover:underline">
                        {l.shopName}
                      </Link>
                      <div className="text-xs text-stone-500">{l.neighborhood}</div>
                    </div>
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                      {l.completedVisits} corte{l.completedVisits === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {stamps.map((filled, idx) => (
                      <div
                        key={idx}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold border ${
                          filled
                            ? 'bg-stone-900 text-amber-400 border-stone-900'
                            : 'bg-stone-50 text-stone-400 border-stone-200'
                        }`}
                      >
                        {filled ? '✓' : idx + 1}
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-xs text-stone-600 flex-wrap gap-1">
                    <span>
                      Progreso: <strong>{l.progressInCycle} / {l.targetVisits}</strong> • Premio: <strong className="text-stone-900">{l.rewardText}</strong>
                    </span>
                    {l.rewardsEarned > 0 && (
                      <span className="font-bold text-emerald-700">
                        ★ {l.rewardsEarned} premio{l.rewardsEarned === 1 ? '' : 's'} desbloqueado{l.rewardsEarned === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Appointments History */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-stone-900 flex items-center gap-2">
          <Calendar className="w-4 h-4 text-amber-600" /> Mis Citas ({appointments.length})
        </h2>

        {appointments.length === 0 ? (
          <div className="p-6 rounded-2xl bg-white border border-stone-200 text-center space-y-2">
            <p className="text-sm text-stone-600">Aún no tienes citas registradas con esta cuenta.</p>
            <Link to="/" className="inline-block px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold">
              Explorar barberías en Guadalajara
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {appointments.map((a) => (
              <div key={a.id} className="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div>
                    <Link to={`/${a.shopSlug}`} className="font-bold text-sm text-stone-900 hover:underline">
                      {a.shopName}
                    </Link>
                    <div className="text-stone-500 flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3" /> {a.shopNeighborhood} • {a.staffName}
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold ${
                      a.status === 'CONFIRMED'
                        ? 'bg-emerald-50 text-emerald-700'
                        : a.status === 'PENDING'
                          ? 'bg-amber-50 text-amber-700'
                          : a.status === 'COUNTER_PROPOSED'
                            ? 'bg-blue-50 text-blue-700'
                            : a.status === 'COMPLETED'
                              ? 'bg-stone-900 text-amber-300'
                              : a.status === 'EXPIRED'
                                ? 'bg-stone-100 text-stone-600 border border-stone-200'
                                : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {(a.status === 'PENDING' || a.status === 'EXPIRED') && (
                      <Clock className="w-3 h-3" />
                    )}
                    {a.status === 'CONFIRMED' && <CheckCircle2 className="w-3 h-3" />}
                    {a.status === 'REJECTED' && <XCircle className="w-3 h-3" />}
                    {a.status === 'PENDING'
                      ? 'Pendiente'
                      : a.status === 'CONFIRMED'
                        ? 'Confirmada'
                        : a.status === 'COUNTER_PROPOSED'
                          ? 'Nuevo horario sugerido'
                          : a.status === 'COMPLETED'
                            ? 'Corte completado ✓'
                            : a.status === 'EXPIRED'
                              ? 'Expirada (sin respuesta)'
                              : a.status === 'REJECTED'
                                ? 'Rechazada'
                                : a.status === 'NO_SHOW'
                                  ? 'No asistió'
                                  : 'Cancelada'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
                  <div>
                    <span className="font-semibold text-stone-900">{a.serviceName}</span> •{' '}
                    <span>{formatDateFriendly(a.date)} {formatTime12(a.startTime)}</span> •{' '}
                    <strong>${a.quotedTotalMxn} MXN</strong>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {a.status === 'CONFIRMED' && (
                      <button
                        type="button"
                        onClick={() =>
                          downloadAppointmentIcs({
                            id: a.id,
                            shopName: a.shopName,
                            serviceName: a.serviceName,
                            staffName: a.staffName,
                            addressLine: a.shopAddress,
                            date: a.date,
                            startTime: a.startTime,
                            endTime: a.endTime,
                            quotedTotalMxn: a.quotedTotalMxn,
                            notes: a.clientNotes
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 font-semibold transition"
                      >
                        <CalendarPlus className="w-3 h-3" /> Agregar a mi calendario
                      </button>
                    )}
                    <Link
                      to={`/c/${a.id}`}
                      className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-stone-900 underline"
                    >
                      Ver detalle <ExternalLink className="w-3 h-3" />
                    </Link>
                    {['PENDING', 'CONFIRMED', 'COUNTER_PROPOSED'].includes(a.status) && (
                      <button
                        type="button"
                        disabled={busyId === a.id}
                        onClick={() => cancelAppt(a.id)}
                        className="text-red-600 font-semibold hover:underline"
                      >
                        Cancelar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
