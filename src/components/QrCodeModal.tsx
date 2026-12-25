import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  PencilLine,
  Printer,
  QrCode,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  buildQrSvgPath,
  generateQrMatrix,
  renderQrCardPngDataUrl,
  resolveShareableLoginUrl,
} from '../lib/qrCode';

interface QrCodeModalProps {
  open: boolean;
  businessName?: string;
  onClose: () => void;
  onCopied?: () => void;
}

export function QrCodeModal({
  open,
  businessName,
  onClose,
  onCopied,
}: QrCodeModalProps) {
  const initialInfo = useMemo(() => resolveShareableLoginUrl(), []);
  const [qrUrl, setQrUrl] = useState(initialInfo.url);
  const [editing, setEditing] = useState(false);
  const [draftUrl, setDraftUrl] = useState(initialInfo.url);
  const [urlError, setUrlError] = useState<string | null>(null);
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
    const clearPrintFlag = () => document.body.classList.remove('printing-qr');
    window.addEventListener('afterprint', clearPrintFlag);
    return () => {
      window.removeEventListener('afterprint', clearPrintFlag);
      clearPrintFlag();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (open) {
      setCopied(false);
      setUrlError(null);
      setEditing(false);
      setDraftUrl(qrUrl);
    }
  }, [open, qrUrl]);

  const qrResult = useMemo(() => {
    try {
      const matrix = generateQrMatrix(qrUrl);
      return {
        matrix,
        path: buildQrSvgPath(matrix),
        error: null as string | null,
      };
    } catch (err) {
      return {
        matrix: null,
        path: '',
        error: err instanceof Error ? err.message : 'تعذر إنشاء رمز QR للرابط المحدد.',
      };
    }
  }, [qrUrl]);

  if (!open) return null;

  const title = businessName?.trim() || 'دفتر الديون الذكي';
  const quiet = 4;

  const handleApplyUrl = () => {
    const trimmed = draftUrl.trim();
    if (!trimmed) {
      setUrlError('يرجى إدخال رابط التطبيق.');
      return;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        setUrlError('يجب أن يبدأ الرابط بـ https:// أو http://');
        return;
      }
      setQrUrl(parsed.toString());
      setUrlError(null);
      setEditing(false);
    } catch {
      setUrlError('يرجى إدخال رابط صحيح يبدأ بـ https:// أو http://');
    }
  };

  const handleCopy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(qrUrl);
      ok = true;
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = qrUrl;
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
      onCopied?.();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 2000);
    }
  };

  const handleDownloadPng = () => {
    const dataUrl = renderQrCardPngDataUrl(qrUrl, {
      title,
      subtitle: 'امسح الرمز للدخول مباشرة إلى واجهة تسجيل الدخول',
      footer: 'المطور للبرمجيات',
    });
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = 'smart-debt-ledger-login-qr.png';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    document.body.classList.add('printing-qr');
    window.print();
    window.setTimeout(() => {
      document.body.classList.remove('printing-qr');
    }, 500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-backdrop-enter"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div
        className="print-surface animate-modal-enter w-full max-w-md max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-navy-900 border border-[#e4decf] dark:border-navy-700 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="no-print flex items-center justify-between gap-3 px-5 py-4 border-b border-[#e4decf] dark:border-navy-800 bg-[#fcfaf4] dark:bg-navy-850/70 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gold-500/15 border border-gold-500/40 flex items-center justify-center text-gold-700 dark:text-gold-300 shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="qr-modal-title"
                className="text-base font-bold text-navy-900 dark:text-[#f4f1e8] truncate"
              >
                رمز QR لتسجيل الدخول المباشر
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-[#8ea0b3] truncate">
                امسح الرمز بكاميرا الهاتف لفتح واجهة الدخول فوراً
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-navy-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
          {/* Printable QR Card */}
          <div className="qr-print-area rounded-2xl border border-gold-500/40 bg-[#07111c] p-5 text-center space-y-3 shadow-lg">
            <div className="space-y-0.5">
              <p className="font-display text-lg font-bold text-[#f4f1e8]">{title}</p>
              <p className="text-xs font-medium text-gold-400">
                امسح الرمز للدخول مباشرة إلى واجهة تسجيل الدخول
              </p>
            </div>

            {qrResult.matrix ? (
              <div className="mx-auto w-full max-w-[260px] aspect-square rounded-xl bg-white p-2 shadow-inner">
                <svg
                  viewBox={`-${quiet} -${quiet} ${qrResult.matrix.size + quiet * 2} ${qrResult.matrix.size + quiet * 2}`}
                  className="w-full h-full block"
                  shapeRendering="crispEdges"
                  role="img"
                  aria-label="رمز QR للدخول المباشر إلى واجهة تسجيل الدخول"
                >
                  <rect
                    x={-quiet}
                    y={-quiet}
                    width={qrResult.matrix.size + quiet * 2}
                    height={qrResult.matrix.size + quiet * 2}
                    fill="#ffffff"
                  />
                  <path d={qrResult.path} fill="#07111c" />
                </svg>
              </div>
            ) : (
              <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 p-4 text-xs text-rose-200">
                {qrResult.error}
              </div>
            )}

            <div className="space-y-1">
              <p
                dir="ltr"
                className="text-[10px] font-mono text-[#a9bacd] break-all leading-relaxed"
              >
                {qrUrl}
              </p>
              <p className="text-[11px] font-bold text-gold-400">المطور للبرمجيات</p>
            </div>
          </div>

          {initialInfo.convertedFromDevPreview && qrUrl === initialInfo.url && (
            <div className="no-print rounded-xl border border-gold-500/35 bg-gold-500/10 px-3.5 py-2.5 text-[11px] text-navy-900 dark:text-gold-200 leading-relaxed">
              تم استخدام رابط النسخة المشتركة تلقائياً حتى يفتح رمز QR مباشرة من أي هاتف دون طلب تسجيل دخول إلى بيئة المعاينة.
            </div>
          )}

          {/* Optional URL editor */}
          {editing ? (
            <div className="no-print space-y-2 rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-950 p-3">
              <label
                htmlFor="qr-url-input"
                className="block text-xs font-semibold text-navy-900 dark:text-[#dfe6ee]"
              >
                تعديل رابط رمز QR
              </label>
              <input
                id="qr-url-input"
                type="url"
                dir="ltr"
                value={draftUrl}
                onChange={(e) => {
                  setDraftUrl(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="https://example.com/"
                className="w-full rounded-lg border border-[#e4decf] dark:border-navy-700 bg-white dark:bg-navy-900 px-3 py-2 text-xs font-mono text-left text-navy-900 dark:text-[#f4f1e8] focus:outline-none focus:ring-2 focus:ring-gold-500/40"
              />
              {urlError && (
                <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  {urlError}
                </p>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleApplyUrl}
                  className="btn-press flex-1 py-1.5 px-3 rounded-lg bg-gold-500 hover:bg-gold-400 text-navy-950 text-xs font-bold"
                >
                  تحديث الرمز
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQrUrl(initialInfo.url);
                    setDraftUrl(initialInfo.url);
                    setUrlError(null);
                    setEditing(false);
                  }}
                  className="btn-press inline-flex items-center gap-1 py-1.5 px-3 rounded-lg border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-slate-600 dark:text-[#b4c0ce]"
                >
                  <RotateCcw className="w-3 h-3" />
                  الافتراضي
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="btn-press py-1.5 px-3 rounded-lg border border-[#e4decf] dark:border-navy-700 text-xs font-semibold text-navy-900 dark:text-[#e8e3d5]"
                >
                  إلغاء
                </button>
              </div>
            </div>
          ) : (
            <div className="no-print flex items-center justify-between gap-2 rounded-xl border border-[#e4decf] dark:border-navy-800 bg-[#faf8f2] dark:bg-navy-950 px-3 py-2">
              <span
                dir="ltr"
                className="flex-1 text-[11px] font-mono text-slate-600 dark:text-[#9eb0c4] truncate"
              >
                {qrUrl}
              </span>
              <button
                type="button"
                onClick={() => {
                  setDraftUrl(qrUrl);
                  setUrlError(null);
                  setEditing(true);
                }}
                aria-label="تعديل الرابط"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-slate-600 dark:text-[#b4c0ce] hover:text-gold-600 dark:hover:text-gold-300 shrink-0"
              >
                <PencilLine className="w-3 h-3" />
                تعديل
              </button>
            </div>
          )}

          {/* Action buttons */}
          <div className="no-print grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!qrResult.matrix}
              className="btn-press btn-gold-shimmer inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-bold text-xs disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              تحميل صورة PNG
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={!qrResult.matrix}
              className="btn-press inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-gold-500/45 bg-gold-500/10 hover:bg-gold-500/20 text-gold-800 dark:text-gold-300 font-bold text-xs disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              طباعة الرمز
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="btn-press inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-850 text-navy-900 dark:text-[#f4f1e8] font-semibold text-xs"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-emerald-500" />
                  تم نسخ الرابط
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  نسخ الرابط
                </>
              )}
            </button>
            <a
              href={qrUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-press inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-[#e4decf] dark:border-navy-700 bg-[#faf8f2] dark:bg-navy-850 text-navy-900 dark:text-[#f4f1e8] font-semibold text-xs"
            >
              <ExternalLink className="w-4 h-4" />
              فتح الرابط
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
