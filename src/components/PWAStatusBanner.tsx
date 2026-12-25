import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function PWAStatusBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-4 sm:right-auto z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
      <div
        role="status"
        className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-amber-400/60 bg-amber-500 text-navy-950 px-3.5 py-2.5 text-xs font-bold shadow-lg"
      >
        <WifiOff className="w-4 h-4 shrink-0" />
        <span>أنت تعمل دون اتصال — بياناتك متاحة ومحفوظة محلياً</span>
      </div>
    </div>
  );
}
