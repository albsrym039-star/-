import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import type { ContactSummary, LedgerDatabase, LedgerSettings, LedgerTransaction } from '../types';
import {
  CATEGORY_LABELS,
  computeContactSummaries,
  formatDateArabic,
  formatDateTimeArabic,
  formatMoney,
  formatTimeArabic,
  getBalanceLabel,
  getTransactionOperationLabel,
  PAYMENT_METHOD_LABELS,
  todayISO,
} from './format';

const OPFS_ZIP_FILENAME = 'smart_debt_clients_statements.zip';
const META_STORAGE_KEY = 'smart_debt_clients_zip_meta_v1';

// Crisp A4 canvas size (~120 DPI for sharp Arabic text and compact ZIP size on phones)
const PAGE_W = 1080;
const PAGE_H = 1528;
const MARGIN_X = 56;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FONT_FAMILY = '"Cairo", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';

const COLORS = {
  navy: '#0c1a2a',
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

export interface ClientsZipMeta {
  updatedAt: string;
  contactsCount: number;
  transactionsCount: number;
  sizeBytes: number;
}

export interface ClientsZipResult {
  blob: Blob;
  filename: string;
  meta: ClientsZipMeta;
}

async function ensureFontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
    ]);
  } catch {
    // fallback safely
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

function drawTableHeader(ctx: CanvasRenderingContext2D, y: number): number {
  const h = 44;
  ctx.fillStyle = COLORS.navy;
  ctx.fillRect(MARGIN_X, y, CONTENT_W, h);

  ctx.fillStyle = COLORS.white;
  ctx.font = `700 17px ${FONT_FAMILY}`;
  const right = PAGE_W - MARGIN_X;
  const cols = [
    { label: 'التاريخ والوقت', x: right - 16, align: 'right' as CanvasTextAlign },
    { label: 'نوع العملية', x: right - 190, align: 'right' as CanvasTextAlign },
    { label: 'البيان', x: right - 380, align: 'right' as CanvasTextAlign },
    { label: 'طريقة الدفع', x: right - 680, align: 'right' as CanvasTextAlign },
    { label: 'المبلغ', x: MARGIN_X + 16, align: 'left' as CanvasTextAlign },
  ];
  for (const col of cols) {
    ctx.textAlign = col.align;
    ctx.fillText(col.label, col.x, y + h / 2);
  }
  return y + h;
}

function drawCompactHeader(ctx: CanvasRenderingContext2D, contactName: string, businessName: string) {
  ctx.fillStyle = COLORS.navy;
  ctx.fillRect(0, 0, PAGE_W, 74);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(0, 74, PAGE_W, 4);

  ctx.fillStyle = COLORS.gold;
  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.textAlign = 'right';
  ctx.fillText(fitText(ctx, `كشف حساب: ${contactName} (تابع)`, 580), PAGE_W - MARGIN_X, 37);

  ctx.fillStyle = '#cfd8e3';
  ctx.font = `500 16px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText(fitText(ctx, businessName, 360), MARGIN_X, 37);
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  businessName: string,
  pageIndex: number,
  totalPages: number,
) {
  const y = PAGE_H - 46;
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, y - 22);
  ctx.lineTo(PAGE_W - MARGIN_X, y - 22);
  ctx.stroke();

  ctx.font = `500 15px ${FONT_FAMILY}`;
  ctx.fillStyle = COLORS.muted;
  ctx.textAlign = 'right';
  ctx.fillText(
    fitText(ctx, `دفتر الديون الذكي · ${businessName} · كشف حساب عميل`, CONTENT_W - 180),
    PAGE_W - MARGIN_X,
    y,
  );

  ctx.textAlign = 'left';
  ctx.fillText(`صفحة ${pageIndex} من ${totalPages}`, MARGIN_X, y);
}

function buildClientStatementPdfBytes(
  summary: ContactSummary,
  contactTxs: LedgerTransaction[],
  settings: LedgerSettings,
  generatedAtIso: string,
): ArrayBuffer {
  const businessName = settings.businessName || 'دفتر الديون الذكي';
  const currency = settings.currencySymbol || 'د.ع';
  const contactName = summary.contact.name;

  const pages: HTMLCanvasElement[] = [];
  let { canvas, ctx } = createPageCanvas();
  pages.push(canvas);

  const newPage = (): number => {
    const next = createPageCanvas();
    canvas = next.canvas;
    ctx = next.ctx;
    pages.push(canvas);
    drawCompactHeader(ctx, contactName, businessName);
    return 110;
  };

  // Hero header
  ctx.fillStyle = COLORS.navy;
  ctx.fillRect(0, 0, PAGE_W, 172);
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(0, 172, PAGE_W, 5);

  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.gold;
  ctx.font = `700 32px ${FONT_FAMILY}`;
  ctx.fillText('كشف حساب عميل', PAGE_W - MARGIN_X, 60);

  ctx.fillStyle = COLORS.white;
  ctx.font = `700 24px ${FONT_FAMILY}`;
  ctx.fillText(fitText(ctx, contactName, 600), PAGE_W - MARGIN_X, 106);

  ctx.fillStyle = '#c7d3e0';
  ctx.font = `500 16px ${FONT_FAMILY}`;
  const phonePart = summary.contact.phone ? ` · ${summary.contact.phone}` : '';
  ctx.fillText(
    fitText(ctx, `${CATEGORY_LABELS[summary.contact.category]}${phonePart}`, 600),
    PAGE_W - MARGIN_X,
    142,
  );

  ctx.textAlign = 'left';
  ctx.fillStyle = '#dfd9c8';
  ctx.font = `600 16px ${FONT_FAMILY}`;
  ctx.fillText(fitText(ctx, businessName, 340), MARGIN_X, 60);
  ctx.fillStyle = COLORS.white;
  ctx.font = `500 15px ${FONT_FAMILY}`;
  ctx.fillText(formatDateTimeArabic(generatedAtIso), MARGIN_X, 98);
  ctx.fillStyle = '#c7d3e0';
  ctx.font = `500 15px ${FONT_FAMILY}`;
  ctx.fillText(`عدد العمليات: ${contactTxs.length}`, MARGIN_X, 134);

  let y = 212;

  // 3 Summary cards
  const gap = 16;
  const cardW = (CONTENT_W - gap * 2) / 3;
  const cardH = 104;
  const cards = [
    {
      label: 'إجمالي ما لك عليه',
      value: formatMoney(summary.totalDebit, currency),
      accent: COLORS.goldDark,
      bg: COLORS.goldTint,
    },
    {
      label: 'إجمالي ما عليك له',
      value: formatMoney(summary.totalCredit, currency),
      accent: COLORS.emerald,
      bg: '#ecfdf5',
    },
    {
      label: `صافي الرصيد (${getBalanceLabel(summary.netBalance)})`,
      value: formatMoney(Math.abs(summary.netBalance), currency),
      accent:
        summary.netBalance > 0
          ? COLORS.goldDark
          : summary.netBalance < 0
            ? COLORS.rose
            : COLORS.muted,
      bg: COLORS.ivory,
    },
  ];

  cards.forEach((card, idx) => {
    const x = PAGE_W - MARGIN_X - cardW * (idx + 1) - gap * idx;
    fillRoundedRect(ctx, x, y, cardW, cardH, 12, card.bg, COLORS.border);
    ctx.fillStyle = card.accent;
    ctx.fillRect(x + cardW - 6, y + 16, 4, cardH - 32);

    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.muted;
    ctx.font = `600 15px ${FONT_FAMILY}`;
    ctx.fillText(card.label, x + cardW - 20, y + 32);

    ctx.fillStyle = card.accent;
    ctx.font = `700 24px ${FONT_FAMILY}`;
    ctx.fillText(fitText(ctx, card.value, cardW - 36), x + cardW - 20, y + 70);
  });

  y += cardH + 34;

  // Transactions table
  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.navy;
  ctx.font = `700 21px ${FONT_FAMILY}`;
  ctx.fillText(`سجل العمليات المالية (${contactTxs.length})`, PAGE_W - MARGIN_X, y);
  y += 24;

  const sorted = [...contactTxs].sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    return byDate !== 0 ? byDate : b.createdAt.localeCompare(a.createdAt);
  });

  if (sorted.length === 0) {
    fillRoundedRect(ctx, MARGIN_X, y, CONTENT_W, 66, 10, COLORS.ivory, COLORS.border);
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 18px ${FONT_FAMILY}`;
    ctx.fillText('لا توجد عمليات مالية مسجلة لهذا الحساب حتى الآن.', PAGE_W / 2, y + 33);
  } else {
    y = drawTableHeader(ctx, y);
    const rowH = 44;
    const right = PAGE_W - MARGIN_X;

    sorted.forEach((tx, idx) => {
      if (y + rowH > PAGE_H - 96) {
        y = newPage();
        y = drawTableHeader(ctx, y);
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
        ctx.font = `500 14px ${FONT_FAMILY}`;
        ctx.fillStyle = COLORS.muted;
        ctx.fillText(formatDateArabic(tx.date), right - 16, y + rowH / 2);
      }

      const isDebit = tx.type === 'debit';
      ctx.font = `600 14px ${FONT_FAMILY}`;
      ctx.fillStyle = isDebit ? COLORS.goldDark : COLORS.emerald;
      ctx.fillText(fitText(ctx, getTransactionOperationLabel(tx), 175), right - 190, y + rowH / 2);

      ctx.font = `500 15px ${FONT_FAMILY}`;
      ctx.fillStyle = COLORS.navySoft;
      ctx.fillText(fitText(ctx, tx.description, 285), right - 380, y + rowH / 2);

      ctx.font = `500 14px ${FONT_FAMILY}`;
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(PAYMENT_METHOD_LABELS[tx.paymentMethod] ?? 'نقداً', right - 680, y + rowH / 2);

      ctx.font = `700 15px ${FONT_FAMILY}`;
      ctx.fillStyle = isDebit ? COLORS.goldDark : COLORS.emerald;
      ctx.textAlign = 'left';
      ctx.fillText(
        formatMoney(isDebit ? tx.amount : -tx.amount, currency, true),
        MARGIN_X + 16,
        y + rowH / 2,
      );

      y += rowH;
    });
  }

  // Footers
  pages.forEach((p, i) => {
    const pCtx = p.getContext('2d');
    if (pCtx) {
      pCtx.direction = 'rtl';
      pCtx.textBaseline = 'middle';
      drawFooter(pCtx, businessName, i + 1, pages.length);
    }
  });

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
    const imgData = p.toDataURL('image/jpeg', 0.8);
    pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
  });

  pdf.setProperties({
    title: `كشف حساب - ${contactName}`,
    author: businessName,
    creator: 'دفتر الديون الذكي',
  });

  return pdf.output('arraybuffer');
}

function sanitizePdfFilename(name: string, usedNames: Set<string>): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  const base = cleaned || 'حساب';
  let candidate = `${base}.pdf`;
  let counter = 2;
  while (usedNames.has(candidate)) {
    candidate = `${base} (${counter}).pdf`;
    counter += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

export function loadClientsZipMeta(): ClientsZipMeta | null {
  try {
    const raw = window.localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClientsZipMeta>;
    if (!parsed || typeof parsed.updatedAt !== 'string') return null;
    return {
      updatedAt: parsed.updatedAt,
      contactsCount: Number(parsed.contactsCount) || 0,
      transactionsCount: Number(parsed.transactionsCount) || 0,
      sizeBytes: Number(parsed.sizeBytes) || 0,
    };
  } catch {
    return null;
  }
}

function saveClientsZipMeta(meta: ClientsZipMeta): void {
  try {
    window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

async function persistZipToOpfs(blob: Blob): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return;
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(OPFS_ZIP_FILENAME, { create: true });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
  } catch {
    // OPFS may be unavailable on some browsers/iframes
  }
}

/**
 * Generates a fresh compressed ZIP file containing one Arabic PDF statement per client/contact.
 * Also persists the latest archive silently in device private storage (OPFS) + metadata timestamp.
 */
export async function generateClientsPdfZip(
  database: LedgerDatabase,
): Promise<ClientsZipResult> {
  await ensureFontsReady();

  const generatedAtIso = new Date().toISOString();
  const summaries = computeContactSummaries(database.contacts, database.transactions).sort((a, b) =>
    a.contact.name.localeCompare(b.contact.name, 'ar'),
  );

  const txByContact = new Map<string, LedgerTransaction[]>();
  for (const tx of database.transactions) {
    const list = txByContact.get(tx.contactId);
    if (list) list.push(tx);
    else txByContact.set(tx.contactId, [tx]);
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();

  if (summaries.length === 0) {
    zip.file(
      'ملاحظة.txt',
      `دفتر الديون الذكي - ${database.settings.businessName}\nلا توجد حسابات مسجلة حتى تاريخ ${formatDateTimeArabic(generatedAtIso)}.\n`,
    );
  } else {
    for (const summary of summaries) {
      const contactTxs = txByContact.get(summary.contact.id) ?? [];
      const pdfBytes = buildClientStatementPdfBytes(
        summary,
        contactTxs,
        database.settings,
        generatedAtIso,
      );
      const pdfFilename = sanitizePdfFilename(summary.contact.name, usedNames);
      zip.file(pdfFilename, pdfBytes);
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const meta: ClientsZipMeta = {
    updatedAt: generatedAtIso,
    contactsCount: summaries.length,
    transactionsCount: database.transactions.length,
    sizeBytes: blob.size,
  };

  saveClientsZipMeta(meta);
  await persistZipToOpfs(blob);

  return {
    blob,
    filename: `دفتر-الديون-كشوفات-العملاء-${todayISO()}.zip`,
    meta,
  };
}

export function triggerZipDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
