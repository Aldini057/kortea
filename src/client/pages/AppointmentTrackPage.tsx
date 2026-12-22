import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Copy,
  MapPin,
  RefreshCw,
  CalendarPlus
} from 'lucide-react';
import {
  apiRequest,
  emitAppointmentChange,
  formatDateFriendly,
  formatTime12,
  isNotFoundError
} from '../api.js';
import { downloadAppointmentIcs } from '../ics.js';
import { ConfirmModal } from '../../components/ConfirmModal.js';

interface AppointmentDetail {
  id: string;
  status: string;
  clientName: string;
  clientPhone: string;
  clientNotes: string | null;
  date: string;
  startTime: string;
  endTime: string;
  quotedTotalMxn: number;
  rejectionReason: string | null;
  proposedDate: string | null;
  proposedStartTime: string | null;
  proposedEndTime: string | null;
  promotionTitle?: string | null;
  reservedProducts?: Array<{
    productId: string;
    productName: string;
    qty: number;
    unitPriceMxn: number;
  }>;
  staffName: string;
  shop: {
    name: string;
    slug: string;
    addressLine: string;
    mapsUrl: string | null;
    phoneWhatsapp: string;
  };
  service: {
    name: string;
    durationMin: number;
  };
}

function getStatusMeta(status: string): { label: string; badgeClass: string } {
  switch (status) {
    case 'CONFIRMED':
      return {
        label: 'Confirmada',
        badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      };
    case 'PENDING':
      return {
        label: 'Pendiente',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      };
    case 'COMPLETED':
      return {
        label: 'Completada',
        badgeClass: 'bg-white/[0.10] text-[#FAFAFA] border-white/[0.16]'
      };
    case 'COUNTER_PROPOSED':
      return {
        label: 'Nuevo horario sugerido',
        badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30'
      };
    case 'CANCELLED':
      return {
        label: 'Cancelada',
        badgeClass: 'bg-[#1C1C21] text-[#9A9AA3] border-white/[0.12]'
      };
    case 'EXPIRED':
      return {
        label: 'Expirada',
        badgeClass: 'bg-[#1C1C21] text-[#9A9AA3] border-white/[0.12]'
      };
    case 'REJECTED':
      return {
        label: 'Rechazada',
        badgeClass: 'bg-red-500/15 text-red-300 border-red-500/30'
      };
    case 'NO_SHOW':
      return {
        label: 'No asistió',
        badgeClass: 'bg-red-500/15 text-red-300 border-red-500/30'
      };
    default:
      return {
        label: status,
        badgeClass: 'bg-[#1C1C21] text-[#9A9AA3] border-white/[0.12]'
      };
  }
}

export function AppointmentTrackPage() {
  const { id } = useParams<{ id: string }>();
  const [appt, setAppt] = useState<AppointmentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [cancelMode, setCancelMode] = useState<'cancel' | 'decline-counter' | null>(null);
  const [error, setError] = useState('');
  const [loadErrorType, setLoadErrorType] = useState<'none' | 'not_found' | 'server'>('none');

  async function fetchAppt(showSpinner = false) {
    if (!id) return;
    if (showSpinner) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await apiRequest<{ appointment: AppointmentDetail }>(
        `/api/public/appointments/${encodeURIComponent(id)}`
      );
      setAppt(res.appointment);
      setLoadErrorType('none');
      setError('');
    } catch (err) {
      if (isNotFoundError(err)) {
        setAppt(null);
        setLoadErrorType('not_found');
        setError(err instanceof Error ? err.message : 'No encontramos esa cita.');
      } else {
        setLoadErrorType('server');
        setError('No pudimos cargar la información en este momento');
      }
    } finally {
      setLoading(false);
    }
  }

  const shouldPoll = Boolean(
    appt && (appt.status === 'PENDING' || appt.status === 'COUNTER_PROPOSED')
  );

  useEffect(() => {
    setAppt(null);
    setLoadErrorType('none');
    void fetchAppt(true);
  }, [id]);

  useEffect(() => {
    if (!shouldPoll) return;
    const timer = setInterval(() => {
      if (!document.hidden) {
        void fetchAppt();
      }
    }, 45_000);
    const onVisibilityChange = () => {
      if (!document.hidden) {
        void fetchAppt();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [id, shouldPoll]);

  async function respondCounter(accept: boolean) {
    if (!id) return;
    setBusy(true);
    try {
      await apiRequest(`/api/public/appointments/${encodeURIComponent(id)}/respond-counter`, {
        method: 'POST',
        body: JSON.stringify({ accept })
      });
      await fetchAppt();
      emitAppointmentChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al responder.');
    } finally {
      setBusy(false);
    }
  }

  async function cancelAppt() {
    if (!id) return;
    setBusy(true);
    try {
      await apiRequest(`/api/public/appointments/${encodeURIComponent(id)}/cancel`, {
        method: 'POST'
      });
      await fetchAppt();
      emitAppointmentChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cancelar.');
    } finally {
      setBusy(false);
    }
  }

  function copyLink() {
    navigator.clipboard.writeText(window.location.href).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-[#9A9AA3]">
        Cargando estado de tu cita...
      </div>
    );
  }

  if (!appt) {
    if (loadErrorType === 'not_found') {
      return (
        <div className="max-w-md mx-auto bg-[#141417] border border-white/[0.08] rounded-2xl p-6 text-center space-y-4">
          <div className="font-display font-bold text-lg text-[#FAFAFA]">Cita no encontrada</div>
          <p className="text-sm text-[#9A9AA3]">{error}</p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <Link
              to="/mis-citas"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-[#FAFAFA] text-xs font-semibold transition"
            >
              ← Volver a Mis Citas
            </Link>
            <Link
              to="/"
              className="inline-flex items-center justify-center px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
            >
              Buscar barbería
            </Link>
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-md mx-auto bg-[#141417] border border-white/[0.08] rounded-2xl p-6 text-center space-y-4">
        <div className="font-display font-bold text-lg text-[#FAFAFA]">
          No pudimos cargar la información en este momento
        </div>
        <p className="text-sm text-[#9A9AA3]">
          Ocurrió un problema temporal al consultar tu cita. Intenta nuevamente.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => void fetchAppt(true)}
            className="inline-flex items-center justify-center px-5 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
          >
            Reintentar
          </button>
          <Link
            to="/mis-citas"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-[#FAFAFA] text-xs font-semibold transition"
          >
            ← Volver a Mis Citas
          </Link>
        </div>
      </div>
    );
  }

  const statusMeta = getStatusMeta(appt.status);

  return (
    <div className="max-w-xl mx-auto space-y-4">
      <div>
        <Link
          to="/mis-citas"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-semibold text-[#FAFAFA] transition"
        >
          ← Volver a Mis Citas
        </Link>
      </div>

      <div className="bg-[#141417] border border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-5">
        {/* Prominent Status Badge & Refresh */}
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#9A9AA3]">
              Estado de tu cita
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${statusMeta.badgeClass}`}
            >
              {(appt.status === 'CONFIRMED' || appt.status === 'COMPLETED') && (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              )}
              {(appt.status === 'PENDING' || appt.status === 'EXPIRED') && (
                <Clock className="w-3.5 h-3.5 shrink-0" />
              )}
              {appt.status === 'COUNTER_PROPOSED' && (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              {(appt.status === 'REJECTED' ||
                appt.status === 'CANCELLED' ||
                appt.status === 'NO_SHOW') && <XCircle className="w-3.5 h-3.5 shrink-0" />}
              {statusMeta.label}
            </span>
          </div>

          <button
            type="button"
            onClick={() => fetchAppt()}
            className="p-2 rounded-full bg-[#1C1C21] border border-white/[0.08] text-[#9A9AA3] hover:text-[#FAFAFA] hover:border-white/20 transition"
            aria-label="Actualizar estado de la cita"
            title="Actualizar estado de la cita"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs font-medium text-red-300">
            {error}
          </div>
        )}

        {/* Status Banner */}
        {appt.status === 'PENDING' && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-3">
            <Clock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-amber-200">
                Solicitud enviada — Pendiente de aprobación
              </div>
              <p className="text-[#D4D4D8] text-xs mt-0.5">
                {appt.shop.name} acaba de recibir tu solicitud. Esta pantalla se actualiza sola en
                cuanto el barbero confirme.
              </p>
            </div>
          </div>
        )}

        {appt.status === 'CONFIRMED' && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-emerald-200">¡Cita Confirmada!</div>
              <p className="text-[#D4D4D8] text-xs mt-0.5">
                Tu lugar está apartado. Recuerda llegar 5 minutos antes y pagar directamente en el
                local.
              </p>
            </div>
          </div>
        )}

        {appt.status === 'COMPLETED' && (
          <div className="p-4 rounded-xl bg-[#1C1C21] border border-white/[0.10] flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-[#FAFAFA]">Cita completada</div>
              <p className="text-[#9A9AA3] text-xs mt-0.5">
                Tu servicio fue completado. ¡Gracias por tu visita!
              </p>
            </div>
          </div>
        )}

        {appt.status === 'COUNTER_PROPOSED' && (
          <div className="p-4 rounded-xl bg-sky-500/10 border border-sky-500/25 space-y-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
              <div className="text-sm">
                <div className="font-bold text-[#FAFAFA]">El barbero te sugiere otro horario</div>
                <p className="text-[#D4D4D8] text-xs mt-1">
                  A la hora original está ocupado, pero te ofrece atenderte el{' '}
                  <strong className="text-[#FAFAFA]">
                    {formatDateFriendly(appt.proposedDate || '')}
                  </strong>{' '}
                  a las{' '}
                  <strong className="text-[#FAFAFA]">
                    {formatTime12(appt.proposedStartTime || '')}
                  </strong>
                  .
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => respondCounter(true)}
                className="px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
              >
                Aceptar {formatTime12(appt.proposedStartTime || '')} en 1 toque
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setCancelMode('decline-counter')}
                className="px-4 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-[#FAFAFA] text-xs font-medium transition"
              >
                No me queda, cancelar
              </button>
            </div>
          </div>
        )}

        {appt.status === 'REJECTED' && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/25 flex items-start gap-3">
            <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-red-200">No fue posible confirmar este horario</div>
              <p className="text-[#D4D4D8] text-xs mt-0.5">
                Motivo del negocio:{' '}
                <strong className="text-[#FAFAFA]">
                  {appt.rejectionReason || 'Horario no disponible.'}
                </strong>
              </p>
              <Link
                to={`/${appt.shop.slug}`}
                className="inline-block mt-2 text-xs font-semibold text-[#FAFAFA] underline underline-offset-4 hover:text-[#D4D4D8]"
              >
                Ver otros días libres en {appt.shop.name} →
              </Link>
            </div>
          </div>
        )}

        {appt.status === 'CANCELLED' && (
          <div className="p-4 rounded-xl bg-[#1C1C21] border border-white/[0.08] text-sm text-[#9A9AA3] font-medium">
            Esta cita fue cancelada y el horario quedó libre.
          </div>
        )}

        {appt.status === 'EXPIRED' && (
          <div className="p-4 rounded-xl bg-[#1C1C21] border border-white/[0.08] flex items-start gap-3">
            <Clock className="w-5 h-5 text-[#9A9AA3] shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-[#FAFAFA]">Expirada (sin respuesta)</div>
              <p className="text-[#9A9AA3] text-xs mt-0.5">
                El tiempo para confirmar esta solicitud venció y el horario se liberó. Puedes elegir
                un nuevo horario disponible.
              </p>
              <Link
                to={`/${appt.shop.slug}`}
                className="inline-block mt-2 text-xs font-semibold text-[#FAFAFA] underline underline-offset-4 hover:text-[#D4D4D8]"
              >
                Ver horarios disponibles en {appt.shop.name} →
              </Link>
            </div>
          </div>
        )}

        {appt.status === 'NO_SHOW' && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-sm text-red-200 font-medium">
            Esta cita fue marcada como inasistencia (No Show).
          </div>
        )}

        {/* Details */}
        <div className="space-y-3 text-sm">
          <div className="pb-3 border-b border-white/[0.08]">
            <div className="text-xs text-[#9A9AA3]">Negocio</div>
            <Link
              to={`/${appt.shop.slug}`}
              className="font-display font-bold text-base text-[#FAFAFA] hover:underline"
            >
              {appt.shop.name}
            </Link>
            <div className="text-xs text-[#9A9AA3] flex items-center gap-1 mt-0.5">
              <MapPin className="w-3.5 h-3.5 shrink-0" /> {appt.shop.addressLine}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#1C1C21] border border-white/[0.08]">
              <div className="text-[#9A9AA3]">Día y Hora</div>
              <div className="font-bold text-[#FAFAFA] mt-0.5">
                {formatDateFriendly(appt.date)} • {formatTime12(appt.startTime)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#1C1C21] border border-white/[0.08]">
              <div className="text-[#9A9AA3]">
                {appt.status === 'COMPLETED'
                  ? 'Total pagado en local'
                  : appt.status === 'CANCELLED'
                    ? 'Total (cancelada)'
                    : 'Total a pagar en local'}
              </div>
              <div className="font-bold text-[#FAFAFA] mt-0.5">${appt.quotedTotalMxn} MXN</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#1C1C21] border border-white/[0.08]">
              <div className="text-[#9A9AA3]">Servicio</div>
              <div className="font-semibold text-[#FAFAFA] mt-0.5">{appt.service.name}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#1C1C21] border border-white/[0.08]">
              <div className="text-[#9A9AA3]">Atiende</div>
              <div className="font-semibold text-[#FAFAFA] mt-0.5">{appt.staffName}</div>
            </div>
          </div>

          {appt.promotionTitle && (
            <div className="text-xs text-[#D4D4D8] bg-[#1C1C21] border border-white/[0.08] p-3 rounded-xl font-medium">
              <strong className="text-[#FAFAFA]">Promo / Combo aplicado:</strong>{' '}
              {appt.promotionTitle}
            </div>
          )}

          {appt.reservedProducts && appt.reservedProducts.length > 0 && (
            <div className="text-xs text-[#D4D4D8] bg-[#1C1C21] border border-white/[0.08] p-3 rounded-xl">
              <strong className="text-[#FAFAFA]">Productos apartados:</strong>{' '}
              {appt.reservedProducts
                .map((p) => `${p.productName} x${p.qty} ($${p.unitPriceMxn * p.qty})`)
                .join(', ')}
            </div>
          )}

          {appt.clientNotes && (
            <div className="text-xs text-[#D4D4D8] bg-[#1C1C21] border border-white/[0.08] p-3 rounded-xl">
              <strong className="text-[#FAFAFA]">Tu nota:</strong> {appt.clientNotes}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.08]">
          <div className="flex flex-wrap items-center gap-2">
            {appt.status === 'CONFIRMED' && (
              <button
                type="button"
                onClick={() =>
                  downloadAppointmentIcs({
                    id: appt.id,
                    shopName: appt.shop.name,
                    serviceName: appt.service.name,
                    staffName: appt.staffName,
                    addressLine: appt.shop.addressLine,
                    date: appt.date,
                    startTime: appt.startTime,
                    endTime: appt.endTime,
                    quotedTotalMxn: appt.quotedTotalMxn,
                    notes: appt.clientNotes
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                Agregar a mi calendario
              </button>
            )}
            <button
              type="button"
              onClick={copyLink}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.08] text-xs font-semibold text-[#FAFAFA] transition"
            >
              <Copy className="w-3.5 h-3.5" />
              {copied ? '¡Enlace copiado!' : 'Guardar enlace de mi cita'}
            </button>
          </div>

          {['PENDING', 'CONFIRMED', 'COUNTER_PROPOSED'].includes(appt.status) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setCancelMode('cancel')}
              className="px-3.5 py-2 rounded-full text-xs font-semibold text-red-400 hover:bg-red-500/10 transition"
            >
              Cancelar cita
            </button>
          )}
        </div>
      </div>

      <ConfirmModal
        open={cancelMode !== null}
        variant="danger"
        title="¿Cancelar esta cita?"
        summaryItems={[
          { label: 'Negocio', value: appt.shop.name },
          { label: 'Servicio', value: appt.service.name },
          {
            label: 'Fecha y hora',
            value: `${formatDateFriendly(appt.date)} · ${formatTime12(appt.startTime)}`
          }
        ]}
        warningText="Se liberará el horario en la barbería y la cancelación es permanente."
        confirmLabel="Sí, cancelar cita"
        loading={busy}
        onConfirm={async () => {
          try {
            if (cancelMode === 'decline-counter') {
              await respondCounter(false);
            } else {
              await cancelAppt();
            }
          } finally {
            setCancelMode(null);
          }
        }}
        onCancel={() => setCancelMode(null)}
      />
    </div>
  );
}
