import {
  DEFAULT_CACHE_TTL_MS,
  DEFAULT_TIMEOUT_MS,
  HtsError,
  type DutyRateKind,
  type HtsFootnote,
  type ParsedDutyRate,
  type SpecialProgramRate,
} from "./types.js";

export const HTS_BASE = "https://hts.usitc.gov/reststop";
export const HTS_SITE = "https://hts.usitc.gov/";

export function searchUrl(keyword: string): string {
  return `${HTS_BASE}/search?keyword=${encodeURIComponent(keyword)}`;
}

export function exportUrl(from: string, to: string): string {
  return `${HTS_BASE}/exportList?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&format=JSON&styles=false`;
}

export function releaseUrl(): string {
  return `${HTS_BASE}/releaseList`;
}

export function htsPageUrl(htsno: string | null): string {
  return htsno ? `${HTS_SITE}?query=${encodeURIComponent(htsno)}` : HTS_SITE;
}

// ---------------------------------------------------------------------------
// Special trade program codes (HTSUS General Note 3(c))
// ---------------------------------------------------------------------------

export const PROGRAM_NAMES: Record<string, string> = {
  A: "Generalized System of Preferences (GSP)",
  "A*": "Generalized System of Preferences (GSP), certain countries excluded",
  "A+": "Generalized System of Preferences (GSP), least-developed beneficiary",
  AU: "United States-Australia Free Trade Agreement",
  B: "Automotive Products Trade Act (APTA)",
  BH: "United States-Bahrain Free Trade Agreement",
  C: "Agreement on Trade in Civil Aircraft",
  CA: "United States-Canada (USMCA / CUSMA)",
  CL: "United States-Chile Free Trade Agreement",
  CO: "United States-Colombia Trade Promotion Agreement",
  D: "African Growth and Opportunity Act (AGOA)",
  E: "Caribbean Basin Economic Recovery Act (CBERA)",
  "E*": "Caribbean Basin Economic Recovery Act (CBERA), certain articles excluded",
  IL: "United States-Israel Free Trade Agreement",
  J: "Andean Trade Preference Act / ATPDEA",
  "J*": "Andean Trade Preference Act / ATPDEA, certain articles excluded",
  "J+": "Andean Trade Promotion and Drug Eradication Act (ATPDEA)",
  JO: "United States-Jordan Free Trade Agreement",
  JP: "United States-Japan Trade Agreement",
  K: "Agreement on Trade in Pharmaceutical Products",
  KR: "United States-Korea Free Trade Agreement (KORUS)",
  L: "Uruguay Round Concessions on Intermediate Chemicals for Dyes",
  MA: "United States-Morocco Free Trade Agreement",
  MX: "United States-Mexico (USMCA / T-MEC)",
  NP: "Nepal Preference Program",
  OM: "United States-Oman Free Trade Agreement",
  P: "Dominican Republic-Central America-United States FTA (CAFTA-DR)",
  "P+": "CAFTA-DR, textile or apparel goods under chapter 98/99 provisions",
  PA: "United States-Panama Trade Promotion Agreement",
  PE: "United States-Peru Trade Promotion Agreement",
  R: "Caribbean Basin Trade Partnership Act (CBTPA)",
  S: "United States-Mexico-Canada Agreement (USMCA)",
  "S+": "USMCA, qualifying goods under chapter 98/99 provisions",
  SG: "United States-Singapore Free Trade Agreement",
};

export function programName(code: string): string {
  return PROGRAM_NAMES[code] ?? `Special program ${code}`;
}

// ---------------------------------------------------------------------------
// Duty rate parsing
// ---------------------------------------------------------------------------

function cleanText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Extract the first ad valorem percentage in a duty string, handling "33 1/3%" and "33⅓%". */
export function extractPercent(text: string): number | null {
  const mixed = text.match(/(\d+)\s+(?:(\d+)\/(\d+)|([⅓⅔⅛¼¾½]))\s*%/);
  if (mixed) {
    const whole = Number(mixed[1]);
    if (mixed[2] && mixed[3] && Number(mixed[3]) !== 0) return round4(whole + Number(mixed[2]) / Number(mixed[3]));
    const fracMap: Record<string, number> = { "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8, "¼": 1 / 4, "¾": 3 / 4, "½": 1 / 2 };
    if (mixed[4]) return round4(whole + fracMap[mixed[4]]);
  }
  const simpleFrac = text.match(/(?:^|[^\d.])(\d+)\/(\d+)\s*%/);
  if (simpleFrac && Number(simpleFrac[2]) !== 0) return round4(Number(simpleFrac[1]) / Number(simpleFrac[2]));
  const uni = text.match(/(\d+)\s*([⅓⅔⅛¼¾½])\s*%/);
  if (uni) {
    const fracMap: Record<string, number> = { "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8, "¼": 1 / 4, "¾": 3 / 4, "½": 1 / 2 };
    return round4(Number(uni[1]) + fracMap[uni[2]]);
  }
  const m = text.match(/(\d+(?:\.\d+)?)\s*%/);
  if (m) return Number(m[1]);
  return null;
}

const SPECIFIC_RE = /(?:\d+(?:\.\d+)?\s*[¢$]|\$\s*\d|\d+(?:\.\d+)?\s*\/\s*(?:kg|liter|litre|l\b|pr\.?|doz\.?|each|no\.|t\b|m2|m²|bbl|pf\.?\s*liter|head|jewel|gross|1000|clean kg|lin\.))/i;

export function parseDutyRate(rawInput: unknown): ParsedDutyRate {
  const raw = cleanText(rawInput);
  if (!raw) {
    return { raw: null, kind: "none", adValoremPct: null, additionalPct: null, specificComponents: [] };
  }
  const lower = raw.toLowerCase().replace(/\.$/, "");
  if (lower === "free") {
    return { raw, kind: "free", adValoremPct: 0, additionalPct: null, specificComponents: [] };
  }
  if (lower === "no change") {
    return { raw, kind: "no_change", adValoremPct: null, additionalPct: null, specificComponents: [] };
  }
  const pct = extractPercent(raw);
  const hasSpecific = SPECIFIC_RE.test(raw);
  const specificComponents = hasSpecific
    ? raw
        .split(/\s*\+\s*/)
        .map((s) => s.trim())
        .filter((s) => SPECIFIC_RE.test(s))
    : [];

  if (/^the duty provided in the applicable subheading/i.test(raw)) {
    const plus = raw.replace(/^the duty provided in the applicable subheading/i, "").trim();
    if (!plus) {
      return { raw, kind: "reference", adValoremPct: null, additionalPct: null, specificComponents: [] };
    }
    return {
      raw,
      kind: "additional_to_base",
      adValoremPct: null,
      additionalPct: pct,
      specificComponents,
    };
  }

  if (/^\d+(?:\.\d+)?\s*%$/.test(raw) || /^\d+\s+(?:\d+\/\d+|[⅓⅔⅛¼¾½])\s*%$/.test(raw)) {
    return { raw, kind: "ad_valorem", adValoremPct: pct, additionalPct: null, specificComponents: [] };
  }
  if (pct !== null && hasSpecific) {
    return { raw, kind: "compound", adValoremPct: pct, additionalPct: null, specificComponents };
  }
  if (pct !== null && !hasSpecific) {
    // e.g. "4.4% on the value of the lead content" — ad valorem on a component basis
    return { raw, kind: "ad_valorem", adValoremPct: pct, additionalPct: null, specificComponents: [] };
  }
  if (hasSpecific) {
    return { raw, kind: "specific", adValoremPct: null, additionalPct: null, specificComponents: specificComponents.length ? specificComponents : [raw] };
  }
  return { raw, kind: "other" as DutyRateKind, adValoremPct: null, additionalPct: null, specificComponents: [] };
}

// ---------------------------------------------------------------------------
// Special program parsing
// ---------------------------------------------------------------------------

const CODE_RE = /^[A-Z]{1,2}[+*]?$/;

function splitCodes(inner: string): string[] {
  return inner
    .split(/[,;]/)
    .map((s) => s.trim().toUpperCase().replace(/\s+/g, ""))
    .filter((s) => CODE_RE.test(s));
}

export function parseSpecialPrograms(rawInput: unknown): SpecialProgramRate[] {
  const raw = cleanText(rawInput);
  if (!raw) return [];
  const lower = raw.toLowerCase().replace(/\.$/, "");
  if (lower === "no change" || lower === "free") return [];

  const out: SpecialProgramRate[] = [];
  const seen = new Set<string>();
  const push = (p: SpecialProgramRate) => {
    const key = `${p.code}|${p.via}|${p.reference ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(p);
  };

  // Leading "Free (...)" list
  const lead = raw.match(/^free\s*\(([^)]*)\)/i);
  if (lead) {
    for (const code of splitCodes(lead[1])) {
      push({ code, name: programName(code), rate: "Free", ratePct: 0, via: "free_list", reference: null });
    }
  }

  // "See 9822.05.20 (P+)" / "See 9823.10.01-9823.10.45 (S+)" references
  const seeRe = /see\s+([0-9]{4}(?:\.[0-9]{2}){1,3}(?:\s*[-–]\s*[0-9]{4}(?:\.[0-9]{2}){1,3})?)\s*\(([^)]*)\)/gi;
  let m: RegExpExecArray | null;
  while ((m = seeRe.exec(raw)) !== null) {
    for (const code of splitCodes(m[2])) {
      push({
        code,
        name: programName(code),
        rate: `See ${m[1].replace(/\s+/g, "")}`,
        ratePct: null,
        via: "see_reference",
        reference: m[1].replace(/\s+/g, ""),
      });
    }
  }

  // Program-specific rates, e.g. "9.9¢/liter (JO)" or "1.8¢/liter(JO)" (not preceded by "See <ref>")
  const rateRe = /([^()]*?)\s*\(([^)]*)\)/g;
  while ((m = rateRe.exec(raw)) !== null) {
    const before = m[1].trim();
    if (lead && m.index === lead.index) continue;
    if (/see\s+[0-9.]+(?:\s*[-–]\s*[0-9.]+)?$/i.test(before)) continue;
    const codes = splitCodes(m[2]);
    if (codes.length === 0) continue;
    // Take trailing rate fragment after the previous parenthesis
    const frag = before.replace(/^free\b/i, "").trim();
    if (!frag) {
      if (!lead) {
        for (const code of codes) push({ code, name: programName(code), rate: "Free", ratePct: 0, via: "free_list", reference: null });
      }
      continue;
    }
    const parsed = parseDutyRate(frag);
    for (const code of codes) {
      push({
        code,
        name: programName(code),
        rate: frag,
        ratePct: parsed.kind === "free" ? 0 : parsed.adValoremPct,
        via: "program_rate",
        reference: null,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Raw upstream rows
// ---------------------------------------------------------------------------

export interface RawHtsRow {
  htsno?: string | null;
  indent?: string | number | null;
  description?: string | null;
  superior?: string | boolean | null;
  units?: string[] | null;
  general?: string | null;
  special?: string | null;
  other?: string | null;
  footnotes?: Array<{ columns?: string[] | null; value?: string | null; type?: string | null; marker?: string | null }> | null;
  quotaQuantity?: string | null;
  additionalDuties?: string | null;
}

export interface NormalizedHtsRow {
  htsno: string;
  indent: number | null;
  description: string;
  fullDescription: string;
  parents: string[];
  isGrouping: boolean;
  units: string[];
  general: string | null;
  special: string | null;
  other: string | null;
  quotaQuantity: string | null;
  additionalDuties: string | null;
  footnotes: HtsFootnote[];
  statistical: boolean;
}

export function htsLevel(htsno: string): "chapter" | "heading" | "subheading" | "tariff_line" | "statistical" {
  const digits = htsno.replace(/\D/g, "");
  if (digits.length <= 2) return "chapter";
  if (digits.length <= 4) return "heading";
  if (digits.length <= 6) return "subheading";
  if (digits.length <= 8) return "tariff_line";
  return "statistical";
}

function parseFootnotes(raw: RawHtsRow["footnotes"]): HtsFootnote[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((f) => ({
      marker: f?.marker ? cleanText(f.marker) : null,
      type: f?.type ? cleanText(f.type) : null,
      columns: Array.isArray(f?.columns) ? f.columns.map((c) => cleanText(c)).filter(Boolean) : [],
      value: cleanText(f?.value),
    }))
    .filter((f) => f.value.length > 0);
}

function nullableText(v: unknown): string | null {
  const t = cleanText(v);
  return t ? t : null;
}

/**
 * Normalize export/search rows: drop blank-code grouping rows (their text becomes part of the
 * full description of following rows), and build hierarchical full descriptions via the indent stack.
 */
export function normalizeHtsRows(rows: RawHtsRow[]): NormalizedHtsRow[] {
  const out: NormalizedHtsRow[] = [];
  // stack[indent] = description text at that indent
  const stack: string[] = [];
  const codeStack: string[] = [];
  let lastCoded = "";

  for (const r of rows) {
    const indentNum = r.indent === null || r.indent === undefined || r.indent === "" ? null : Number(r.indent);
    const indent = indentNum !== null && Number.isFinite(indentNum) ? indentNum : 0;
    const desc = cleanText(r.description);
    const htsno = cleanText(r.htsno);

    stack.length = Math.min(stack.length, indent);
    codeStack.length = Math.min(codeStack.length, indent);
    let ancestors = stack.slice(0, indent).filter(Boolean);
    let parentCodes = codeStack.slice(0, indent).filter(Boolean);
    // Search results are not contiguous chapter trees. If the nearest preceding coded row
    // belongs to a different 4-digit heading, the indent stack holds unrelated ancestors: drop them.
    if (htsno && indent > 0 && lastCoded) {
      const digits = htsno.replace(/\D/g, "");
      if (digits.slice(0, 4) !== lastCoded.replace(/\D/g, "").slice(0, 4)) {
        ancestors = [];
        parentCodes = [];
        stack.length = 0;
        codeStack.length = 0;
      }
    }
    stack[indent] = desc.replace(/:$/, "");
    codeStack[indent] = htsno;

    if (!htsno) continue; // grouping / superior text row
    lastCoded = htsno;

    const fullDescription = [...ancestors, desc.replace(/:$/, "")].filter(Boolean).join(" > ");
    out.push({
      htsno,
      indent: indentNum !== null && Number.isFinite(indentNum) ? indentNum : null,
      description: desc,
      fullDescription: fullDescription || desc,
      parents: [...new Set(parentCodes)],
      isGrouping: desc.endsWith(":") && !cleanText(r.general),
      units: Array.isArray(r.units) ? r.units.map((u) => cleanText(u)).filter(Boolean) : [],
      general: nullableText(r.general),
      special: nullableText(r.special),
      other: nullableText(r.other),
      quotaQuantity: nullableText(r.quotaQuantity),
      additionalDuties: nullableText(r.additionalDuties),
      footnotes: parseFootnotes(r.footnotes),
      statistical: htsLevel(htsno) === "statistical",
    });
  }

  // Statistical suffix rows inherit duty rates from their 8-digit tariff line.
  const byCode = new Map<string, NormalizedHtsRow>();
  for (const row of out) if (!byCode.has(row.htsno)) byCode.set(row.htsno, row);
  for (const row of out) {
    if (!row.statistical) continue;
    const parentCode = row.htsno.split(".").slice(0, 3).join(".");
    const parent = byCode.get(parentCode);
    if (!parent) continue;
    if (!row.general) row.general = parent.general;
    if (!row.special) row.special = parent.special;
    if (!row.other) row.other = parent.other;
    if (row.units.length === 0) row.units = parent.units;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Revisions (releaseList). The upstream "creator" field is a staff name and is dropped (zero PII).
// ---------------------------------------------------------------------------

export interface HtsRevision {
  revisionName: string;
  title: string;
  description: string;
  status: string;
  isCurrent: boolean;
  publishedDate: string | null;
  releaseStartDate: string | null;
  releaseEndDate: string | null;
  sortKey: number;
}

function usDateToIso(v: unknown): string | null {
  const s = cleanText(v);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return s || null;
  return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

export function parseReleaseList(body: string): HtsRevision[] {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new HtsError("UPSTREAM_PARSE", 502, "USITC releaseList returned invalid JSON");
  }
  if (!Array.isArray(data)) throw new HtsError("UPSTREAM_PARSE", 502, "USITC releaseList did not return a list");
  const out: HtsRevision[] = [];
  for (const r of data as Array<Record<string, unknown>>) {
    const name = cleanText(r.name);
    if (!name) continue;
    const id = r.id as { timestamp?: number } | undefined;
    const status = cleanText(r.status).toLowerCase() || "archive";
    out.push({
      revisionName: name,
      title: cleanText(r.title) || cleanText(r.description) || name,
      description: cleanText(r.description),
      status,
      isCurrent: status === "current",
      publishedDate: usDateToIso(r.date),
      releaseStartDate: usDateToIso(r.releaseStartDate ?? r.target),
      releaseEndDate: usDateToIso(r.releaseEndDate),
      sortKey: typeof id?.timestamp === "number" ? id.timestamp : 0,
    });
  }
  out.sort((a, b) => b.sortKey - a.sortKey);
  return out;
}

export function parseHtsList(body: string, label: string): RawHtsRow[] {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new HtsError("UPSTREAM_PARSE", 502, `USITC ${label} returned invalid JSON`);
  }
  if (!Array.isArray(data)) throw new HtsError("UPSTREAM_PARSE", 502, `USITC ${label} did not return a list`);
  return data as RawHtsRow[];
}

// ---------------------------------------------------------------------------
// Fetch with retry + 15-minute in-memory TTL cache
// ---------------------------------------------------------------------------

interface CacheEntry {
  expiresAt: number;
  body: string;
  status: number;
}
const responseCache = new Map<string, CacheEntry>();

export function clearCache(): void {
  responseCache.clear();
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 408 || status >= 500;
}

async function fetchWithRetry(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<{ status: number; body: string }> {
  let lastErr: unknown;
  const maxAttempts = 3; // initial try + 2 retries on transient 429/5xx/network errors
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json,*/*" },
        signal: controller.signal,
      });
      const body = await res.text();
      clearTimeout(timer);
      if (res.ok) return { status: res.status, body };
      lastErr = new HtsError("UPSTREAM_HTTP", res.status >= 500 ? 503 : res.status, `Upstream HTTP ${res.status} for ${url}`);
      if (!isRetryableStatus(res.status) || attempt === maxAttempts) throw lastErr;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (err instanceof HtsError && !isRetryableStatus(err.status) && err.status !== 503) throw err;
      if (attempt === maxAttempts) throw err;
    }
    await new Promise((r) => setTimeout(r, 150 * attempt));
  }
  throw lastErr ?? new HtsError("UPSTREAM_ERROR", 503, `Failed to fetch ${url}`);
}

export async function fetchCached(
  url: string,
  opts: { cacheTtlMs?: number; timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<{ body: string; cached: boolean; status: number }> {
  const ttl = opts.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const now = Date.now();
  if (ttl > 0) {
    const hit = responseCache.get(url);
    if (hit && hit.expiresAt > now) return { body: hit.body, cached: true, status: hit.status };
  }
  const { status, body } = await fetchWithRetry(url, timeoutMs, fetchImpl);
  if (ttl > 0) responseCache.set(url, { expiresAt: now + ttl, body, status });
  return { body, cached: false, status };
}
