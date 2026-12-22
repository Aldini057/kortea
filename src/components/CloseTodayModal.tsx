import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Power } from 'lucide-react';

export interface CloseTodaySummary {
  todayGdl: string;
  isClosedRestOfToday: boolean;
  activeCount: number;
  confirmedCount: number;
  pendingCount: number;
}

export interface CloseTodayModalProps {
  open: boolean;
  shopName?: string;
  summary: CloseTodaySummary | null;
  loadingSummary: boolean;
  summaryError: string;
  actionError: string;
  submittingMode: 'pause' | 'cancel-all' | null;
  onRetrySummary: () => void;
  onPauseNewBookings: () => void | Promise<void>;
  onCloseAndCancelToday: () => void | Promise<void>;
  onCancel: () => void;
}

export function CloseTodayModal({
  open,
  shopName,
  summary,
  loadingSummary,
  summaryError,
  actionError,
  submittingMode,
  onRetrySummary,
  onPauseNewBookings,
  onCloseAndCancelToday,
  onCancel
}: CloseTodayModalProps) {
  const busy = submittingMode !== null;

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, busy, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  const hasActiveAppointments = Boolean(summary && summary.activeCount > 0);
  const breakdownParts: string[] = [];
  if (summary && summary.confirmedCount > 0) {
    breakdownParts.push(
      `${summary.confirmedCount} ${summary.confirmedCount === 1 ? 'confirmada' : 'confirmadas'}`
    );
  }
  if (summary && summary.pendingCount > 0) {
    breakdownParts.push(
      `${summary.pendingCount} ${summary.pendingCount === 1 ? 'pendiente' : 'pendientes'}`
    );
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={hasActiveAppointments ? '¿Cerrar por hoy?' : 'Cerrar por hoy'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#141417] border border-white/[0.12] shadow-2xl p-5 sm:p-6 space-y-4 text-[#FAFAFA]"
      >
        {loadingSummary && (
          <>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/[0.08] border border-white/[0.12] text-white flex items-center justify-center shrink-0">
                <Power className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 pt-1.5">
                <h2 className="text-base sm:text-lg font-bold text-[#FAFAFA] leading-snug">
                  Cerrar por hoy
                </h2>
              </div>
            </div>

            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] p-4 text-sm text-[#9A9AA3] text-center">
              Consultando citas activas de hoy...
            </div>

            <button
              type="button"
              onClick={onCancel}
              className="min-h-[48px] w-full px-4 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-sm font-semibold text-[#FAFAFA] transition"
            >
              Volver
            </button>
          </>
        )}

        {!loadingSummary && summaryError && (
          <>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 pt-1.5">
                <h2 className="text-base sm:text-lg font-bold text-[#FAFAFA] leading-snug">
                  No se pudo consultar la agenda
                </h2>
              </div>
            </div>

            <div className="rounded-xl bg-red-950/40 border border-red-500/30 p-3.5 text-xs sm:text-sm text-red-200 leading-relaxed">
              {summaryError}
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[48px] flex-1 px-4 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-sm font-semibold text-[#FAFAFA] transition"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={onRetrySummary}
                className="min-h-[48px] flex-1 px-5 rounded-full bg-white hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition"
              >
                Reintentar
              </button>
            </div>
          </>
        )}

        {!loadingSummary && !summaryError && summary && hasActiveAppointments && (
          <>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 pt-1.5">
                <h2 className="text-base sm:text-lg font-bold text-[#FAFAFA] leading-snug">
                  ¿Cerrar por hoy?
                </h2>
              </div>
            </div>

            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] divide-y divide-white/[0.06]">
              {shopName && (
                <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-xs shrink-0 text-[#9A9AA3]">Negocio</span>
                  <span className="text-right text-xs sm:text-sm font-semibold text-[#FAFAFA] break-words">
                    {shopName}
                  </span>
                </div>
              )}
              <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                <span className="text-xs shrink-0 text-[#9A9AA3]">Agenda de hoy</span>
                <div className="text-right">
                  <div className="text-xs sm:text-sm font-semibold text-[#FAFAFA] tabular-nums">
                    Tienes {summary.activeCount}{' '}
                    {summary.activeCount === 1 ? 'cita activa' : 'citas activas'} para hoy
                  </div>
                  {breakdownParts.length > 0 && (
                    <div className="text-[11px] text-[#9A9AA3] tabular-nums mt-0.5">
                      {breakdownParts.join(' · ')}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-[#9A9AA3] leading-relaxed">
              <p>
                <strong className="text-[#FAFAFA]">Solo pausar nuevas citas:</strong> cierra el
                resto del día para reservas nuevas, manteniendo intactas las citas ya agendadas hoy.
              </p>
              <p>
                <strong className="text-[#FAFAFA]">Cerrar y cancelar citas de hoy:</strong> cierra
                el día y cancela todas las citas pendientes o confirmadas restantes de hoy.
              </p>
            </div>

            <div className="rounded-xl bg-red-950/40 border border-red-500/30 p-3 text-xs text-red-200 leading-relaxed">
              Advertencia: cancelar las citas de hoy es permanente y no se puede deshacer. Los
              clientes afectados verán su cita cancelada.
            </div>

            {actionError && (
              <div className="rounded-xl bg-red-950/40 border border-red-500/30 p-3 text-xs text-red-200">
                {actionError}
              </div>
            )}

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onPauseNewBookings()}
                className="min-h-[48px] w-full px-5 rounded-full bg-white hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition disabled:opacity-50"
              >
                {submittingMode === 'pause' ? 'Procesando...' : 'Solo pausar nuevas citas'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onCloseAndCancelToday()}
                className="min-h-[48px] w-full px-5 rounded-full bg-red-600 hover:bg-red-500 text-white text-sm font-bold transition disabled:opacity-50"
              >
                {submittingMode === 'cancel-all'
                  ? 'Cancelando citas...'
                  : 'Cerrar y cancelar citas de hoy'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className="min-h-[48px] w-full px-4 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-sm font-semibold text-[#FAFAFA] transition disabled:opacity-50"
              >
                Volver
              </button>
            </div>
          </>
        )}

        {!loadingSummary && !summaryError && summary && !hasActiveAppointments && (
          <>
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/[0.08] border border-white/[0.12] text-white flex items-center justify-center shrink-0">
                <Power className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 pt-1.5">
                <h2 className="text-base sm:text-lg font-bold text-[#FAFAFA] leading-snug">
                  Cerrar por hoy
                </h2>
              </div>
            </div>

            <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] divide-y divide-white/[0.06]">
              {shopName && (
                <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-xs shrink-0 text-[#9A9AA3]">Negocio</span>
                  <span className="text-right text-xs sm:text-sm font-semibold text-[#FAFAFA] break-words">
                    {shopName}
                  </span>
                </div>
              )}
              <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                <span className="text-xs shrink-0 text-[#9A9AA3]">Agenda de hoy</span>
                <span className="text-right text-xs sm:text-sm font-semibold text-[#FAFAFA]">
                  No tienes citas pendientes hoy
                </span>
              </div>
            </div>

            <p className="text-xs text-[#9A9AA3] leading-relaxed">
              Nadie podrá reservar nuevas citas por el resto del día. Puedes reabrir cuando quieras
              desde este menú.
            </p>

            {actionError && (
              <div className="rounded-xl bg-red-950/40 border border-red-500/30 p-3 text-xs text-red-200">
                {actionError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className="min-h-[48px] flex-1 px-4 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-sm font-semibold text-[#FAFAFA] transition disabled:opacity-50"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onPauseNewBookings()}
                className="min-h-[48px] flex-1 px-5 rounded-full bg-white hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-bold transition disabled:opacity-50"
              >
                {submittingMode === 'pause' ? 'Procesando...' : 'Cerrar por hoy'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
