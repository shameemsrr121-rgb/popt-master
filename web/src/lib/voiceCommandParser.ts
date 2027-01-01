import { Supplier } from '../types';
import { ALL_SIZE_CHART_OPTIONS } from './sizeChart';

export type VoiceTargetMode =
  | 'po_assistant'
  | 'supplier'
  | 'department'
  | 'sizes'
  | 'snap_assistant'
  | 'colour'
  | 'set'
  | 'rate'
  | 'qty';

export interface VoiceCandidate<T = string> {
  label: string;
  value: T;
  score: number;
  subtitle?: string;
}

export interface ParsedPoVoiceCommand {
  rawTranscript: string;
  supplierMatch?: VoiceCandidate<Supplier>;
  supplierCandidates?: VoiceCandidate<Supplier>[];
  departmentMatch?: VoiceCandidate<string>;
  departmentCandidates?: VoiceCandidate<string>[];
  startSize?: string;
  endSize?: string;
  colour?: string;
  setOption?: string;
  costRate?: string;
  qty?: string;
  design?: string;
  action?: 'open_camera' | 'add_pic' | 'save_details' | 'create_po';
  unmatchedReason?: string;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  oh: 0,
  one: 1,
  single: 1,
  two: 2,
  to: 2, // only used in pure number context
  too: 2,
  three: 3,
  four: 4,
  for: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fourty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const STRICT_NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  single: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fourty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

/**
 * Convert spoken number expressions like "two", "twenty eight", "four hundred fifty",
 * or "four fifty" into digits (e.g. "2", "28", "450"). Returns null if no number is found.
 */
export function parseSpokenNumber(raw: string): number | null {
  const cleaned = raw
    .toLowerCase()
    .replace(/₹|rs\.?|rupees?|inr|pcs|pieces?|mtr|meters?|colours?|colors?|sets?|set/g, ' ')
    .replace(/,/g, '')
    .trim();
  if (!cleaned) return null;

  // Direct numeric match first (e.g. "450", "450.50")
  const directMatch = cleaned.match(/\b(\d+(?:\.\d+)?)\b/);
  if (directMatch) {
    const val = Number(directMatch[1]);
    return Number.isFinite(val) ? val : null;
  }

  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;

  // Handle "four fifty" -> 450, "twelve fifty" -> 1250
  if (
    words.length === 2 &&
    words[0] in STRICT_NUMBER_WORDS &&
    words[1] in STRICT_NUMBER_WORDS &&
    STRICT_NUMBER_WORDS[words[0]] >= 1 &&
    STRICT_NUMBER_WORDS[words[0]] <= 19 &&
    STRICT_NUMBER_WORDS[words[1]] >= 20
  ) {
    return STRICT_NUMBER_WORDS[words[0]] * 100 + STRICT_NUMBER_WORDS[words[1]];
  }

  let total = 0;
  let current = 0;
  let consumedAny = false;

  for (const w of words) {
    if (w === 'and') continue;
    if (w in NUMBER_WORDS && w !== 'to' && w !== 'too' && w !== 'for') {
      current += NUMBER_WORDS[w];
      consumedAny = true;
    } else if (w === 'hundred') {
      current = (current || 1) * 100;
      consumedAny = true;
    } else if (w === 'thousand') {
      current = (current || 1) * 1000;
      total += current;
      current = 0;
      consumedAny = true;
    }
  }

  if (!consumedAny) return null;
  return total + current;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function phoneticNormalize(value: string): string {
  return normalizeText(value)
    .replace(/\b(shri|shree|sree|sri)\b/g, 'sri')
    .replace(/\b(lakshmi|laxmi|lakxmi)\b/g, 'laksmi')
    .replace(/\b(pyjama|pijama|pajama)\b/g, 'pajama')
    .replace(/\b(sarees?|saarees?|saris?)\b/g, 'sari')
    .replace(/\b(churidhars?|churidars?|chudidhars?|sudithars?)\b/g, 'suridar')
    .replace(/\b(t\s*shirts?|tees?)\b/g, 'tshirt')
    .replace(/ph/g, 'f')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'c')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/zh/g, 'l')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/([a-z])\1+/g, '$1');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

function similarityRatio(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  return 1 - levenshtein(a, b) / maxLen;
}

function scoreStringMatch(queryRaw: string, targetRaw: string, extraRaw = ''): number {
  const q = normalizeText(queryRaw);
  const t = normalizeText(targetRaw);
  const extra = normalizeText(extraRaw);
  if (!q || !t) return 0;

  if (t === q || (extra && extra === q)) return 1.0;
  if (t.startsWith(q)) return 0.94;
  if (t.includes(q)) return 0.88;
  if (q.includes(t) && t.length >= 4) return 0.84;

  const qTokens = q.split(' ').filter((tok) => tok.length >= 2);
  const tTokens = t.split(' ').filter(Boolean);
  const allTargetTokens = extra ? [...tTokens, ...extra.split(' ').filter(Boolean)] : tTokens;

  let tokenHits = 0;
  for (const qt of qTokens) {
    let bestTokSim = 0;
    for (const tt of allTargetTokens) {
      if (tt === qt) {
        bestTokSim = 1;
        break;
      }
      if (tt.startsWith(qt) || qt.startsWith(tt)) {
        bestTokSim = Math.max(bestTokSim, 0.85);
      } else {
        // Also compare stripped plural suffix (e.g., saree vs sarees)
        const qtSing = qt.replace(/s$/, '');
        const ttSing = tt.replace(/s$/, '');
        if (qtSing.length >= 3 && qtSing === ttSing) {
          bestTokSim = Math.max(bestTokSim, 0.95);
        } else {
          const sim = similarityRatio(qt, tt);
          if (sim >= 0.68) bestTokSim = Math.max(bestTokSim, sim * 0.9);
        }
      }
    }
    tokenHits += bestTokSim;
  }

  const tokenScore = qTokens.length > 0 ? tokenHits / qTokens.length : 0;
  const wholeSim = similarityRatio(q, t);
  const phonSim = similarityRatio(phoneticNormalize(queryRaw), phoneticNormalize(targetRaw));

  // Also check target words matched by query tokens
  let targetCoverage = 0;
  if (tTokens.length > 0 && qTokens.length > 0) {
    let covHits = 0;
    const phonQTokens = qTokens.map((qt) => phoneticNormalize(qt));
    for (const tt of tTokens) {
      const phonTt = phoneticNormalize(tt);
      let best = 0;
      for (let qi = 0; qi < qTokens.length; qi += 1) {
        const qt = qTokens[qi];
        const phonQt = phonQTokens[qi];
        if (tt === qt || tt.replace(/s$/, '') === qt.replace(/s$/, '') || phonTt === phonQt) {
          best = 1;
          break;
        }
        const sim = Math.max(similarityRatio(tt, qt), similarityRatio(phonTt, phonQt));
        if (sim >= 0.7) best = Math.max(best, sim * 0.88);
      }
      covHits += best;
    }
    targetCoverage = covHits / tTokens.length;
  }

  return Math.max(wholeSim * 0.9, phonSim * 0.92, tokenScore * 0.78 + targetCoverage * 0.22);
}

const SUPPLIER_NOISE_WORDS = /\b(select|choose|pick|find|set|open|supplier|suppliers|supply|supplies|vendor|party|company|name)\b/gi;
const DEPT_NOISE_WORDS = /\b(select|choose|pick|find|set|open|department|dept|category|section)\b/gi;

export function matchBestSupplier(
  spoken: string,
  suppliers: Supplier[]
): { bestMatch?: VoiceCandidate<Supplier>; candidates: VoiceCandidate<Supplier>[] } {
  const cleanedQuery = spoken.replace(SUPPLIER_NOISE_WORDS, ' ').replace(/\s+/g, ' ').trim();
  const query = cleanedQuery || spoken.trim();
  if (!query || suppliers.length === 0) return { candidates: [] };

  const scored = suppliers
    .map((s) => {
      const score = scoreStringMatch(query, s.name, `${s.code || ''} ${s.address || ''}`);
      return {
        label: s.name,
        value: s,
        score,
        subtitle: [s.code, s.address].filter(Boolean).join(' • ') || undefined,
      };
    })
    .filter((item) => item.score >= 0.34)
    .sort((a, b) => b.score - a.score);

  const candidates = scored.slice(0, 5);
  const bestMatch = candidates[0] && candidates[0].score >= 0.48 ? candidates[0] : undefined;
  return { bestMatch, candidates };
}

export function matchBestDepartment(
  spoken: string,
  departmentOptions: string[]
): { bestMatch?: VoiceCandidate<string>; candidates: VoiceCandidate<string>[] } {
  const cleanedQuery = spoken.replace(DEPT_NOISE_WORDS, ' ').replace(/\s+/g, ' ').trim();
  const query = cleanedQuery || spoken.trim();
  if (!query || departmentOptions.length === 0) return { candidates: [] };

  const scored = departmentOptions
    .map((dept) => ({
      label: dept,
      value: dept,
      score: scoreStringMatch(query, dept),
    }))
    .filter((item) => item.score >= 0.34)
    .sort((a, b) => b.score - a.score);

  const candidates = scored.slice(0, 5);
  const bestMatch = candidates[0] && candidates[0].score >= 0.48 ? candidates[0] : undefined;
  return { bestMatch, candidates };
}

/**
 * Splits a natural combined phrase like "Sri Lakshmi Sarees" (without keywords)
 * into Supplier + Department when both sides clearly match.
 */
function matchCombinedSupplierAndDepartment(
  spoken: string,
  suppliers: Supplier[],
  departmentOptions: string[]
): {
  supplier: { bestMatch?: VoiceCandidate<Supplier>; candidates: VoiceCandidate<Supplier>[] };
  department: { bestMatch?: VoiceCandidate<string>; candidates: VoiceCandidate<string>[] };
} | null {
  const words = normalizeText(spoken).split(' ').filter(Boolean);
  if (words.length < 2 || words.length > 8) return null;

  let bestCombinedScore = 0;
  let bestPair: {
    supplier: { bestMatch?: VoiceCandidate<Supplier>; candidates: VoiceCandidate<Supplier>[] };
    department: { bestMatch?: VoiceCandidate<string>; candidates: VoiceCandidate<string>[] };
  } | null = null;

  for (let splitIdx = 1; splitIdx < words.length; splitIdx += 1) {
    const left = words.slice(0, splitIdx).join(' ');
    const right = words.slice(splitIdx).join(' ');
    const sup = matchBestSupplier(left, suppliers);
    const dept = matchBestDepartment(right, departmentOptions);
    if (sup.bestMatch && dept.bestMatch) {
      const combined = (sup.bestMatch.score + dept.bestMatch.score) / 2;
      if (sup.bestMatch.score >= 0.58 && dept.bestMatch.score >= 0.58 && combined > bestCombinedScore) {
        bestCombinedScore = combined;
        bestPair = { supplier: sup, department: dept };
      }
    }
  }

  return bestPair;
}

export function normalizeSpokenSizeToken(raw: string): string | null {
  const s = raw
    .toLowerCase()
    .replace(/\b(size|sizes|start|end|from|to|till)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;

  const compact = s.replace(/\s+/g, '');
  if (compact === 'f' || compact === 'free' || compact === 'freesize') return 'F';
  if (compact === 's' || compact === 'small') return 'S';
  if (compact === 'm' || compact === 'medium') return 'M';
  if (compact === 'l' || compact === 'large') return 'L';
  if (compact === 'xl' || compact === 'extralarge' || compact === 'exel') return 'XL';
  if (
    compact === 'xxl' ||
    compact === '2xl' ||
    compact === 'doublexl' ||
    compact === 'twoxl' ||
    compact === '2excel'
  ) {
    return 'XXL';
  }
  if (
    compact === 'xxxl' ||
    compact === '3xl' ||
    compact === 'triplexl' ||
    compact === 'threexl'
  ) {
    return '3XL';
  }
  if (compact === '4xl' || compact === 'fourxl') return '4XL';
  if (compact === '5xl' || compact === 'fivexl') return '5XL';

  const numeric = parseSpokenNumber(s);
  if (numeric !== null && numeric > 0) {
    const asStr = String(Math.round(numeric));
    return asStr;
  }

  const upper = raw.trim().toUpperCase();
  if ((ALL_SIZE_CHART_OPTIONS as readonly string[]).includes(upper)) {
    return upper;
  }
  return null;
}

export function parseSpokenSizeRange(spoken: string): { startSize?: string; endSize?: string } {
  const cleaned = spoken
    .toLowerCase()
    .replace(/\b(start size|end size|sizes?|from)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return {};

  // Split by "to", "till", "-", "and", "end"
  const parts = cleaned
    .split(/\b(?:to|till|until|through|thru|end)\b|\s*-\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    const start = normalizeSpokenSizeToken(parts[0]);
    const end = normalizeSpokenSizeToken(parts[1]);
    if (start || end) {
      return {
        ...(start ? { startSize: start } : {}),
        ...(end ? { endSize: end } : {}),
      };
    }
  }

  // Fallback: single size (e.g. "free size" or "28")
  const single = normalizeSpokenSizeToken(cleaned);
  if (single === 'F') {
    return { startSize: 'F', endSize: 'F' };
  }
  if (single) {
    return { startSize: single, endSize: single };
  }
  return {};
}

function titleCase(str: string): string {
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function formatSpokenColourValue(raw: string): string {
  const cleaned = raw
    .replace(/\b(colours?|colors?)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  // Check if purely numeric count e.g. "2" or "two" or "four"
  const pureWords = cleaned
    .toLowerCase()
    .split(/\s+/)
    .every((w) => /^\d+$/.test(w) || w in STRICT_NUMBER_WORDS);
  if (pureWords) {
    const num = parseSpokenNumber(cleaned);
    if (num !== null && num > 0) return String(Math.round(num));
  }

  // Convert "and" or "," separated colour names into clean comma-separated Title Case
  const colourList = cleaned
    .split(/\s*(?:,|\band\b|\bplus\b)\s*/i)
    .map((c) => titleCase(c.trim()))
    .filter(Boolean);

  return colourList.length > 0 ? colourList.join(', ') : titleCase(cleaned);
}

export function formatSpokenSetValue(raw: string): string {
  if (/\bfull\s*sets?\b/i.test(raw)) return 'Full Set';

  const cleaned = raw
    .replace(/\b(set options?|sets?|option)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  if (/^full$/i.test(cleaned)) return 'Full Set';

  const pureWords = cleaned
    .toLowerCase()
    .split(/\s+/)
    .every((w) => /^\d+$/.test(w) || w in STRICT_NUMBER_WORDS || w === 'pcs' || w === 'pieces');
  if (pureWords) {
    const num = parseSpokenNumber(cleaned);
    if (num !== null && num > 0) return String(Math.round(num));
  }

  return titleCase(cleaned);
}

function normalizeNaturalPhraseOrder(transcript: string): string {
  return transcript
    .replace(
      /\b(\d+|one|single|two|three|four|five|six|seven|eight|nine|ten)\s+(?:colours?|colors?)\b/gi,
      'colour $1'
    )
    .replace(/\b(?:set\s+)?full\s+sets?\b/gi, 'set Full Set')
    .replace(
      /\b(\d+|one|single|two|three|four|five|six|seven|eight|nine|ten)\s+sets?\b/gi,
      'set $1'
    );
}

function extractKeywordSections(
  transcript: string,
  mode: VoiceTargetMode = 'po_assistant'
): Array<{ key: string; value: string }> {
  const normalized = normalizeNaturalPhraseOrder(transcript);
  const sectionPattern =
    /\b(suppliers?|supply|supplies|vendor|department|dept|start size|end size|size|colours?|colors?|set option|sets?|cost rate|rate|price|cost|quantity|qty|meters?|mtr|design)\b/gi;

  const matches: Array<{ key: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = sectionPattern.exec(normalized)) !== null) {
    const rawKey = m[1].toLowerCase();
    let canonical = rawKey;
    if (
      rawKey === 'vendor' ||
      rawKey === 'suppliers' ||
      rawKey === 'supply' ||
      rawKey === 'supplies'
    ) {
      canonical = 'supplier';
    } else if (rawKey === 'dept') canonical = 'department';
    else if (rawKey === 'color' || rawKey === 'colors' || rawKey === 'colours') canonical = 'colour';
    else if (rawKey === 'set option' || rawKey === 'sets') canonical = 'set';
    else if (rawKey === 'cost rate' || rawKey === 'price' || rawKey === 'cost') canonical = 'rate';
    else if (rawKey === 'quantity' || rawKey === 'meters' || rawKey === 'meter' || rawKey === 'mtr') canonical = 'qty';

    matches.push({ key: canonical, start: m.index, end: m.index + m[0].length });
  }

  const parsedSections = matches.map((cur, idx) => {
    const nextStart = idx + 1 < matches.length ? matches[idx + 1].start : normalized.length;
    const value = normalized.slice(cur.end, nextStart).trim();
    return { key: cur.key, value };
  });

  // Preserve spoken prefix before the first keyword (e.g. "Pajama Factory Department Girls Long Frock")
  if (matches.length > 0 && matches[0].start > 0) {
    const prefixText = normalized.slice(0, matches[0].start).trim();
    if (prefixText) {
      if (mode === 'po_assistant' && !parsedSections.some((s) => s.key === 'supplier')) {
        parsedSections.unshift({ key: 'supplier', value: prefixText });
      } else if (mode === 'snap_assistant' && !parsedSections.some((s) => s.key === 'colour')) {
        parsedSections.unshift({ key: 'colour', value: prefixText });
      }
    }
  }

  return parsedSections;
}

function detectVoiceAction(transcript: string): ParsedPoVoiceCommand['action'] | undefined {
  const lower = transcript.toLowerCase();
  if (/\b(add another pic|add pic|add photo|another pic|new snap)\b/.test(lower)) {
    return 'add_pic';
  }
  if (/\b(take snap|take photo|open camera|capture photo|snap photo)\b/.test(lower)) {
    return 'open_camera';
  }
  if (/\b(create po|submit po|generate po|save po)\b/.test(lower)) {
    return 'create_po';
  }
  if (/\b(save details|done|apply details)\b/.test(lower)) {
    return 'save_details';
  }
  return undefined;
}

export function parsePoVoiceCommand(
  transcript: string,
  suppliers: Supplier[],
  departmentOptions: string[],
  mode: VoiceTargetMode = 'po_assistant',
  altTranscripts: string[] = []
): ParsedPoVoiceCommand {
  const cleanTranscript = transcript.trim();
  const result: ParsedPoVoiceCommand = {
    rawTranscript: cleanTranscript,
    action: detectVoiceAction(cleanTranscript),
  };

  if (!cleanTranscript) {
    result.unmatchedReason = 'No speech detected.';
    return result;
  }

  // Targeted single-field modes first
  if (mode === 'supplier') {
    let bestOutcome = matchBestSupplier(cleanTranscript, suppliers);
    for (const alt of altTranscripts) {
      if ((bestOutcome.bestMatch?.score ?? 0) >= 0.85) break;
      const altRes = matchBestSupplier(alt, suppliers);
      if ((altRes.bestMatch?.score ?? 0) > (bestOutcome.bestMatch?.score ?? 0)) {
        bestOutcome = altRes;
      }
    }
    result.supplierMatch = bestOutcome.bestMatch;
    result.supplierCandidates = bestOutcome.candidates;
    if (!bestOutcome.bestMatch && bestOutcome.candidates.length === 0) {
      result.unmatchedReason = `No supplier matched "${cleanTranscript}".`;
    }
    return result;
  }

  if (mode === 'department') {
    let bestOutcome = matchBestDepartment(cleanTranscript, departmentOptions);
    for (const alt of altTranscripts) {
      if ((bestOutcome.bestMatch?.score ?? 0) >= 0.85) break;
      const altRes = matchBestDepartment(alt, departmentOptions);
      if ((altRes.bestMatch?.score ?? 0) > (bestOutcome.bestMatch?.score ?? 0)) {
        bestOutcome = altRes;
      }
    }
    result.departmentMatch = bestOutcome.bestMatch;
    result.departmentCandidates = bestOutcome.candidates;
    if (!bestOutcome.bestMatch && bestOutcome.candidates.length === 0) {
      result.unmatchedReason = `No department matched "${cleanTranscript}".`;
    }
    return result;
  }

  if (mode === 'sizes') {
    const range = parseSpokenSizeRange(cleanTranscript);
    result.startSize = range.startSize;
    result.endSize = range.endSize;
    if (!range.startSize && !range.endSize) {
      result.unmatchedReason = `Could not read size range from "${cleanTranscript}". Try "12 to 28" or "S to XL".`;
    }
    return result;
  }

  // Check for keyword sections (supports multi-field commands in snap_assistant & po_assistant)
  const sections = extractKeywordSections(cleanTranscript, mode);

  if (mode === 'colour' && sections.length === 0) {
    result.colour = formatSpokenColourValue(cleanTranscript);
    return result;
  }
  if (mode === 'set' && sections.length === 0) {
    result.setOption = formatSpokenSetValue(cleanTranscript);
    return result;
  }
  if (mode === 'rate' && sections.length === 0) {
    const num = parseSpokenNumber(cleanTranscript);
    if (num !== null) {
      result.costRate = String(num);
    } else {
      result.unmatchedReason = `Could not read rate from "${cleanTranscript}".`;
    }
    return result;
  }
  if (mode === 'qty' && sections.length === 0) {
    const num = parseSpokenNumber(cleanTranscript);
    if (num !== null && num > 0) {
      result.qty = String(Math.round(num));
    } else {
      result.unmatchedReason = `Could not read quantity from "${cleanTranscript}".`;
    }
    return result;
  }

  // Multi-field keyword parsing
  let pendingStartSize = '';
  let pendingEndSize = '';

  for (const sec of sections) {
    if (!sec.value) continue;
    switch (sec.key) {
      case 'supplier': {
        const res = matchBestSupplier(sec.value, suppliers);
        result.supplierMatch = res.bestMatch;
        result.supplierCandidates = res.candidates;
        break;
      }
      case 'department': {
        const res = matchBestDepartment(sec.value, departmentOptions);
        result.departmentMatch = res.bestMatch;
        result.departmentCandidates = res.candidates;
        break;
      }
      case 'size': {
        const range = parseSpokenSizeRange(sec.value);
        if (range.startSize) result.startSize = range.startSize;
        if (range.endSize) result.endSize = range.endSize;
        break;
      }
      case 'start size': {
        const sz = normalizeSpokenSizeToken(sec.value);
        if (sz) pendingStartSize = sz;
        break;
      }
      case 'end size': {
        const sz = normalizeSpokenSizeToken(sec.value);
        if (sz) pendingEndSize = sz;
        break;
      }
      case 'colour': {
        const col = formatSpokenColourValue(sec.value);
        if (col) result.colour = col;
        break;
      }
      case 'set': {
        const st = formatSpokenSetValue(sec.value);
        if (st) result.setOption = st;
        break;
      }
      case 'rate': {
        const num = parseSpokenNumber(sec.value);
        if (num !== null && num >= 0) result.costRate = String(num);
        break;
      }
      case 'qty': {
        const num = parseSpokenNumber(sec.value);
        if (num !== null && num > 0) result.qty = String(Math.round(num));
        break;
      }
      case 'design': {
        result.design = titleCase(sec.value);
        break;
      }
      default:
        break;
    }
  }

  if (pendingStartSize) result.startSize = pendingStartSize;
  if (pendingEndSize) result.endSize = pendingEndSize;

  // Smart fallback when user spoke without leading keywords in snap_assistant
  if (
    mode === 'snap_assistant' &&
    sections.length === 0 &&
    !result.action
  ) {
    // e.g. user simply says "Navy Blue" or "2" -> interpret colour if non-numeric or let them see prompt
    const maybeNum = parseSpokenNumber(cleanTranscript);
    if (maybeNum !== null && /\b(rs|rupees|cost|rate|price)\b/i.test(cleanTranscript)) {
      result.costRate = String(maybeNum);
    } else if (/full\s*set/i.test(cleanTranscript)) {
      result.setOption = 'Full Set';
    } else {
      result.colour = formatSpokenColourValue(cleanTranscript);
    }
  }

  // Smart fallback when user speaks in po_assistant without saying "supplier"/"department"
  if (
    mode === 'po_assistant' &&
    sections.length === 0 &&
    !result.action
  ) {
    // 1. Check combined "Supplier Department" phrase (e.g. "Sri Lakshmi Sarees")
    const combinedPair = matchCombinedSupplierAndDepartment(
      cleanTranscript,
      suppliers,
      departmentOptions
    );
    if (combinedPair) {
      result.supplierMatch = combinedPair.supplier.bestMatch;
      result.supplierCandidates = combinedPair.supplier.candidates;
      result.departmentMatch = combinedPair.department.bestMatch;
      result.departmentCandidates = combinedPair.department.candidates;
      return result;
    }

    // 2. Check if it looks like a size range ("12 to 28", "S to XL")
    const range = parseSpokenSizeRange(cleanTranscript);
    if (range.startSize && range.endSize && /\bto\b|\btill\b|-/i.test(cleanTranscript)) {
      result.startSize = range.startSize;
      result.endSize = range.endSize;
      return result;
    }

    // 3. Otherwise evaluate best Supplier and Department matches
    let sup = matchBestSupplier(cleanTranscript, suppliers);
    let dept = matchBestDepartment(cleanTranscript, departmentOptions);
    for (const alt of altTranscripts) {
      const altSup = matchBestSupplier(alt, suppliers);
      const altDept = matchBestDepartment(alt, departmentOptions);
      if ((altSup.candidates[0]?.score ?? 0) > (sup.candidates[0]?.score ?? 0)) sup = altSup;
      if ((altDept.candidates[0]?.score ?? 0) > (dept.candidates[0]?.score ?? 0)) dept = altDept;
    }
    const supScore = sup.candidates[0]?.score ?? 0;
    const deptScore = dept.candidates[0]?.score ?? 0;

    if (supScore >= deptScore && supScore >= 0.48) {
      result.supplierMatch = sup.bestMatch;
      result.supplierCandidates = sup.candidates;
    } else if (deptScore >= 0.48) {
      result.departmentMatch = dept.bestMatch;
      result.departmentCandidates = dept.candidates;
    } else {
      result.supplierCandidates = sup.candidates;
      result.departmentCandidates = dept.candidates;
      result.unmatchedReason =
        sup.candidates.length > 0 || dept.candidates.length > 0
          ? `Heard "${cleanTranscript}" — tap the closest match below or try again.`
          : `Heard "${cleanTranscript}". Speak the Supplier name first, then Department.`;
    }
  }

  return result;
}
