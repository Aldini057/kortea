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
  clearAllSessions,
  clientApiRequest,
  emitAppointmentChange,
  formatDateFriendly,
  formatTime12,
  getClientToken,
  setClientToken
} from '../api.js';
import { downloadAppointmentIcs } from '../ics.js';
import { ConfirmModal } from '../../components/ConfirmModal.js';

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
  const [cancelTarget, setCancelTarget] = useState<{
    id: string;
    mode: 'cancel' | 'decline-counter';
    shopName: string;
    serviceName: string;
    date: string;
    startTime: string;
  } | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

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
    clearAllSessions();
    navigate('/');
  }

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-[#9A9AA3]">
        Cargando tus citas y visitas...
      </div>
    );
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
      <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-[#9A9AA3]">
              Cuenta de Cliente Kortea
            </span>
            <h1 className="font-display text-xl font-bold text-[#FAFAFA]">{client?.fullName}</h1>
            <div className="text-xs text-[#9A9AA3]">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-semibold text-[#FAFAFA] transition"
              >
                <Bell
                  className={`w-3.5 h-3.5 ${pushSubscribed ? 'text-emerald-400' : 'text-[#9A9AA3]'}`}
                />
                {pushSubscribed
                  ? 'Alertas Push activas'
                  : pushBusy
                    ? 'Activando...'
                    : 'Activar alertas Push'}
              </button>
            )}
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
            >
              <Scissors className="w-3.5 h-3.5 text-[#0B0B0D]" /> Agendar nuevo corte
            </Link>
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Salir
            </button>
          </div>
        </div>
        {pushMsg && (
          <div className="text-xs text-[#FAFAFA] bg-[#1C1C21] border border-white/[0.08] px-3 py-2 rounded-xl">
            {pushMsg}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs font-semibold text-red-300">
          {error}
        </div>
      )}

      {/* Live Alerts / Pending Actions */}
      {unreadAlerts.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#FAFAFA] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#9A9AA3]" />
              Avisos nuevos de tus barberías ({unreadAlerts.length})
            </h2>
            {unreadAlerts.some((a) => a.status !== 'COUNTER_PROPOSED') && (
              <button
                type="button"
                onClick={() => acknowledgeUpdate()}
                className="text-xs font-semibold text-[#9A9AA3] hover:text-[#FAFAFA] underline underline-offset-4 transition"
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
                    ? 'bg-emerald-500/10 border-emerald-500/25'
                    : a.status === 'COUNTER_PROPOSED'
                      ? 'bg-sky-500/10 border-sky-500/25'
                      : 'bg-red-500/10 border-red-500/25'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs space-y-1">
                    <div className="font-bold text-sm text-[#FAFAFA]">
                      {a.status === 'CONFIRMED' && `✓ ${a.shopName} confirmó tu cita`}
                      {a.status === 'COUNTER_PROPOSED' &&
                        `⚡ ${a.shopName} sugiere cambiar tu hora`}
                      {a.status === 'REJECTED' && `✕ ${a.shopName} no pudo confirmar este horario`}
                    </div>
                    <div className="text-[#9A9AA3]">
                      {a.serviceName} •{' '}
                      {a.status === 'COUNTER_PROPOSED' ? (
                        <>
                          Nuevo horario propuesto:{' '}
                          <strong className="text-[#FAFAFA]">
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
                      <div className="text-red-300">Motivo: {a.rejectionReason}</div>
                    )}
                  </div>

                  {a.status !== 'COUNTER_PROPOSED' && (
                    <button
                      type="button"
                      onClick={() => acknowledgeUpdate(a.id)}
                      className="px-3.5 py-1.5 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-semibold text-[#FAFAFA] shrink-0 transition"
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
                      className="px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
                    >
                      Aceptar {formatTime12(a.proposedStartTime || '')} en 1 toque
                    </button>
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() =>
                        setCancelTarget({
                          id: a.id,
                          mode: 'decline-counter',
                          shopName: a.shopName,
                          serviceName: a.serviceName,
                          date: a.date,
                          startTime: a.startTime
                        })
                      }
                      className="px-3.5 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-[#FAFAFA] text-xs font-semibold transition"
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
          <h2 className="text-base font-bold text-[#FAFAFA] flex items-center gap-2">
            <Award className="w-4 h-4 text-[#9A9AA3]" /> Mis Visitas por Barbería (Tarjeta de Lealtad)
          </h2>
        </div>

        {loyalty.length === 0 ? (
          <div className="p-5 rounded-2xl bg-[#141417] border border-white/[0.08] text-xs text-[#9A9AA3]">
            Aquí aparecerán tus tarjetas de sellos únicamente en las barberías que tengan activada una promoción de visitas frecuentes.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {loyalty.map((l) => {
              const stamps = Array.from({ length: l.targetVisits }, (_, idx) => idx < l.progressInCycle);
              return (
                <div
                  key={l.shopId}
                  className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        to={`/${l.shopSlug}`}
                        className="font-bold text-sm text-[#FAFAFA] hover:text-[#9A9AA3] hover:underline"
                      >
                        {l.shopName}
                      </Link>
                      <div className="text-xs text-[#9A9AA3]">{l.neighborhood}</div>
                    </div>
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[#1C1C21] text-[#FAFAFA] border border-white/[0.08]">
                      {l.completedVisits} corte{l.completedVisits === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {stamps.map((filled, idx) => (
                      <div
                        key={idx}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold border ${
                          filled
                            ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                            : 'bg-[#1C1C21] text-[#9A9AA3] border-white/[0.08]'
                        }`}
                      >
                        {filled ? '✓' : idx + 1}
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-xs text-[#9A9AA3] flex-wrap gap-1">
                    <span>
                      Progreso: <strong className="text-[#FAFAFA]">{l.progressInCycle} / {l.targetVisits}</strong> • Premio: <strong className="text-[#FAFAFA]">{l.rewardText}</strong>
                    </span>
                    {l.rewardsEarned > 0 && (
                      <span className="font-bold text-emerald-400">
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
        <h2 className="text-base font-bold text-[#FAFAFA] flex items-center gap-2">
          <Calendar className="w-4 h-4 text-[#9A9AA3]" /> Mis Citas ({appointments.length})
        </h2>

        {appointments.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#141417] border border-white/[0.08] text-center space-y-3">
            <p className="text-sm text-[#9A9AA3]">Aún no tienes citas registradas con esta cuenta.</p>
            <Link
              to="/"
              className="inline-block px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
            >
              Explorar barberías en Guadalajara
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {appointments.map((a) => (
              <div
                key={a.id}
                className="bg-[#141417] border border-white/[0.08] rounded-2xl p-4 space-y-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div>
                    <Link
                      to={`/${a.shopSlug}`}
                      className="font-bold text-sm text-[#FAFAFA] hover:text-[#9A9AA3] hover:underline"
                    >
                      {a.shopName}
                    </Link>
                    <div className="text-[#9A9AA3] flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3" /> {a.shopNeighborhood} • {a.staffName}
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold border ${
                      a.status === 'CONFIRMED'
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                        : a.status === 'PENDING'
                          ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                          : a.status === 'COUNTER_PROPOSED'
                            ? 'bg-sky-500/10 text-sky-300 border-sky-500/25'
                            : a.status === 'COMPLETED'
                              ? 'bg-white/[0.08] text-[#FAFAFA] border-white/[0.12]'
                              : a.status === 'EXPIRED' || a.status === 'CANCELLED'
                                ? 'bg-[#1C1C21] text-[#9A9AA3] border-white/[0.08]'
                                : 'bg-red-500/10 text-red-300 border-red-500/25'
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

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                  <div className="text-[#9A9AA3]">
                    <span className="font-semibold text-[#FAFAFA]">{a.serviceName}</span> •{' '}
                    <span>{formatDateFriendly(a.date)} {formatTime12(a.startTime)}</span> •{' '}
                    <strong className="text-[#9A9AA3]">${a.quotedTotalMxn} MXN</strong>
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
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-[#FAFAFA] font-semibold transition"
                      >
                        <CalendarPlus className="w-3 h-3" /> Agregar a mi calendario
                      </button>
                    )}
                    <Link
                      to={`/c/${a.id}`}
                      className="inline-flex items-center gap-1 font-semibold text-[#FAFAFA] hover:text-[#9A9AA3] underline underline-offset-4 transition"
                    >
                      Ver detalle <ExternalLink className="w-3 h-3" />
                    </Link>
                    {['PENDING', 'CONFIRMED', 'COUNTER_PROPOSED'].includes(a.status) && (
                      <button
                        type="button"
                        disabled={busyId === a.id}
                        onClick={() =>
                          setCancelTarget({
                            id: a.id,
                            mode: 'cancel',
                            shopName: a.shopName,
                            serviceName: a.serviceName,
                            date: a.date,
                            startTime: a.startTime
                          })
                        }
                        className="text-red-400 font-semibold hover:text-red-300 hover:underline"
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

      <ConfirmModal
        open={cancelTarget !== null}
        variant="danger"
        title="¿Cancelar esta cita?"
        summaryItems={
          cancelTarget
            ? [
                { label: 'Negocio', value: cancelTarget.shopName },
                { label: 'Servicio', value: cancelTarget.serviceName },
                {
                  label: 'Fecha y hora',
                  value: `${formatDateFriendly(cancelTarget.date)} · ${formatTime12(cancelTarget.startTime)}`
                }
              ]
            : undefined
        }
        warningText="Se liberará el horario en la barbería y la cancelación es permanente. Si cambias de opinión tendrás que reservar nuevamente."
        confirmLabel="Sí, cancelar cita"
        loading={Boolean(cancelTarget && busyId === cancelTarget.id)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          try {
            if (cancelTarget.mode === 'decline-counter') {
              await respondCounter(cancelTarget.id, false);
            } else {
              await cancelAppt(cancelTarget.id);
            }
          } finally {
            setCancelTarget(null);
          }
        }}
        onCancel={() => setCancelTarget(null)}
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
          logout();
        }}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </div>
  );
}
