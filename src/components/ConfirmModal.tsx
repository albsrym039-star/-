import { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  requireText?: string;
  requireTextLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  variant = 'danger',
  requireText,
  requireTextLabel,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const [typedValue, setTypedValue] = useState('');

  useEffect(() => {
    if (!open) {
      setTypedValue('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const expected = requireText?.trim() ?? '';
  const needsTyping = expected.length > 0;
  const isConfirmedMatch = !needsTyping || typedValue.trim() === expected;

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-[#040a12]/70 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={onCancel}
    >
      <div
        className="animate-modal-enter w-full max-w-md bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            {variant === 'danger' && (
              <div className="w-9 h-9 rounded-lg bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
            )}
            <h3
              id="confirm-modal-title"
              className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-[#b4c0ce] leading-relaxed mb-5">
          {description}
        </p>

        {needsTyping && (
          <div className="mb-6 rounded-xl border border-rose-200/80 dark:border-rose-800/60 bg-rose-50/70 dark:bg-rose-950/30 p-3.5 space-y-2">
            <label
              htmlFor="confirm-modal-typed-input"
              className="flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-200"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              {requireTextLabel || `للحماية من الحذف بالخطأ، اكتب «${expected}» للتأكيد:`}
            </label>
            <input
              id="confirm-modal-typed-input"
              type="text"
              autoFocus
              value={typedValue}
              onChange={(e) => setTypedValue(e.target.value)}
              placeholder={expected}
              autoComplete="off"
              className="w-full rounded-lg border border-rose-300 dark:border-rose-700/70 bg-white dark:bg-navy-950 px-3 py-2 text-sm text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-rose-500/40"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-sm font-medium text-navy-800 dark:text-[#c7d1dc] bg-slate-100 dark:bg-navy-850 hover:bg-slate-200 dark:hover:bg-navy-700 transition-colors whitespace-nowrap shrink-0"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={!isConfirmedMatch}
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
              variant === 'danger'
                ? 'bg-rose-600 hover:bg-rose-700 text-white font-medium'
                : 'bg-gold-500 hover:bg-gold-400 text-navy-950 font-semibold'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
