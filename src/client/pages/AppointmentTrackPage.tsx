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
import { apiRequest, emitAppointmentChange, formatDateFriendly, formatTime12 } from '../api.js';
import { downloadAppointmentIcs } from '../ics.js';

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

export function AppointmentTrackPage() {
  const { id } = useParams<{ id: string }>();
  const [appt, setAppt] = useState<AppointmentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  async function fetchAppt() {
    if (!id) return;
    try {
      const res = await apiRequest<{ appointment: AppointmentDetail }>(
        `/api/public/appointments/${encodeURIComponent(id)}`
      );
      setAppt(res.appointment);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No encontramos esa cita.');
    } finally {
      setLoading(false);
    }
  }

  const shouldPoll =
    !appt || appt.status === 'PENDING' || appt.status === 'COUNTER_PROPOSED';

  useEffect(() => {
    void fetchAppt();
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
    return <div className="py-12 text-center text-sm text-stone-500">Cargando estado de tu cita...</div>;
  }

  if (!appt) {
    return (
      <div className="max-w-md mx-auto bg-white border border-stone-200 rounded-2xl p-6 text-center space-y-3">
        <div className="font-bold text-stone-900">Cita no encontrada</div>
        <p className="text-sm text-stone-500">{error}</p>
        <Link to="/" className="inline-block px-4 py-2 rounded-xl bg-stone-900 text-white text-sm font-semibold">
          Buscar barbería
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-4">
      <div className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        {/* Status Banner */}
        {appt.status === 'PENDING' && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3">
            <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-amber-950">Solicitud enviada — Pendiente de aprobación</div>
              <p className="text-amber-800 text-xs mt-0.5">
                {appt.shop.name} acaba de recibir tu solicitud. Esta pantalla se actualiza sola en cuanto el barbero confirme.
              </p>
            </div>
          </div>
        )}

        {appt.status === 'CONFIRMED' && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-emerald-950">¡Cita Confirmada!</div>
              <p className="text-emerald-800 text-xs mt-0.5">
                Tu lugar está apartado. Recuerda llegar 5 minutos antes y pagar directamente en el local.
              </p>
            </div>
          </div>
        )}

        {appt.status === 'COUNTER_PROPOSED' && (
          <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 space-y-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
              <div className="text-sm">
                <div className="font-bold text-blue-950">El barbero te sugiere otro horario</div>
                <p className="text-blue-900 text-xs mt-1">
                  A la hora original está ocupado, pero te ofrece atenderte el{' '}
                  <strong>{formatDateFriendly(appt.proposedDate || '')}</strong> a las{' '}
                  <strong>{formatTime12(appt.proposedStartTime || '')}</strong>.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => respondCounter(true)}
                className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
              >
                Aceptar {formatTime12(appt.proposedStartTime || '')} en 1 toque
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => respondCounter(false)}
                className="px-4 py-2 rounded-xl bg-white border border-blue-200 text-blue-900 text-xs font-medium"
              >
                No me queda, cancelar
              </button>
            </div>
          </div>
        )}

        {appt.status === 'REJECTED' && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3">
            <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-red-950">No fue posible confirmar este horario</div>
              <p className="text-red-800 text-xs mt-0.5">
                Motivo del negocio: <strong>{appt.rejectionReason || 'Horario no disponible.'}</strong>
              </p>
              <Link
                to={`/${appt.shop.slug}`}
                className="inline-block mt-2 text-xs font-semibold text-red-900 underline"
              >
                Ver otros días libres en {appt.shop.name} →
              </Link>
            </div>
          </div>
        )}

        {appt.status === 'CANCELLED' && (
          <div className="p-4 rounded-xl bg-stone-100 border border-stone-200 text-sm text-stone-700 font-medium">
            Esta cita fue cancelada y el horario quedó libre.
          </div>
        )}

        {appt.status === 'EXPIRED' && (
          <div className="p-4 rounded-xl bg-stone-100 border border-stone-200 flex items-start gap-3">
            <Clock className="w-5 h-5 text-stone-500 shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-bold text-stone-800">Expirada (sin respuesta)</div>
              <p className="text-stone-600 text-xs mt-0.5">
                El tiempo para confirmar esta solicitud venció y el horario se liberó. Puedes elegir
                un nuevo horario disponible.
              </p>
              <Link
                to={`/${appt.shop.slug}`}
                className="inline-block mt-2 text-xs font-semibold text-stone-900 underline"
              >
                Ver horarios disponibles en {appt.shop.name} →
              </Link>
            </div>
          </div>
        )}

        {/* Details */}
        <div className="space-y-3 text-sm">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-stone-100">
            <div>
              <div className="text-xs text-stone-500">Negocio</div>
              <Link to={`/${appt.shop.slug}`} className="font-bold text-base text-stone-900 hover:underline">
                {appt.shop.name}
              </Link>
              <div className="text-xs text-stone-500 flex items-center gap-1 mt-0.5">
                <MapPin className="w-3.5 h-3.5" /> {appt.shop.addressLine}
              </div>
            </div>
            <button
              type="button"
              onClick={() => fetchAppt()}
              className="p-2 rounded-lg border border-stone-200 text-stone-500 hover:text-stone-900"
              title="Actualizar estado"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-stone-50">
              <div className="text-stone-500">Día y Hora</div>
              <div className="font-bold text-stone-900 mt-0.5">
                {formatDateFriendly(appt.date)} • {formatTime12(appt.startTime)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50">
              <div className="text-stone-500">Total a pagar en local</div>
              <div className="font-bold text-stone-900 mt-0.5">${appt.quotedTotalMxn} MXN</div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50">
              <div className="text-stone-500">Servicio</div>
              <div className="font-semibold text-stone-900 mt-0.5">{appt.service.name}</div>
            </div>
            <div className="p-3 rounded-xl bg-stone-50">
              <div className="text-stone-500">Atiende</div>
              <div className="font-semibold text-stone-900 mt-0.5">{appt.staffName}</div>
            </div>
          </div>

          {appt.promotionTitle && (
            <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 p-3 rounded-xl font-medium">
              <strong>Promo / Combo aplicado:</strong> {appt.promotionTitle}
            </div>
          )}

          {appt.reservedProducts && appt.reservedProducts.length > 0 && (
            <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 p-3 rounded-xl">
              <strong>Productos apartados:</strong>{' '}
              {appt.reservedProducts
                .map((p) => `${p.productName} x${p.qty} ($${p.unitPriceMxn * p.qty})`)
                .join(', ')}
            </div>
          )}

          {appt.clientNotes && (
            <div className="text-xs text-stone-600 bg-stone-50 p-3 rounded-xl">
              <strong>Tu nota:</strong> {appt.clientNotes}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                Agregar a mi calendario
              </button>
            )}
            <button
              type="button"
              onClick={copyLink}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              <Copy className="w-3.5 h-3.5" />
              {copied ? '¡Enlace copiado!' : 'Guardar enlace de mi cita'}
            </button>
          </div>

          {['PENDING', 'CONFIRMED', 'COUNTER_PROPOSED'].includes(appt.status) && (
            <button
              type="button"
              disabled={busy}
              onClick={cancelAppt}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50"
            >
              Cancelar cita
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
