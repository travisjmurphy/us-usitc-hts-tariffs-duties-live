# US USITC HTS Tariffs & Duties Live

Live U.S. Harmonized Tariff Schedule (HTSUS) data from the official keyless **USITC HTS REST API** (`https://hts.usitc.gov/reststop/`): keyword and HTS code search, chapter/heading tariff lookups with general, special and Column 2 duty rates, and current & recent HTS revisions. Zero Google, zero PII.

Delivered via **One Engine, Three Rails**:
1. **Apify Actor** (Batch Dataset + Standby HTTP/MCP server)
2. **Cloudflare Worker** (`x402 v2` pay-per-request on Base Mainnet USDC, `$0.004/call`)
3. **Model Context Protocol (MCP)** (`POST /mcp` with free `tools/list` and x402-gated `tools/call`)

## Hosted API

**[Live endpoint](https://us-usitc-hts-tariffs-duties-live.loudtzu.workers.dev/)** · [OpenAPI](https://us-usitc-hts-tariffs-duties-live.loudtzu.workers.dev/openapi.json) · [x402 discovery](https://us-usitc-hts-tariffs-duties-live.loudtzu.workers.dev/.well-known/x402.json) · [MCP discovery](https://us-usitc-hts-tariffs-duties-live.loudtzu.workers.dev/.well-known/mcp.json)

All three REST methods (GET/POST) advertise Base USDC x402 v2 exact payments of $0.004. Public health, discovery, MCP tools/list and six unsigned payment challenges were verified on December 29, 2026 UTC. The hosted deployment uses anonymous PayAI; the repository's local/deployment configuration may differ. Paid production settlement has not yet been independently verified. This statement refers to the hosted Worker, not a newly published Apify Actor.

## Covered Datasets

| Mode / Route | USITC endpoint | What you get |
| --- | --- | --- |
| `hts_search` / `/v1/hts-search` | `/reststop/search?keyword=` | HTS numbers matching a keyword or code, hierarchical description, duty rates |
| `hts_tariff_lookup` / `/v1/hts-tariff-lookup` | `/reststop/exportList?from=&to=&format=JSON` | Every line in a chapter/heading range, including 10-digit statistical lines (which inherit their 8-digit line's rates) |
| `hts_revisions` / `/v1/hts-revisions` | `/reststop/releaseList` | Current and recent official HTSUS revisions with publication and effective dates |

## Duty Rate Parsing

- `"Free"` -> `price: 0`; `"2.5%"` -> `2.5`; `"33 1/3%"` -> `33.3333`.
- Compound rates (`"90¢/pr. + 37.5%"`) keep the raw string and expose the ad valorem component as `price`; purely specific rates (`"19.8¢/liter"`) keep the raw string with `price: null`.
- Chapter 99 rates (`"The duty provided in the applicable subheading + 25%"`) are marked `additional_to_base` with `general_additional_pct: 25`.
- Special rates are parsed into `special_programs`: free-trade program lists (`Free (A*,AU,...,S,SG)`), program-specific rates (`8.8¢/liter (JO)`), and references (`See 9823.10.01-9823.10.45 (S+)`). Codes include USMCA `S`/`S+`, `AU`, `KR`, `JP`, `IL`, `SG`, `CL`, and others.

## Output Schema (Shared 7 Core Fields + HTS Metadata)

Every row includes `product`, `price`, `currency: "PERCENT"`, `store: "us_usitc_hts"`, `country: "US"`, `url` (`https://hts.usitc.gov/?query={htsno}`), `timestamp`, plus HTS number, level, descriptions, units, raw and parsed duty rates, special programs, Column 2 rate, footnotes, current HTS revision, `attribution`, and `license`.

## Attribution, Licensing & Zero-PII Guarantee

- **Attribution:** Source: U.S. International Trade Commission (USITC) Harmonized Tariff Schedule, hts.usitc.gov — US Government Public Domain.
- **License:** U.S. Government work, public domain under 17 U.S.C. § 105; commercial use permitted.
- **Zero PII:** Tariff classification and duty-rate data only. The revision list's staff "creator" names are dropped and never returned.
- **Software License:** MIT (`Copyright (c) 2026 LOUDTZU`).
