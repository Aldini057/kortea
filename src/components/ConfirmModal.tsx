import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';

export interface ConfirmSummaryItem {
  label: string;
  value: string;
}

export interface ConfirmModalProps {
  open: boolean;
  variant: 'danger' | 'confirm';
  title: string;
  summaryItems?: ConfirmSummaryItem[];
  warningText?: string;
  confirmLabel: string;
  cancelLabel?: string;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  variant,
  title,
  summaryItems,
  warningText,
  confirmLabel,
  cancelLabel = 'Cancelar',
  loading = false,
  onConfirm,
  onCancel
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, loading, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  const isDanger = variant === 'danger';

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
      onClick={() => {
        if (!loading) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#141417] border border-white/[0.12] shadow-2xl p-5 sm:p-6 space-y-4 text-[#FAFAFA]"
      >
        <div className="flex items-start gap-3">
          {isDanger ? (
            <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-xl bg-white/[0.08] border border-white/[0.12] text-white flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0 flex-1 pt-1.5">
            <h2 className="text-base sm:text-lg font-bold text-[#FAFAFA] leading-snug">{title}</h2>
          </div>
        </div>

        {summaryItems && summaryItems.length > 0 && (
          <div className="rounded-xl bg-[#0B0B0D] border border-white/[0.08] divide-y divide-white/[0.06] max-h-[45vh] overflow-y-auto">
            {summaryItems.map((item, idx) => {
              const isTotal = item.label.trim().toLowerCase().startsWith('total');
              return (
                <div
                  key={`${item.label}-${idx}`}
                  className="px-3.5 py-2.5 flex items-start justify-between gap-3"
                >
                  <span className={`text-xs shrink-0 ${isTotal ? 'font-bold text-white' : 'text-[#9A9AA3]'}`}>
                    {item.label}
                  </span>
                  <span
                    className={`text-right tabular-nums break-words ${
                      isTotal
                        ? 'text-sm font-bold text-white'
                        : 'text-xs sm:text-sm font-semibold text-[#FAFAFA]'
                    }`}
                  >
                    {item.value}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {warningText &&
          (isDanger ? (
            <div className="rounded-xl bg-red-950/40 border border-red-500/30 p-3.5 text-xs sm:text-sm text-red-200 leading-relaxed">
              {warningText}
            </div>
          ) : (
            <p className="text-xs text-[#9A9AA3] leading-relaxed">{warningText}</p>
          ))}

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="min-h-[48px] flex-1 px-4 rounded-full bg-[#1C1C21] hover:bg-[#27272E] border border-white/[0.10] text-sm font-semibold text-[#FAFAFA] transition disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onConfirm()}
            className={`min-h-[48px] flex-1 px-5 rounded-full text-sm font-bold transition disabled:opacity-50 ${
              isDanger
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-white hover:bg-[#E4E4E7] text-[#0B0B0D]'
            }`}
          >
            {loading ? 'Procesando...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
