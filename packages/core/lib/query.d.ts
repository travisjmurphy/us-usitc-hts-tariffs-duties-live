import { type HtsMode, type HtsQueryInput, type HtsQueryResult } from "./types.js";
import { clearCache } from "./sources.js";
export { clearCache };
export declare function normalizeMode(raw: unknown): HtsMode;
export declare function getHtsSearch(input?: HtsQueryInput): Promise<HtsQueryResult>;
export declare function getHtsTariffLookup(input?: HtsQueryInput): Promise<HtsQueryResult>;
export declare function getHtsRevisions(input?: HtsQueryInput): Promise<HtsQueryResult>;
