const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٫': '.',
  '٬': '',
};

const MAX_INTEGER_DIGITS = 15;
const MAX_DECIMAL_DIGITS = 2;

export function normalizeDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹٫٬]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);
}

/**
 * Formats an amount string with thousand commas every 3 digits while keeping
 * optional decimal digits (up to 2) intact during live user input.
 */
export function formatAmountInput(raw: string): string {
  const normalized = normalizeDigits(raw).replace(/,/g, '');
  // Keep only digits and the first decimal point
  let cleaned = '';
  let seenDot = false;
  for (const ch of normalized) {
    if (ch >= '0' && ch <= '9') {
      cleaned += ch;
    } else if (ch === '.' && !seenDot) {
      seenDot = true;
      cleaned += '.';
    }
  }

  if (!cleaned) return '';

  const [rawInt, rawDec] = cleaned.split('.');
  let intPart = rawInt.slice(0, MAX_INTEGER_DIGITS);
  // Trim leading zeros while keeping a single "0" when needed
  intPart = intPart.replace(/^0+(?=\d)/, '');
  if (!intPart && seenDot) intPart = '0';

  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  if (!seenDot) {
    return groupedInt;
  }

  const decPart = (rawDec ?? '').slice(0, MAX_DECIMAL_DIGITS);
  return `${groupedInt}.${decPart}`;
}

export function parseAmountInput(raw: string): number {
  const normalized = normalizeDigits(raw).replace(/,/g, '').trim();
  if (!normalized || normalized === '.') return Number.NaN;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : Number.NaN;
}

const ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
];

const TEENS = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثمانون',
  'تسعون',
];

const HUNDREDS = [
  '',
  'مئة',
  'مئتان',
  'ثلاثمئة',
  'أربعمئة',
  'خمسمئة',
  'ستمئة',
  'سبعمئة',
  'ثمانمئة',
  'تسعمئة',
];

interface ScaleForms {
  singular: string;
  dual: string;
  dualConstruct: string;
  plural: string;
  singularAcc: string;
}

const SCALES: ScaleForms[] = [
  { singular: '', dual: '', dualConstruct: '', plural: '', singularAcc: '' },
  {
    singular: 'ألف',
    dual: 'ألفان',
    dualConstruct: 'ألفا',
    plural: 'آلاف',
    singularAcc: 'ألف',
  },
  {
    singular: 'مليون',
    dual: 'مليونان',
    dualConstruct: 'مليونا',
    plural: 'ملايين',
    singularAcc: 'مليون',
  },
  {
    singular: 'مليار',
    dual: 'ملياران',
    dualConstruct: 'مليارا',
    plural: 'مليارات',
    singularAcc: 'مليار',
  },
  {
    singular: 'تريليون',
    dual: 'تريليونان',
    dualConstruct: 'تريليونا',
    plural: 'تريليونات',
    singularAcc: 'تريليون',
  },
];

function convertBelowThousand(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;

  if (h > 0) {
    parts.push(HUNDREDS[h]);
  }

  if (rem > 0) {
    if (rem < 10) {
      parts.push(ONES[rem]);
    } else if (rem < 20) {
      parts.push(TEENS[rem - 10]);
    } else {
      const t = Math.floor(rem / 10);
      const o = rem % 10;
      if (o > 0) {
        parts.push(`${ONES[o]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(' و');
}

export function integerToArabicWords(num: number): string {
  if (!Number.isFinite(num) || num < 0) return '';
  const safe = Math.floor(num);
  if (safe === 0) return 'صفر';

  const groups: number[] = [];
  let remaining = safe;
  while (remaining > 0) {
    groups.push(remaining % 1000);
    remaining = Math.floor(remaining / 1000);
  }

  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const val = groups[i];
    if (val === 0) continue;

    if (i === 0) {
      parts.push(convertBelowThousand(val));
      continue;
    }

    const scale = SCALES[i];
    if (!scale) continue;

    if (val === 1) {
      parts.push(scale.singular);
    } else if (val === 2) {
      // Use dual construct form when followed by another group or currency word
      const hasMore = groups.slice(0, i).some((g) => g > 0);
      parts.push(hasMore ? scale.dual : scale.dualConstruct);
    } else if (val >= 3 && val <= 10) {
      parts.push(`${convertBelowThousand(val)} ${scale.plural}`);
    } else {
      const belowWords = convertBelowThousand(val).replace(/(^|و)مئتان$/, '$1مئتا');
      parts.push(`${belowWords} ${scale.singularAcc}`);
    }
  }

  return parts.join(' و');
}

interface CurrencyWords {
  singular: string;
  dual: string;
  plural: string;
  subSingular: string;
  subPlural: string;
}

const CURRENCY_WORDS_BY_CODE: Record<string, CurrencyWords> = {
  IQD: {
    singular: 'دينار عراقي',
    dual: 'ديناران عراقيان',
    plural: 'دنانير عراقية',
    subSingular: 'فلس',
    subPlural: 'فلس',
  },
  USD: {
    singular: 'دولار أمريكي',
    dual: 'دولاران أمريكيان',
    plural: 'دولارات أمريكية',
    subSingular: 'سنت',
    subPlural: 'سنتات',
  },
  SAR: {
    singular: 'ريال سعودي',
    dual: 'ريالان سعوديان',
    plural: 'ريالات سعودية',
    subSingular: 'هللة',
    subPlural: 'هللات',
  },
  EGP: {
    singular: 'جنيه مصري',
    dual: 'جنيهان مصريان',
    plural: 'جنيهات مصرية',
    subSingular: 'قرش',
    subPlural: 'قروش',
  },
  AED: {
    singular: 'درهم إماراتي',
    dual: 'درهمان إماراتيان',
    plural: 'دراهم إماراتية',
    subSingular: 'فلس',
    subPlural: 'فلس',
  },
  KWD: {
    singular: 'دينار كويتي',
    dual: 'ديناران كويتيان',
    plural: 'دنانير كويتية',
    subSingular: 'فلس',
    subPlural: 'فلس',
  },
  JOD: {
    singular: 'دينار أردني',
    dual: 'ديناران أردنيان',
    plural: 'دنانير أردنية',
    subSingular: 'قرش',
    subPlural: 'قروش',
  },
  QAR: {
    singular: 'ريال قطري',
    dual: 'ريالان قطريان',
    plural: 'ريالات قطرية',
    subSingular: 'درهم',
    subPlural: 'دراهم',
  },
  OMR: {
    singular: 'ريال عماني',
    dual: 'ريالان عمانيان',
    plural: 'ريالات عمانية',
    subSingular: 'بيسة',
    subPlural: 'بيسات',
  },
  MAD: {
    singular: 'درهم مغربي',
    dual: 'درهمان مغربيان',
    plural: 'دراهم مغربية',
    subSingular: 'سنتيم',
    subPlural: 'سنتيمات',
  },
  YER: {
    singular: 'ريال يمني',
    dual: 'ريالان يمنيان',
    plural: 'ريالات يمنية',
    subSingular: 'فلس',
    subPlural: 'فلس',
  },
  SYP: {
    singular: 'ليرة سورية',
    dual: 'ليرتان سوريتان',
    plural: 'ليرات سورية',
    subSingular: 'قرش',
    subPlural: 'قروش',
  },
  EUR: {
    singular: 'يورو',
    dual: 'يورو',
    plural: 'يورو',
    subSingular: 'سنت',
    subPlural: 'سنتات',
  },
};

const SYMBOL_TO_CODE: Record<string, string> = {
  'د.ع': 'IQD',
  $: 'USD',
  'ر.س': 'SAR',
  'ج.م': 'EGP',
  'د.إ': 'AED',
  'د.ك': 'KWD',
  'د.أ': 'JOD',
  'ر.ق': 'QAR',
  'ر.ع': 'OMR',
  'د.م': 'MAD',
  'ر.ي': 'YER',
  'ل.س': 'SYP',
  '€': 'EUR',
};

function resolveCurrencyWords(currencyCode?: string, currencySymbol?: string): CurrencyWords | null {
  const byCode = currencyCode ? CURRENCY_WORDS_BY_CODE[currencyCode.toUpperCase()] : undefined;
  if (byCode) return byCode;
  const mappedCode = currencySymbol ? SYMBOL_TO_CODE[currencySymbol.trim()] : undefined;
  if (mappedCode && CURRENCY_WORDS_BY_CODE[mappedCode]) {
    return CURRENCY_WORDS_BY_CODE[mappedCode];
  }
  if (currencySymbol && currencySymbol.trim()) {
    const label = currencySymbol.trim();
    return {
      singular: label,
      dual: label,
      plural: label,
      subSingular: '',
      subPlural: '',
    };
  }
  return null;
}

function formatWithUnit(n: number, singular: string, dual: string, plural: string): string {
  if (n === 1) return singular;
  if (n === 2) return dual;
  const lastTwo = n % 100;
  const words = integerToArabicWords(n).replace(/(^|و)مئتان$/, '$1مئتا');
  if (lastTwo >= 3 && lastTwo <= 10) {
    return `${words} ${plural}`;
  }
  return `${words} ${singular}`;
}

/**
 * Converts a numeric amount (or formatted string with commas) into clear Arabic words
 * with accurate currency naming (e.g. "مئة وخمسون ألف دينار عراقي").
 */
export function amountToArabicWords(
  value: number | string,
  currencyCode?: string,
  currencySymbol?: string,
): string {
  const parsed = typeof value === 'number' ? value : parseAmountInput(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return '';

  const rounded = Math.round((parsed + Number.EPSILON) * 100) / 100;
  const intPart = Math.floor(rounded);
  const fracPart = Math.round((rounded - intPart) * 100);

  if (intPart >= 1e15) {
    return '';
  }

  const currency = resolveCurrencyWords(currencyCode, currencySymbol);
  const parts: string[] = [];

  if (intPart > 0) {
    if (currency) {
      parts.push(
        formatWithUnit(intPart, currency.singular, currency.dual, currency.plural),
      );
    } else {
      parts.push(integerToArabicWords(intPart));
    }
  }

  if (fracPart > 0) {
    if (currency && currency.subSingular) {
      parts.push(
        formatWithUnit(
          fracPart,
          currency.subSingular,
          currency.subSingular,
          currency.subPlural,
        ),
      );
    } else {
      parts.push(`${integerToArabicWords(fracPart)} بالمئة`);
    }
  }

  return parts.join(' و');
}
