import {
  ACTOR_MAX_LIMIT,
  ATTRIBUTION,
  COUNTRY_CODE,
  CURRENCY_UNIT,
  DEFAULT_CACHE_TTL_MS,
  DEFAULT_TIMEOUT_MS,
  HtsError,
  LICENSE_SUMMARY,
  SCHEMA_VERSION,
  STORE_ID,
  type HtsMode,
  type HtsQueryInput,
  type HtsQueryResult,
  type HtsRecord,
  type HtsRevisionRecord,
  type SourceStatus,
} from "./types.js";
import {
  HTS_SITE,
  clearCache,
  exportUrl,
  fetchCached,
  htsLevel,
  htsPageUrl,
  normalizeHtsRows,
  parseDutyRate,
  parseHtsList,
  parseReleaseList,
  parseSpecialPrograms,
  releaseUrl,
  searchUrl,
  type HtsRevision,
  type NormalizedHtsRow,
} from "./sources.js";

export { clearCache };

export function normalizeMode(raw: unknown): HtsMode {
  if (raw === undefined || raw === null || raw === "") return "hts_search";
  const s = String(raw).trim().toLowerCase().replace(/-/g, "_");
  if (s === "hts_search" || s === "search" || s === "hts") return "hts_search";
  if (s === "hts_tariff_lookup" || s === "tariff_lookup" || s === "lookup" || s === "tariffs" || s === "export") {
    return "hts_tariff_lookup";
  }
  if (s === "hts_revisions" || s === "revisions" || s === "releases") return "hts_revisions";
  throw new HtsError(
    "INVALID_MODE",
    400,
    `Unsupported mode '${raw}'. Expected one of: hts_search, hts_tariff_lookup, hts_revisions.`
  );
}

function parseIntParam(raw: unknown, name: string, def: number, min: number, max: number): number {
  if (raw === undefined || raw === null || raw === "") return def;
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HtsError("INVALID_PARAM", 400, `${name} must be an integer between ${min} and ${max}`);
  }
  return n;
}

function parseBoolParam(raw: unknown, name: string, def: boolean): boolean {
  if (raw === undefined || raw === null || raw === "") return def;
  if (typeof raw === "boolean") return raw;
  const s = String(raw).trim().toLowerCase();
  if (["true", "1", "yes", "y"].includes(s)) return true;
  if (["false", "0", "no", "n"].includes(s)) return false;
  throw new HtsError("INVALID_PARAM", 400, `${name} must be a boolean (true/false)`);
}

function parseKeyword(input: HtsQueryInput): string {
  const raw = input.keyword !== undefined && input.keyword !== null && String(input.keyword).trim() !== "" ? input.keyword : input.q;
  if (raw === undefined || raw === null || String(raw).trim() === "") return "coffee";
  const s = String(raw).trim();
  if (s.length > 120) throw new HtsError("INVALID_PARAM", 400, "keyword must be 120 characters or fewer");
  if (/[<>]/.test(s)) throw new HtsError("INVALID_PARAM", 400, "keyword must not contain '<' or '>'");
  return s;
}

const HTS_CODE_RE = /^\d{2,4}(?:\.\d{2}){0,3}(?:\.\d{2})?$/;

function normalizeHtsCode(raw: unknown, name: string): string {
  const s = String(raw).trim();
  if (!HTS_CODE_RE.test(s)) {
    throw new HtsError("INVALID_PARAM", 400, `${name} must be an HTS code such as 0901, 8471.30, or 8471.30.01.00`);
  }
  return s;
}

function codeDigits(code: string): string {
  return code.replace(/\D/g, "");
}

/** Default 'to' for a range: extend the 'from' code to the end of its heading/chapter. */
function defaultTo(from: string): string {
  // exportList is inclusive on exact codes: from=0901&to=0901 returns only the heading row.
  // Default 'to' extends to the end of the same heading (4-digit) or chapter (2-digit).
  const digits = codeDigits(from);
  if (digits.length <= 2) return digits.padStart(2, "0") + "99.99.99";
  const head = digits.slice(0, 4);
  return head + ".99.99";
}

function parseProgram(raw: unknown): string | null {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const s = String(raw).trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z]{1,2}[+*]?$/.test(s)) {
    throw new HtsError("INVALID_PARAM", 400, "program must be a special program code such as S, S+, AU, KR, or JP");
  }
  return s;
}

function programMatches(codes: string[], program: string): boolean {
  if (codes.includes(program)) return true;
  // "S" also matches "S+" (and A -> A*/A+, etc.)
  if (!/[+*]$/.test(program)) return codes.some((c) => c.replace(/[+*]$/, "") === program);
  return false;
}

interface CommonOpts {
  limit: number;
  cacheTtlMs: number;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

function commonOpts(input: HtsQueryInput): CommonOpts {
  const maxLimit = input.maxLimit ?? ACTOR_MAX_LIMIT;
  const defaultLimit = maxLimit <= 500 ? 20 : 100;
  const rawLimit = input.limit !== undefined ? input.limit : input.maxItems;
  return {
    limit: parseIntParam(rawLimit, "limit", defaultLimit, 1, maxLimit),
    cacheTtlMs: parseIntParam(input.cacheTtlMs, "cacheTtlMs", DEFAULT_CACHE_TTL_MS, 0, 86400000),
    timeoutMs: parseIntParam(input.timeoutMs, "timeoutMs", DEFAULT_TIMEOUT_MS, 1000, 60000),
    fetchImpl: input.fetchImpl,
  };
}

interface Loaded<T> {
  value: T | null;
  status: SourceStatus;
}

async function loadSource<T>(
  id: string,
  url: string,
  parse: (body: string) => T,
  opts: CommonOpts
): Promise<Loaded<T>> {
  try {
    const res = await fetchCached(url, { cacheTtlMs: opts.cacheTtlMs, timeoutMs: opts.timeoutMs, fetchImpl: opts.fetchImpl });
    const value = parse(res.body);
    const rowsParsed = Array.isArray(value) ? value.length : undefined;
    return { value, status: { id, url, ok: true, cached: res.cached, status: res.status, rowsParsed } };
  } catch (err) {
    const status = err instanceof HtsError ? err.status : 503;
    const msg = err instanceof Error ? err.message : String(err);
    return { value: null, status: { id, url, ok: false, cached: false, status, error: msg } };
  }
}

function toRecord(
  row: NormalizedHtsRow,
  mode: HtsMode,
  revision: string | null,
  nowIso: string
): HtsRecord {
  const general = parseDutyRate(row.general);
  const column2 = parseDutyRate(row.other);
  const programs = parseSpecialPrograms(row.special);
  const codes = [...new Set(programs.map((p) => p.code))];
  const level = htsLevel(row.htsno);
  let price: number | null = null;
  if (general.kind === "free") price = 0;
  else if (general.adValoremPct !== null) price = general.adValoremPct;

  const label = row.fullDescription.length > 160 ? row.fullDescription.slice(0, 157) + "..." : row.fullDescription;
  return {
    product: `HTS ${row.htsno} — ${label}`,
    price,
    currency: CURRENCY_UNIT,
    store: STORE_ID,
    country: COUNTRY_CODE,
    url: htsPageUrl(row.htsno),
    timestamp: nowIso,
    record_id: `hts-${row.htsno}`,
    mode,
    hts_number: row.htsno,
    hts_level: level,
    indent: row.indent,
    description: row.description,
    full_description: row.fullDescription,
    parent_hts_numbers: row.parents,
    is_grouping: row.isGrouping,
    units: row.units,
    general_rate: general.raw,
    general_rate_kind: general.kind,
    general_ad_valorem_pct: general.adValoremPct,
    general_additional_pct: general.additionalPct,
    general_specific_components: general.specificComponents,
    special_rate: row.special,
    special_programs: programs,
    special_program_codes: codes,
    column2_rate: column2.raw,
    column2_ad_valorem_pct: column2.kind === "free" ? 0 : column2.adValoremPct,
    quota_quantity: row.quotaQuantity,
    additional_duties: row.additionalDuties && row.additionalDuties.toLowerCase() !== "none" ? row.additionalDuties : null,
    footnotes: row.footnotes,
    hts_revision: revision,
    attribution: ATTRIBUTION,
    license: LICENSE_SUMMARY,
  };
}

function revisionLabel(revs: HtsRevision[] | null): string | null {
  if (!revs || revs.length === 0) return null;
  const cur = revs.find((r) => r.isCurrent) ?? revs[0];
  return cur.title || cur.revisionName;
}

function revisionSummary(revs: HtsRevision[] | null) {
  if (!revs || revs.length === 0) return null;
  const cur = revs.find((r) => r.isCurrent) ?? revs[0];
  return {
    revisionName: cur.revisionName,
    title: cur.title,
    status: cur.status,
    publishedDate: cur.publishedDate,
    releaseStartDate: cur.releaseStartDate,
  };
}

function hasRate(row: NormalizedHtsRow): boolean {
  return Boolean(row.general) || Boolean(row.special) || Boolean(row.other);
}

async function runHtsRows(
  mode: "hts_search" | "hts_tariff_lookup",
  input: HtsQueryInput
): Promise<HtsQueryResult> {
  const opts = commonOpts(input);
  const onlyRated = parseBoolParam(input.onlyRated, "onlyRated", false);
  const includeStatistical = parseBoolParam(input.includeStatistical, "includeStatistical", mode === "hts_tariff_lookup");
  const program = parseProgram(input.program);
  const warnings: string[] = [];

  let primaryId: string;
  let primaryUrl: string;
  const query: Record<string, unknown> = { limit: opts.limit, onlyRated, includeStatistical, program };

  if (mode === "hts_search") {
    const keyword = parseKeyword(input);
    primaryId = "usitc_hts_search";
    primaryUrl = searchUrl(keyword);
    query.keyword = keyword;
  } else {
    const from = input.from === undefined || input.from === null || String(input.from).trim() === "" ? "0901" : normalizeHtsCode(input.from, "from");
    const to =
      input.to === undefined || input.to === null || String(input.to).trim() === ""
        ? defaultTo(from)
        : normalizeHtsCode(input.to, "to");
    if (codeDigits(to).padEnd(10, "0") < codeDigits(from).padEnd(10, "0")) {
      throw new HtsError("INVALID_PARAM", 400, `'to' (${to}) must not be before 'from' (${from})`);
    }
    primaryId = "usitc_hts_export_list";
    primaryUrl = exportUrl(from, to);
    query.from = from;
    query.to = to;
  }

  const [primary, revisions] = await Promise.all([
    loadSource(primaryId, primaryUrl, (b) => normalizeHtsRows(parseHtsList(b, primaryId)), opts),
    loadSource("usitc_hts_release_list", releaseUrl(), parseReleaseList, opts),
  ]);
  const sources = [primary.status, revisions.status];

  if (!primary.value) {
    throw new HtsError(
      "UPSTREAM_UNAVAILABLE",
      503,
      `USITC HTS upstream ${primaryId} failed (${primary.status.error ?? "unknown error"}).`,
      sources
    );
  }
  let partial = false;
  if (!revisions.value) {
    partial = true;
    warnings.push(`Partial source degradation: USITC releaseList failed (${revisions.status.error ?? "unknown error"}); hts_revision metadata omitted.`);
  }

  let rows = primary.value;
  if (!includeStatistical) rows = rows.filter((r) => !r.statistical);
  if (onlyRated) rows = rows.filter(hasRate);

  const revision = revisionLabel(revisions.value);
  const nowIso = new Date().toISOString();
  let records = rows.map((r) => toRecord(r, mode, revision, nowIso));
  if (program) records = records.filter((r) => programMatches(r.special_program_codes, program));

  const totalMatched = records.length;
  const items = records.slice(0, opts.limit);
  if (items.length === 0) {
    throw new HtsError(
      "NO_MATCH",
      404,
      `0 HTS rows matched the request (fail-closed, $0 settled).`,
      sources
    );
  }

  const rated = items.filter((r) => r.price !== null);
  return {
    schema_version: SCHEMA_VERSION,
    mode,
    query,
    count: items.length,
    totalMatched,
    partial,
    fallback: partial,
    summary: {
      currentRevision: revisionSummary(revisions.value),
      ratedRows: rated.length,
      freeRows: items.filter((r) => r.general_rate_kind === "free").length,
      programCodesSeen: [...new Set(items.flatMap((r) => r.special_program_codes))].sort(),
      attribution: ATTRIBUTION,
      license: LICENSE_SUMMARY,
    },
    sources,
    warnings,
    items,
  };
}

function revisionToRecord(r: HtsRevision, nowIso: string): HtsRevisionRecord {
  return {
    product: `HTSUS ${r.title}${r.isCurrent ? " (current)" : ""}`,
    price: null,
    currency: CURRENCY_UNIT,
    store: STORE_ID,
    country: COUNTRY_CODE,
    url: HTS_SITE,
    timestamp: nowIso,
    record_id: `hts-revision-${r.revisionName}`,
    mode: "hts_revisions",
    revision_name: r.revisionName,
    title: r.title,
    description: r.description,
    status: r.status,
    is_current: r.isCurrent,
    published_date: r.publishedDate,
    release_start_date: r.releaseStartDate,
    release_end_date: r.releaseEndDate,
    attribution: ATTRIBUTION,
    license: LICENSE_SUMMARY,
  };
}

export async function getHtsSearch(input: HtsQueryInput = {}): Promise<HtsQueryResult> {
  return await runHtsRows("hts_search", input);
}

export async function getHtsTariffLookup(input: HtsQueryInput = {}): Promise<HtsQueryResult> {
  return await runHtsRows("hts_tariff_lookup", input);
}

export async function getHtsRevisions(input: HtsQueryInput = {}): Promise<HtsQueryResult> {
  const opts = commonOpts(input);
  let statusFilter: string | null = null;
  if (input.status !== undefined && input.status !== null && String(input.status).trim() !== "") {
    const s = String(input.status).trim().toLowerCase();
    if (!["current", "archive", "all"].includes(s)) {
      throw new HtsError("INVALID_PARAM", 400, "status must be one of: current, archive, all");
    }
    statusFilter = s === "all" ? null : s;
  }
  const loaded = await loadSource("usitc_hts_release_list", releaseUrl(), parseReleaseList, opts);
  if (!loaded.value) {
    throw new HtsError(
      "UPSTREAM_UNAVAILABLE",
      503,
      `USITC HTS releaseList failed (${loaded.status.error ?? "unknown error"}).`,
      [loaded.status]
    );
  }
  let revs = loaded.value;
  if (statusFilter) revs = revs.filter((r) => r.status === statusFilter);
  const nowIso = new Date().toISOString();
  const items = revs.slice(0, opts.limit).map((r) => revisionToRecord(r, nowIso));
  if (items.length === 0) {
    throw new HtsError("NO_MATCH", 404, "0 HTS revisions matched the request (fail-closed, $0 settled).", [loaded.status]);
  }
  return {
    schema_version: SCHEMA_VERSION,
    mode: "hts_revisions",
    query: { limit: opts.limit, status: statusFilter ?? "all" },
    count: items.length,
    totalMatched: revs.length,
    partial: false,
    fallback: false,
    summary: {
      currentRevision: revisionSummary(loaded.value),
      totalRevisions: loaded.value.length,
      attribution: ATTRIBUTION,
      license: LICENSE_SUMMARY,
    },
    sources: [loaded.status],
    warnings: [],
    items,
  };
}
