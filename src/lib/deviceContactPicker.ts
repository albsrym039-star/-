import { Capacitor, registerPlugin } from '@capacitor/core';

interface NativeContactResult {
  name?: string;
  phone?: string;
  cancelled?: boolean;
}

interface NativeContactPickerPlugin {
  pickContact(): Promise<NativeContactResult>;
}

const NativeContactPicker = registerPlugin<NativeContactPickerPlugin>('NativeContactPicker');

interface WebContactPickerResult {
  name?: string[];
  tel?: string[];
}

interface NavigatorWithContacts extends Navigator {
  contacts?: {
    select: (
      properties: Array<'name' | 'tel'>,
      options?: { multiple?: boolean },
    ) => Promise<WebContactPickerResult[]>;
  };
}

export interface PickDeviceContactOutcome {
  status: 'picked' | 'cancelled' | 'unsupported' | 'empty_phone' | 'error';
  name?: string;
  phone?: string;
  message?: string;
}

/**
 * Converts Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII 0-9,
 * removes bidi control characters, and preserves an optional leading '+'.
 */
export function cleanPickedPhone(raw: string): string {
  const normalized = raw
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0]/g, '')
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .trim();

  if (!normalized) return '';
  const hasPlus = normalized.startsWith('+');
  const digits = normalized.replace(/\D/g, '');
  if (!digits) return normalized.slice(0, 32);
  return (hasPlus ? `+${digits}` : digits).slice(0, 32);
}

function decodeQuotedPrintableUtf8(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '=' && i + 2 < input.length && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(input.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (ch === '=' && (input[i + 1] === '\r' || input[i + 1] === '\n')) {
      if (input[i + 1] === '\r' && input[i + 2] === '\n') i += 2;
      else i += 1;
    } else {
      bytes.push(input.charCodeAt(i) & 0xff);
    }
  }
  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
  } catch {
    return input;
  }
}

function decodeVCardValue(rawValue: string, params: string): string {
  const upperParams = params.toUpperCase();
  let value = rawValue;
  if (upperParams.includes('QUOTED-PRINTABLE')) {
    value = decodeQuotedPrintableUtf8(value);
  }
  return value
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim();
}

/**
 * Parses the first contact entry from a .vcf (vCard 2.1/3.0/4.0) file,
 * including Android QUOTED-PRINTABLE UTF-8 Arabic names.
 */
export function parseVCardContact(rawText: string): { name: string; phone: string } | null {
  if (!rawText || typeof rawText !== 'string') return null;

  // Handle quoted-printable soft line breaks first, then RFC folded lines
  const normalizedLines = rawText
    .replace(/=\r?\n/g, '')
    .replace(/\r?\n[ \t]/g, '')
    .split(/\r?\n/);

  let formattedName = '';
  let structuredName = '';
  let preferredPhone = '';
  let fallbackPhone = '';

  for (const line of normalizedLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.toUpperCase() === 'END:VCARD') {
      if (formattedName || structuredName || preferredPhone || fallbackPhone) break;
      continue;
    }

    const colonIndex = trimmed.indexOf(':');
    if (colonIndex <= 0) continue;

    const head = trimmed.slice(0, colonIndex);
    const rawValue = trimmed.slice(colonIndex + 1);
    const semiIndex = head.indexOf(';');
    const propName = (semiIndex >= 0 ? head.slice(0, semiIndex) : head).toUpperCase().replace(/^ITEM\d+\./, '');
    const params = semiIndex >= 0 ? head.slice(semiIndex + 1) : '';

    if (propName === 'FN' && !formattedName) {
      formattedName = decodeVCardValue(rawValue, params).slice(0, 120);
    } else if (propName === 'N' && !structuredName) {
      const parts = decodeVCardValue(rawValue, params)
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean);
      // vCard N order: Family;Given;Additional;Prefix;Suffix
      if (parts.length >= 2) {
        structuredName = `${parts[1]} ${parts[0]}`.trim().slice(0, 120);
      } else if (parts.length === 1) {
        structuredName = parts[0].slice(0, 120);
      }
    } else if (propName === 'TEL') {
      const cleaned = cleanPickedPhone(decodeVCardValue(rawValue, params));
      if (!cleaned) continue;
      const upperParams = params.toUpperCase();
      if (!preferredPhone && (upperParams.includes('CELL') || upperParams.includes('MOBILE') || upperParams.includes('PREF'))) {
        preferredPhone = cleaned;
      } else if (!fallbackPhone) {
        fallbackPhone = cleaned;
      }
    }
  }

  const name = formattedName || structuredName;
  const phone = preferredPhone || fallbackPhone;
  if (!name && !phone) return null;
  return { name, phone };
}

function getDirectNativePlugin(): NativeContactPickerPlugin | null {
  try {
    const win = window as Window & {
      Capacitor?: { Plugins?: { NativeContactPicker?: NativeContactPickerPlugin } };
    };
    const direct = win.Capacitor?.Plugins?.NativeContactPicker;
    if (direct && typeof direct.pickContact === 'function') {
      return direct;
    }
  } catch {
    // ignore
  }
  return null;
}

export function canUseNativeContactPicker(): boolean {
  try {
    if (!Capacitor.isNativePlatform()) return false;
    return Capacitor.isPluginAvailable('NativeContactPicker') || Boolean(getDirectNativePlugin());
  } catch {
    return false;
  }
}

export function canUseWebContactPicker(): boolean {
  try {
    if (window.self !== window.top) return false;
  } catch {
    return false;
  }
  const contactsApi = (navigator as NavigatorWithContacts).contacts;
  return Boolean(contactsApi && typeof contactsApi.select === 'function');
}

/**
 * Picks a single contact using:
 * 1) Native Android Capacitor plugin (ACTION_PICK — no runtime permission prompt, works in APK WebView)
 * 2) Web Contact Picker API (called synchronously inside click gesture to preserve transient activation)
 * 3) Returns 'unsupported' cleanly so the UI can offer .vcf file import or manual input.
 */
export async function pickDeviceContact(): Promise<PickDeviceContactOutcome> {
  // 1. Native Android APK bridge (Capacitor) — check both registered wrapper and direct Plugins map
  if (Capacitor.isNativePlatform()) {
    const pluginAvailable = Capacitor.isPluginAvailable('NativeContactPicker');
    const directPlugin = getDirectNativePlugin();
    if (pluginAvailable || directPlugin) {
      try {
        const res = await (pluginAvailable ? NativeContactPicker : directPlugin!).pickContact();
        if (!res || res.cancelled) {
          return { status: 'cancelled' };
        }
        const phone = cleanPickedPhone(res.phone ?? '');
        const name = (res.name ?? '').trim().slice(0, 120);
        if (!phone) {
          return {
            status: 'empty_phone',
            name,
            message: 'جهة الاتصال المحددة لا تحتوي على رقم هاتف.',
          };
        }
        return { status: 'picked', name, phone };
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code !== 'UNIMPLEMENTED') {
          return {
            status: 'error',
            message: 'تعذر فتح تطبيق جهات الاتصال على الجهاز. يمكنك استيراد ملف (.vcf) أو إدخال الرقم يدوياً.',
          };
        }
        // If UNIMPLEMENTED, fall through to try Web Contact Picker below
      }
    }

    // Fall through to Web Contact Picker if available in this Android WebView
    const webContacts = (navigator as NavigatorWithContacts).contacts;
    if (!webContacts || typeof webContacts.select !== 'function') {
      return {
        status: 'unsupported',
        message:
          'النسخة المثبتة من التطبيق قديمة ولا تحتوي على جسر جهات الاتصال. حدّث التطبيق (APK) أو اختر ملف جهة اتصال (.vcf) أو أدخل الرقم يدوياً.',
      };
    }
  }

  // 2. Check embedded iframe restriction
  try {
    if (window.self !== window.top) {
      return {
        status: 'unsupported',
        message:
          'لا يمكن فتح جهات الاتصال داخل نافذة المعاينة المدمجة. افتح التطبيق في متصفح الهاتف أو استورد ملف (.vcf).',
      };
    }
  } catch {
    return {
      status: 'unsupported',
      message: 'افتح التطبيق في متصفح الهاتف أو استورد ملف (.vcf) أو أدخل الرقم يدوياً.',
    };
  }

  // 3. Web Contact Picker API — call select() directly without any prior await to preserve user gesture
  const contactsApi = (navigator as NavigatorWithContacts).contacts;
  if (!contactsApi || typeof contactsApi.select !== 'function') {
    return {
      status: 'unsupported',
      message:
        'المتصفح الحالي لا يدعم فتح جهات الاتصال مباشرة؛ يمكنك استيراد بطاقة جهة اتصال (.vcf) أو كتابة الرقم يدوياً.',
    };
  }

  try {
    let selected: WebContactPickerResult[];
    try {
      selected = await contactsApi.select(['name', 'tel'], { multiple: false });
    } catch (firstErr) {
      if (firstErr instanceof DOMException && firstErr.name === 'AbortError') {
        return { status: 'cancelled' };
      }
      if (firstErr instanceof TypeError) {
        selected = await contactsApi.select(['tel'], { multiple: false });
      } else {
        throw firstErr;
      }
    }

    const entry = selected?.[0];
    if (!entry) {
      return { status: 'cancelled' };
    }

    const rawTel = entry.tel?.find((t) => typeof t === 'string' && t.trim().length > 0) ?? '';
    const phone = cleanPickedPhone(rawTel);
    const name = (entry.name?.find((n) => typeof n === 'string' && n.trim().length > 0) ?? '')
      .trim()
      .slice(0, 120);

    if (!phone) {
      return {
        status: 'empty_phone',
        name,
        message: 'جهة الاتصال المحددة لا تحتوي على رقم هاتف.',
      };
    }

    return { status: 'picked', name, phone };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    if (err instanceof DOMException && (err.name === 'SecurityError' || err.name === 'NotAllowedError')) {
      return {
        status: 'error',
        message: 'تم رفض الوصول لجهات الاتصال من المتصفح. جرّب استيراد ملف (.vcf) أو إدخال الرقم يدوياً.',
      };
    }
    return {
      status: 'error',
      message: 'تعذر الوصول إلى جهات الاتصال في هذا المتصفح؛ يمكنك استيراد ملف (.vcf) أو إدخال الرقم يدوياً.',
    };
  }
}
