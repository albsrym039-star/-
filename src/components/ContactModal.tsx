import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { BookUser, X } from 'lucide-react';
import type { Contact, ContactCategory } from '../types';
import type { ContactFormDraftFields } from '../lib/contactPickerDraft';
import { formatAmountInput, parseAmountInput } from '../lib/amountText';
import { AmountInput } from './AmountInput';

interface ContactPickerResult {
  name?: string[];
  tel?: string[];
}

interface NavigatorWithContacts extends Navigator {
  contacts?: {
    getProperties?: () => Promise<string[]>;
    select: (
      properties: Array<'name' | 'tel'>,
      options?: { multiple?: boolean },
    ) => Promise<ContactPickerResult[]>;
  };
}

export type InitialAccountDirection = 'for_you' | 'on_you';

export interface ContactModalSubmitData {
  name: string;
  phone: string;
  category: ContactCategory;
  notes: string;
  creditLimit?: number;
  initialAmount?: number;
  initialDirection?: InitialAccountDirection;
}

interface ContactModalProps {
  open: boolean;
  editingContact?: Contact | null;
  initialDraft?: ContactFormDraftFields | null;
  currencyCode?: string;
  currencySymbol: string;
  onBeforePickContact?: (draft: ContactFormDraftFields) => void;
  onAfterPickContact?: () => void;
  onClose: () => void;
  onSave: (data: ContactModalSubmitData) => void;
}

export function ContactModal({
  open,
  editingContact,
  initialDraft,
  currencyCode,
  currencySymbol,
  onBeforePickContact,
  onAfterPickContact,
  onClose,
  onSave,
}: ContactModalProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [direction, setDirection] = useState<InitialAccountDirection>('for_you');
  const [details, setDetails] = useState('');
  const [error, setError] = useState('');
  const [pickerHint, setPickerHint] = useState('');
  const isPickingRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    if (initialDraft) {
      setName(initialDraft.name);
      setPhone(initialDraft.phone);
      setAmount(formatAmountInput(initialDraft.amount));
      setDirection(initialDraft.direction);
      setDetails(initialDraft.details);
    } else {
      setName(editingContact?.name ?? '');
      setPhone(editingContact?.phone ?? '');
      setAmount('');
      setDirection('for_you');
      setDetails(editingContact?.notes ?? '');
    }
    setError('');
    setPickerHint('');
  }, [open, editingContact, initialDraft]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPickingRef.current) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handlePickContact = async (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isPickingRef.current) return;

    setPickerHint('');

    try {
      if (window.self !== window.top) {
        setPickerHint(
          'لا يمكن فتح جهات الاتصال داخل نافذة المعاينة المدمجة. افتح التطبيق في متصفح الهاتف أو أدخل الرقم يدوياً.',
        );
        return;
      }
    } catch {
      setPickerHint('يرجى إدخال الرقم يدوياً أو فتح التطبيق مباشرة من متصفح الهاتف.');
      return;
    }

    const contactsApi = (navigator as NavigatorWithContacts).contacts;
    if (!contactsApi || typeof contactsApi.select !== 'function') {
      setPickerHint('المتصفح الحالي لا يدعم فتح جهات الاتصال مباشرة؛ يمكنك كتابة الرقم أو لصقه يدوياً.');
      return;
    }

    isPickingRef.current = true;
    // Save current form & app state before Android switches to the external Contacts Activity
    // so if the OS reloads the WebView/tab, the app resumes right here without restarting.
    onBeforePickContact?.({ name, phone, amount, direction, details });

    try {
      let requestedProps: Array<'name' | 'tel'> = ['name', 'tel'];
      if (typeof contactsApi.getProperties === 'function') {
        try {
          const supported = await contactsApi.getProperties();
          const filtered = requestedProps.filter((p) => supported.includes(p));
          if (filtered.length > 0) {
            requestedProps = filtered;
          }
        } catch {
          // fall back to ['name', 'tel']
        }
      }

      if (!requestedProps.includes('tel')) {
        setPickerHint('الجهاز الحالي لا يسمح بقراءة أرقام الهاتف من جهات الاتصال؛ يرجى إدخال الرقم يدوياً.');
        return;
      }

      const selected = await contactsApi.select(requestedProps, { multiple: false });
      const entry = selected?.[0];
      if (!entry) return;

      const rawTel = entry.tel?.find((t) => typeof t === 'string' && t.trim().length > 0) ?? '';
      if (rawTel) {
        const trimmedTel = rawTel.trim();
        const hasPlus = trimmedTel.startsWith('+');
        const digits = trimmedTel.replace(/\D/g, '');
        const cleaned = (hasPlus ? `+${digits}` : digits).slice(0, 32);
        setPhone(cleaned || trimmedTel.slice(0, 32));
      } else {
        setPickerHint('جهة الاتصال المحددة لا تحتوي على رقم هاتف.');
      }

      const rawName = entry.name?.find((n) => typeof n === 'string' && n.trim().length > 0) ?? '';
      if (rawName && !name.trim()) {
        setName(rawName.trim().slice(0, 120));
        if (error) setError('');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setPickerHint('تعذر الوصول إلى جهات الاتصال في هذا المتصفح أو النافذة؛ يمكنك إدخال الرقم يدوياً.');
    } finally {
      isPickingRef.current = false;
      onAfterPickContact?.();
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('يرجى إدخال الاسم.');
      return;
    }

    let parsedAmount: number | undefined;
    if (!editingContact && amount.trim() !== '') {
      const num = parseAmountInput(amount);
      if (!Number.isFinite(num) || num < 0) {
        setError('يرجى إدخال مبلغ صحيح.');
        return;
      }
      if (num > 0) {
        parsedAmount = num;
      }
    }

    onSave({
      name: trimmedName,
      phone: phone.trim(),
      category: editingContact?.category ?? 'customer',
      notes: details.trim(),
      creditLimit: editingContact?.creditLimit,
      initialAmount: parsedAmount,
      initialDirection: parsedAmount ? direction : undefined,
    });
    onClose();
  };

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-[#040a12]/70 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-modal-enter w-full max-w-md bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e4decf] dark:border-navy-800 shrink-0">
          <h3
            id="contact-modal-title"
            className="text-base font-bold text-navy-900 dark:text-[#f4f1e8]"
          >
            {editingContact ? 'تعديل بيانات الحساب' : 'إضافة حساب جديد'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-scroll p-6 space-y-4 overflow-y-auto">
          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm">
              {error}
            </div>
          )}

          {/* 1. الاسم */}
          <div>
            <label
              htmlFor="contact-name"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              الاسم <span className="text-rose-500">*</span>
            </label>
            <input
              id="contact-name"
              type="text"
              autoComplete="off"
              enterKeyHint="next"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="مثال: محمد العبدالله"
              maxLength={120}
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
            />
          </div>

          {/* 2. رقم الهاتف */}
          <div>
            <label
              htmlFor="contact-phone"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              رقم الهاتف
            </label>
            <div className="flex items-center gap-2">
              <input
                id="contact-phone"
                type="tel"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                dir="ltr"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (pickerHint) setPickerHint('');
                }}
                placeholder="9647701234567"
                maxLength={32}
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm font-mono text-left focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
              />
              <button
                type="button"
                onClick={(e) => void handlePickContact(e)}
                aria-label="اختيار من جهات الاتصال"
                title="اختيار من جهات الاتصال"
                className="shrink-0 w-[42px] h-[42px] flex items-center justify-center rounded-lg border border-gold-500/40 bg-gold-500/10 hover:bg-gold-500/20 text-gold-600 dark:text-gold-400 transition-colors cursor-pointer"
              >
                <BookUser className="w-5 h-5" />
              </button>
            </div>
            {pickerHint && (
              <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
                {pickerHint}
              </p>
            )}
          </div>

          {/* 3. المبلغ */}
          {!editingContact && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="contact-amount"
                  className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc]"
                >
                  المبلغ ({currencySymbol})
                </label>
                <div className="inline-flex rounded-lg bg-[#f1ede2] dark:bg-navy-850 p-0.5 border border-[#e4decf] dark:border-navy-700">
                  <button
                    type="button"
                    onClick={() => setDirection('for_you')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      direction === 'for_you'
                        ? 'bg-gold-500 text-navy-950 font-semibold'
                        : 'text-slate-600 dark:text-[#96a7b9] hover:text-navy-900 dark:hover:text-[#f4f1e8]'
                    }`}
                  >
                    لك عليه
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection('on_you')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      direction === 'on_you'
                        ? 'bg-rose-600 text-white font-semibold'
                        : 'text-slate-600 dark:text-[#96a7b9] hover:text-navy-900 dark:hover:text-[#f4f1e8]'
                    }`}
                  >
                    عليك له
                  </button>
                </div>
              </div>
              <AmountInput
                id="contact-amount"
                value={amount}
                onChange={(formatted) => {
                  setAmount(formatted);
                  if (error) setError('');
                }}
                currencyCode={currencyCode}
                currencySymbol={currencySymbol}
                placeholder="0"
                enterKeyHint="next"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm font-mono tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
              />
            </div>
          )}

          {/* 4. التفاصيل */}
          <div>
            <label
              htmlFor="contact-details"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              التفاصيل
            </label>
            <textarea
              id="contact-details"
              rows={3}
              autoComplete="off"
              enterKeyHint="done"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="اكتب التفاصيل أو الملاحظات..."
              maxLength={500}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500 resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-navy-800 dark:text-[#c7d1dc] bg-slate-100 dark:bg-navy-850 hover:bg-slate-200 dark:hover:bg-navy-700 transition-colors"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg text-sm font-semibold text-navy-950 bg-gold-500 hover:bg-gold-400 transition-colors"
            >
              {editingContact ? 'حفظ التعديلات' : 'إضافة الحساب'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
