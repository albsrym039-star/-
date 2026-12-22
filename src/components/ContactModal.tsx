import { useEffect, useState, type FormEvent } from 'react';
import { BookUser, X } from 'lucide-react';
import type { Contact, ContactCategory } from '../types';
import { CATEGORY_LABELS } from '../lib/format';

interface ContactPickerResult {
  name?: string[];
  tel?: string[];
}

interface NavigatorWithContacts extends Navigator {
  contacts?: {
    select: (
      properties: Array<'name' | 'tel'>,
      options?: { multiple?: boolean },
    ) => Promise<ContactPickerResult[]>;
  };
}

interface ContactModalProps {
  open: boolean;
  editingContact?: Contact | null;
  currencySymbol: string;
  onClose: () => void;
  onSave: (data: {
    name: string;
    phone: string;
    category: ContactCategory;
    notes: string;
    creditLimit?: number;
  }) => void;
}

export function ContactModal({
  open,
  editingContact,
  currencySymbol,
  onClose,
  onSave,
}: ContactModalProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState<ContactCategory>('customer');
  const [creditLimit, setCreditLimit] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [pickerHint, setPickerHint] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(editingContact?.name ?? '');
    setPhone(editingContact?.phone ?? '');
    setCategory(editingContact?.category ?? 'customer');
    setCreditLimit(
      editingContact?.creditLimit !== undefined ? String(editingContact.creditLimit) : '',
    );
    setNotes(editingContact?.notes ?? '');
    setError('');
    setPickerHint('');
  }, [open, editingContact]);

  if (!open) return null;

  const handlePickContact = async () => {
    setPickerHint('');
    const contactsApi = (navigator as NavigatorWithContacts).contacts;
    if (!contactsApi || typeof contactsApi.select !== 'function') {
      setPickerHint('المتصفح الحالي لا يدعم فتح جهات الاتصال مباشرة؛ يمكنك كتابة الرقم أو لصقه يدوياً.');
      return;
    }

    try {
      const selected = await contactsApi.select(['name', 'tel'], { multiple: false });
      const entry = selected?.[0];
      if (!entry) return;

      const rawTel = entry.tel?.find((t) => t.trim().length > 0) ?? '';
      if (rawTel) {
        const trimmedTel = rawTel.trim();
        const hasPlus = trimmedTel.startsWith('+');
        const digits = trimmedTel.replace(/\D/g, '');
        const cleaned = (hasPlus ? `+${digits}` : digits).slice(0, 32);
        setPhone(cleaned || trimmedTel.slice(0, 32));
      } else {
        setPickerHint('جهة الاتصال المحددة لا تحتوي على رقم هاتف.');
      }

      const rawName = entry.name?.find((n) => n.trim().length > 0) ?? '';
      if (rawName && !name.trim()) {
        setName(rawName.trim().slice(0, 120));
        if (error) setError('');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setPickerHint('تعذر الوصول إلى جهات الاتصال في هذا المتصفح أو النافذة؛ يمكنك إدخال الرقم يدوياً.');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('يرجى إدخال اسم العميل أو المورد.');
      return;
    }

    let parsedLimit: number | undefined;
    if (creditLimit.trim() !== '') {
      const num = Number(creditLimit);
      if (!Number.isFinite(num) || num < 0) {
        setError('سقف الائتمان يجب أن يكون رقماً موجباً.');
        return;
      }
      parsedLimit = num;
    }

    onSave({
      name: trimmedName,
      phone: phone.trim(),
      category,
      notes: notes.trim(),
      creditLimit: parsedLimit,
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
        className="animate-modal-enter w-full max-w-lg bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e4decf] dark:border-navy-800">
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="contact-name"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              الاسم الكامل <span className="text-rose-500">*</span>
            </label>
            <input
              id="contact-name"
              type="text"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="contact-phone"
                className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
              >
                رقم الهاتف / واتساب
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="contact-phone"
                  type="tel"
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
                  onClick={handlePickContact}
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

            <div>
              <label
                htmlFor="contact-limit"
                className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
              >
                سقف الائتمان ({currencySymbol})
              </label>
              <input
                id="contact-limit"
                type="number"
                min="0"
                step="0.01"
                dir="ltr"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                placeholder="اختياري"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm font-mono tabular-nums text-left focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500"
              />
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5">
              تصنيف الحساب
            </span>
            <div className="grid grid-cols-4 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-navy-850">
              {(['customer', 'supplier', 'personal', 'other'] as ContactCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    category === cat
                      ? 'bg-white dark:bg-navy-900 text-navy-900 dark:text-[#f4f1e8] shadow-sm'
                      : 'text-slate-600 dark:text-[#96a7b9] hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="contact-notes"
              className="block text-sm font-medium text-navy-800 dark:text-[#c7d1dc] mb-1.5"
            >
              ملاحظات
            </label>
            <textarea
              id="contact-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مواعيد السداد المعتادة أو تفاصيل إضافية..."
              maxLength={500}
              className="w-full px-3.5 py-2 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500 resize-none"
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
