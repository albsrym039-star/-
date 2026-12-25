import type { ActivePage } from '../types';

export interface ContactFormDraftFields {
  name: string;
  phone: string;
  amount: string;
  direction: 'for_you' | 'on_you';
  details: string;
}

export interface ContactPickerResumeState extends ContactFormDraftFields {
  editingContactId: string | null;
  activePage: ActivePage;
  selectedContactId: string | null;
  wasUnlocked: boolean;
  savedAt: number;
}

const DRAFT_KEY = 'smart_debt_contact_picker_draft_v1';
const DRAFT_TTL_MS = 5 * 60 * 1000; // 5 minutes

function writeRaw(serialized: string): void {
  try {
    window.sessionStorage.setItem(DRAFT_KEY, serialized);
  } catch {
    // ignore sessionStorage restrictions
  }
  try {
    // Also mirror in localStorage because some Android WebViews clear sessionStorage when killing the tab during an external Activity.
    window.localStorage.setItem(DRAFT_KEY, serialized);
  } catch {
    // ignore localStorage restrictions
  }
}

function readRaw(): string | null {
  try {
    const fromSession = window.sessionStorage.getItem(DRAFT_KEY);
    if (fromSession) return fromSession;
  } catch {
    // ignore
  }
  try {
    return window.localStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}

export function saveContactPickerDraft(state: ContactPickerResumeState): void {
  try {
    writeRaw(JSON.stringify(state));
  } catch {
    // ignore serialization errors
  }
}

export function clearContactPickerDraft(): void {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

export function consumeContactPickerDraft(): ContactPickerResumeState | null {
  const raw = readRaw();
  if (!raw) return null;
  clearContactPickerDraft();

  try {
    const parsed = JSON.parse(raw) as Partial<ContactPickerResumeState>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > DRAFT_TTL_MS) {
      return null;
    }

    const validPages: ActivePage[] = [
      'dashboard',
      'contacts',
      'transactions',
      'reports',
      'security',
      'settings',
    ];
    const activePage: ActivePage =
      typeof parsed.activePage === 'string' && validPages.includes(parsed.activePage as ActivePage)
        ? (parsed.activePage as ActivePage)
        : 'dashboard';

    return {
      name: typeof parsed.name === 'string' ? parsed.name.slice(0, 120) : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone.slice(0, 32) : '',
      amount: typeof parsed.amount === 'string' ? parsed.amount.slice(0, 40) : '',
      direction: parsed.direction === 'on_you' ? 'on_you' : 'for_you',
      details: typeof parsed.details === 'string' ? parsed.details.slice(0, 500) : '',
      editingContactId:
        typeof parsed.editingContactId === 'string' && parsed.editingContactId.trim()
          ? parsed.editingContactId.trim()
          : null,
      activePage,
      selectedContactId:
        typeof parsed.selectedContactId === 'string' && parsed.selectedContactId.trim()
          ? parsed.selectedContactId.trim()
          : null,
      wasUnlocked: Boolean(parsed.wasUnlocked),
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}
