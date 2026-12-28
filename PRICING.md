# Pricing — US USITC HTS Tariffs & Duties Live

## Cloudflare Worker (x402 v2 — Base Mainnet USDC)
- **Paid REST endpoints:** `GET|POST /v1/hts-search`, `/v1/hts-tariff-lookup`, `/v1/hts-revisions` — **$0.004 USD** (`4000` atomic USDC on `eip155:8453`).
- **MCP endpoint:** `POST /mcp` — `initialize` and `tools/list` are **free**; `tools/call` is **$0.004 USD**.
- **Free discovery endpoints:** `/health`, `/`, `/openapi.json`, `/.well-known/x402`, `/.well-known/x402.json`, `/.well-known/mcp/server-card.json`, `/llms.txt`.
- **Fail-Closed Policy:** Post-fetch settlement only. Upstream failure, 0 matching rows, or missing/invalid `X402_PAY_TO` returns an error (503/404) with **$0 settled**.

## Apify Actor
- **Confirmed-Save Billing Guard:** `run-start` is billed **only** after the first `pushData` succeeds. Upstream failure, 0 rows, or a `pushData` error charges **$0**.
- **Recommended Memory:** 256 MB (`defaultRunOptions: { build: "latest", memoryMbytes: 256, timeoutSecs: 300 }`).

## Attribution
Source: U.S. International Trade Commission (USITC) Harmonized Tariff Schedule, hts.usitc.gov — US Government Public Domain. Zero PII.
