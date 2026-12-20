/**
 * Pure, client-safe smart product search normalization, tokenization,
 * trigram fuzzy similarity (matching PostgreSQL pg_trgm semantics),
 * relevance scoring, and highlight segmentation.
 */

const BN_TO_EN_DIGITS: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

const EN_TO_BN_DIGITS: Record<string, string> = {
  "0": "০",
  "1": "১",
  "2": "২",
  "3": "৩",
  "4": "৪",
  "5": "৫",
  "6": "৬",
  "7": "৭",
  "8": "৮",
  "9": "৯",
};

export function toEnglishDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] ?? d);
}

export function toBanglaDigitsSearch(input: string): string {
  return input.replace(/[0-9]/g, (d) => EN_TO_BN_DIGITS[d] ?? d);
}

/**
 * Normalizes text for matching:
 * - Bangla digits -> English digits (২৩ = 23)
 * - lowercase & trimmed
 * - treats common punctuation separators (- / _ , . + ( )) as spaces
 * - collapses repeated whitespace
 */
export function normalizeSearchText(input: string | null | undefined): string {
  if (!input) return "";
  return toEnglishDigits(input)
    .toLowerCase()
    .replace(/[-/_,.;:+()[\]{}]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Compact form keeping digits/letters without spaces or punctuation
 * (great for exact SKU/barcode matching like P-0001 vs P0001).
 */
export function normalizeCompactCode(input: string | null | undefined): string {
  if (!input) return "";
  return toEnglishDigits(input)
    .toLowerCase()
    .replace(/[\s\-/_]+/g, "")
    .trim();
}

export function tokenizeQuery(query: string): string[] {
  const norm = normalizeSearchText(query);
  if (!norm) return [];
  return Array.from(new Set(norm.split(" ").filter(Boolean)));
}

/**
 * Generates SQL LIKE/trigram variants for a token so both "23" and "২৩"
 * match Postgres columns storing either ASCII or Bangla digits.
 */
export function digitVariants(token: string): string[] {
  const en = toEnglishDigits(token).trim();
  const bn = toBanglaDigitsSearch(en);
  return en === bn ? [en] : [en, bn];
}

/**
 * Computes PostgreSQL pg_trgm-style trigram set for a normalized word.
 */
function buildTrigrams(word: string): Set<string> {
  const padded = `  ${word} `;
  const set = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i++) {
    set.add(padded.slice(i, i + 3));
  }
  return set;
}

/**
 * Trigram similarity in [0, 1] matching PostgreSQL pg_trgm similarity().
 */
export function trigramSimilarity(a: string, b: string): number {
  const na = normalizeSearchText(a);
  const nb = normalizeSearchText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const ta = buildTrigrams(na);
  const tb = buildTrigrams(nb);
  let intersection = 0;
  for (const g of ta) {
    if (tb.has(g)) intersection += 1;
  }
  const union = ta.size + tb.size - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * Best word-level trigram similarity between a query token and any word in target text.
 */
export function bestWordSimilarity(token: string, normalizedTarget: string): number {
  if (!token || !normalizedTarget) return 0;
  if (normalizedTarget.includes(token)) return 1;
  // Don't fuzzy-match very short tokens (< 3 chars) to prevent noisy hits
  if (token.length < 3) return 0;

  let best = 0;
  const words = normalizedTarget.split(" ");
  for (const w of words) {
    if (w.length < 3) continue;
    const sim = trigramSimilarity(token, w);
    if (sim > best) best = sim;
  }
  // Also check against full string when query has no spaces
  const fullSim = trigramSimilarity(token, normalizedTarget);
  return Math.max(best, fullSim);
}

export interface SearchableProductFields {
  id: string;
  sku: string;
  barcode?: string | null;
  name: string;
  nameBn?: string | null;
  brandName?: string | null;
  categoryName?: string | null;
  sales30d?: number;
}

const FUZZY_MIN_SIMILARITY = 0.34;

/**
 * Scores a product candidate against a user query.
 * Returns 0 if the product does not match; higher is more relevant.
 *
 * Ranking tiers:
 * 1. Exact SKU or barcode match (1000+)
 * 2. Name / nameBn starts with full normalized query (800+)
 * 3. All query tokens found inside name / nameBn (600+)
 * 4. All query tokens matched across name + nameBn + brand + category + sku + barcode (400+)
 * 5. Fuzzy typo-tolerant match (100–350)
 */
export function scoreProductMatch(
  product: SearchableProductFields,
  rawQuery: string,
): number {
  const normQuery = normalizeSearchText(rawQuery);
  const tokens = tokenizeQuery(rawQuery);
  if (!normQuery || tokens.length === 0) return 0;

  const compactQuery = normalizeCompactCode(rawQuery);
  const normSku = normalizeSearchText(product.sku);
  const compactSku = normalizeCompactCode(product.sku);
  const normBarcode = normalizeSearchText(product.barcode);
  const compactBarcode = normalizeCompactCode(product.barcode);
  const normName = normalizeSearchText(product.name);
  const normNameBn = normalizeSearchText(product.nameBn);
  const normBrand = normalizeSearchText(product.brandName);
  const normCategory = normalizeSearchText(product.categoryName);

  // Tier 1: Exact SKU / barcode match
  if (
    (normSku && normSku === normQuery) ||
    (normBarcode && normBarcode === normQuery)
  ) {
    return 1050;
  }
  if (
    compactQuery.length >= 2 &&
    ((compactSku && compactSku === compactQuery) ||
      (compactBarcode && compactBarcode === compactQuery))
  ) {
    return 1000;
  }

  // Tier 2: Name or Bangla name starts with full normalized query
  if (normName.startsWith(normQuery) || normNameBn.startsWith(normQuery)) {
    return 800;
  }

  // Combined name field
  const combinedNames = `${normName} ${normNameBn}`.trim();
  const combinedAll = [
    normName,
    normNameBn,
    normBrand,
    normCategory,
    normSku,
    normBarcode,
  ]
    .filter(Boolean)
    .join(" ");

  // Tier 3: All tokens found in name or nameBn (in any order, partial allowed)
  const allInName =
    tokens.every((t) => normName.includes(t)) ||
    tokens.every((t) => normNameBn.includes(t)) ||
    tokens.every((t) => combinedNames.includes(t));

  if (allInName) {
    // Slight bonus if first token starts a word in name
    const startsBoost = tokens.some(
      (t) => normName.startsWith(t) || normNameBn.startsWith(t),
    )
      ? 25
      : 0;
    return 600 + startsBoost;
  }

  // Tier 4: All tokens matched across name + nameBn + brand + category + sku + barcode
  const allAcrossFields = tokens.every((t) => combinedAll.includes(t));
  if (allAcrossFields) {
    // Prefer products where more tokens hit name/brand vs only category
    const nameBrandCombined = `${combinedNames} ${normBrand}`.trim();
    const hitsNameBrand = tokens.every((t) => nameBrandCombined.includes(t));
    return hitsNameBrand ? 450 : 400;
  }

  // Tier 5: Fuzzy / typo-tolerant match (every token must match either exact substring or fuzzy trigram >= threshold)
  let simSum = 0;
  for (const t of tokens) {
    if (combinedAll.includes(t)) {
      simSum += 1;
      continue;
    }
    const bestSim = Math.max(
      bestWordSimilarity(t, normName),
      bestWordSimilarity(t, normNameBn),
      bestWordSimilarity(t, normBrand),
      bestWordSimilarity(t, normCategory),
    );
    if (bestSim < FUZZY_MIN_SIMILARITY) {
      return 0;
    }
    simSum += bestSim;
  }

  const avgSim = simSum / tokens.length;
  return Math.round(100 + avgSim * 250);
}

/**
 * Ranks searchable products by:
 *   1. relevance score DESC
 *   2. 30-day sales qty/count DESC
 *   3. product name ASC
 */
export function rankProductMatches<T extends SearchableProductFields>(
  products: readonly T[],
  rawQuery: string,
  limit = 20,
): T[] {
  const scored: Array<{ item: T; score: number }> = [];
  for (const item of products) {
    const score = scoreProductMatch(item, rawQuery);
    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const sa = a.item.sales30d ?? 0;
    const sb = b.item.sales30d ?? 0;
    if (sb !== sa) return sb - sa;
    return a.item.name.localeCompare(b.item.name, "en");
  });

  return scored.slice(0, limit).map((s) => s.item);
}

export interface HighlightSegment {
  text: string;
  matched: boolean;
}

/**
 * Splits `text` into matched / unmatched segments for highlighting.
 * Matches Bangla/English digits equivalently (e.g. query "23/76" highlights "২৩/৭৬").
 */
export function getHighlightSegments(
  text: string,
  rawQuery: string,
): HighlightSegment[] {
  if (!text) return [];
  const tokens = tokenizeQuery(rawQuery);
  if (tokens.length === 0) return [{ text, matched: false }];

  // Build normalized 1:1 character map (same length as `text`)
  const normChars = toEnglishDigits(text).toLowerCase();
  const matchedMask = new Array<boolean>(text.length).fill(false);

  for (const token of tokens) {
    if (!token) continue;
    let startIdx = 0;
    while (startIdx < normChars.length) {
      const idx = normChars.indexOf(token, startIdx);
      if (idx === -1) break;
      for (let i = idx; i < idx + token.length && i < matchedMask.length; i++) {
        matchedMask[i] = true;
      }
      startIdx = idx + token.length;
    }
  }

  const segments: HighlightSegment[] = [];
  let curStart = 0;
  let curMatched = matchedMask[0] ?? false;

  for (let i = 1; i < text.length; i++) {
    if (matchedMask[i] !== curMatched) {
      segments.push({
        text: text.slice(curStart, i),
        matched: curMatched,
      });
      curStart = i;
      curMatched = matchedMask[i]!;
    }
  }
  segments.push({
    text: text.slice(curStart),
    matched: curMatched,
  });

  return segments;
}
