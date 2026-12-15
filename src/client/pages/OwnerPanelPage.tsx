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
  Download,
  Wallet,
  MessageCircle,
  FileText,
  Printer,
  RotateCcw,
  Send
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
    telegramConnected: boolean;
    telegramBotUsername: string | null;
    loyaltyTargetVisits: number;
    loyaltyEnabled: boolean;
    loyaltyRewardText: string;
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

interface CashMovementRow {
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
}

interface CashSummary {
  date: string;
  totalIn: number;
  totalOut: number;
  netCash: number;
  cashInDrawer: number;
  clientsCount: number;
  byMethod: { CASH: number; TRANSFER: number; CARD: number };
  outByMethod: { CASH: number; TRANSFER: number; CARD: number };
  weekMovementsCount: number;
  movements: CashMovementRow[];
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

export function OwnerPanelPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'AGENDA' | 'CASH' | 'SERVICES' | 'SCHEDULES' | 'QR'>('AGENDA');
  const [selectedDate, setSelectedDate] = useState('');
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [cashSummary, setCashSummary] = useState<CashSummary | null>(null);
  const [services, setServices] = useState<ServiceRow[]>([]);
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

  // Cash register quick forms
  const [walkInCategory, setWalkInCategory] = useState<'WALK_IN_SERVICE' | 'PRODUCT_SALE'>(
    'WALK_IN_SERVICE'
  );
  const [walkInConcept, setWalkInConcept] = useState('Corte sin cita');
  const [walkInAmount, setWalkInAmount] = useState<number>(150);
  const [walkInMethod, setWalkInMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');
  const [expConcept, setExpConcept] = useState('');
  const [expAmount, setExpAmount] = useState<number>(0);
  const [expCategory, setExpCategory] = useState<
    'SUPPLIES' | 'RENT_UTILITIES' | 'STAFF_PAY' | 'OTHER_EXPENSE'
  >('SUPPLIES');
  const [expMethod, setExpMethod] = useState<'CASH' | 'TRANSFER' | 'CARD'>('CASH');

  // New service form
  const [newSvcName, setNewSvcName] = useState('');
  const [newSvcDuration, setNewSvcDuration] = useState(30);
  const [newSvcPrice, setNewSvcPrice] = useState(150);

  // Editable profile fields
  const [profName, setProfName] = useState('');
  const [profCategory, setProfCategory] = useState('BARBERSHOP');
  const [profMunicipality, setProfMunicipality] = useState('Guadalajara');
  const [profNeighborhood, setProfNeighborhood] = useState('');
  const [profAddress, setProfAddress] = useState('');
  const [profMapsUrl, setProfMapsUrl] = useState('');
  const [profPhone, setProfPhone] = useState('');
  const [profDesc, setProfDesc] = useState('');
  const [profSlotInterval, setProfSlotInterval] = useState(30);
  const [profLoyaltyEnabled, setProfLoyaltyEnabled] = useState(false);
  const [profLoyaltyTarget, setProfLoyaltyTarget] = useState(9);
  const [profLoyaltyReward, setProfLoyaltyReward] = useState('10° corte gratis');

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
      setProfCategory(ov.shop.category || 'BARBERSHOP');
      setProfMunicipality(ov.shop.municipality);
      setProfNeighborhood(ov.shop.neighborhood);
      setProfAddress(ov.shop.addressLine);
      setProfMapsUrl(ov.shop.mapsUrl || '');
      setProfPhone(ov.shop.phoneWhatsapp);
      setProfDesc(ov.shop.description || '');
      setProfSlotInterval(ov.shop.slotIntervalMin || 30);
      setProfLoyaltyEnabled(ov.shop.loyaltyEnabled);
      setProfLoyaltyTarget(ov.shop.loyaltyTargetVisits || 9);
      setProfLoyaltyReward(ov.shop.loyaltyRewardText || '10° corte gratis');

      const [svRes, scRes, cashRes] = await Promise.all([
        apiRequest<{ services: ServiceRow[] }>('/api/panel/services', {}, true),
        apiRequest<{ schedules: ScheduleRow[] }>('/api/panel/schedules', {}, true),
        apiRequest<CashSummary>('/api/panel/cash/summary?period=today', {}, true)
      ]);
      setServices(svRes.services);
      setSchedules(scRes.schedules);
      setCashSummary(cashRes);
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
      setMsg(toast);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al procesar cita.');
    }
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
            extraNote: chargeExtra.trim() || undefined
          })
        },
        true
      );
      setChargeId(null);
      setChargeExtra('');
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

  async function reactivateService(id: string) {
    try {
      await apiRequest(
        `/api/panel/services/${id}`,
        {
          method: 'PUT',
          body: JSON.stringify({ isActive: true })
        },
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
        {
          method: 'PUT',
          body: JSON.stringify({ schedules })
        },
        true
      );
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
            loyaltyRewardText: profLoyaltyReward
          })
        },
        true
      );
      setMsg('Perfil y preferencias actualizadas.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar.');
    }
  }

  async function addWalkIn(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/panel/cash/walk-in',
        {
          method: 'POST',
          body: JSON.stringify({
            concept: walkInConcept,
            amountMxn: Number(walkInAmount),
            paymentMethod: walkInMethod,
            category: walkInCategory
          })
        },
        true
      );
      setMsg(`+$${walkInAmount} MXN registrados en Caja del Día.`);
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
      `*DINERO LIBRE HOY: $${cashSummary.netCash} MXN*`,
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
        `Kortea GDL • Cierre Diario de Caja • ${overview.shop.neighborhood}, ${overview.shop.municipality}`,
        marginX,
        y
      );
      y += 14;
      doc.text(`Fecha de corte: ${cashSummary.date} (Hora Guadalajara)`, marginX, y);
      y += 22;

      // Summary 4 cards
      const boxGap = 10;
      const boxW = (contentWidth - boxGap * 3) / 4;
      const boxH = 54;
      const summaryCards = [
        { label: 'Entradas Hoy', val: `+$${cashSummary.totalIn} MXN` },
        { label: 'Salidas / Gastos', val: `-$${cashSummary.totalOut} MXN` },
        { label: 'Dinero Libre Hoy', val: `$${cashSummary.netCash} MXN` },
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
      y += 14;
      doc.text(
        `Efectivo fisico neto en cajon (Efectivo IN - Efectivo OUT): $${cashSummary.cashInDrawer} MXN`,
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
        doc.text('Hora', marginX + 6, currY + 15);
        doc.text('Tipo', marginX + 54, currY + 15);
        doc.text('Categoria', marginX + 102, currY + 15);
        doc.text('Concepto', marginX + 188, currY + 15);
        doc.text('Metodo', marginX + 395, currY + 15);
        doc.text('Monto', marginX + contentWidth - 6, currY + 15, { align: 'right' });
        return currY + 26;
      };

      y = drawTableHeader(y);

      if (cashSummary.movements.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(120, 113, 108);
        doc.text('Sin movimientos registrados en la fecha.', marginX + 6, y + 12);
      } else {
        for (const m of cashSummary.movements) {
          const conceptLines = doc.splitTextToSize(m.concept, 198) as string[];
          const rowH = Math.max(20, conceptLines.length * 12 + 8);
          if (y + rowH > 785) {
            doc.addPage();
            y = 48;
            y = drawTableHeader(y);
          }

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(68, 64, 60);
          doc.text(m.occurredTimeGdl ? formatTime12(m.occurredTimeGdl) : '-', marginX + 6, y + 12);
          doc.text(m.type === 'IN' ? 'Entrada' : 'Salida', marginX + 54, y + 12);
          doc.text(CASH_CATEGORY_LABELS[m.category] || m.category, marginX + 102, y + 12);
          doc.text(conceptLines, marginX + 188, y + 12);
          doc.text(PAYMENT_METHOD_LABELS[m.paymentMethod] || 'Efectivo', marginX + 395, y + 12);

          doc.setFont('helvetica', 'bold');
          if (m.type === 'IN') doc.setTextColor(4, 120, 87);
          else doc.setTextColor(185, 28, 28);
          doc.text(
            `${m.type === 'IN' ? '+' : '-'}$${m.amountMxn}`,
            marginX + contentWidth - 6,
            y + 12,
            { align: 'right' }
          );

          doc.setDrawColor(231, 229, 228);
          doc.line(marginX, y + rowH - 2, marginX + contentWidth, y + rowH - 2);
          y += rowH;
        }
      }

      doc.save(`kortea-cierre-${overview.shop.slug}-${cashSummary.date}.pdf`);
      setMsg('PDF diario descargado.');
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
      setError('Tu navegador bloqueó la ventana de impresión. Usa el botón "Descargar PDF del día".');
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

    win.document.write(`<!doctype html><html><head><title>Cierre ${cashSummary.date} - ${overview.shop.name}</title>
      <style>
        body{font-family:system-ui,-apple-system,sans-serif;padding:28px;color:#1c1917;max-width:760px;margin:auto}
        h1{margin:0 0 4px;font-size:20px} .sub{color:#57534e;font-size:13px;margin-bottom:14px}
        .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:18px}
        .box{border:1px solid #d6d3d1;border-radius:8px;padding:10px}
        .lbl{font-size:11px;color:#57534e} .val{font-size:16px;font-weight:700;margin-top:4px}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th,td{border-bottom:1px solid #e7e5e4;padding:8px 6px;text-align:left}
        th{background:#f5f5f4}
      </style></head><body>
      <h1>${overview.shop.name.replace(/</g, '&lt;')}</h1>
      <div class="sub">Cierre Diario de Caja • Fecha: ${cashSummary.date} (Guadalajara)</div>
      <div class="grid">
        <div class="box"><div class="lbl">Entradas</div><div class="val">+$${cashSummary.totalIn}</div></div>
        <div class="box"><div class="lbl">Salidas</div><div class="val">-$${cashSummary.totalOut}</div></div>
        <div class="box"><div class="lbl">Libre Hoy</div><div class="val">$${cashSummary.netCash}</div></div>
        <div class="box"><div class="lbl">Clientes</div><div class="val">${cashSummary.clientsCount}</div></div>
      </div>
      <div class="sub">Efectivo: $${cashSummary.byMethod.CASH} • SPEI: $${cashSummary.byMethod.TRANSFER} • Tarjeta: $${cashSummary.byMethod.CARD} • Efectivo físico en cajón: $${cashSummary.cashInDrawer}</div>
      <table><thead><tr><th>Hora</th><th>Tipo</th><th>Categoría</th><th>Concepto</th><th>Método</th><th style="text-align:right">Monto</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="6">Sin movimientos registrados hoy.</td></tr>'}</tbody></table>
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
        setMsg(
          `Token de vinculación generado (${res.token}), pero falta configurar TELEGRAM_BOT_USERNAME en el servidor.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el enlace de Telegram.');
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
      setError(err instanceof Error ? err.message : 'No se pudo desvincular Telegram.');
    } finally {
      setTgBusy(false);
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
          {overview.shop.telegramConnected ? (
            <button
              type="button"
              onClick={() => setTab('QR')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition"
            >
              <Send className="w-3.5 h-3.5" /> Telegram activo
            </button>
          ) : (
            <button
              type="button"
              disabled={tgBusy}
              onClick={connectTelegram}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-sky-600 bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-60 transition"
            >
              <Send className="w-3.5 h-3.5" /> {tgBusy ? 'Conectando...' : 'Conectar Telegram'}
            </button>
          )}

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

      {tgPendingLink && !overview.shop.telegramConnected && (
        <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong>Paso final en Telegram:</strong> Abre el bot, presiona <strong>Iniciar / Start</strong> y luego actualiza aquí.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={tgPendingLink}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-sky-600 text-white font-semibold"
            >
              Abrir bot en Telegram
            </a>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="px-3 py-1.5 rounded-lg border border-sky-300 bg-white font-semibold text-sky-900"
            >
              Ya presioné Iniciar
            </button>
          </div>
        </div>
      )}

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
          { id: 'CASH', label: `Caja Hoy ($${cashSummary?.netCash ?? 0})`, icon: Wallet },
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
                {overview.pendingAppointments.map((a) => {
                  const visits = a.completedVisitsCount || 0;
                  const target = overview.shop.loyaltyTargetVisits || 9;
                  const hitsReward = overview.shop.loyaltyEnabled && visits > 0 && visits % target === 0;
                  return (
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
                            {overview.shop.loyaltyEnabled
                              ? `${visits} / ${target} cortes (${overview.shop.loyaltyRewardText})`
                              : `Cliente ha venido ${visits} ${visits === 1 ? 'vez' : 'veces'}`}
                          </div>
                          {hitsReward && (
                            <div className="inline-block mt-1 px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-bold">
                              🎁 ¡Toca premio: {overview.shop.loyaltyRewardText}!
                            </div>
                          )}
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
                  );
                })}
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
                {overview.dayAppointments.map((a) => {
                  const visits = a.completedVisitsCount || 0;
                  const target = overview.shop.loyaltyTargetVisits || 9;
                  const hitsReward = overview.shop.loyaltyEnabled && visits > 0 && visits % target === 0;
                  return (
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
                            {overview.shop.loyaltyEnabled
                              ? `${visits} / ${target} cortes (${overview.shop.loyaltyRewardText})`
                              : `Historial: Cliente ha venido ${visits} ${visits === 1 ? 'vez' : 'veces'}`}
                          </div>
                          {hitsReward && (
                            <div className="inline-block mt-1 px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-bold">
                              🎁 ¡Toca premio: {overview.shop.loyaltyRewardText}!
                            </div>
                          )}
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
                        <div className="space-y-2 pt-1 border-t border-stone-100">
                          {chargeId === a.id ? (
                            <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
                              <div className="font-semibold text-stone-800">Confirmar cobro a la Caja de Hoy:</div>
                              <div className="flex flex-wrap gap-2 items-center">
                                <input
                                  type="number"
                                  min={1}
                                  value={chargeAmount}
                                  onChange={(e) => setChargeAmount(Number(e.target.value))}
                                  className="w-24 px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-bold"
                                />
                                <select
                                  value={chargeMethod}
                                  onChange={(e) => setChargeMethod(e.target.value as 'CASH' | 'TRANSFER' | 'CARD')}
                                  className="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs"
                                >
                                  <option value="CASH">Efectivo</option>
                                  <option value="TRANSFER">Transferencia SPEI</option>
                                  <option value="CARD">Tarjeta</option>
                                </select>
                                <input
                                  type="text"
                                  value={chargeExtra}
                                  onChange={(e) => setChargeExtra(e.target.value)}
                                  placeholder="Extra opcional (ej. cera, ceja)"
                                  className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs"
                                />
                              </div>
                              <div className="flex flex-wrap gap-2 items-center">
                                <button
                                  type="button"
                                  onClick={() => void completeCharge(a.id)}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                                >
                                  Confirmar ${chargeAmount}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setChargeId(null);
                                    setChargeExtra('');
                                  }}
                                  className="px-2 py-1.5 text-stone-500 underline"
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
                                  setChargeMethod('CASH');
                                  setChargeExtra('');
                                }}
                                className="px-3 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white font-semibold"
                              >
                                ✓ Cobrar y completar (${a.quotedTotalMxn})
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
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: DAILY CASH REGISTER */}
      {tab === 'CASH' && cashSummary && (
        <div className="space-y-5">
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Tu Caja Diaria (Gratis siempre):</strong> registra clientes sin cita y gastos de insumos cada día. Al cerrar la cortina guarda tu respaldo por WhatsApp o PDF.
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={openWhatsAppClose}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Enviar cierre a WhatsApp
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => void downloadDailyPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-stone-500 text-white font-bold"
              >
                <FileText className="w-3.5 h-3.5" /> {pdfBusy ? 'Generando PDF...' : 'Descargar PDF del día'}
              </button>
              <button
                type="button"
                onClick={printDailyPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-amber-300 text-stone-800 hover:border-stone-900 font-semibold"
                title="Abrir vista de impresión"
              >
                <Printer className="w-3.5 h-3.5" /> Imprimir
              </button>
            </div>
          </div>

          {/* 4 Live Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-stone-200 rounded-2xl p-4">
              <div className="text-xs text-stone-500">Entradas Hoy</div>
              <div className="text-xl font-extrabold text-emerald-700 mt-1">+${cashSummary.totalIn}</div>
              <div className="text-[11px] text-stone-500 mt-1">
                Efec: ${cashSummary.byMethod.CASH} • SPEI: ${cashSummary.byMethod.TRANSFER} • Tarj: ${cashSummary.byMethod.CARD}
              </div>
            </div>
            <div className="bg-white border border-stone-200 rounded-2xl p-4">
              <div className="text-xs text-stone-500">Salidas / Gastos</div>
              <div className="text-xl font-extrabold text-red-600 mt-1">-${cashSummary.totalOut}</div>
              <div className="text-[11px] text-stone-500 mt-1">
                Efec: ${cashSummary.outByMethod?.CASH ?? cashSummary.totalOut} • Otros: ${(cashSummary.outByMethod?.TRANSFER ?? 0) + (cashSummary.outByMethod?.CARD ?? 0)}
              </div>
            </div>
            <div className="bg-stone-900 text-white rounded-2xl p-4">
              <div className="text-xs text-stone-300">Dinero Libre Hoy</div>
              <div className="text-xl font-extrabold text-amber-400 mt-1">${cashSummary.netCash} MXN</div>
              <div className="text-[11px] text-stone-300 mt-1">
                Efectivo físico en cajón: ${cashSummary.cashInDrawer} • {cashSummary.date}
              </div>
            </div>
            <div className="bg-white border border-stone-200 rounded-2xl p-4">
              <div className="text-xs text-stone-500">Clientes Atendidos</div>
              <div className="text-xl font-extrabold text-stone-900 mt-1">{cashSummary.clientsCount}</div>
              <div className="text-[11px] text-stone-500 mt-1">Citas + servicios sin cita hoy</div>
            </div>
          </div>

          {/* Quick Walk-In & Expense Forms */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <form onSubmit={addWalkIn} className="bg-white border border-stone-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-sm font-bold text-stone-900">+ Venta Rápida</div>
                <div className="inline-flex rounded-lg bg-stone-100 p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setWalkInCategory('WALK_IN_SERVICE');
                      if (walkInConcept === '' || walkInConcept === 'Venta de producto') {
                        setWalkInConcept('Corte sin cita');
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md transition ${
                      walkInCategory === 'WALK_IN_SERVICE'
                        ? 'bg-white text-stone-900 shadow-sm'
                        : 'text-stone-600'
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
                        ? 'bg-white text-stone-900 shadow-sm'
                        : 'text-stone-600'
                    }`}
                  >
                    Venta de producto
                  </button>
                </div>
              </div>

              {walkInCategory === 'WALK_IN_SERVICE' ? (
                <div className="flex flex-wrap gap-1.5">
                  {services.filter((s) => s.isActive).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setWalkInConcept(`${s.name} (Sin cita)`);
                        setWalkInAmount(s.priceMxn);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-stone-200 bg-stone-50 hover:border-stone-900 text-[11px] font-semibold"
                    >
                      {s.name} (${s.priceMxn})
                    </button>
                  ))}
                </div>
              ) : (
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
                      className="px-2.5 py-1 rounded-lg border border-stone-200 bg-stone-50 hover:border-stone-900 text-[11px] font-semibold"
                    >
                      {p.name} (${p.price})
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={walkInConcept}
                  onChange={(e) => setWalkInConcept(e.target.value)}
                  placeholder={
                    walkInCategory === 'PRODUCT_SALE'
                      ? 'Ej. Cera mate o aceite para barba'
                      : 'Concepto del servicio'
                  }
                  className="sm:col-span-3 px-3 py-2 rounded-xl border border-stone-300 text-xs"
                />
                <input
                  type="number"
                  required
                  min={1}
                  value={walkInAmount}
                  onChange={(e) => setWalkInAmount(Number(e.target.value))}
                  placeholder="Monto"
                  className="px-3 py-2 rounded-xl border border-stone-300 text-xs font-bold"
                />
                <select
                  value={walkInMethod}
                  onChange={(e) => setWalkInMethod(e.target.value as 'CASH' | 'TRANSFER' | 'CARD')}
                  className="px-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
                >
                  <option value="CASH">Efectivo</option>
                  <option value="TRANSFER">SPEI</option>
                  <option value="CARD">Tarjeta</option>
                </select>
                <button type="submit" className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">
                  + Registrar
                </button>
              </div>
            </form>

            <form onSubmit={addExpense} className="bg-white border border-stone-200 rounded-2xl p-4 space-y-3">
              <div className="text-sm font-bold text-stone-900">- Registrar Gasto / Salida</div>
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
                    className="px-2.5 py-1 rounded-lg border border-stone-200 bg-stone-50 hover:border-stone-900 text-[11px] font-semibold"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as typeof expCategory)}
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
                >
                  <option value="SUPPLIES">Insumos (navajas, alcohol, papel)</option>
                  <option value="RENT_UTILITIES">Renta / Luz / Agua</option>
                  <option value="STAFF_PAY">Pago / Adelanto barbero</option>
                  <option value="OTHER_EXPENSE">Otros gastos</option>
                </select>
                <select
                  value={expMethod}
                  onChange={(e) => setExpMethod(e.target.value as 'CASH' | 'TRANSFER' | 'CARD')}
                  className="px-3 py-2 rounded-xl border border-stone-300 text-xs bg-white"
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
                  className="sm:col-span-6 px-3 py-2 rounded-xl border border-stone-300 text-xs"
                />
                <input
                  type="number"
                  required
                  min={1}
                  value={expAmount || ''}
                  onChange={(e) => setExpAmount(Number(e.target.value))}
                  placeholder="Monto ($)"
                  className="sm:col-span-3 px-3 py-2 rounded-xl border border-stone-300 text-xs font-bold"
                />
                <button type="submit" className="sm:col-span-3 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold">
                  - Descontar
                </button>
              </div>
            </form>
          </div>

          {/* Today Movements List */}
          <div className="bg-white border border-stone-200 rounded-2xl p-4 space-y-2.5">
            <div className="text-sm font-bold text-stone-900">Movimientos de Hoy ({cashSummary.movements.length})</div>
            {cashSummary.movements.length === 0 ? (
              <div className="text-xs text-stone-500 py-4 text-center">
                Aún no hay movimientos hoy. Cobra una cita confirmada o usa "+ Venta Rápida".
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {cashSummary.movements.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-semibold text-stone-900 truncate">{m.concept}</div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
                        {m.occurredTimeGdl && <span>{formatTime12(m.occurredTimeGdl)}</span>}
                        {m.occurredTimeGdl && <span>•</span>}
                        <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 font-medium">
                          {CASH_CATEGORY_LABELS[m.category] || m.category}
                        </span>
                        <span>•</span>
                        <span>{PAYMENT_METHOD_LABELS[m.paymentMethod] || 'Efectivo'}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className={`font-bold text-sm ${m.type === 'IN' ? 'text-emerald-700' : 'text-red-600'}`}>
                        {m.type === 'IN' ? '+' : '-'}${m.amountMxn}
                      </span>
                      <button
                        type="button"
                        onClick={() => deleteCashMovement(m.id)}
                        className="p-1.5 text-stone-400 hover:text-red-600"
                        title="Borrar movimiento de hoy"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {overview.shop.planTier === 'FREE' && (
            <div className="p-4 rounded-2xl bg-stone-100 border border-stone-200 text-xs text-stone-700">
              Esta semana llevas <strong>{cashSummary.weekMovementsCount}</strong> movimiento
              {cashSummary.weekMovementsCount === 1 ? '' : 's'} registrados. Próximamente con{' '}
              <strong>Plan Básico ($50 MXN/mes)</strong>: historial semanal de 7 días, sin anuncios y vitrina de productos.
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SERVICES */}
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

          <div className="md:col-span-7 bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
            <div className="space-y-2.5">
              <h2 className="text-sm font-bold text-stone-900">Catálogo actual</h2>
              {services.filter((s) => s.isActive).length === 0 ? (
                <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-500">
                  No tienes servicios activos visibles al público. Agrega uno nuevo o reactiva alguno abajo.
                </div>
              ) : (
                services
                  .filter((s) => s.isActive)
                  .map((s) => (
                    <div key={s.id} className="p-3 rounded-xl border border-stone-200 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-sm text-stone-900">{s.name}</div>
                        <div className="text-stone-500">{s.durationMin} min • ${s.priceMxn} MXN</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteService(s.id)}
                        className="p-2 text-stone-400 hover:text-red-600"
                        title="Pausar / eliminar servicio"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
              )}
            </div>

            {services.some((s) => !s.isActive) && (
              <div className="pt-3 border-t border-stone-100 space-y-2.5">
                <h3 className="text-xs font-bold text-stone-500 uppercase tracking-wide">
                  Servicios pausados / archivados
                </h3>
                {services
                  .filter((s) => !s.isActive)
                  .map((s) => (
                    <div key={s.id} className="p-3 rounded-xl border border-stone-200 bg-stone-50 flex items-center justify-between gap-2 text-xs">
                      <div className="opacity-75">
                        <div className="font-bold text-sm text-stone-800">{s.name}</div>
                        <div className="text-stone-500">{s.durationMin} min • ${s.priceMxn} MXN</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void reactivateService(s.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-stone-300 hover:border-stone-900 text-stone-800 font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Reactivar
                      </button>
                    </div>
                  ))}
              </div>
            )}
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
          <div className="md:col-span-5 space-y-5">
            <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-4 text-center">
              <h2 className="text-sm font-bold text-stone-900">Tu Código QR para el Espejo</h2>
              <img
                src={pngQrDataUrl || overview.qr.qrDataUrl}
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
                href={pngQrDataUrl || overview.qr.qrDataUrl}
                download={`kortea-qr-${overview.shop.slug}.${pngQrDataUrl ? 'png' : 'svg'}`}
                className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" /> Descargar imagen QR para imprimir
              </a>
            </div>

            <div className="bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
                  <Send className="w-4 h-4 text-sky-600" /> Bot de Telegram
                </h2>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                    overview.shop.telegramConnected
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-stone-100 text-stone-600'
                  }`}
                >
                  {overview.shop.telegramConnected ? 'Conectado' : 'Sin conectar'}
                </span>
              </div>
              <p className="text-xs text-stone-600">
                Recibe nuevas citas al instante con botones para <strong>Aceptar</strong>,{' '}
                <strong>Mover +30 min</strong> o <strong>Rechazar</strong> sin abrir el navegador.
              </p>

              {overview.shop.telegramConnected ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={tgBusy}
                    onClick={connectTelegram}
                    className="flex-1 py-2 px-3 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Re-vincular otro chat
                  </button>
                  <button
                    type="button"
                    disabled={tgBusy}
                    onClick={disconnectTelegram}
                    className="py-2 px-3 rounded-xl border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    Desconectar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={connectTelegram}
                  className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" /> {tgBusy ? 'Generando enlace...' : 'Conectar Telegram en 1 clic'}
                </button>
              )}

              <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-[11px] text-stone-700 space-y-1">
                <div className="font-bold text-stone-900">Comandos rápidos en el chat:</div>
                <div><code>/hoy</code> • Agenda del día</div>
                <div><code>/caja</code> • Resumen de entradas/salidas</div>
                <div><code>/venta 150 Corte</code> • Venta rápida sin cita</div>
                <div><code>/gasto 80 Navajas</code> • Registrar gasto</div>
                <div><code>/cerrar</code> y <code>/abrir</code> • Cierre de emergencia</div>
              </div>
            </div>
          </div>

          <form onSubmit={saveProfile} className="md:col-span-7 bg-white border border-stone-200 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-stone-900">Datos del negocio</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Giro</label>
                <select
                  value={profCategory}
                  onChange={(e) => setProfCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
                >
                  <option value="BARBERSHOP">Barbería</option>
                  <option value="SALON">Estética / Salón</option>
                  <option value="UNISEX">Unisex</option>
                </select>
              </div>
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
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Enlace de Google Maps (opcional)
              </label>
              <input
                type="url"
                value={profMapsUrl}
                onChange={(e) => setProfMapsUrl(e.target.value)}
                placeholder="https://www.google.com/maps/..."
                className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Intervalo de bloques en agenda
                </label>
                <select
                  value={profSlotInterval}
                  onChange={(e) => setProfSlotInterval(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm bg-white"
                >
                  <option value={15}>Cada 15 minutos</option>
                  <option value={30}>Cada 30 minutos</option>
                  <option value={60}>Cada 60 minutos</option>
                </select>
              </div>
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

            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-2.5 text-xs">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="font-bold text-stone-900">Tarjeta de Lealtad para clientes (Opcional)</span>
                <input
                  type="checkbox"
                  checked={profLoyaltyEnabled}
                  onChange={(e) => setProfLoyaltyEnabled(e.target.checked)}
                  className="w-4 h-4 accent-stone-900"
                />
              </label>
              <p className="text-stone-500">
                Si la activas, tus clientes verán una tarjeta de sellos en "Mis Citas". Si la dejas apagada, solo tú verás cuántas veces han venido.
              </p>
              {profLoyaltyEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Cortes para premio</label>
                    <input
                      type="number"
                      min={2}
                      max={30}
                      value={profLoyaltyTarget}
                      onChange={(e) => setProfLoyaltyTarget(Number(e.target.value))}
                      className="w-full px-3 py-1.5 rounded-lg border border-stone-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Beneficio / Premio</label>
                    <input
                      type="text"
                      value={profLoyaltyReward}
                      onChange={(e) => setProfLoyaltyReward(e.target.value)}
                      placeholder="Ej. 10° corte gratis"
                      className="w-full px-3 py-1.5 rounded-lg border border-stone-300 bg-white"
                    />
                  </div>
                </div>
              )}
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
