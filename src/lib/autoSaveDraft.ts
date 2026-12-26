const DRAFT_PREFIX = 'smart_debt_draft_v1:';

export function buildDraftKey(namespace: string, scopeKey?: string | null): string {
  const safeScope = (scopeKey ?? '').trim() || 'primary';
  return `${DRAFT_PREFIX}${safeScope}:${namespace}`;
}

export function loadDraft<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function saveDraft<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or restricted context errors.
  }
}

export function clearDraft(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}
