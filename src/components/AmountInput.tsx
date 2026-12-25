import { useMemo, useRef, type ChangeEvent } from 'react';
import {
  amountToArabicWords,
  formatAmountInput,
  normalizeDigits,
  parseAmountInput,
} from '../lib/amountText';

interface AmountInputProps {
  id: string;
  value: string;
  onChange: (formattedValue: string) => void;
  currencyCode?: string;
  currencySymbol?: string;
  placeholder?: string;
  autoFocus?: boolean;
  enterKeyHint?: 'next' | 'done' | 'enter' | 'go' | 'search' | 'send';
  className?: string;
  wordsClassName?: string;
}

/**
 * Text-based decimal amount input that inserts a comma every 3 digits as the user types,
 * preserves caret position smoothly, and displays the amount written out in Arabic words below.
 */
export function AmountInput({
  id,
  value,
  onChange,
  currencyCode,
  currencySymbol,
  placeholder = '0',
  autoFocus = false,
  enterKeyHint = 'next',
  className = '',
  wordsClassName = '',
}: AmountInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const amountWords = useMemo(() => {
    const parsed = parseAmountInput(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return '';
    return amountToArabicWords(parsed, currencyCode, currencySymbol);
  }, [value, currencyCode, currencySymbol]);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    const raw = el.value;
    const rawCursor = el.selectionStart ?? raw.length;

    // Count meaningful characters (digits and first decimal dot) before the caret
    const beforeCursor = normalizeDigits(raw.slice(0, rawCursor));
    let significantBefore = 0;
    let seenDot = false;
    for (const ch of beforeCursor) {
      if (ch >= '0' && ch <= '9') {
        significantBefore++;
      } else if (ch === '.' && !seenDot) {
        seenDot = true;
        significantBefore++;
      }
    }

    const formatted = formatAmountInput(raw);
    onChange(formatted);

    // Restore caret position on next frame after React renders the formatted value
    if (document.activeElement === el) {
      window.requestAnimationFrame(() => {
        const node = inputRef.current;
        if (!node || document.activeElement !== node) return;
        let seen = 0;
        let nextPos = 0;
        while (nextPos < formatted.length && seen < significantBefore) {
          const ch = formatted[nextPos];
          if ((ch >= '0' && ch <= '9') || ch === '.') {
            seen++;
          }
          nextPos++;
        }
        try {
          node.setSelectionRange(nextPos, nextPos);
        } catch {
          // ignore browsers that restrict selection updates
        }
      });
    }
  };

  return (
    <div>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint={enterKeyHint}
        dir="ltr"
        value={value}
        onChange={handleChange}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className={className}
      />
      {amountWords && (
        <p
          aria-live="polite"
          className={`mt-1.5 text-xs font-medium text-gold-700 dark:text-gold-300 leading-relaxed ${wordsClassName}`}
        >
          {amountWords}
        </p>
      )}
    </div>
  );
}
