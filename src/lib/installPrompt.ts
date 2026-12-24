export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface InstallPromptState {
  canPromptDirectly: boolean;
  isInstalled: boolean;
  isInIframe: boolean;
  isInAppBrowser: boolean;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let initialized = false;
let installedFlag = false;
const listeners = new Set<(state: InstallPromptState) => void>();
const promptWaiters = new Set<(ready: boolean) => void>();

function detectIsInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function detectIsInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|WhatsApp|Telegram|Line|Snapchat|Twitter|MicroMessenger|\bwv\)/i.test(
    ua,
  );
}

export function buildOpenInChromeUrl(rawUrl?: string): string | null {
  try {
    const target = rawUrl || (typeof window !== 'undefined' ? window.location.href : '');
    if (!target) return null;
    const parsed = new URL(target);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const scheme = parsed.protocol.slice(0, -1);
    const pathAndQuery = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
    const fallback = encodeURIComponent(parsed.toString());
    return `intent://${pathAndQuery}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end;`;
  } catch {
    return null;
  }
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneMedia = Boolean(
    window.matchMedia && window.matchMedia('(display-mode: standalone)').matches,
  );
  const iosStandalone =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return standaloneMedia || iosStandalone || installedFlag;
}

function snapshotState(): InstallPromptState {
  return {
    canPromptDirectly: Boolean(deferredPrompt),
    isInstalled: checkIsStandalone(),
    isInIframe: detectIsInIframe(),
    isInAppBrowser: detectIsInAppBrowser(),
  };
}

function emit(): void {
  const snapshot = snapshotState();
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function resolvePromptWaiters(ready: boolean): void {
  for (const resolve of promptWaiters) {
    resolve(ready);
  }
  promptWaiters.clear();
}

export function initInstallPrompt(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    emit();
    resolvePromptWaiters(true);
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedFlag = true;
    emit();
    resolvePromptWaiters(false);
  });

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(display-mode: standalone)');
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', emit);
    }
  }
}

export function getInstallPromptState(): InstallPromptState {
  initInstallPrompt();
  return snapshotState();
}

export function subscribeInstallPrompt(
  listener: (state: InstallPromptState) => void,
): () => void {
  initInstallPrompt();
  listeners.add(listener);
  listener(getInstallPromptState());
  return () => {
    listeners.delete(listener);
  };
}

export function waitForInstallPrompt(timeoutMs = 1500): Promise<boolean> {
  initInstallPrompt();
  if (deferredPrompt) return Promise.resolve(true);
  if (checkIsStandalone() || detectIsInIframe()) return Promise.resolve(false);

  return new Promise((resolve) => {
    const done = (ready: boolean) => {
      window.clearTimeout(timer);
      promptWaiters.delete(done);
      resolve(ready);
    };
    const timer = window.setTimeout(() => done(Boolean(deferredPrompt)), timeoutMs);
    promptWaiters.add(done);
  });
}

export async function triggerDirectInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      installedFlag = true;
    }
    emit();
    return choice.outcome;
  } catch {
    emit();
    return 'unavailable';
  }
}
