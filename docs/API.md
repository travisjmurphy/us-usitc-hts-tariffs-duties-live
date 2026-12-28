# API Reference — US USITC HTS Tariffs & Duties Live

## Paid REST Endpoints ($0.004/call via x402 v2 on Base Mainnet)

- `GET | POST /v1/hts-search` — `keyword` (alias `q`, default `coffee`), `onlyRated`, `includeStatistical` (default false), `program`, `limit`
- `GET | POST /v1/hts-tariff-lookup` — `from` (default `0901`), `to` (default: end of the same heading/chapter, e.g. `0901.99.99`), `program` (e.g. `S` for USMCA), `onlyRated`, `includeStatistical` (default true), `limit`
- `GET | POST /v1/hts-revisions` — `status` (`current`, `archive`, `all`), `limit`

### Common Parameters
- `limit` / `maxItems` (integer, default `20`, max `500` on Worker / `50000` on Actor).
- `cacheTtlMs` (integer, default `900000`): in-memory cache TTL in milliseconds (`0` bypasses cache).

## MCP JSON-RPC 2.0 (`POST /mcp`)
- Free methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`
- Paid method (`tools/call`, $0.004):
  - `search_us_hts_codes`
  - `lookup_us_hts_tariffs`
  - `list_us_hts_revisions`

## Caching, Retries & Partial-Source Fallback
- 15-minute in-memory TTL cache per upstream URL (bypassable with `cacheTtlMs=0`).
- Up to 2 retries on transient HTTP 429 / 5xx or network errors.
- Search and tariff lookup also read the revision list to stamp `hts_revision`. If the revision list fails while the HTS rows succeed, the response is HTTP 200 with `partial: true`, `fallback: true`, and a `warnings` entry. If the primary HTS source fails, the call fails closed with HTTP 503 ($0 settled). No matches returns HTTP 404 ($0 settled).

## Response Fields
`price` is the parsed general ad valorem duty percent (`0` for Free, `null` for purely specific rates, heading-only rows, and revisions). `general_rate`, `special_rate`, and `column2_rate` keep the published text. `special_programs` lists parsed program codes with their rate or reference.

## Attribution & Licensing
Source: U.S. International Trade Commission (USITC) Harmonized Tariff Schedule, hts.usitc.gov — US Government Public Domain. U.S. Government work, public domain under 17 U.S.C. § 105. Tariff data only; zero PII (revision staff names are dropped).

## Access Note
The USITC edge (Akamai) returns HTTP 403 to some browser-style `User-Agent` strings. This service sends the runtime default User-Agent, which is accepted.
