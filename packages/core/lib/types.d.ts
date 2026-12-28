export declare const SCHEMA_VERSION = "1.0.0";
export declare const WORKER_MAX_LIMIT = 500;
export declare const ACTOR_MAX_LIMIT = 50000;
export declare const DEFAULT_CACHE_TTL_MS: number;
export declare const DEFAULT_TIMEOUT_MS = 20000;
export declare const STORE_ID = "us_usitc_hts";
export declare const COUNTRY_CODE = "US";
export declare const CURRENCY_UNIT = "PERCENT";
export declare const ATTRIBUTION = "Source: U.S. International Trade Commission (USITC) Harmonized Tariff Schedule, hts.usitc.gov \u2014 US Government Public Domain";
export declare const LICENSE_SUMMARY = "US Government Public Domain (17 U.S.C. \u00A7 105); commercial use permitted; USITC attribution requested; zero PII";
export type HtsMode = "hts_search" | "hts_tariff_lookup" | "hts_revisions";
export type DutyRateKind = "free" | "ad_valorem" | "specific" | "compound" | "additional_to_base" | "reference" | "no_change" | "other" | "none";
export interface ParsedDutyRate {
    raw: string | null;
    kind: DutyRateKind;
    adValoremPct: number | null;
    additionalPct: number | null;
    specificComponents: string[];
}
export interface SpecialProgramRate {
    code: string;
    name: string;
    rate: string;
    ratePct: number | null;
    via: "free_list" | "see_reference" | "program_rate";
    reference: string | null;
}
export interface HtsFootnote {
    marker: string | null;
    type: string | null;
    columns: string[];
    value: string;
}
export interface HtsRecord {
    product: string;
    price: number | null;
    currency: typeof CURRENCY_UNIT;
    store: typeof STORE_ID;
    country: typeof COUNTRY_CODE;
    url: string;
    timestamp: string;
    record_id: string;
    mode: HtsMode;
    hts_number: string;
    hts_level: "chapter" | "heading" | "subheading" | "tariff_line" | "statistical";
    indent: number | null;
    description: string;
    full_description: string;
    parent_hts_numbers: string[];
    is_grouping: boolean;
    units: string[];
    general_rate: string | null;
    general_rate_kind: DutyRateKind;
    general_ad_valorem_pct: number | null;
    general_additional_pct: number | null;
    general_specific_components: string[];
    special_rate: string | null;
    special_programs: SpecialProgramRate[];
    special_program_codes: string[];
    column2_rate: string | null;
    column2_ad_valorem_pct: number | null;
    quota_quantity: string | null;
    additional_duties: string | null;
    footnotes: HtsFootnote[];
    hts_revision: string | null;
    attribution: string;
    license: string;
}
export interface HtsRevisionRecord {
    product: string;
    price: null;
    currency: typeof CURRENCY_UNIT;
    store: typeof STORE_ID;
    country: typeof COUNTRY_CODE;
    url: string;
    timestamp: string;
    record_id: string;
    mode: "hts_revisions";
    revision_name: string;
    title: string;
    description: string;
    status: string;
    is_current: boolean;
    published_date: string | null;
    release_start_date: string | null;
    release_end_date: string | null;
    attribution: string;
    license: string;
}
export type AnyRecord = HtsRecord | HtsRevisionRecord;
export interface SourceStatus {
    id: string;
    url: string;
    ok: boolean;
    cached: boolean;
    status?: number;
    rowsParsed?: number;
    error?: string;
}
export interface HtsQueryInput {
    keyword?: unknown;
    q?: unknown;
    from?: unknown;
    to?: unknown;
    program?: unknown;
    onlyRated?: unknown;
    includeStatistical?: unknown;
    status?: unknown;
    limit?: unknown;
    maxItems?: unknown;
    maxLimit?: number;
    cacheTtlMs?: unknown;
    timeoutMs?: unknown;
    fetchImpl?: typeof fetch;
}
export interface HtsQueryResult {
    schema_version: string;
    mode: HtsMode;
    query: Record<string, unknown>;
    count: number;
    totalMatched: number;
    partial: boolean;
    fallback: boolean;
    summary: Record<string, unknown> & {
        attribution: string;
        license: string;
    };
    sources: SourceStatus[];
    warnings: string[];
    items: AnyRecord[];
}
export declare class HtsError extends Error {
    readonly code: string;
    readonly status: number;
    readonly sources?: SourceStatus[];
    constructor(code: string, status: number, message: string, sources?: SourceStatus[]);
}
