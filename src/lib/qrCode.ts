// Self-contained ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1–16).
// Zero external dependencies or network requests — works 100% offline.

export interface QrMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}

interface VersionSpec {
  version: number;
  totalCodewords: number;
  ecPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
}

// ISO/IEC 18004 Table 9 — Error Correction Level M (15% recovery)
const VERSION_SPECS_M: VersionSpec[] = [
  { version: 1, totalCodewords: 26, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0 },
  { version: 2, totalCodewords: 44, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0 },
  { version: 3, totalCodewords: 70, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0 },
  { version: 4, totalCodewords: 100, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0 },
  { version: 5, totalCodewords: 134, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0 },
  { version: 6, totalCodewords: 172, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0 },
  { version: 7, totalCodewords: 196, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0 },
  { version: 8, totalCodewords: 242, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39 },
  { version: 9, totalCodewords: 292, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37 },
  { version: 10, totalCodewords: 346, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44 },
  { version: 11, totalCodewords: 404, ecPerBlock: 30, g1Blocks: 1, g1Data: 50, g2Blocks: 4, g2Data: 51 },
  { version: 12, totalCodewords: 466, ecPerBlock: 22, g1Blocks: 6, g1Data: 36, g2Blocks: 2, g2Data: 37 },
  { version: 13, totalCodewords: 532, ecPerBlock: 22, g1Blocks: 8, g1Data: 37, g2Blocks: 1, g2Data: 38 },
  { version: 14, totalCodewords: 581, ecPerBlock: 24, g1Blocks: 4, g1Data: 40, g2Blocks: 5, g2Data: 41 },
  { version: 15, totalCodewords: 655, ecPerBlock: 24, g1Blocks: 5, g1Data: 41, g2Blocks: 5, g2Data: 42 },
  { version: 16, totalCodewords: 733, ecPerBlock: 28, g1Blocks: 7, g1Data: 45, g2Blocks: 3, g2Data: 46 },
];

// ISO/IEC 18004 Table E.1 — Alignment pattern centers for versions 1..16
const ALIGNMENT_CENTERS: number[][] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
];

// GF(256) lookup tables for primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function pickVersion(byteLength: number): VersionSpec {
  for (const spec of VERSION_SPECS_M) {
    const dataCodewords = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
    const countBits = spec.version <= 9 ? 8 : 16;
    const totalBitsNeeded = 4 + countBits + byteLength * 8;
    if (totalBitsNeeded <= dataCodewords * 8) {
      return spec;
    }
  }
  throw new Error('النص طويل جداً لإنشاء رمز QR.');
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataCodewords = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
  const capacityBits = dataCodewords * 8;
  const bits: number[] = [];

  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator: 0100
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits (v1-9) or 16 bits (v10-16)
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < terminatorLen; i += 1) bits.push(0);
  // Align to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(dataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    out[byteIdx++] = b;
  }

  let padToggle = 0;
  while (byteIdx < dataCodewords) {
    out[byteIdx++] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }
  return out;
}

function interleaveCodewords(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < spec.g1Blocks; i += 1) {
    const block = data.slice(offset, offset + spec.g1Data);
    offset += spec.g1Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i += 1) {
    const block = data.slice(offset, offset + spec.g2Data);
    offset += spec.g2Data;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeRemainder(block, spec.ecPerBlock));
  }

  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  const out = new Uint8Array(spec.totalCodewords);
  let idx = 0;

  for (let col = 0; col < maxDataLen; col += 1) {
    for (const block of dataBlocks) {
      if (col < block.length) out[idx++] = block[col];
    }
  }
  for (let col = 0; col < spec.ecPerBlock; col += 1) {
    for (const block of ecBlocks) {
      out[idx++] = block[col];
    }
  }
  return out;
}

function getBit(val: number, bitIndex: number): boolean {
  return ((val >>> bitIndex) & 1) === 1;
}

function drawFinderPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
): void {
  const size = modules.length;
  for (let dr = -4; dr <= 4; dr += 1) {
    for (let dc = -4; dc <= 4; dc += 1) {
      const r = centerRow + dr;
      const c = centerCol + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      modules[r][c] = dist !== 2 && dist !== 4;
      isFunction[r][c] = true;
    }
  }
}

function drawAlignmentPattern(
  modules: boolean[][],
  isFunction: boolean[][],
  centerRow: number,
  centerCol: number,
): void {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const r = centerRow + dr;
      const c = centerCol + dc;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      modules[r][c] = dist !== 1;
      isFunction[r][c] = true;
    }
  }
}

function drawFormatBits(
  modules: boolean[][],
  isFunction: boolean[][],
  mask: number,
): void {
  const size = modules.length;
  // Error correction level M format bits = 00
  const data = (0b00 << 3) | (mask & 0b111);
  let rem = data;
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;

  const setFn = (r: number, c: number, dark: boolean) => {
    modules[r][c] = dark;
    isFunction[r][c] = true;
  };

  // Top-left copy (LSB at (0,8), MSB at (8,0))
  for (let i = 0; i <= 5; i += 1) setFn(i, 8, getBit(bits, i));
  setFn(7, 8, getBit(bits, 6));
  setFn(8, 8, getBit(bits, 7));
  setFn(8, 7, getBit(bits, 8));
  for (let i = 9; i <= 14; i += 1) setFn(8, 14 - i, getBit(bits, i));

  // Second copy (top-right & bottom-left)
  for (let i = 0; i <= 7; i += 1) setFn(8, size - 1 - i, getBit(bits, i));
  for (let i = 8; i <= 14; i += 1) setFn(size - 15 + i, 8, getBit(bits, i));

  // Always-dark module
  setFn(size - 8, 8, true);
}

function drawVersionBits(
  modules: boolean[][],
  isFunction: boolean[][],
  version: number,
): void {
  if (version < 7) return;
  const size = modules.length;
  let rem = version;
  for (let i = 0; i < 12; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  const bits = (version << 12) | rem;
  for (let i = 0; i < 18; i += 1) {
    const dark = getBit(bits, i);
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    modules[b][a] = dark;
    isFunction[b][a] = true;
    modules[a][b] = dark;
    isFunction[a][b] = true;
  }
}

function applyMaskPattern(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function finderPenaltyCountPatterns(runHistory: number[]): number {
  const n = runHistory[1];
  const core =
    n > 0 &&
    runHistory[2] === n &&
    runHistory[3] === n * 3 &&
    runHistory[4] === n &&
    runHistory[5] === n;
  const sideA = runHistory[0] >= n * 4 && runHistory[6] >= n;
  const sideB = runHistory[6] >= n * 4 && runHistory[0] >= n;
  return core && (sideA || sideB) ? (sideA && sideB ? 2 : 1) * 40 : 0;
}

function computePenalty(modules: boolean[][]): number {
  const size = modules.length;
  let score = 0;

  // Rule 1 & Rule 3 — Rows
  for (let r = 0; r < size; r += 1) {
    let runColor = false;
    let runLen = 0;
    const runHistory = [0, 0, 0, 0, 0, 0, 0];
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        if (runLen >= 1 && c > 0) {
          runHistory.pop();
          runHistory.unshift(runLen);
          if (!runColor) {
            score += finderPenaltyCountPatterns(runHistory);
          }
        }
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen > 0) {
      runHistory.pop();
      runHistory.unshift(runLen);
      if (!runColor) {
        score += finderPenaltyCountPatterns(runHistory);
      }
    }
  }

  // Rule 1 & Rule 3 — Columns
  for (let c = 0; c < size; c += 1) {
    let runColor = false;
    let runLen = 0;
    const runHistory = [0, 0, 0, 0, 0, 0, 0];
    for (let r = 0; r < size; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        if (runLen >= 1 && r > 0) {
          runHistory.pop();
          runHistory.unshift(runLen);
          if (!runColor) {
            score += finderPenaltyCountPatterns(runHistory);
          }
        }
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen > 0) {
      runHistory.pop();
      runHistory.unshift(runLen);
      if (!runColor) {
        score += finderPenaltyCountPatterns(runHistory);
      }
    }
  }

  // Rule 2 — 2x2 blocks of same color
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4 — Dark/light balance
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const total = size * size;
  const k = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
  score += Math.max(0, k) * 10;

  return score;
}

export function generateQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = pickVersion(bytes.length);
  const data = encodeDataCodewords(bytes, spec);
  const codewords = interleaveCodewords(data, spec);
  const size = spec.version * 4 + 17;

  const baseModules: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );
  const isFunction: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  );

  // Timing patterns
  for (let i = 0; i < size; i += 1) {
    baseModules[6][i] = i % 2 === 0;
    isFunction[6][i] = true;
    baseModules[i][6] = i % 2 === 0;
    isFunction[i][6] = true;
  }

  // Finder patterns
  drawFinderPattern(baseModules, isFunction, 3, 3);
  drawFinderPattern(baseModules, isFunction, 3, size - 4);
  drawFinderPattern(baseModules, isFunction, size - 4, 3);

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[spec.version];
  const lastIdx = centers.length - 1;
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      if ((i === 0 && j === 0) || (i === 0 && j === lastIdx) || (i === lastIdx && j === 0)) {
        continue;
      }
      drawAlignmentPattern(baseModules, isFunction, centers[i], centers[j]);
    }
  }

  // Reserve format & version areas
  drawFormatBits(baseModules, isFunction, 0);
  drawVersionBits(baseModules, isFunction, spec.version);

  // Zig-zag data codeword placement
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? size - 1 - vert : vert;
        if (!isFunction[r][c] && bitIdx < totalBits) {
          const byte = codewords[bitIdx >>> 3];
          baseModules[r][c] = ((byte >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx += 1;
        }
      }
    }
  }

  // Pick optimal mask pattern with lowest penalty score
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = baseModules;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (!isFunction[r][c] && applyMaskPattern(mask, r, c) ? !val : val)),
    );
    drawFormatBits(candidate, isFunction.map((row) => row.slice()), mask);
    const penalty = computePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  // Ensure format bits reflect the chosen best mask
  drawFormatBits(bestModules, isFunction, bestMask);

  return {
    version: spec.version,
    size,
    modules: bestModules,
  };
}

export function isDevPreviewOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host.startsWith('ais-dev-');
  } catch {
    return false;
  }
}

export function resolveShareableLoginUrl(rawOrigin?: string): {
  url: string;
  currentOriginUrl: string;
  convertedFromDevPreview: boolean;
} {
  const origin =
    rawOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const cleanOrigin = origin.replace(/\/+$/, '');
  const currentOriginUrl = cleanOrigin ? `${cleanOrigin}/` : '/';

  if (!cleanOrigin) {
    return { url: '/', currentOriginUrl: '/', convertedFromDevPreview: false };
  }

  try {
    const parsed = new URL(cleanOrigin);
    if (parsed.hostname.startsWith('ais-dev-')) {
      parsed.hostname = parsed.hostname.replace(/^ais-dev-/, 'ais-pre-');
      return {
        url: `${parsed.origin}/`,
        currentOriginUrl,
        convertedFromDevPreview: true,
      };
    }
  } catch {
    // Keep original URL if parsing fails
  }

  return {
    url: currentOriginUrl,
    currentOriginUrl,
    convertedFromDevPreview: false,
  };
}

export function buildQrSvgPath(matrix: QrMatrix): string {
  const parts: string[] = [];
  for (let r = 0; r < matrix.size; r += 1) {
    const row = matrix.modules[r];
    for (let c = 0; c < matrix.size; c += 1) {
      if (row[c]) {
        parts.push(`M${c},${r}h1v1h-1z`);
      }
    }
  }
  return parts.join('');
}

export interface QrCardOptions {
  title?: string;
  subtitle?: string;
  footer?: string;
}

export function renderQrCardPngDataUrl(
  url: string,
  options?: QrCardOptions,
): string | null {
  if (typeof document === 'undefined') return null;
  const matrix = generateQrMatrix(url);
  const title = options?.title ?? 'دفتر الديون الذكي';
  const subtitle = options?.subtitle ?? 'امسح الرمز للدخول مباشرة إلى واجهة تسجيل الدخول';
  const footer = options?.footer ?? 'المطور للبرمجيات';

  const quietModules = 4;
  const totalModules = matrix.size + quietModules * 2;
  const qrDisplaySize = 620;
  const modulePx = Math.floor(qrDisplaySize / totalModules);
  const actualQrSize = modulePx * totalModules;
  const padX = 72;
  const headerH = 160;
  const footerH = 148;
  const width = actualQrSize + padX * 2;
  const height = headerH + actualQrSize + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background — Royal Midnight Navy card
  ctx.fillStyle = '#07111c';
  ctx.fillRect(0, 0, width, height);

  // Outer Champagne Gold frame
  ctx.strokeStyle = 'rgba(201, 162, 63, 0.6)';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, width - 40, height - 40);

  // Header text
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4f1e8';
  ctx.font = '700 40px "Cairo", "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(title, width / 2, 86);

  ctx.fillStyle = '#c9a23f';
  ctx.font = '600 22px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(subtitle, width / 2, 130);

  // White QR container with strict 4-module quiet zone
  const qrX = (width - actualQrSize) / 2;
  const qrY = headerH;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(qrX, qrY, actualQrSize, actualQrSize);

  // QR dark modules
  ctx.fillStyle = '#07111c';
  const offsetX = qrX + quietModules * modulePx;
  const offsetY = qrY + quietModules * modulePx;
  for (let r = 0; r < matrix.size; r += 1) {
    for (let c = 0; c < matrix.size; c += 1) {
      if (matrix.modules[r][c]) {
        ctx.fillRect(offsetX + c * modulePx, offsetY + r * modulePx, modulePx, modulePx);
      }
    }
  }

  // Footer URL & brand
  ctx.direction = 'ltr';
  ctx.fillStyle = '#a9bacd';
  ctx.font = '500 18px "IBM Plex Mono", monospace';
  const displayUrl = url.length > 52 ? `${url.slice(0, 49)}...` : url;
  ctx.fillText(displayUrl, width / 2, qrY + actualQrSize + 58);

  ctx.direction = 'rtl';
  ctx.fillStyle = '#c9a23f';
  ctx.font = '700 24px "IBM Plex Sans Arabic", system-ui, sans-serif';
  ctx.fillText(footer, width / 2, qrY + actualQrSize + 106);

  return canvas.toDataURL('image/png');
}
