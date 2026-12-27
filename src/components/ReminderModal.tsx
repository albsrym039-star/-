import { useEffect, useMemo, useRef, useState } from 'react';
import { Briefcase, Check, Copy, ExternalLink, Globe, MessageSquare, Smartphone, X } from 'lucide-react';
import type {
  ContactSummary,
  LedgerSettings,
  LedgerTransaction,
  PaymentMethod,
} from '../types';
import {
  buildReminderMessage,
  buildSmsHref,
  buildWhatsAppLink,
  estimateSmsSegments,
  formatMoney,
  loadPreferredWhatsAppType,
  PAYMENT_METHOD_LABELS,
  resolveDebtBreakdown,
  resolveNewDebtOnYouBreakdown,
  resolveOutgoingPaymentBreakdown,
  resolvePaymentBreakdown,
  savePreferredWhatsAppType,
  type MerchantWhatsAppType,
  type ReminderChannel,
  type ReminderTemplateType,
} from '../lib/format';

export interface ReminderModalState {
  summary: ContactSummary;
  addedAmount?: number;
  previousBalance?: number;
  paymentAmount?: number;
  paymentMethod?: PaymentMethod;
  isNewDebt?: boolean;
  isNewDebtOnYou?: boolean;
  isPaymentReceived?: boolean;
  isPaymentSent?: boolean;
}

interface ReminderModalProps {
  state: ReminderModalState | null;
  scopeKey?: string;
  contactTransactions: LedgerTransaction[];
  settings: LedgerSettings;
  onClose: () => void;
  onCopied: () => void;
}

export function ReminderModal({
  state,
  scopeKey,
  contactTransactions,
  settings,
  onClose,
  onCopied,
}: ReminderModalProps) {
  const [templateType, setTemplateType] = useState<ReminderTemplateType>('new_debt');
  const [channel, setChannel] = useState<ReminderChannel>('whatsapp');
  const [whatsappType, setWhatsappType] = useState<MerchantWhatsAppType>(() =>
    loadPreferredWhatsAppType(scopeKey),
  );
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!state) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, onClose]);

  const summary = state?.summary ?? null;

  const debtBreakdown = useMemo(() => {
    if (!state) return null;
    return resolveDebtBreakdown(state.summary, {
      addedAmount: state.addedAmount,
      previousBalance: state.previousBalance,
      contactTransactions,
    });
  }, [state, contactTransactions]);

  const debtOnYouBreakdown = useMemo(() => {
    if (!state) return null;
    return resolveNewDebtOnYouBreakdown(state.summary, {
      addedAmount: state.addedAmount,
      previousBalance: state.previousBalance,
      contactTransactions,
    });
  }, [state, contactTransactions]);

  const paymentBreakdown = useMemo(() => {
    if (!state) return null;
    return resolvePaymentBreakdown(state.summary, {
      paymentAmount: state.paymentAmount,
      previousBalance: state.previousBalance,
      paymentMethod: state.paymentMethod,
      contactTransactions,
    });
  }, [state, contactTransactions]);

  const outgoingBreakdown = useMemo(() => {
    if (!state) return null;
    return resolveOutgoingPaymentBreakdown(state.summary, {
      paymentAmount: state.paymentAmount,
      previousBalance: state.previousBalance,
      paymentMethod: state.paymentMethod,
      contactTransactions,
    });
  }, [state, contactTransactions]);

  useEffect(() => {
    if (!state) return;
    if (state.isNewDebtOnYou) setTemplateType('new_debt_on_you');
    else if (state.isPaymentSent) setTemplateType('payment_sent');
    else if (state.isPaymentReceived) setTemplateType('payment_received');
    else if (state.isNewDebt) setTemplateType('new_debt');
    else if (state.summary.netBalance < 0) setTemplateType('payment_sent');
    else setTemplateType('payment_due');
    setChannel('whatsapp');
    setWhatsappType(loadPreferredWhatsAppType(scopeKey));
    setCopied(false);
  }, [state, scopeKey]);

  useEffect(() => {
    if (!state) return;
    setMessage(
      buildReminderMessage(state.summary, settings, {
        addedAmount: state.addedAmount,
        previousBalance: state.previousBalance,
        paymentAmount: state.paymentAmount,
        paymentMethod: state.paymentMethod,
        contactTransactions,
        templateType,
      }),
    );
    setCopied(false);
  }, [state, settings, contactTransactions, templateType]);

  if (
    !state ||
    !summary ||
    !debtBreakdown ||
    !debtOnYouBreakdown ||
    !paymentBreakdown ||
    !outgoingBreakdown
  ) {
    return null;
  }

  const whatsappLink = buildWhatsAppLink(summary.contact.phone, message, whatsappType);
  const smsHref = buildSmsHref(summary.contact.phone, message);
  const whatsappSendLabel =
    whatsappType === 'whatsapp_business'
      ? 'إرسال عبر واتساب الأعمال'
      : whatsappType === 'whatsapp_web'
        ? 'إرسال عبر واتساب ويب'
        : 'إرسال عبر واتساب';
  const smsSegments = channel === 'sms' ? estimateSmsSegments(message) : 0;
  const missingMastercard =
    (templateType === 'new_debt' || templateType === 'payment_due') &&
    !settings.mastercardNumber?.trim();

  const modalTitle =
    templateType === 'new_debt_on_you'
      ? 'إشعار إضافة دين جديد عليك'
      : templateType === 'payment_sent'
        ? 'إشعار تسليم دفعة مالية (الدين عليك)'
        : templateType === 'payment_received'
          ? 'إشعار استلام دفعة مالية'
          : templateType === 'new_debt'
            ? 'إشعار تذكير إضافة دين جديد'
            : 'إشعار تذكير بمستحقات مالية';

  const handleCopy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(message);
      ok = true;
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = message;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      } finally {
        document.body.removeChild(textarea);
      }
    }
    if (ok) {
      setCopied(true);
      onCopied();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 2000);
    } else {
      setCopied(false);
    }
  };

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-[#040a12]/70 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reminder-modal-title"
      onClick={onClose}
    >
      <div
        className="animate-modal-enter w-full max-w-xl max-h-[92vh] flex flex-col bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-800 rounded-2xl shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e4decf] dark:border-navy-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {channel === 'sms' ? (
              <Smartphone className="w-5 h-5 text-gold-600 dark:text-gold-400 shrink-0" />
            ) : (
              <MessageSquare className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <h3
              id="reminder-modal-title"
              className="text-base font-bold text-navy-900 dark:text-[#f4f1e8] truncate"
            >
              {modalTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-3.5 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm pb-3 border-b border-[#ece7da] dark:border-navy-800">
            <div className="min-w-0">
              <p className="font-semibold text-navy-900 dark:text-[#f4f1e8] truncate">
                {summary.contact.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-[#8ea0b3] font-mono mt-0.5 text-right" dir="ltr">
                {summary.contact.phone || 'لا يوجد رقم هاتف مسجل'}
              </p>
            </div>
            {state.isNewDebtOnYou ? (
              <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                تم تسجيل دين عليك
              </span>
            ) : state.isPaymentSent ? (
              <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                تم تسليم الدفعة ({PAYMENT_METHOD_LABELS[outgoingBreakdown.paymentMethod]})
              </span>
            ) : state.isPaymentReceived ? (
              <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                تم استلام الدفعة ({PAYMENT_METHOD_LABELS[paymentBreakdown.paymentMethod]})
              </span>
            ) : state.isNewDebt ? (
              <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-gold-500/15 text-gold-700 dark:text-gold-300 border border-gold-500/30">
                تم تسجيل الدين
              </span>
            ) : null}
          </div>

          {templateType === 'new_debt_on_you' ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#ece7da] dark:border-navy-800">
                <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">الدين السابق علينا</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-navy-900 dark:text-[#f4f1e8] mt-0.5">
                  {formatMoney(debtOnYouBreakdown.previousBalance, settings.currencySymbol)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50">
                <p className="text-[11px] text-rose-700 dark:text-rose-300">المبلغ المضاف علينا</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-rose-700 dark:text-rose-300 mt-0.5">
                  {formatMoney(debtOnYouBreakdown.addedAmount, settings.currencySymbol)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-gold-500/10 border border-gold-500/30">
                <p className="text-[11px] text-gold-700 dark:text-gold-300">الإجمالي علينا</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-gold-700 dark:text-gold-300 mt-0.5">
                  {formatMoney(Math.abs(summary.netBalance), settings.currencySymbol)}
                </p>
              </div>
            </div>
          ) : templateType === 'payment_sent' ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#ece7da] dark:border-navy-800">
                <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">الدين السابق علينا</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-navy-900 dark:text-[#f4f1e8] mt-0.5">
                  {formatMoney(outgoingBreakdown.previousBalance, settings.currencySymbol)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50">
                <p className="text-[11px] text-rose-700 dark:text-rose-300">الدفعة المسلّمة</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-rose-700 dark:text-rose-300 mt-0.5">
                  {formatMoney(outgoingBreakdown.paymentAmount, settings.currencySymbol)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-gold-500/10 border border-gold-500/30">
                <p className="text-[11px] text-gold-700 dark:text-gold-300">المتبقي علينا</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-gold-700 dark:text-gold-300 mt-0.5">
                  {formatMoney(Math.abs(summary.netBalance), settings.currencySymbol)}
                </p>
              </div>
            </div>
          ) : templateType === 'payment_received' ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#ece7da] dark:border-navy-800">
                <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">الرصيد السابق</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-navy-900 dark:text-[#f4f1e8] mt-0.5">
                  {formatMoney(paymentBreakdown.previousBalance, settings.currencySymbol)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50">
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">الدفعة المستلمة</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatMoney(paymentBreakdown.paymentAmount, settings.currencySymbol)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-gold-500/10 border border-gold-500/30">
                <p className="text-[11px] text-gold-700 dark:text-gold-300">الرصيد المتبقي</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-gold-700 dark:text-gold-300 mt-0.5">
                  {formatMoney(Math.abs(summary.netBalance), settings.currencySymbol)}
                </p>
              </div>
            </div>
          ) : templateType === 'new_debt' ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#ece7da] dark:border-navy-800">
                <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">الدين السابق</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-navy-900 dark:text-[#f4f1e8] mt-0.5">
                  {formatMoney(debtBreakdown.previousBalance, settings.currencySymbol)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-gold-500/10 border border-gold-500/30">
                <p className="text-[11px] text-gold-700 dark:text-gold-300">المبلغ المضاف</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-gold-700 dark:text-gold-300 mt-0.5">
                  {formatMoney(debtBreakdown.addedAmount, settings.currencySymbol)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50">
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">الحساب القائم</p>
                <p className="font-mono tabular-nums font-semibold text-xs sm:text-sm text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatMoney(Math.abs(summary.netBalance), settings.currencySymbol)}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50">
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">إجمالي المستحقات القائمة</p>
                <p className="font-mono tabular-nums font-semibold text-sm text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatMoney(Math.abs(summary.netBalance), settings.currencySymbol)}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#ece7da] dark:border-navy-800">
                <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3]">عدد العمليات المسجلة</p>
                <p className="font-mono tabular-nums font-semibold text-sm text-navy-900 dark:text-[#f4f1e8] mt-0.5">
                  {summary.transactionsCount}
                </p>
              </div>
            </div>
          )}

          {/* Template type switcher */}
          <div className="space-y-2">
            <div
              className="flex flex-wrap gap-1 p-1 rounded-lg bg-[#f1ede2] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-800"
              role="tablist"
              aria-label="نوع قالب التذكير"
            >
              {(
                [
                  { id: 'payment_due', label: 'مستحقات مالية' },
                  { id: 'new_debt', label: 'دين جديد (لك)' },
                  { id: 'new_debt_on_you', label: 'دين جديد (عليك)' },
                  { id: 'payment_received', label: 'استلام دفعة' },
                  { id: 'payment_sent', label: 'تسليم دفعة' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={templateType === tab.id}
                  onClick={() => setTemplateType(tab.id)}
                  className={`flex-1 min-w-[calc(50%-0.25rem)] sm:min-w-fit py-1.5 px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    templateType === tab.id
                      ? 'bg-white dark:bg-navy-900 text-navy-900 dark:text-gold-300 shadow-sm border border-gold-500/30'
                      : 'text-navy-700 dark:text-[#b4c0ce] hover:text-navy-900 dark:hover:text-[#f4f1e8]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Channel switcher */}
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#f1ede2] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-800"
              role="tablist"
              aria-label="قناة إرسال الإشعار"
            >
              <button
                type="button"
                role="tab"
                aria-selected={channel === 'whatsapp'}
                onClick={() => setChannel('whatsapp')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  channel === 'whatsapp'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-navy-700 dark:text-[#b4c0ce] hover:text-navy-900 dark:hover:text-[#f4f1e8]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                واتساب
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={channel === 'sms'}
                onClick={() => setChannel('sms')}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  channel === 'sms'
                    ? 'bg-gold-500 text-navy-950 shadow-sm'
                    : 'text-navy-700 dark:text-[#b4c0ce] hover:text-navy-900 dark:hover:text-[#f4f1e8]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                SMS
              </button>
            </div>

            {/* Merchant WhatsApp app selector */}
            {channel === 'whatsapp' && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-[#8ea0b3]">
                  نوع تطبيق الواتساب للإرسال:
                </p>
                <div
                  className="grid grid-cols-3 gap-1.5"
                  role="radiogroup"
                  aria-label="اختر نوع تطبيق الواتساب"
                >
                  {(
                    [
                      { id: 'whatsapp', label: 'واتساب العادي', icon: MessageSquare },
                      { id: 'whatsapp_business', label: 'واتساب الأعمال', icon: Briefcase },
                      { id: 'whatsapp_web', label: 'واتساب ويب', icon: Globe },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = whatsappType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setWhatsappType(opt.id);
                          savePreferredWhatsAppType(opt.id, scopeKey);
                        }}
                        className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg border text-[11px] font-bold transition-colors whitespace-nowrap ${
                          active
                            ? opt.id === 'whatsapp_business'
                              ? 'border-teal-500 bg-teal-600 text-white shadow-sm'
                              : opt.id === 'whatsapp_web'
                                ? 'border-sky-500 bg-sky-600 text-white shadow-sm'
                                : 'border-emerald-500 bg-emerald-600 text-white shadow-sm'
                            : 'border-[#e4decf] dark:border-navy-700 bg-[#f7f5ef] dark:bg-navy-850 text-navy-800 dark:text-[#c7d1dc] hover:border-emerald-500/45'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="reminder-text"
                className="text-sm font-medium text-navy-800 dark:text-[#c7d1dc]"
              >
                نص الإشعار الموحد (واتساب و SMS — قابل للتعديل)
              </label>
              {channel === 'sms' && (
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#8ea0b3]">
                  {message.length} حرف · {smsSegments} رسالة
                </span>
              )}
            </div>
            <textarea
              id="reminder-text"
              rows={10}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#f7f5ef] dark:bg-navy-850 border border-[#e4decf] dark:border-navy-700 text-navy-900 dark:text-[#f4f1e8] text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-gold-500/30 focus:border-gold-500 resize-y"
            />
            {missingMastercard && (
              <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300">
                يمكنك حفظ رقم الماستر كارد مرة واحدة من صفحة الإعدادات ليظهر تلقائياً في كل إشعار.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium text-navy-800 dark:text-[#dfd9c8] bg-slate-100 dark:bg-navy-850 hover:bg-slate-200 dark:hover:bg-navy-700 transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              {copied ? 'تم النسخ' : 'نسخ النص'}
            </button>

            {smsHref || whatsappLink ? (
              <>
                {smsHref && (
                  <a
                    href={smsHref}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                      channel === 'sms'
                        ? 'text-navy-950 bg-gold-500 hover:bg-gold-400'
                        : 'text-gold-700 dark:text-gold-300 border border-gold-500/40 bg-gold-500/10 hover:bg-gold-500/20'
                    }`}
                  >
                    <Smartphone className="w-4 h-4" />
                    إرسال SMS
                  </a>
                )}
                {whatsappLink && (
                  <a
                    href={whatsappLink.href}
                    target={whatsappLink.externalTab ? '_blank' : undefined}
                    rel={whatsappLink.externalTab ? 'noopener noreferrer' : undefined}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                      channel === 'whatsapp'
                        ? whatsappType === 'whatsapp_business'
                          ? 'text-white bg-teal-600 hover:bg-teal-700'
                          : whatsappType === 'whatsapp_web'
                            ? 'text-white bg-sky-600 hover:bg-sky-700'
                            : 'text-white bg-emerald-600 hover:bg-emerald-700'
                        : 'text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20'
                    }`}
                  >
                    <ExternalLink className="w-4 h-4" />
                    {whatsappSendLabel}
                  </a>
                )}
              </>
            ) : (
              <span className="text-xs text-amber-700 dark:text-amber-400">
                أضف رقم هاتف صحيح لفتح واتساب أو SMS مباشرة
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
