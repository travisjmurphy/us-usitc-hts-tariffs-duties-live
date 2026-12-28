import { type HtsFootnote, type ParsedDutyRate, type SpecialProgramRate } from "./types.js";
export declare const HTS_BASE = "https://hts.usitc.gov/reststop";
export declare const HTS_SITE = "https://hts.usitc.gov/";
export declare function searchUrl(keyword: string): string;
export declare function exportUrl(from: string, to: string): string;
export declare function releaseUrl(): string;
export declare function htsPageUrl(htsno: string | null): string;
export declare const PROGRAM_NAMES: Record<string, string>;
export declare function programName(code: string): string;
/** Extract the first ad valorem percentage in a duty string, handling "33 1/3%" and "33⅓%". */
export declare function extractPercent(text: string): number | null;
export declare function parseDutyRate(rawInput: unknown): ParsedDutyRate;
export declare function parseSpecialPrograms(rawInput: unknown): SpecialProgramRate[];
export interface RawHtsRow {
    htsno?: string | null;
    indent?: string | number | null;
    description?: string | null;
    superior?: string | boolean | null;
    units?: string[] | null;
    general?: string | null;
    special?: string | null;
    other?: string | null;
    footnotes?: Array<{
        columns?: string[] | null;
        value?: string | null;
        type?: string | null;
        marker?: string | null;
    }> | null;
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
export declare function htsLevel(htsno: string): "chapter" | "heading" | "subheading" | "tariff_line" | "statistical";
/**
 * Normalize export/search rows: drop blank-code grouping rows (their text becomes part of the
 * full description of following rows), and build hierarchical full descriptions via the indent stack.
 */
export declare function normalizeHtsRows(rows: RawHtsRow[]): NormalizedHtsRow[];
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
export declare function parseReleaseList(body: string): HtsRevision[];
export declare function parseHtsList(body: string, label: string): RawHtsRow[];
export declare function clearCache(): void;
export declare function fetchCached(url: string, opts?: {
    cacheTtlMs?: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
}): Promise<{
    body: string;
    cached: boolean;
    status: number;
}>;
