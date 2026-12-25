import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

type UpdateListener = (updateFn: () => Promise<void>) => void;

let pendingUpdateFn: (() => Promise<void>) | null = null;
const updateListeners = new Set<UpdateListener>();

export function notifyPWAUpdateAvailable(updateFn: () => Promise<void>): void {
  pendingUpdateFn = updateFn;
  for (const listener of updateListeners) {
    listener(updateFn);
  }
}

export function PWAStatusBanner() {
  const isOnline = useOnlineStatus();
  const [updateFn, setUpdateFn] = useState<(() => Promise<void>) | null>(() => pendingUpdateFn);
  const [isUpdating, setIsUpdating] = useState(false);
  const [dismissedUpdate, setDismissedUpdate] = useState(false);

  useEffect(() => {
    const listener: UpdateListener = (fn) => {
      setUpdateFn(() => fn);
      setDismissedUpdate(false);
    };
    updateListeners.add(listener);
    return () => {
      updateListeners.delete(listener);
    };
  }, []);

  const handleApplyUpdate = async () => {
    if (!updateFn || isUpdating) return;
    setIsUpdating(true);
    try {
      await updateFn();
    } catch {
      window.location.reload();
    }
  };

  if (isOnline && (!updateFn || dismissedUpdate)) {
    return null;
  }

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-4 sm:right-auto z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
      {!isOnline && (
        <div
          role="status"
          className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-amber-400/60 bg-amber-500 text-navy-950 px-3.5 py-2.5 text-xs font-bold shadow-lg"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>أنت تعمل دون اتصال — بياناتك متاحة ومحفوظة محلياً</span>
        </div>
      )}

      {updateFn && !dismissedUpdate && (
        <div
          role="status"
          className="pointer-events-auto flex items-center justify-between gap-2.5 rounded-xl border border-gold-500/50 bg-navy-900 text-[#f4f1e8] px-3.5 py-2.5 text-xs shadow-xl"
        >
          <div className="flex items-center gap-2 min-w-0">
            <RefreshCw className={`w-4 h-4 text-gold-400 shrink-0 ${isUpdating ? 'animate-spin' : ''}`} />
            <span className="font-semibold truncate">يتوفر تحديث جديد للتطبيق</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={isUpdating}
              onClick={() => void handleApplyUpdate()}
              className="btn-press px-2.5 py-1 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-[11px] disabled:opacity-60"
            >
              {isUpdating ? 'جاري...' : 'تحديث'}
            </button>
            <button
              type="button"
              onClick={() => setDismissedUpdate(true)}
              aria-label="إغلاق إشعار التحديث"
              className="p-1 rounded-md text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
