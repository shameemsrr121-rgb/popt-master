export const EVEN_NUMERIC_SIZES = [
  '12', '14', '16', '18', '20', '22', '24', '26', '28', '30',
  '32', '34', '36', '38', '40', '42', '44', '46', '48', '50', '52', '54',
] as const;

const ALPHA_SIZE_GROUPS: readonly (readonly string[])[] = [
  ['S'],
  ['M'],
  ['L'],
  ['XL'],
  ['XXL', '2XL'],
  ['XXXL', '3XL'],
  ['4XL'],
  ['5XL'],
];

export const FREE_SIZE_OPTIONS = ['F'] as const;

export const ALPHA_SIZE_OPTIONS = [
  'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL',
] as const;

export const ALL_SIZE_CHART_OPTIONS = [
  ...FREE_SIZE_OPTIONS,
  ...EVEN_NUMERIC_SIZES,
  ...ALPHA_SIZE_OPTIONS,
] as const;

function getSizeIndex(raw: string): { scale: 'free' | 'even' | 'alpha'; index: number } | null {
  const clean = raw.trim().toUpperCase();
  if (!clean) return null;

  if (clean === 'F') {
    return { scale: 'free', index: 0 };
  }

  const evenIdx = (EVEN_NUMERIC_SIZES as readonly string[]).indexOf(clean);
  if (evenIdx !== -1) {
    return { scale: 'even', index: evenIdx };
  }

  const alphaIdx = ALPHA_SIZE_GROUPS.findIndex((group) => group.includes(clean));
  if (alphaIdx !== -1) {
    return { scale: 'alpha', index: alphaIdx };
  }

  return null;
}

/**
 * Count sizes in the range using the even numeric chart (12..54) or alpha chart (S..5XL).
 * Free size ('F') or single size (only start, only end, or start === end) returns 1.
 */
export function calculateSizeCount(startSize?: string | null, endSize?: string | null): number {
  const s = (startSize || '').trim();
  const e = (endSize || '').trim();
  if (!s && !e) return 0;
  if (!s || !e) return 1;
  if (s.toUpperCase() === e.toUpperCase()) return 1;

  const sInfo = getSizeIndex(s);
  const eInfo = getSizeIndex(e);
  if (sInfo && eInfo && sInfo.scale === eInfo.scale) {
    return Math.abs(eInfo.index - sInfo.index) + 1;
  }

  return 1;
}

/**
 * Parse a numeric multiplier (or comma-separated list count) from Colour or Set input.
 * Defaults to 1 when empty or single descriptive text (e.g. "Red", "Full Set").
 */
export function parseMultiplierCount(raw?: string | null): number {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 1;

  if (/^\d+$/.test(trimmed)) {
    return Math.max(1, parseInt(trimmed, 10));
  }

  const leadingNum = trimmed.match(/^(\d+)\b/);
  if (leadingNum) {
    return Math.max(1, parseInt(leadingNum[1], 10));
  }

  if (trimmed.includes(',')) {
    const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) return parts.length;
  }

  return 1;
}

export function parseSizeRange(raw?: string | null): [string, string] {
  const sizeStr = raw || '';
  const idx = sizeStr.indexOf(' - ');
  if (idx !== -1) {
    return [sizeStr.slice(0, idx), sizeStr.slice(idx + 3)];
  }
  return [sizeStr, ''];
}

export function formatSizeRange(start: string, end: string): string {
  const s = start.trim();
  const e = end.trim();
  if (s && e) return `${s} - ${e}`;
  return s || e;
}

export interface AutoQuantityResult {
  sizeCount: number;
  colourCount: number;
  setCount: number;
  designCount: number;
  totalQty: number;
}

/**
 * Calculate auto quantity:
 *   sizes × colours × sets × designs
 * Each attached photo/snap counts as 1 design (when photoCount > 0; minimum 1).
 */
export function computeAutoQuantity(
  startSize?: string | null,
  endSize?: string | null,
  colour?: string | null,
  setOption?: string | null,
  photoCount = 0
): AutoQuantityResult | null {
  const rawSizeCount = calculateSizeCount(startSize, endSize);
  const colourCount = parseMultiplierCount(colour);
  const setCount = parseMultiplierCount(setOption);
  const designCount = Math.max(1, Math.floor(Number(photoCount) || 0));

  if (rawSizeCount === 0 && colourCount === 1 && setCount === 1 && designCount === 1) {
    return null;
  }

  const sizeCount = rawSizeCount > 0 ? rawSizeCount : 1;
  return {
    sizeCount,
    colourCount,
    setCount,
    designCount,
    totalQty: sizeCount * colourCount * setCount * designCount,
  };
}
