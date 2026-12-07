'use client';

/**
 * Bağımlılıksız QR kod (SVG). otpauth:// gibi kısa ASCII veriler için.
 * Byte mode, ECC level M, versions 1-10, mask auto (0-7).
 */

type Matrix = (boolean | null)[][];

const ECC_M = 0;

// [numBlocks, totalCount, dataCount] per group
const RS_BLOCKS: Record<number, [number, number, number][]> = {
  1: [[1, 26, 16]],
  2: [[1, 44, 28]],
  3: [[1, 70, 44]],
  4: [[2, 32, 24]],
  5: [[2, 43, 34]],
  6: [[4, 27, 15]],
  7: [[4, 31, 20]],
  8: [
    [2, 38, 26],
    [2, 39, 27],
  ],
  9: [
    [3, 36, 24],
    [2, 37, 25],
  ],
  10: [
    [4, 43, 35],
    [1, 44, 36],
  ],
};

const ALIGNMENT: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)] ?? 0;
}

function polyMul(a: number[], b: number[]): number[] {
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) out[i + j] ^= gfMul(a[i]!, b[j]!);
  }
  return out;
}

function rsGeneratorPoly(ecCount: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) poly = polyMul(poly, [1, GF_EXP[i] ?? 0]);
  return poly;
}

function rsEncode(data: number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const msg = data.concat(new Array(ecCount).fill(0));
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i]!;
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++)
        msg[i + j] = (msg[i + j] ?? 0) ^ gfMul(gen[j] ?? 0, coef);
    }
  }
  return msg.slice(data.length);
}

function totalDataBytes(version: number): number {
  return RS_BLOCKS[version]!.reduce((s, [n, , dc]) => s + n * dc, 0);
}

function pickVersion(byteLen: number): number {
  for (let v = 1; v <= 10; v++) {
    const countBits = v <= 9 ? 8 : 16;
    const bits = 4 + countBits + byteLen * 8;
    if (bits <= totalDataBytes(v) * 8) return v;
  }
  throw new Error('QR verisi çok uzun.');
}

class BitBuf {
  bits: number[] = [];
  put(num: number, len: number) {
    for (let i = len - 1; i >= 0; i--) this.bits.push((num >>> i) & 1);
  }
}

function encodeData(text: string, version: number): number[] {
  const bytes = Array.from(new TextEncoder().encode(text));
  const buf = new BitBuf();
  buf.put(0b0100, 4);
  buf.put(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) buf.put(b, 8);

  const cap = totalDataBytes(version) * 8;
  const term = Math.min(4, cap - buf.bits.length);
  buf.put(0, term);
  while (buf.bits.length % 8 !== 0) buf.bits.push(0);
  const pad = [0xec, 0x11];
  let pi = 0;
  while (buf.bits.length < cap) {
    buf.put(pad[pi % 2]!, 8);
    pi++;
  }
  const data: number[] = [];
  for (let i = 0; i < buf.bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | (buf.bits[i + j] ?? 0);
    data.push(v);
  }

  // split into blocks and compute EC
  const groups = RS_BLOCKS[version]!;
  const blocks: { data: number[]; ec: number[] }[] = [];
  let offset = 0;
  for (const [count, total, dc] of groups) {
    const ecCount = total - dc;
    for (let i = 0; i < count; i++) {
      const chunk = data.slice(offset, offset + dc);
      offset += dc;
      blocks.push({ data: chunk, ec: rsEncode(chunk, ecCount) });
    }
  }

  const maxData = Math.max(...blocks.map((b) => b.data.length));
  const maxEc = Math.max(...blocks.map((b) => b.ec.length));
  const result: number[] = [];
  for (let i = 0; i < maxData; i++)
    for (const b of blocks) if (i < b.data.length) result.push(b.data[i]!);
  for (let i = 0; i < maxEc; i++)
    for (const b of blocks) if (i < b.ec.length) result.push(b.ec[i]!);
  // remainder bits
  return result;
}

function remainderBits(version: number): number {
  return [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0][version] ?? 0;
}

function createMatrix(size: number): { modules: Matrix; reserved: boolean[][] } {
  return {
    modules: Array.from({ length: size }, () => Array(size).fill(null)),
    reserved: Array.from({ length: size }, () => Array(size).fill(false)),
  };
}

function set(m: Matrix, r: boolean[][], row: number, col: number, val: boolean, res = true) {
  if (row >= 0 && row < m.length && col >= 0 && col < m.length) {
    m[row]![col] = val;
    if (res) r[row]![col] = true;
  }
}

function placeFinder(m: Matrix, r: boolean[][], row: number, col: number) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const rr = row + dr;
      const cc = col + dc;
      if (rr < 0 || rr >= m.length || cc < 0 || cc >= m.length) continue;
      const on =
        (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) ||
        (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6)) ||
        (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
      set(m, r, rr, cc, on, true);
    }
  }
}

function placeAlignments(m: Matrix, r: boolean[][], version: number) {
  const pos = ALIGNMENT[version]!;
  for (const row of pos) {
    for (const col of pos) {
      if (m[row]?.[col] !== null) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const on = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          set(m, r, row + dr, col + dc, on, true);
        }
      }
    }
  }
}

function placeTiming(m: Matrix, r: boolean[][]) {
  const size = m.length;
  for (let i = 8; i < size - 8; i++) {
    const on = i % 2 === 0;
    if (m[6]![i] === null) set(m, r, 6, i, on, true);
    if (m[i]![6] === null) set(m, r, i, 6, on, true);
  }
}

function placeDark(m: Matrix, r: boolean[][]) {
  set(m, r, m.length - 8, 8, true, true);
}

function reserveFormat(m: Matrix, r: boolean[][]) {
  const size = m.length;
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      if (m[8]![i] === null) set(m, r, 8, i, false, true);
      if (m[i]![8] === null) set(m, r, i, 8, false, true);
    }
  }
  for (let i = 0; i < 8; i++) {
    if (m[8]![size - 1 - i] === null) set(m, r, 8, size - 1 - i, false, true);
    if (m[size - 1 - i]![8] === null) set(m, r, size - 1 - i, 8, false, true);
  }
}

function placeData(m: Matrix, r: boolean[][], data: number[]) {
  const size = m.length;
  let bitIndex = 0;
  const totalBits = data.length * 8 + remainderBitsForSize(size);
  let dirUp = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const row = dirUp ? size - 1 - i : i;
      for (let dc = 0; dc <= 1; dc++) {
        const cc = col - dc;
        if (r[row]![cc]) continue;
        let bit = false;
        if (bitIndex < data.length * 8) {
          bit = ((data[bitIndex >> 3]! >> (7 - (bitIndex & 7))) & 1) === 1;
        }
        m[row]![cc] = bit;
        bitIndex++;
        if (bitIndex >= totalBits) return;
      }
    }
    dirUp = !dirUp;
  }
}

function remainderBitsForSize(size: number): number {
  const version = (size - 17) / 4;
  return remainderBits(version);
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function applyMask(m: Matrix, r: boolean[][], mask: number): Matrix {
  return m.map((row, ri) =>
    row.map((cell, ci) => (r[ri]![ci] ? cell : cell! !== maskBit(mask, ri, ci))),
  );
}

function formatBits(ecc: number, mask: number): number {
  const bits = (ecc << 3) | mask;
  let rem = bits << 10;
  const poly = 0x537;
  for (let i = 14; i >= 10; i--) if ((rem >> i) & 1) rem ^= poly << (i - 10);
  return ((bits << 10) | rem) ^ 0x5412;
}

function placeFormat(m: Matrix, ecc: number, mask: number) {
  const bits = formatBits(ecc, mask);
  const size = m.length;
  for (let i = 0; i <= 5; i++) m[8]![i] = ((bits >> i) & 1) === 1;
  m[8]![7] = ((bits >> 6) & 1) === 1;
  m[8]![8] = ((bits >> 7) & 1) === 1;
  m[7]![8] = ((bits >> 8) & 1) === 1;
  for (let i = 9; i <= 14; i++) m[14 - i]![8] = ((bits >> i) & 1) === 1;
  for (let i = 0; i < 8; i++) m[8]![size - 1 - i] = ((bits >> i) & 1) === 1;
  for (let i = 8; i <= 14; i++) m[size - 15 + i]![8] = ((bits >> i) & 1) === 1;
}

function penalty(m: Matrix): number {
  const size = m.length;
  let p = 0;
  // rule 1: runs
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (m[r]![c] === m[r]![c - 1]) {
        run++;
        if (run === 5) p += 3;
        else if (run > 5) p++;
      } else run = 1;
    }
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (m[r]![c] === m[r - 1]![c]) {
        run++;
        if (run === 5) p += 3;
        else if (run > 5) p++;
      } else run = 1;
    }
  }
  // rule 2: 2x2
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = m[r]![c];
      if (v === m[r]![c + 1] && v === m[r + 1]![c] && v === m[r + 1]![c + 1]) p += 3;
    }
  }
  // rule 3: finder-like
  const pat1 = [true, false, true, true, true, false, true, false, false, false, false];
  const pat2 = [false, false, false, false, true, false, true, true, true, false, true];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      let ok1 = true,
        ok2 = true;
      for (let i = 0; i < 11; i++) {
        if (m[r]![c + i] !== pat1[i]) ok1 = false;
        if (m[r]![c + i] !== pat2[i]) ok2 = false;
      }
      if (ok1 || ok2) p += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      let ok1 = true,
        ok2 = true;
      for (let i = 0; i < 11; i++) {
        if (m[r + i]![c] !== pat1[i]) ok1 = false;
        if (m[r + i]![c] !== pat2[i]) ok2 = false;
      }
      if (ok1 || ok2) p += 40;
    }
  }
  // rule 4: dark ratio
  let dark = 0;
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (m[r]![c]) dark++;
  const pct = (dark * 100) / (size * size);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  p += k * 10;
  return p;
}

function makeQr(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = pickVersion(bytes.length);
  const size = version * 4 + 17;
  const { modules, reserved } = createMatrix(size);
  placeFinder(modules, reserved, 0, 0);
  placeFinder(modules, reserved, 0, size - 7);
  placeFinder(modules, reserved, size - 7, 0);
  placeAlignments(modules, reserved, version);
  placeTiming(modules, reserved);
  placeDark(modules, reserved);
  reserveFormat(modules, reserved);

  const data = encodeData(text, version);
  placeData(modules, reserved, data);

  let bestMask = 0;
  let bestScore = Infinity;
  let best: Matrix = modules;
  for (let mask = 0; mask < 8; mask++) {
    const masked = applyMask(modules, reserved, mask);
    placeFormat(masked, ECC_M, mask);
    const score = penalty(masked);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      best = masked;
    }
  }
  placeFormat(best, ECC_M, bestMask);
  return best.map((row) => row.map((c) => !!c));
}

export function TotpQr({ value, size = 180 }: { value: string; size?: number }) {
  let matrix: boolean[][];
  try {
    matrix = makeQr(value);
  } catch {
    return (
      <div
        className="flex items-center justify-center rounded-md border border-border bg-surface-2 text-xs text-muted-strong"
        style={{ width: size, height: size }}
      >
        QR oluşturulamadı
      </div>
    );
  }
  const n = matrix.length;
  const quiet = 4;
  const total = n + quiet * 2;
  const cell = size / total;
  const rects: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r]![c]) {
        const x = ((c + quiet) * cell).toFixed(2);
        const y = ((r + quiet) * cell).toFixed(2);
        const w = (cell + 0.5).toFixed(2);
        rects.push(`<rect x="${x}" y="${y}" width="${w}" height="${w}" />`);
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#ffffff"/><g fill="#111111">${rects.join('')}</g></svg>`;
  return (
    <div
      className="inline-block overflow-hidden rounded-md border border-border bg-white p-2"
      aria-label="2FA QR kodu"
      role="img"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
