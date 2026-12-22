import { CheckCircle2, Info, AlertCircle, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  type: ToastType;
  text: string;
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="no-print fixed bottom-20 lg:bottom-6 left-4 right-4 sm:left-6 sm:right-auto z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`animate-toast-enter pointer-events-auto relative overflow-hidden flex items-center gap-3 px-4 py-3 rounded-xl border text-sm font-medium shadow-xl backdrop-blur-md transition-all ${
            toast.type === 'success'
              ? 'bg-white/95 dark:bg-navy-900/95 border-emerald-200 dark:border-emerald-800/80 text-navy-900 dark:text-[#f4f1e8]'
              : toast.type === 'error'
                ? 'bg-white/95 dark:bg-navy-900/95 border-rose-200 dark:border-rose-800/80 text-navy-900 dark:text-[#f4f1e8]'
                : 'bg-white/95 dark:bg-navy-900/95 border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8]'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-gold-700 dark:text-gold-400 shrink-0" />
          )}
          <span className="flex-1 leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="إغلاق الإشعار"
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
          <span
            aria-hidden="true"
            className={`animate-toast-progress absolute bottom-0 inset-x-0 h-[2px] ${
              toast.type === 'success'
                ? 'bg-emerald-500/80'
                : toast.type === 'error'
                  ? 'bg-rose-500/80'
                  : 'bg-gold-500/80'
            }`}
          />
        </div>
      ))}
    </div>
  );
}
