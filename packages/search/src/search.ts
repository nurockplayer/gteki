import type { LocalizedText, Poi, PoiCategory, StationBundle, Tenant } from "@gteki/schema";
import type { SearchHit, SearchIndex, TenantMatch } from "./index.ts";

/** Fold scripts and formatting only; readings and translations come from aliases. */
export function normalizeJa(s: string): string {
  return s.normalize("NFKC").toLowerCase()
    .replace(/[ァ-ヶ]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .replace(/[\s\p{P}−〜～~ー<>]/gu, "");
}

/**
 * Matching key: normalizeJa plus exit-number folding, so 22号出口 / 22號出口 / 22番出口 are one text.
 * An exit number may end in a letter (20c號出口). 号 / 號 fold only before 出口 or at the end (not 1号線 "line 1" or 3号車 "car 3"). normalizeJa itself is
 * unchanged because the Godot port mirrors its goldens.
 */
export function searchKey(s: string): string {
  return normalizeJa(s).replace(/(\d[a-z]?)[号號](?=出|口|でぐち|$)/g, "$1番");
}

/** One searchable text: a POI name/alias, or a brand printed in that POI's tenant directory. */
interface IndexedText {
  original: string;
  normalized: string;
  /** Set for brand texts; the store POI itself stays the hit. */
  tenant?: Tenant;
  /** Set for a POI's own names and aliases, the texts a cross-text match may use. */
  wordBreaks?: Set<number>;
  /** Only the app composes this text (it is no name or alias), so part of it is weak evidence. */
  composed?: boolean;
}

interface IndexedPoi {
  poi: Poi;
  routable: boolean;
  texts: IndexedText[];
  /** The labels the app shows for this POI, by key: one typed whole puts it first, routable or not. */
  shown: { label: string; normalized: string }[];
}

/** One query form to score: the typed query, or what is left after dropping the station's own name. */
interface QueryForm {
  normalized: string;
  chars: string[];
  tokens: string[];
  runs: string[];
  /** Taken off the score: a literal match beats a stripped one. */
  penalty: number;
  /** Subsequence fuzz is noise on short queries (東口 -> ...東剪票口, JR -> Tobu Tojo Line Central Gate). */
  fuzzy: boolean;
  /** Contains "<digits>番": a precise exit reference, so the digits must match as a whole number. */
  numbered: boolean;
}

/** Subsequence fuzz only for queries of at least this many normalised characters. */
const MIN_FUZZY_CHARS = 4;
/** Station-name stripping needs at least this many characters left to search. */
const MIN_REMAINDER_CHARS = 2;
const STRIPPED_PENALTY = 2;
const WEAK_MATCH_SCORE = 24;
const CATEGORY_TERMS: Partial<Record<PoiCategory, string[]>> = {
  toilet: ["toilet", "restroom", "washroom", "bathroom"],
  locker: ["locker", "coin locker"], exit: ["exit"], ticket_gate: ["gate", "ticket gate"],
  elevator: ["elevator", "lift"], escalator: ["escalator"], atm: ["atm"], platform: ["platform"],
};
// Exact brands score 90, between direct exact (100) and prefix (80) even with the +5 route bonus.
const EXACT_TENANT_PENALTY = 10;
const PARTIAL_TENANT_PENALTY = 25;
const STATION_WORD = /^(?:駅|站|えき|station|eki)/;

/**
 * Split a normalised query where the script changes (digits / latin / kana / kanji), so word
 * order differences like "でぐち35" vs "35ばんでぐち" still match all parts.
 */
export function scriptRuns(normalized: string): string[] {
  const kind = (c: string) => (/\p{Nd}/u.test(c) ? "d" : /[a-z]/.test(c) ? "l" : /\p{Script=Hiragana}/u.test(c) ? "h" : /\p{Script=Han}/u.test(c) ? "k" : "o");
  const runs: string[] = [];
  let current = "";
  let currentKind = "";
  for (const c of normalized) {
    const k = kind(c);
    if (current && k !== currentKind) { runs.push(current); current = ""; }
    current += c;
    currentKind = k;
  }
  if (current) runs.push(current);
  return runs;
}

function makeForm(normalized: string, tokens: string[], penalty: number): QueryForm {
  const chars = [...normalized];
  return {
    normalized, chars, tokens, runs: scriptRuns(normalized), penalty,
    fuzzy: chars.length >= MIN_FUZZY_CHARS,
    numbered: /\d番/.test(normalized),
  };
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The station's own name as people prefix it to a query (池袋東口, "ikebukuro east exit"), longest first. */
function stationPrefixes(names: readonly string[]): string[] {
  const out = new Set<string>();
  for (const name of names) {
    const base = searchKey(name.split(/[（(]/)[0] ?? "");
    for (const form of [base, base.replace(/(?:駅|站|えき|station|eki)$/, "")]) {
      if (form.length >= 2) out.add(form);
    }
  }
  return [...out].sort((a, b) => b.length - a.length || compareText(a, b));
}

/** Drop a leading station name from the query; null when it is not there or nothing else is left. */
function stripStation(prefixes: readonly string[], normalized: string, latinTokens: string[], minChars = MIN_REMAINDER_CHARS): QueryForm | null {
  for (const prefix of prefixes) {
    if (!normalized.startsWith(prefix)) continue;
    const rest = normalized.slice(prefix.length).replace(STATION_WORD, "");
    if ([...rest].length < minChars) return null;
    // Latin tokens: drop the words that spell the station name (and a following "station" / "eki").
    let tokens: string[] = [];
    if (latinTokens.length > 1) {
      let used = "";
      let i = 0;
      while (i < latinTokens.length && used.length < prefix.length) used += latinTokens[i++];
      if (used === prefix) {
        tokens = latinTokens.slice(i);
        if (tokens[0] !== undefined && STATION_WORD.exec(tokens[0])?.[0] === tokens[0]) tokens = tokens.slice(1);
        if (tokens.length < 2) tokens = [];
      }
    }
    return makeForm(rest, tokens, STRIPPED_PENALTY);
  }
  return null;
}

/** Drop a final station word, retaining a station-only query as typed. */
function stripTrailingStation(query: string, prefixes: readonly string[], tokens: string[]): QueryForm | null {
  const rest = query.normalize("NFKC").trim().replace(/(?:駅|站|えき|(?<![a-z0-9])(?:station|eki))$/iu, "");
  if (rest === query.normalize("NFKC").trim()) return null;
  const normalized = searchKey(rest);
  if ([...normalized].length < MIN_REMAINDER_CHARS || prefixes.includes(normalized)) return null;
  const remainingTokens = /(?:^|\s)(?:station|eki)$/i.test(query.normalize("NFKC").trim()) ? tokens.slice(0, -1) : tokens;
  return makeForm(normalized, remainingTokens.length < 2 ? [] : remainingTokens, STRIPPED_PENALTY);
}

/** Offsets in a search key where the text had a word break; the key itself has lost its separators. */
function wordBreaks(text: string): Set<number> {
  const breaks = new Set([0]);
  let at = 0;
  for (const word of text.normalize("NFKC").split(/[\s\p{P}]+/u)) breaks.add(at += normalizeJa(word).length);
  return breaks;
}

/** A token with a digit must be a whole identifier: "a1" is in "A1 West Gate" but not "A10", "2" not in "22番出口" or "A2". */
function hasCrossToken(text: IndexedText, token: string): boolean {
  const key = text.normalized;
  if (!/\d/.test(token)) return key.includes(token);
  for (let at = key.indexOf(token); at >= 0; at = key.indexOf(token, at + 1)) {
    const end = at + token.length;
    if ((text.wordBreaks!.has(at) || !/[a-z0-9]/.test(key[at - 1]!)) &&
        (text.wordBreaks!.has(end) || !/[a-z0-9]/.test(key[end] ?? ""))) return true;
  }
  return false;
}

/** Ordered subsequence matching, penalising skipped characters within the match. */
function fuzzyScore(query: string[], text: string): number {
  // Reject impossible subsequences before allocating the per-character scoring maps.
  let at = 0;
  for (const char of query) {
    const found = text.indexOf(char, at);
    if (found < 0) return 0;
    at = found + char.length;
  }
  const candidate = [...text];
  // Track every possible start to avoid a poor early match hiding a tighter later one.
  let starts = new Map<number, number>();
  for (let q = 0; q < query.length; q++) {
    const next = new Map<number, number>();
    let latestStart = -1;
    for (let c = 0; c < candidate.length; c++) {
      if (candidate[c] === query[q]) {
        if (q === 0) next.set(c, c);
        else if (latestStart >= 0) next.set(c, latestStart);
      }
      const start = starts.get(c);
      if (start !== undefined) latestStart = Math.max(latestStart, start);
    }
    if (next.size === 0) return 0;
    starts = next;
  }
  let best = 0;
  for (const [end, start] of starts) {
    const gaps = end - start + 1 - query.length;
    best = Math.max(best, 40 / (1 + gaps));
  }
  return best;
}

/** First occurrence of `query` in `candidate` that does not continue a longer number ("2番" in "22番"). */
function wholeNumberAt(candidate: string, query: string): number {
  for (let i = candidate.indexOf(query); i >= 0; i = candidate.indexOf(query, i + 1)) {
    if (i === 0 || !/\p{Nd}/u.test(candidate[i - 1]!)) return i;
  }
  return -1;
}

function scoreText(q: QueryForm, candidate: string, original: string): number {
  const query = q.normalized;
  if (candidate === query) return 100;
  if (q.numbered) {
    // "2番出口" is that exit only: no token / fuzzy matching, and not inside "22番出口".
    const at = /^\p{Nd}/u.test(query) ? wholeNumberAt(candidate, query) : candidate.indexOf(query);
    if (at < 0) return 0;
    return at === 0 ? 80 : at + query.length === candidate.length ? 70 : 60;
  }
  if (candidate.startsWith(query)) return 80;
  // Japanese compounds are head-final (中央改札, 35番出口): a suffix match names the thing itself.
  if (candidate.endsWith(query)) return 70;
  if (candidate.includes(query)) return 60;
  const tokenScore = (q.tokens.length > 1 && q.tokens.every((token) => candidate.includes(token))) ||
    (q.runs.length > 1 && q.runs.every((run) => candidate.includes(run))) ? 40 : 0;
  let fuzzy = q.fuzzy ? fuzzyScore(q.chars, candidate) : 0;
  if (fuzzy && /^[a-z]{1,5}$/.test(query)) {
    const tokens = original.normalize("NFKC").toLowerCase().match(/[a-z]+/g) ?? [];
    fuzzy = Math.max(0, ...tokens.filter((token) => {
      if (token[0] !== query[0] || Math.abs(token.length - query.length) > 1) return false;
      let i = 0, j = 0, edits = 0;
      while (i < query.length && j < token.length) {
        if (query[i] === token[j]) { i++; j++; continue; }
        if (++edits > 1) return false;
        if (query.length >= token.length) i++;
        if (token.length >= query.length) j++;
      }
      return edits + (query.length - i) + (token.length - j) <= 1;
    }).map((token) => fuzzyScore(q.chars, token)));
  }
  return Math.max(tokenScore, fuzzy);
}

/** Match quality for ties: exact name > name starts with the query > anything else; then the shorter matched name. */
type Quality = { rank: number; length: number };

function qualityOf(text: string, form: QueryForm): Quality {
  return { rank: text === form.normalized ? 2 : text.startsWith(form.normalized) ? 1 : 0, length: text.length };
}

/** Negative when `a` is the better match. Shared by the per-POI text choice and the result sorter. */
function compareQuality(a: Quality, b: Quality): number {
  return b.rank - a.rank || a.length - b.length;
}

/** The requested language, then ja, then the first entry (a brand is never translated). */
function pickText(texts: LocalizedText[], lang: string | undefined): string {
  return (texts.find((t) => lang !== undefined && t.lang === lang) ?? texts.find((t) => t.lang === "ja") ?? texts[0])?.text ?? "";
}

/** The tenant fields a hit exposes, picked in the reader's language. */
function tenantMatch(tenant: Tenant, lang: string | undefined): TenantMatch {
  const match: TenantMatch = { id: tenant.id, name: pickText(tenant.names, lang), floorLabel: pickText(tenant.floorLabel, lang) };
  if (tenant.category && tenant.category.length > 0) match.category = pickText(tenant.category, lang);
  return match;
}

interface BestText {
  score: number;
  matched: string;
  quality: Quality;
}

const EMPTY_BEST: BestText = { score: 0, matched: "", quality: { rank: 0, length: 0 } };

/** Keep whichever scored text matches better (score, then match quality). */
function betterText(current: BestText, score: number, matched: string, quality: Quality): BestText {
  if (score > current.score || (score === current.score && compareQuality(quality, current.quality) < 0))
    return { score, matched, quality };
  return current;
}

// Han brands whose printed katakana reading is verified in the directory; other Han +
// katakana parentheses are qualifiers such as 化粧品（メンズ） and 補聴器（アイテム）.
const verifiedKatakanaReadings = new Map<string, string[]>([
  ["四陸", ["フォールー"]],
  ["雪梅花", ["シュエメイホァ"]],
]);

// A printed tenant name may end with its Japanese reading in parentheses, e.g.
// "PUPPET SUNSUN STORE（パペットスンスンストア）". Floor-qualified search accepts the exact
// brand before that reading; unqualified search keeps the printed texts only.
function brandBeforeReading(name: string): string | null {
  const match = /^(.+?)\s*\(([^()]+)\)$/u.exec(name.normalize("NFKC").trim());
  if (!match) return null;
  const brand = match[1]!.trim();
  const reading = match[2]!;
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(brand)) return null;
  const katakana = /^[\p{Script=Katakana}ー・\s/]+$/u.test(reading);
  const hiragana = /^[\p{Script=Hiragana}ー・\s]+$/u.test(reading);
  const hasHan = /\p{Script=Han}/u.test(brand);
  if (katakana && (/[a-z]/iu.test(brand) || !hasHan || verifiedKatakanaReadings.get(brand)?.includes(reading))) return brand;
  if (hiragana && hasHan) return brand;
  return null;
}

// Split before folding punctuation and spaces. Only Japanese text can run into the floor.
function shopFloorQuery(query: string, brands: Set<string>, readingBrands: Map<string, Set<string>>, prefixes: readonly string[]) {
  const suffix = /(?:\s|(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]))(?:(b|地下)?([1-9]\d*)[f階樓]|(b[1-9]\d*)|(地下一階))$/u.exec(query);
  if (!suffix) return null;
  const key = searchKey(query.slice(0, suffix.index));
  const known = (candidate: string | undefined): { brand: string; printed?: Set<string> } | null => {
    if (!candidate) return null;
    const printed = readingBrands.get(candidate);
    if (brands.has(candidate)) return printed ? { brand: candidate, printed } : { brand: candidate };
    return printed ? { brand: candidate, printed } : null;
  };
  const found = known(key) ?? known(stripStation(prefixes, key, [], 1)?.normalized);
  if (!found) return null;
  return { ...found, level: suffix[3] ?? (suffix[4] ? "b1" : (suffix[1] ? "b" : "") + suffix[2]) };
}

// Match whole labels. Only expand explicit above-ground ranges such as 南館 1F～5F.
function matchesPrintedLevel(label: string, requested: string): boolean {
  const text = label.normalize("NFKC").toLowerCase().trim();
  if (text === "地下一階") return requested === "b1";
  if (/屋上|中二階|中階|roof|mezzanine/.test(text)) return false;
  const level = text.replace(/^(?:[\p{L}・]+館\s*|[a-z]+'[a-z]+\s+)/u, "")
    .replace(/\([\p{L}ー・]+\)$/u, "").replace(/^地下/, "b");
  if (/^b[1-9]\d*$/.test(level)) return level === requested;
  const range = /^([1-9]\d*)f[~〜]([1-9]\d*)f$/.exec(level);
  if (range) {
    const floor = Number(requested);
    return Number(range[1]) <= floor && floor <= Number(range[2]);
  }
  return /^(b?[1-9]\d*)[f階樓]$/.exec(level)?.[1] === requested;
}

// Search-only keys for the three public directories. Match the full printed name,
// never another alias or a substring. See ../brand-aliases.md for spellings.
const bookstore = ["Kinokuniya", "Kinokuniya Bookstore", "紀伊国屋書店"];
const brandAliases = new Map<string, string[]>([
  ["Books Kinokuniya Tokyo", bookstore],
  ["紀伊國屋書店", bookstore],
  ["ハンズ", ["Hands"]],
  ["ニトリ", ["Nitori"]],
  ["サンリオショップ", ["Sanrio", "Sanrio Shop"]],
  ["サンリオ", ["Sanrio"]],
  ["ユザワヤ", ["Yuzawaya"]],
  ["伊東屋", ["Itoya"]],
  ["スターバックス", ["スターバックス コーヒー", "Starbucks", "Starbucks Coffee"]],
  ["スターバックス コーヒー", ["Starbucks", "Starbucks Coffee"]],
  ["スターバックスコーヒー", ["Starbucks", "Starbucks Coffee"]],
  ["スターバックス コーヒー 丸の内オアゾ店", ["スターバックス", "スターバックス コーヒー", "Starbucks", "Starbucks Coffee"]],
  ["タリーズコーヒー", ["Tully's", "Tully's Coffee"]],
  ["ゴディバ", ["Godiva"]],
  ["ヨックモック", ["Yoku Moku"]],
  ["とらや", ["Toraya"]],
  ["ルピシア", ["Lupicia"]],
  ["資生堂", ["Shiseido"]],
  ["シュウ ウエムラ", ["Shu Uemura"]],
  ["シャネル", ["Chanel"]],
  ["ディオール", ["Dior"]],
  ["オニツカタイガー", ["Onitsuka Tiger"]],
  ["アシックス", ["Asics"]],
  ["アディダス", ["Adidas"]],
  ["ニューバランス", ["New Balance"]],
]);

/** `shownLabels`: every label the app shows for a POI, so what a visitor reads can be typed. */
export function createSearchIndex(bundle: StationBundle, shownLabels?: (poi: Poi) => string[]): SearchIndex {
  const useBrandAliases = ["shinjuku", "ikebukuro", "tokyo"].includes(bundle.station.id);
  const brands = new Set<string>();
  const readingBrands = new Map<string, Set<string>>();
  const poiNames = new Set<string>();
  const tenantsByPoi = new Map<string, Tenant[]>();
  for (const tenant of bundle.tenants ?? []) {
    const list = tenantsByPoi.get(tenant.poiId);
    if (list) list.push(tenant);
    else tenantsByPoi.set(tenant.poiId, [tenant]);
  }
  const entries: IndexedPoi[] = bundle.pois.map((poi) => {
    const texts: IndexedText[] = [...poi.names, ...poi.aliases].map(({ text }) => ({ original: text, normalized: searchKey(text), wordBreaks: wordBreaks(text) }));
    const shown = (shownLabels?.(poi) ?? []).map((label) => ({ label, normalized: searchKey(label) }));
    for (const { label, normalized } of shown) {
      if (!texts.some((text) => text.normalized === normalized)) texts.push({ original: label, normalized, composed: true });
    }
    for (const text of texts) poiNames.add(text.normalized);
    for (const { text } of poi.descriptions ?? []) texts.push({ original: text, normalized: searchKey(text) });
    // A store's directory only adds texts to the store itself: one card per store, never one per brand.
    for (const tenant of tenantsByPoi.get(poi.id) ?? []) {
      for (const { text } of tenant.names) {
        const brand = brandBeforeReading(text);
        if (!brand) continue;
        const key = searchKey(brand);
        const full = searchKey(text);
        const printed = readingBrands.get(key);
        if (printed) printed.add(full);
        else readingBrands.set(key, new Set([full]));
      }
      const labels = [...tenant.names, ...tenant.aliases].map(({ text }) => text);
      if (useBrandAliases) {
        for (const { text } of tenant.names) {
          for (const alias of brandAliases.get(text) ?? []) {
            if (!labels.some((label) => searchKey(label) === searchKey(alias))) labels.push(alias);
          }
        }
      }
      for (const text of labels) {
        const normalized = searchKey(text);
        brands.add(normalized);
        texts.push({ original: text, normalized, tenant });
      }
    }
    return { poi, routable: poi.connectorNodeIds.length > 0, texts, shown };
  });
  const prefixes = stationPrefixes(bundle.station.names.map(({ text }) => text));

  return {
    search(query, opts = {}) {
      const normalized = searchKey(query);
      if (!normalized) return [];
      const typed = query.trim();
      const latinQuery = query.normalize("NFKC").toLowerCase().trim();
      const shop = brands.has(normalized) || poiNames.has(normalized) ? null : shopFloorQuery(latinQuery, brands, readingBrands, prefixes);
      const tokens = /^[\s\p{P}]*[a-z0-9]+(?:[\s\p{P}]+[a-z0-9]+)+[\s\p{P}]*$/u.test(latinQuery)
        ? latinQuery.split(/[\s\p{P}]+/u).filter(Boolean) : [];
      const forms = [makeForm(shop?.brand ?? normalized, shop ? [] : tokens, 0)];
      // A query that is only the station name stays as typed; "池袋東口" also searches "東口".
      const stripped = !shop && prefixes.length ? stripStation(prefixes, normalized, tokens) : null;
      if (stripped) forms.push(stripped);
      const trailing = shop ? null : stripTrailingStation(query, prefixes, tokens);
      if (trailing) forms.push(trailing);
      const categories = opts.categories === undefined ? null : new Set(opts.categories);
      const floors = opts.floorIds === undefined ? null : new Set(opts.floorIds);
      const hits: { hit: SearchHit; quality: Quality; whole: number }[] = [];
      for (const entry of entries) {
        if (categories && !categories.has(entry.poi.category)) continue;
        if (floors && (entry.poi.floorId === null || !floors.has(entry.poi.floorId))) continue;
        let direct = EMPTY_BEST;
        let viaTenant: (BestText & { tenant: Tenant }) | null = null;
        const matchedTenants = new Set<string>();
        for (const text of entry.texts) {
          if (shop && (!text.tenant || !(text.normalized === shop.brand || shop.printed?.has(text.normalized)) ||
            !text.tenant.floorLabel.some(({ text }) => matchesPrintedLevel(text, shop.level)))) continue;
          for (const form of forms) {
            let raw = scoreText(form, text.normalized, text.original);
            // A part of a composed label (60 and up: a literal part) never outranks a match on a real name.
            if (text.composed && raw < 100) raw = raw >= 60 ? WEAK_MATCH_SCORE : 0;
            if (raw <= 0) continue;
            const score = raw - form.penalty;
            if (score <= 0) continue;
            const quality = qualityOf(text.normalized, form);
            if (text.tenant) {
              const penalty = text.normalized === form.normalized ? EXACT_TENANT_PENALTY : PARTIAL_TENANT_PENALTY;
              // Keep even a weak fuzzy brand match searchable.
              const candidateScore = Math.max(1, score - penalty);
              matchedTenants.add(text.tenant.id);
              const current: BestText & { tenant: Tenant } = viaTenant ?? { ...EMPTY_BEST, tenant: text.tenant };
              const next = betterText(current, candidateScore, text.original, quality);
              viaTenant = next === current ? current : { ...next, tenant: text.tenant };
            } else {
              direct = betterText(direct, score, text.original, quality);
            }
          }
        }
        const terms = shop ? [] : (CATEGORY_TERMS[entry.poi.category] ?? []).map(searchKey);
        for (const form of forms) {
          const termMatch = terms.some((term) => term === form.normalized ||
            (form.normalized.length >= 3 && term.startsWith(form.normalized)));
          const crossMatch = form.tokens.length > 1 && form.tokens.every((token) =>
            terms.some((term) => term.includes(token)) ||
            entry.texts.some((text) => text.wordBreaks && hasCrossToken(text, token)));
          const score = WEAK_MATCH_SCORE - form.penalty;
          if ((termMatch || crossMatch) && score > direct.score) {
            const name = entry.poi.names[0]?.text ?? "";
            direct = { score, matched: name, quality: qualityOf(searchKey(name), form) };
          }
        }
        // A brand listed by the store only wins when the store itself matched nothing better.
        const useTenant = viaTenant !== null &&
          (viaTenant.score > direct.score || (viaTenant.score === direct.score && compareQuality(viaTenant.quality, direct.quality) < 0));
        const best = useTenant ? viaTenant! : direct;
        if (best.score <= 0) continue;
        const hit: SearchHit = { poi: entry.poi, score: best.score + (entry.routable ? 5 : 0), matched: best.matched, routable: entry.routable };
        if (useTenant) {
          hit.tenant = tenantMatch(viaTenant!.tenant, opts.lang);
          if (matchedTenants.size > 1) hit.moreTenants = matchedTenants.size - 1;
        }
        hits.push({ hit, quality: best.quality, whole: Math.max(0, ...entry.shown.map((s) => s.label === typed ? 2 : s.normalized === normalized ? 1 : 0)) });
      }
      // A shown label typed whole comes before any score, so a routable place's alias cannot take it;
      // the label exactly as typed comes before one that differs only in what the key folds (spaces, punctuation).
      // Ties: better match quality, then the shorter matched name, then id (stable regardless of bundle order).
      hits.sort((a, b) => b.whole - a.whole || b.hit.score - a.hit.score || compareQuality(a.quality, b.quality) || compareText(a.hit.poi.id, b.hit.poi.id));
      return hits.slice(0, Math.max(0, opts.limit ?? 10)).map(({ hit }) => hit);
    },
  };
}
