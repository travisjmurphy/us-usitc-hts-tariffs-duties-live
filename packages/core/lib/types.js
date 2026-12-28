export const SCHEMA_VERSION = "1.0.0";
export const WORKER_MAX_LIMIT = 500;
export const ACTOR_MAX_LIMIT = 50000;
export const DEFAULT_CACHE_TTL_MS = 15 * 60 * 1000;
export const DEFAULT_TIMEOUT_MS = 20000;
export const STORE_ID = "us_usitc_hts";
export const COUNTRY_CODE = "US";
export const CURRENCY_UNIT = "PERCENT";
export const ATTRIBUTION = "Source: U.S. International Trade Commission (USITC) Harmonized Tariff Schedule, hts.usitc.gov — US Government Public Domain";
export const LICENSE_SUMMARY = "US Government Public Domain (17 U.S.C. § 105); commercial use permitted; USITC attribution requested; zero PII";
export class HtsError extends Error {
    code;
    status;
    sources;
    constructor(code, status, message, sources) {
        super(message);
        this.name = "HtsError";
        this.code = code;
        this.status = status;
        this.sources = sources;
    }
}
