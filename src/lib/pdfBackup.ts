import { jsPDF } from 'jspdf';
import type { ContactSummary, LedgerDatabase } from '../types';
import {
  CATEGORY_LABELS,
  computeContactSummaries,
  formatDateArabic,
  formatDateTimeArabic,
  formatMoney,
  formatTimeArabic,
  getTransactionOperationLabel,
  PAYMENT_METHOD_LABELS,
  roundMoney,
  todayISO,
} from './format';
import { validateAndNormalizeDatabase } from './storage';

export const PDF_BACKUP_MIME = 'application/pdf';
const EMBED_START = 'SMART_DEBT_BACKUP_V1:';
const EMBED_END = ':END_SMART_DEBT';
const MAX_VISUAL_TX_ROWS = 400; // Visual pages cap; full dataset is always embedded losslessly.

// A4 at ~150 DPI for crisp Arabic typography and fast upload every 40s
const PAGE_W = 1240;
const PAGE_H = 1754;
const MARGIN_X = 64;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FONT_FAMILY = '"Cairo", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';

// Brand palette (Royal Midnight Navy & Brushed Champagne Gold on crisp print white)
const COLORS = {
  navy: '#0c1a2a',
  navyDeep: '#07111c',
  navySoft: '#223850',
  gold: '#c9a23f',
  goldDark: '#96721f',
  goldTint: '#fbf7eb',
  ivory: '#f7f5ef',
  border: '#e4decf',
  borderSoft: '#ede8db',
  text: '#102338',
  muted: '#5f7083',
  emerald: '#047857',
  rose: '#be123c',
  white: '#ffffff',
};

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

async function ensureFontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => window.setTimeout(resolve, 600)),
    ]);
  } catch {
    // proceed with fallback system Arabic fonts
  }
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const safe = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!safe) return '—';
  if (ctx.measureText(safe).width <= maxWidth) return safe;
  let lo = 0;
  let hi = safe.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(safe.slice(0, mid) + '…').width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return safe.slice(0, Math.max(1, lo)) + '…';
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function createPageCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر إنشاء مساحة رسم PDF.');
  ctx.fillStyle = COLORS.white;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  return { canvas, ctx };
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  businessName: string,
  pageIndex: number,
  totalPages: number,
) {
  const y = PAGE_H - 52;
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, y - 24);
  ctx.lineTo(PAGE_W - MARGIN_X, y - 24);
  ctx.stroke();

  ctx.font = `500 18px ${FONT_FAMILY}`;
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = 'right';
  ctx.fillText(
    fitText(ctx, `دفتر الديون الذكي · ${businessName} · نسخة احتياطية قابلة للاستعادة`, CONTENT_W - 220),
    PAGE_W - MARGIN_X,
    y,
  );

  ctx.textAlign = 'left';
  ctx.fillText(`صفحة ${pageIndex} من ${totalPages}`, MARGIN_X, y);
}

function drawCompactHeader(
  ctx: CanvasRenderingContext2D,
  title: string,
  businessName: string,
) {
  ctx.fillStyle = COLORS.navy;
  ctx.fillRect(0, 0, PAGE_W, 84);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(0, 84, PAGE_W, 5);

  ctx.fillStyle = COLORS.gold;
  ctx.font = `700 24px ${FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.fillText(title, PAGE_W - MARGIN_X, 42);

  ctx.fillStyle = '#cfd8e3';
  ctx.font = `500 18px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText(fitText(ctx, businessName, 420), MARGIN_X, 42);
}

function drawAccountsHeader(ctx: CanvasRenderingContext2D, y: number): number {
  const h = 46;
  ctx.fillStyle = COLORS.navy;
  ctx.fillRect(MARGIN_X, y, CONTENT_W, h);

  ctx.fillStyle = COLORS.white;
  ctx.font = `700 18px ${FONT_FAMILY}`;
  const right = PAGE_W - MARGIN_X;
  const cols = [
    { label: 'اسم الحساب', x: right - 16, align: 'right' as CanvasTextAlign },
    { label: 'التصنيف', x: right - 310, align: 'right' as CanvasTextAlign },
    { label: 'الهاتف', x: right - 430, align: 'right' as CanvasTextAlign },
    { label: 'لك عليه', x: right - 640, align: 'right' as CanvasTextAlign },
    { label: 'عليك له', x: right - 810, align: 'right' as CanvasTextAlign },
    { label: 'صافي الرصيد', x: MARGIN_X + 16, align: 'left' as CanvasTextAlign },
  ];
  for (const col of cols) {
    ctx.textAlign = col.align;
    ctx.fillText(col.label, col.x, y + h / 2);
  }
  return y + h;
}

function drawTransactionsHeader(ctx: CanvasRenderingContext2D, y: number): number {
  const h = 46;
  ctx.fillStyle = COLORS.navy;
  ctx.fillRect(MARGIN_X, y, CONTENT_W, h);

  ctx.fillStyle = COLORS.white;
  ctx.font = `700 18px ${FONT_FAMILY}`;
  const right = PAGE_W - MARGIN_X;
  const cols = [
    { label: 'التاريخ', x: right - 16, align: 'right' as CanvasTextAlign },
    { label: 'الحساب', x: right - 155, align: 'right' as CanvasTextAlign },
    { label: 'البيان', x: right - 395, align: 'right' as CanvasTextAlign },
    { label: 'طريقة التسديد', x: right - 735, align: 'right' as CanvasTextAlign },
    { label: 'النوع', x: right - 875, align: 'right' as CanvasTextAlign },
    { label: 'المبلغ', x: MARGIN_X + 16, align: 'left' as CanvasTextAlign },
  ];
  for (const col of cols) {
    ctx.textAlign = col.align;
    ctx.fillText(col.label, col.x, y + h / 2);
  }
  return y + h;
}

export async function generateLedgerBackupPdf(database: LedgerDatabase): Promise<Blob> {
  await ensureFontsReady();

  const { settings, contacts, transactions } = database;
  const businessName = settings.businessName || 'دفتر الديون الذكي';
  const currency = settings.currencySymbol || 'د.ع';
  const summaries: ContactSummary[] = computeContactSummaries(contacts, transactions);
  const contactMap = new Map(contacts.map((c) => [c.id, c.name]));

  const totalReceivable = roundMoney(
    summaries.reduce((acc, s) => acc + (s.netBalance > 0 ? s.netBalance : 0), 0),
  );
  const totalPayable = roundMoney(
    summaries.reduce((acc, s) => acc + (s.netBalance < 0 ? Math.abs(s.netBalance) : 0), 0),
  );
  const netPosition = roundMoney(totalReceivable - totalPayable);

  const pages: HTMLCanvasElement[] = [];
  let { canvas, ctx } = createPageCanvas();
  pages.push(canvas);

  const newPage = (title: string): number => {
    const next = createPageCanvas();
    canvas = next.canvas;
    ctx = next.ctx;
    pages.push(canvas);
    drawCompactHeader(ctx, title, businessName);
    return 126;
  };

  // --- Page 1 Hero Header ---
  ctx.fillStyle = COLORS.navy;
  ctx.fillRect(0, 0, PAGE_W, 186);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(0, 186, PAGE_W, 6);

  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.gold;
  ctx.font = `700 38px ${FONT_FAMILY}`;
  ctx.fillText('دفتر الديون الذكي', PAGE_W - MARGIN_X, 74);

  ctx.fillStyle = COLORS.white;
  ctx.font = `600 24px ${FONT_FAMILY}`;
  ctx.fillText(fitText(ctx, businessName, 640), PAGE_W - MARGIN_X, 124);

  ctx.fillStyle = '#c7d3e0';
  ctx.font = `500 17px ${FONT_FAMILY}`;
  ctx.fillText(
    `نسخة احتياطية كاملة بصيغة PDF — قابلة للاستعادة تلقائياً`,
    PAGE_W - MARGIN_X,
    158,
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = '#dfd9c8';
  ctx.font = `600 18px ${FONT_FAMILY}`;
  ctx.fillText(`تاريخ النسخة`, MARGIN_X, 74);
  ctx.font = `500 17px ${FONT_FAMILY}`;
  ctx.fillStyle = COLORS.white;
  ctx.fillText(formatDateTimeArabic(new Date().toISOString()), MARGIN_X, 108);
  ctx.fillStyle = '#c7d3e0';
  ctx.font = `500 16px ${FONT_FAMILY}`;
  ctx.fillText(`${contacts.length} حساب · ${transactions.length} عملية`, MARGIN_X, 146);

  let y = 228;

  // --- KPI Summary Cards ---
  const cardGap = 20;
  const cardW = (CONTENT_W - cardGap * 2) / 3;
  const cardH = 112;
  const kpis = [
    {
      label: 'إجمالي ما لك على الآخرين',
      value: formatMoney(totalReceivable, currency),
      accent: COLORS.goldDark,
      bg: COLORS.goldTint,
    },
    {
      label: 'إجمالي ما عليك للآخرين',
      value: formatMoney(totalPayable, currency),
      accent: COLORS.rose,
      bg: '#fdf2f4',
    },
    {
      label: 'صافي المركز المالي',
      value: formatMoney(netPosition, currency, true),
      accent: netPosition >= 0 ? COLORS.emerald : COLORS.rose,
      bg: COLORS.ivory,
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = PAGE_W - MARGIN_X - cardW * (idx + 1) - cardGap * idx;
    fillRoundedRect(ctx, x, y, cardW, cardH, 14, kpi.bg, COLORS.border);
    ctx.fillStyle = kpi.accent;
    ctx.fillRect(x + cardW - 6, y + 18, 4, cardH - 36);

    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.muted;
    ctx.font = `600 18px ${FONT_FAMILY}`;
    ctx.fillText(kpi.label, x + cardW - 22, y + 36);

    ctx.fillStyle = kpi.accent;
    ctx.font = `700 28px ${FONT_FAMILY}`;
    ctx.fillText(fitText(ctx, kpi.value, cardW - 40), x + cardW - 22, y + 76);
  });

  y += cardH + 38;

  // --- Accounts Summary Table ---
  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.navy;
  ctx.font = `700 24px ${FONT_FAMILY}`;
  ctx.fillText(`ملخص الحسابات والعملاء (${summaries.length})`, PAGE_W - MARGIN_X, y);
  y += 28;

  if (summaries.length === 0) {
    fillRoundedRect(ctx, MARGIN_X, y, CONTENT_W, 64, 12, COLORS.ivory, COLORS.border);
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 19px ${FONT_FAMILY}`;
    ctx.fillText('لا توجد حسابات مسجلة حتى الآن.', PAGE_W / 2, y + 32);
    y += 90;
  } else {
    y = drawAccountsHeader(ctx, y);
    const rowH = 44;
    const right = PAGE_W - MARGIN_X;

    summaries.forEach((s, idx) => {
      if (y + rowH > PAGE_H - 110) {
        y = newPage('ملخص الحسابات والعملاء (تابع)');
        y = drawAccountsHeader(ctx, y);
      }

      if (idx % 2 === 1) {
        ctx.fillStyle = COLORS.ivory;
        ctx.fillRect(MARGIN_X, y, CONTENT_W, rowH);
      }
      ctx.strokeStyle = COLORS.borderSoft;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, y + rowH);
      ctx.lineTo(PAGE_W - MARGIN_X, y + rowH);
      ctx.stroke();

      ctx.font = `600 17px ${FONT_FAMILY}`;
      ctx.fillStyle = COLORS.text;
      ctx.textAlign = 'right';
      ctx.fillText(fitText(ctx, s.contact.name, 280), right - 16, y + rowH / 2);

      ctx.font = `500 16px ${FONT_FAMILY}`;
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(CATEGORY_LABELS[s.contact.category], right - 310, y + rowH / 2);

      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.fillText(fitText(ctx, s.contact.phone || '—', 190), right - 430, y + rowH / 2);
      ctx.direction = 'rtl';

      ctx.textAlign = 'right';
      ctx.fillStyle = COLORS.goldDark;
      ctx.fillText(formatMoney(s.totalDebit, currency), right - 640, y + rowH / 2);

      ctx.fillStyle = COLORS.emerald;
      ctx.fillText(formatMoney(s.totalCredit, currency), right - 810, y + rowH / 2);

      ctx.font = `700 17px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      ctx.fillStyle =
        s.netBalance > 0 ? COLORS.goldDark : s.netBalance < 0 ? COLORS.rose : COLORS.muted;
      ctx.fillText(formatMoney(s.netBalance, currency, true), MARGIN_X + 16, y + rowH / 2);

      y += rowH;
    });
    y += 38;
  }

  // --- Transactions Ledger Table ---
  const sortedTx = [...transactions].sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    return byDate !== 0 ? byDate : b.createdAt.localeCompare(a.createdAt);
  });
  const displayedTx = sortedTx.slice(0, MAX_VISUAL_TX_ROWS);

  if (y + 140 > PAGE_H - 110) {
    y = newPage('سجل العمليات المالية');
  } else {
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.navy;
    ctx.font = `700 24px ${FONT_FAMILY}`;
    ctx.fillText(`سجل العمليات المالية (${sortedTx.length})`, PAGE_W - MARGIN_X, y);
    y += 28;
  }

  if (displayedTx.length === 0) {
    fillRoundedRect(ctx, MARGIN_X, y, CONTENT_W, 64, 12, COLORS.ivory, COLORS.border);
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 19px ${FONT_FAMILY}`;
    ctx.fillText('لا توجد عمليات مالية مسجلة حتى الآن.', PAGE_W / 2, y + 32);
  } else {
    y = drawTransactionsHeader(ctx, y);
    const rowH = 42;
    const right = PAGE_W - MARGIN_X;

    displayedTx.forEach((tx, idx) => {
      if (y + rowH > PAGE_H - 110) {
        y = newPage('سجل العمليات المالية (تابع)');
        y = drawTransactionsHeader(ctx, y);
      }

      if (idx % 2 === 1) {
        ctx.fillStyle = COLORS.ivory;
        ctx.fillRect(MARGIN_X, y, CONTENT_W, rowH);
      }
      ctx.strokeStyle = COLORS.borderSoft;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MARGIN_X, y + rowH);
      ctx.lineTo(PAGE_W - MARGIN_X, y + rowH);
      ctx.stroke();

      ctx.textAlign = 'right';
      const timeText = formatTimeArabic(tx.createdAt);
      if (timeText) {
        ctx.font = `500 13px ${FONT_FAMILY}`;
        ctx.fillStyle = COLORS.text;
        ctx.fillText(formatDateArabic(tx.date), right - 16, y + rowH / 2 - 8);
        ctx.font = `500 11px ${FONT_FAMILY}`;
        ctx.fillStyle = COLORS.muted;
        ctx.fillText(timeText, right - 16, y + rowH / 2 + 9);
      } else {
        ctx.font = `500 15px ${FONT_FAMILY}`;
        ctx.fillStyle = COLORS.muted;
        ctx.fillText(formatDateArabic(tx.date), right - 16, y + rowH / 2);
      }

      ctx.font = `600 16px ${FONT_FAMILY}`;
      ctx.fillStyle = COLORS.text;
      ctx.fillText(fitText(ctx, contactMap.get(tx.contactId) ?? 'حساب محذوف', 225), right - 155, y + rowH / 2);

      ctx.font = `500 16px ${FONT_FAMILY}`;
      ctx.fillStyle = COLORS.navySoft;
      ctx.fillText(fitText(ctx, tx.description, 325), right - 395, y + rowH / 2);

      ctx.fillStyle = COLORS.muted;
      ctx.fillText(PAYMENT_METHOD_LABELS[tx.paymentMethod] ?? 'نقداً', right - 735, y + rowH / 2);

      const isDebit = tx.type === 'debit';
      ctx.font = `600 13px ${FONT_FAMILY}`;
      ctx.fillStyle = isDebit ? COLORS.goldDark : COLORS.emerald;
      ctx.fillText(fitText(ctx, getTransactionOperationLabel(tx), 140), right - 875, y + rowH / 2);

      ctx.font = `700 16px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      ctx.fillText(
        formatMoney(isDebit ? tx.amount : -tx.amount, currency, true),
        MARGIN_X + 16,
        y + rowH / 2,
      );

      y += rowH;
    });

    if (sortedTx.length > MAX_VISUAL_TX_ROWS) {
      y += 20;
      if (y + 50 > PAGE_H - 90) {
        y = newPage('ملاحظة');
      }
      ctx.textAlign = 'right';
      ctx.fillStyle = COLORS.muted;
      ctx.font = `500 16px ${FONT_FAMILY}`;
      ctx.fillText(
        `تم عرض أحدث ${MAX_VISUAL_TX_ROWS} عملية للطباعة السريعة — جميع العمليات (${sortedTx.length}) مدمجة بالكامل داخل هذا الملف للاستعادة.`,
        PAGE_W - MARGIN_X,
        y + 18,
      );
    }
  }

  // Stamp footers on every page
  pages.forEach((p, i) => {
    const pCtx = p.getContext('2d');
    if (pCtx) {
      pCtx.direction = 'rtl';
      pCtx.textBaseline = 'middle';
      drawFooter(pCtx, businessName, i + 1, pages.length);
    }
  });

  // Build valid A4 PDF document with lossless embedded backup data
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();

  pages.forEach((p, idx) => {
    if (idx > 0) pdf.addPage();
    const imgData = p.toDataURL('image/jpeg', 0.86);
    pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
  });

  // Embed full UTF-8 Base64 database inside PDF Info dictionary keywords
  const encodedBackup = utf8ToBase64(JSON.stringify(database));
  pdf.setProperties({
    title: `دفتر الديون الذكي - ${businessName}`,
    subject: 'نسخة احتياطية كاملة قابلة للاستعادة - Smart Debt Ledger Backup',
    author: businessName,
    creator: 'دفتر الديون الذكي',
    keywords: `${EMBED_START}${encodedBackup}${EMBED_END}`,
  });

  return pdf.output('blob');
}

export async function downloadLedgerBackupPdf(
  database: LedgerDatabase,
  filename = `debt-ledger-backup-${todayISO()}.pdf`,
): Promise<void> {
  const blob = await generateLedgerBackupPdf(database);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildFullJsonBackupBlob(
  database: LedgerDatabase,
  filename = `debt-ledger-full-backup-${todayISO()}.json`,
): { blob: Blob; filename: string } {
  const payload = {
    schema: 'smart-debt-ledger-backup',
    schemaVersion: database.schemaVersion,
    exportedAt: new Date().toISOString(),
    lastSavedAt: database.lastSavedAt,
    initialized: database.initialized,
    contacts: database.contacts,
    transactions: database.transactions,
    settings: database.settings,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  return { blob, filename };
}

export function downloadFullJsonBackup(
  database: LedgerDatabase,
  filename = `debt-ledger-full-backup-${todayISO()}.json`,
): void {
  const { blob, filename: safeName } = buildFullJsonBackupBlob(database, filename);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function extractDatabaseFromPdf(
  input: ArrayBuffer | Uint8Array | File,
): Promise<LedgerDatabase | null> {
  const bytes =
    input instanceof Uint8Array
      ? input
      : input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : new Uint8Array(await input.arrayBuffer());

  const latin1 = new TextDecoder('latin1').decode(bytes);
  const startIdx = latin1.indexOf(EMBED_START);
  if (startIdx === -1) return null;
  const payloadStart = startIdx + EMBED_START.length;
  const endIdx = latin1.indexOf(EMBED_END, payloadStart);
  if (endIdx === -1) return null;

  const b64 = latin1.slice(payloadStart, endIdx).replace(/\s+/g, '');
  if (!b64) return null;

  try {
    const jsonText = base64ToUtf8(b64);
    const parsed = JSON.parse(jsonText);
    return validateAndNormalizeDatabase(parsed);
  } catch {
    return null;
  }
}

export async function parseBackupFile(file: File): Promise<LedgerDatabase | null> {
  const isPdf =
    file.type === PDF_BACKUP_MIME || file.name.toLowerCase().endsWith('.pdf');
  if (isPdf) {
    return extractDatabaseFromPdf(file);
  }
  // Keep graceful backwards compatibility if user uploads an older backup file
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    return validateAndNormalizeDatabase(parsed);
  } catch {
    return null;
  }
}
