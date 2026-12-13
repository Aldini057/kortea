import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Calendar,
  Check,
  X,
  Clock,
  QrCode,
  Scissors,
  Power,
  ExternalLink,
  LogOut,
  Trash2,
  Plus,
  Download
} from 'lucide-react';
import { apiRequest, formatDateFriendly, formatTime12, getAuthToken, setAuthToken } from '../api.js';
import { DAY_NAMES_ES, ZMG_ZONES } from '../../shared/zmgZones.js';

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
  isRegisteredClient?: boolean;
  completedVisitsCount?: number;
}

interface OverviewData {
  todayGdl: string;
  selectedDate: string;
  shop: {
    id: string;
    slug: string;
    name: string;
    category: string;
    planTier: string;
    municipality: string;
    neighborhood: string;
    addressLine: string;
    mapsUrl: string | null;
    phoneWhatsapp: string;
    description: string | null;
    slotIntervalMin: number;
    isClosedRestOfToday: boolean;
    loyaltyTargetVisits: number;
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
}

interface ServiceRow {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  priceMxn: number;
  isActive: boolean;
}

interface ScheduleRow {
  day_of_week: number;
  open_time: string;
  close_time: string;
  break_start: string | null;
  break_end: string | null;
  is_closed: boolean;
}

export function OwnerPanelPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'AGENDA' | 'SERVICES' | 'SCHEDULES' | 'QR'>('AGENDA');
  const [selectedDate, setSelectedDate] = useState('');
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Quick reject / counter-propose controls per appointment id
  const [counterId, setCounterId] = useState<string | null>(null);
  const [counterTime, setCounterTime] = useState('18:00');
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('Hoy cerramos temprano');
  const [rejectCloseToday, setRejectCloseToday] = useState(false);

  // New service form
  const [newSvcName, setNewSvcName] = useState('');
  const [newSvcDuration, setNewSvcDuration] = useState(30);
  const [newSvcPrice, setNewSvcPrice] = useState(150);

  // Editable profile fields
  const [profName, setProfName] = useState('');
  const [profMunicipality, setProfMunicipality] = useState('Guadalajara');
  const [profNeighborhood, setProfNeighborhood] = useState('');
  const [profAddress, setProfAddress] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profDesc, setProfDesc] = useState('');

  async function loadAll(dateOverride?: string) {
    if (!getAuthToken()) {
      navigate('/acceso');
      return;
    }
    try {
      const qDate = dateOverride || selectedDate;
      const ov = await apiRequest<OverviewData>(
        `/api/panel/overview${qDate ? `?date=${encodeURIComponent(qDate)}` : ''}`,
        {},
        true
      );
      setOverview(ov);
      if (!selectedDate) setSelectedDate(ov.todayGdl);

      setProfName(ov.shop.name);
      setProfMunicipality(ov.shop.municipality);
      setProfNeighborhood(ov.shop.neighborhood);
      setProfAddress(ov.shop.addressLine);
      setProfPhone(ov.shop.phoneWhatsapp);
      setProfDesc(ov.shop.description || '');

      const [svRes, scRes] = await Promise.all([
        apiRequest<{ services: ServiceRow[] }>('/api/panel/services', {}, true),
        apiRequest<{ schedules: ScheduleRow[] }>('/api/panel/schedules', {}, true)
      ]);
      setServices(svRes.services);
      setSchedules(scRes.schedules);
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

  async function decide(id: string, body: Record<string, unknown>, toast: string) {
    try {
      await apiRequest(`/api/panel/appointments/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify(body)
      }, true);
      setCounterId(null);
      setRejectId(null);
      setMsg(toast);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al procesar cita.');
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

  async function deleteService(id: string) {
    try {
      await apiRequest(`/api/panel/services/${id}`, { method: 'DELETE' }, true);
      setMsg('Servicio eliminado/pausado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar.');
    }
  }

  async function saveSchedules() {
    try {
      await apiRequest('/api/panel/schedules', {
        method: 'PUT',
        body: JSON.stringify({ schedules })
      }, true);
      setMsg('Horarios semanales guardados correctamente.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar horarios.');
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/panel/profile',
        {
          method: 'PUT',
          body: JSON.stringify({
            name: profName,
            municipality: profMunicipality,
            neighborhood: profNeighborhood,
            addressLine: profAddress,
            phoneWhatsapp: profPhone,
            description: profDesc
          })
        },
        true
      );
      setMsg('Perfil actualizado.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar.');
    }
  }

  function logout() {
    setAuthToken(null);
    navigate('/');
  }

  if (loading || !overview) {
    return <div className="py-12 text-center text-sm text-stone-500">Cargando panel de tu negocio...</div>;
  }

  const neighborhoods =
    ZMG_ZONES.find((z) => z.municipality === profMunicipality)?.neighborhoods || [];

  return (
    <div className="space-y-5">
      {/* Owner Top Summary + Emergency Close Today */}
      <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold text-stone-900">{overview.shop.name}</h1>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-stone-100 border border-stone-200 font-semibold text-stone-700">
              Plan {overview.shop.planTier === 'FREE' ? 'Gratis ($0)' : overview.shop.planTier}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-stone-500">
            <Link to={`/${overview.shop.slug}`} className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline">
              Ver mi página pública <ExternalLink className="w-3 h-3" />
            </Link>
            <span>•</span>
            <span>{overview.shop.neighborhood}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleCloseToday}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
              overview.shop.isClosedRestOfToday
                ? 'bg-red-600 text-white border-red-600'
                : 'bg-white text-stone-800 border-stone-300 hover:border-stone-900'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {overview.shop.isClosedRestOfToday ? 'Cerrado hoy (Toca para reabrir)' : 'Cerrar resto de hoy'}
          </button>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-stone-200 text-xs font-medium text-stone-600 hover:text-stone-900"
          >
            <LogOut className="w-3.5 h-3.5" /> Salir
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex justify-between items-center">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="text-emerald-700 underline">
            OK
          </button>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[
          { id: 'AGENDA', label: `Agenda (${overview.pendingAppointments.length} por aprobar)`, icon: Calendar },
          { id: 'SERVICES', label: 'Mis Servicios', icon: Scissors },
          { id: 'SCHEDULES', label: 'Horarios', icon: Clock },
          { id: 'QR', label: 'Mi Perfil y Código QR', icon: QrCode }
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition ${
                active
                  ? 'bg-stone-900 text-white border-stone-900'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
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
          <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-bold text-stone-900">
              Solicitudes por responder ({overview.pendingAppointments.length})
            </h2>

            {overview.pendingAppointments.length === 0 ? (
              <div className="p-6 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-500 text-center">
                No tienes solicitudes pendientes. Comparte tu link o QR para recibir citas aquí.
              </div>
            ) : (
              <div className="space-y-3">
                {overview.pendingAppointments.map((a) => (
                  <div key={a.id} className="p-4 rounded-xl border border-amber-300 bg-amber-50/40 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-stone-900">
                          {a.clientName} • {formatDateFriendly(a.date, overview.todayGdl)} {formatTime12(a.startTime)}
                        </div>
                        <div className="text-xs text-stone-600">
                          {a.serviceName} ({a.serviceDuration} min) • Tel: {a.clientPhone}
                        </div>
                        <div className="text-[11px] font-semibold text-amber-800 mt-0.5">
                          {a.isRegisteredClient ? 'Cuenta verificada' : 'Sin cuenta'} •{' '}
                          {a.completedVisitsCount || 0} / {overview.shop.loyaltyTargetVisits} cortes completados aquí
                        </div>
                        {a.clientNotes && (
                          <div className="text-xs text-stone-700 mt-1 italic">"{a.clientNotes}"</div>
                        )}
                      </div>
                      <span className="font-bold text-sm text-stone-900">${a.quotedTotalMxn}</span>
                    </div>

                    {a.status === 'COUNTER_PROPOSED' ? (
                      <div className="text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 p-2.5 rounded-lg">
                        Contrapropuesta enviada ({formatTime12(a.proposedStartTime || '')}). Esperando clic del cliente.
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => decide(a.id, { action: 'ACCEPT' }, `Cita de ${a.clientName} confirmada.`)}
                          className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> Aceptar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCounterId(counterId === a.id ? null : a.id);
                            setRejectId(null);
                          }}
                          className="py-2 rounded-xl bg-white border border-stone-300 text-stone-800 text-xs font-semibold"
                        >
                          Otra hora
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectId(rejectId === a.id ? null : a.id);
                            setCounterId(null);
                          }}
                          className="py-2 rounded-xl bg-white border border-red-200 text-red-600 text-xs font-semibold inline-flex items-center justify-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" /> Rechazar
                        </button>
                      </div>
                    )}

                    {/* Counter-propose drawer */}
                    {counterId === a.id && (
                      <div className="p-3 rounded-xl bg-white border border-stone-200 space-y-2 text-xs">
                        <div className="font-semibold text-stone-800">Sugerir nueva hora para {formatDateFriendly(a.date, overview.todayGdl)}:</div>
                        <div className="flex gap-2">
                          <input
                            type="time"
                            value={counterTime}
                            onChange={(e) => setCounterTime(e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              decide(
                                a.id,
                                { action: 'COUNTER', proposedDate: a.date, proposedStartTime: counterTime },
                                `Se sugirió ${formatTime12(counterTime)} a ${a.clientName}.`
                              )
                            }
                            className="px-3 py-1.5 rounded-lg bg-stone-900 text-white font-semibold"
                          >
                            Enviar propuesta
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Reject drawer */}
                    {rejectId === a.id && (
                      <div className="p-3 rounded-xl bg-white border border-red-200 space-y-2 text-xs">
                        <div className="font-semibold text-stone-800">Motivo rápido:</div>
                        <select
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300"
                        >
                          <option value="Hoy cerramos temprano">Hoy cerramos temprano</option>
                          <option value="Horario ocupado de último minuto">Horario ocupado de último minuto</option>
                          <option value="Imprevisto personal, intenta mañana">Imprevisto personal, intenta mañana</option>
                        </select>
                        <label className="flex items-center gap-2 text-stone-700">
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
                              { action: 'REJECT', reason: rejectReason, closeRestOfToday: rejectCloseToday },
                              'Solicitud rechazada.'
                            )
                          }
                          className="w-full py-2 rounded-lg bg-red-600 text-white font-semibold"
                        >
                          Confirmar rechazo
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Day Agenda */}
          <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-stone-900">Agenda del día</h2>
              <input
                type="date"
                value={selectedDate || overview.todayGdl}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  void loadAll(e.target.value);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-stone-300 text-xs"
              />
            </div>

            {overview.dayAppointments.length === 0 ? (
              <div className="p-6 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-500 text-center">
                No hay citas registradas para {formatDateFriendly(selectedDate || overview.todayGdl, overview.todayGdl)}.
              </div>
            ) : (
              <div className="space-y-2.5">
                {overview.dayAppointments.map((a) => (
                  <div key={a.id} className="p-3.5 rounded-xl border border-stone-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-bold text-sm text-stone-900">
                          {formatTime12(a.startTime)} — {a.clientName}
                        </div>
                        <div className="text-stone-500">
                          {a.serviceName} • ${a.quotedTotalMxn} • Tel: {a.clientPhone}
                        </div>
                        <div className="text-[11px] font-medium text-stone-600 mt-0.5">
                          Historial en local: {a.completedVisitsCount || 0} / {overview.shop.loyaltyTargetVisits} cortes
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full font-semibold ${
                          a.status === 'CONFIRMED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : a.status === 'PENDING'
                              ? 'bg-amber-50 text-amber-700'
                              : a.status === 'COMPLETED'
                                ? 'bg-stone-900 text-amber-300'
                                : a.status === 'COUNTER_PROPOSED'
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'bg-stone-100 text-stone-600'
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
                                : a.status === 'NO_SHOW'
                                  ? 'No asistió'
                                  : a.status}
                      </span>
                    </div>

                    {a.status === 'CONFIRMED' && (
                      <div className="flex flex-wrap gap-2 pt-1 border-t border-stone-100">
                        <button
                          type="button"
                          onClick={() =>
                            decide(
                              a.id,
                              { action: 'COMPLETE' },
                              `✓ Corte de ${a.clientName} completado y sumado a su historial.`
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white font-semibold"
                        >
                          ✓ Asistió (Sumar corte)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            decide(a.id, { action: 'NO_SHOW' }, `${a.clientName} marcado como No Asistió.`)
                          }
                          className="px-3 py-1.5 rounded-lg border border-stone-200 text-stone-600 hover:text-red-600 font-medium"
                        >
                          No asistió
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SERVICES */}
      {tab === 'SERVICES' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <form onSubmit={addService} className="md:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 space-y-3 h-fit">
            <h2 className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Agregar servicio nuevo
            </h2>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Nombre del servicio</label>
              <input
                type="text"
                required
                value={newSvcName}
                onChange={(e) => setNewSvcName(e.target.value)}
                placeholder="Ej. Fade + Ceja con navaja"
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Duración (min)</label>
                <select
                  value={newSvcDuration}
                  onChange={(e) => setNewSvcDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
                >
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                  <option value={45}>45 min</option>
                  <option value={60}>60 min</option>
                  <option value={90}>90 min</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Precio (MXN)</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={newSvcPrice}
                  onChange={(e) => setNewSvcPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
                />
              </div>
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold">
              Guardar servicio
            </button>
          </form>

          <div className="md:col-span-7 bg-white border border-stone-200 rounded-2xl p-5 space-y-2.5">
            <h2 className="text-sm font-bold text-stone-900">Catálogo actual</h2>
            {services.filter((s) => s.isActive).map((s) => (
              <div key={s.id} className="p-3 rounded-xl border border-stone-200 flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-sm text-stone-900">{s.name}</div>
                  <div className="text-stone-500">{s.durationMin} min • ${s.priceMxn} MXN</div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteService(s.id)}
                  className="p-2 text-stone-400 hover:text-red-600"
                  title="Eliminar servicio"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: SCHEDULES */}
      {tab === 'SCHEDULES' && (
        <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-stone-900">Horarios habituales de la semana</h2>
            <button
              type="button"
              onClick={saveSchedules}
              className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold"
            >
              Guardar cambios
            </button>
          </div>
          <div className="space-y-2">
            {schedules.map((sc, idx) => (
              <div key={sc.day_of_week} className="p-3 rounded-xl border border-stone-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 min-w-[140px]">
                  <input
                    type="checkbox"
                    checked={!sc.is_closed}
                    onChange={(e) => {
                      const next = [...schedules];
                      next[idx] = { ...sc, is_closed: !e.target.checked };
                      setSchedules(next);
                    }}
                    className="w-4 h-4 accent-stone-900"
                  />
                  <span className="font-bold text-stone-900">{DAY_NAMES_ES[sc.day_of_week]}</span>
                </div>

                {sc.is_closed ? (
                  <span className="text-stone-400 font-medium">Cerrado este día</span>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-stone-500">Abre:</label>
                    <input
                      type="time"
                      value={sc.open_time}
                      onChange={(e) => {
                        const next = [...schedules];
                        next[idx] = { ...sc, open_time: e.target.value };
                        setSchedules(next);
                      }}
                      className="px-2 py-1 rounded-lg border border-stone-300"
                    />
                    <label className="text-stone-500">Cierra:</label>
                    <input
                      type="time"
                      value={sc.close_time}
                      onChange={(e) => {
                        const next = [...schedules];
                        next[idx] = { ...sc, close_time: e.target.value };
                        setSchedules(next);
                      }}
                      className="px-2 py-1 rounded-lg border border-stone-300"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: PROFILE & QR */}
      {tab === 'QR' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 space-y-4 text-center">
            <h2 className="text-sm font-bold text-stone-900">Tu Código QR para el Espejo</h2>
            <img
              src={overview.qr.qrDataUrl}
              alt="Código QR Kortea"
              className="w-48 h-48 mx-auto rounded-xl border border-stone-200 p-2 bg-white"
            />
            <div className="text-xs space-y-1 text-stone-600">
              {overview.qr.code && (
                <div>
                  Sticker asignado: <strong>#{overview.qr.code}</strong> • Escaneos: <strong>{overview.qr.scansCount}</strong>
                </div>
              )}
              <div className="font-mono text-[11px] bg-stone-50 p-2 rounded-lg break-all border border-stone-200">
                {overview.qr.publicUrl}
              </div>
            </div>
            <a
              href={overview.qr.qrDataUrl}
              download={`kortea-qr-${overview.shop.slug}.png`}
              className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" /> Descargar imagen QR para imprimir
            </a>
          </div>

          <form onSubmit={saveProfile} className="md:col-span-7 bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-stone-900">Datos del negocio</h2>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Nombre público</label>
              <input
                type="text"
                required
                value={profName}
                onChange={(e) => setProfName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Municipio</label>
                <select
                  value={profMunicipality}
                  onChange={(e) => {
                    setProfMunicipality(e.target.value);
                    const first = ZMG_ZONES.find((z) => z.municipality === e.target.value)?.neighborhoods[0] || '';
                    setProfNeighborhood(first);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
                >
                  {ZMG_ZONES.map((z) => (
                    <option key={z.municipality} value={z.municipality}>
                      {z.municipality}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Colonia</label>
                <select
                  value={profNeighborhood}
                  onChange={(e) => setProfNeighborhood(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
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
              <label className="block text-xs font-medium text-stone-700 mb-1">Dirección</label>
              <input
                type="text"
                value={profAddress}
                onChange={(e) => setProfAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">WhatsApp</label>
              <input
                type="tel"
                value={profPhone}
                onChange={(e) => setProfPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Descripción breve</label>
              <textarea
                rows={2}
                value={profDesc}
                onChange={(e) => setProfDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <button type="submit" className="px-4 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold">
              Guardar perfil
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
