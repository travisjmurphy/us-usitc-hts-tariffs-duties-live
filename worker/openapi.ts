import {
  ATTRIBUTION,
  LICENSE_SUMMARY,
  SCHEMA_VERSION,
} from "../packages/core/lib/index.js";
import type { X402Config } from "./x402.ts";

export const SERVICE_NAME = "us-usitc-hts-tariffs-duties-live";
export const SERVICE_TITLE = "US USITC HTS Tariffs & Duties Live";
export const SERVICE_VERSION = "0.1.0";
export const SERVICE_DESCRIPTION =
  "Live U.S. Harmonized Tariff Schedule (HTSUS) data from the official keyless USITC HTS REST API (hts.usitc.gov/reststop): keyword/HTS code search, chapter/heading tariff lookups with general, special (parsed trade program codes such as USMCA S/S+, AU, KR, JP, IL, SG) and Column 2 duty rates, and current & recent HTS revisions. " +
  ATTRIBUTION +
  ". Zero PII. Responses are cached in memory (default 15 minutes). Fail-closed HTTP 503 ($0 settled) on upstream failure.";

const D_SEARCH = "USITC HTS search by keyword or HTS code: HTS number, description, general/special/Column 2 duty rates, parsed special trade programs";
const D_LOOKUP = "USITC HTS tariff lookup for a chapter/heading range (from/to): full general, special (parsed trade programs) and Column 2 duty rates";
const D_REV = "USITC HTS revisions: current and recent official HTSUS revisions with publication and release dates";

const RESP = {
  "200": { description: "USITC Harmonized Tariff Schedule rows (search results, tariff lines, or revisions)" },
  "400": { description: "Invalid query parameter" },
  "402": { description: "Payment Required (x402 v2)" },
  "404": { description: "No HTS rows matched the request (not settled)" },
  "503": { description: "Fail-closed upstream error ($0 settled)" },
};

export function buildOpenApiSpec(origin: string, config: X402Config) {
  const baseUrl = origin.replace(/\/+$/, "");
  const x402Ext = {
    version: 2,
    network: config.network,
    asset: config.asset,
    assetSymbol: config.assetSymbol,
    priceUsd: config.priceUsd,
    amountAtomic: config.amount,
    payTo: config.payTo || null,
    facilitatorUrl: config.facilitatorUrl,
    postFetchSettlement: true,
    failClosedHttp503: true,
  };
  const q = (name: string, type: string, description: string) => ({
    name,
    in: "query",
    required: false,
    schema: { type },
    description,
  });
  const common = [
    q("limit", "integer", "Maximum rows returned (maxItems is an alias). Default 20, up to 500."),
    q("cacheTtlMs", "integer", "In-memory cache TTL in milliseconds (default 900000; 0 disables the cache)."),
  ];
  const program = q("program", "string", "Optional special trade program code filter, e.g. S or S+ (USMCA), AU, KR, JP, IL, SG.");
  const onlyRated = q("onlyRated", "boolean", "If true, return only rows that carry a duty rate.");
  const paramsByPath: Record<string, unknown[]> = {
    search: [
      q("keyword", "string", "Keyword or HTS code to search (q is an alias). Default 'coffee'."),
      q("q", "string", "Alias for keyword."),
      onlyRated,
      q("includeStatistical", "boolean", "Include 10-digit statistical suffix rows (default false)."),
      program,
      ...common,
    ],
    lookup: [
      q("from", "string", "Start HTS code, e.g. 0901 or 8471.30. Default '0901'."),
      q("to", "string", "End HTS code. Default: end of the same heading/chapter as 'from'."),
      program,
      onlyRated,
      q("includeStatistical", "boolean", "Include 10-digit statistical suffix rows (default true)."),
      ...common,
    ],
    revisions: [q("status", "string", "Filter revisions: current, archive, or all (default all)."), ...common],
  };
  const route = (summary: string, params: unknown[]) => ({
    get: { summary, "x-x402": x402Ext, parameters: params, responses: RESP },
    post: {
      summary: summary + " (JSON body)",
      "x-x402": x402Ext,
      requestBody: { required: false, content: { "application/json": { schema: { type: "object" } } } },
      responses: RESP,
    },
  });

  return {
    openapi: "3.1.0",
    info: {
      title: SERVICE_TITLE,
      version: SERVICE_VERSION,
      description: SERVICE_DESCRIPTION,
      license: { name: "MIT", url: "https://opensource.org/licenses/MIT" },
    },
    servers: [{ url: baseUrl }],
    "x-x402": x402Ext,
    paths: {
      "/health": {
        get: { summary: "Free health and configuration status check", responses: { "200": { description: "Service health status" } } },
      },
      "/v1/hts-search": route(D_SEARCH, paramsByPath.search),
      "/v1/hts-tariff-lookup": route(D_LOOKUP, paramsByPath.lookup),
      "/v1/hts-revisions": route(D_REV, paramsByPath.revisions),
      "/mcp": {
        post: {
          summary: "Model Context Protocol (JSON-RPC 2.0) endpoint: search_us_hts_codes, lookup_us_hts_tariffs, list_us_hts_revisions",
          "x-x402": x402Ext,
          responses: {
            "200": { description: "JSON-RPC 2.0 response" },
            "402": { description: "Payment Required on tools/call (x402 v2)" },
            "503": { description: "Fail-closed error ($0 settled)" },
          },
        },
      },
    },
  };
}

export function buildWellKnownX402(
  origin: string,
  config: X402Config,
  signingKeys: Array<{ kid: string; alg: string; kty: string; crv: string; x: string }> = []
) {
  const baseUrl = origin.replace(/\/+$/, "");
  const ep = (method: string, path: string, description: string) => ({
    method,
    path,
    url: baseUrl + path,
    description,
    priceUsd: config.priceUsd,
    amountAtomic: config.amount,
    network: config.network,
    asset: config.asset,
  });
  return {
    x402Version: 2,
    service: SERVICE_NAME,
    title: SERVICE_TITLE,
    version: SERVICE_VERSION,
    schema_version: SCHEMA_VERSION,
    attribution: ATTRIBUTION,
    network: config.network,
    asset: config.asset,
    assetSymbol: config.assetSymbol,
    priceUsd: config.priceUsd,
    amountAtomic: config.amount,
    payTo: config.payTo || null,
    configured: Boolean(config.payTo && /^0x[a-fA-F0-9]{40}$/.test(config.payTo)),
    facilitatorUrl: config.facilitatorUrl,
    failClosedPolicy: "HTTP 503 with $0 settled on upstream failure or empty result (never returns empty 200)",
    endpoints: [
      ep("GET", "/v1/hts-search", D_SEARCH),
      ep("POST", "/v1/hts-search", D_SEARCH + " (JSON body)"),
      ep("GET", "/v1/hts-tariff-lookup", D_LOOKUP),
      ep("POST", "/v1/hts-tariff-lookup", D_LOOKUP + " (JSON body)"),
      ep("GET", "/v1/hts-revisions", D_REV),
      ep("POST", "/v1/hts-revisions", D_REV + " (JSON body)"),
      ep("POST", "/mcp", "MCP JSON-RPC 2.0 tools/call (initialize and tools/list are free)"),
    ],
    links: {
      openapi: baseUrl + "/openapi.json",
      mcpDiscovery: baseUrl + "/.well-known/mcp.json",
      mcpServerCard: baseUrl + "/.well-known/mcp/server-card.json",
      llmsTxt: baseUrl + "/llms.txt",
    },
    ...(signingKeys.length > 0 ? { signingKeys } : {}),
  };
}

export function buildMcpServerCard(origin: string, config: X402Config) {
  const baseUrl = origin.replace(/\/+$/, "");
  return {
    serverInfo: { name: SERVICE_NAME, title: SERVICE_TITLE, version: SERVICE_VERSION, description: SERVICE_DESCRIPTION },
    transport: { type: "streamable-http", endpoint: baseUrl + "/mcp" },
    authentication: {
      type: "x402",
      version: 2,
      network: config.network,
      asset: config.asset,
      assetSymbol: config.assetSymbol,
      priceUsd: config.priceUsd,
      freeMethods: ["initialize", "notifications/initialized", "tools/list"],
      paidMethods: ["tools/call"],
    },
    tools: ["search_us_hts_codes", "lookup_us_hts_tariffs", "list_us_hts_revisions"],
    links: { openapi: baseUrl + "/openapi.json", x402Discovery: baseUrl + "/.well-known/x402", llmsTxt: baseUrl + "/llms.txt" },
  };
}

export function buildLlmsTxt(origin: string, config: X402Config): string {
  const baseUrl = origin.replace(/\/+$/, "");
  return [
    `# ${SERVICE_TITLE}`,
    "",
    `> ${SERVICE_DESCRIPTION}`,
    "",
    "## Official Source & Licensing",
    "- Official keyless USITC Harmonized Tariff Schedule REST API: https://hts.usitc.gov/reststop/ (search, exportList, releaseList).",
    "- Search: keyword or HTS code -> HTS numbers, descriptions, duty rates.",
    "- Tariff lookup: chapter/heading range -> general, special (trade programs) and Column 2 duty rates, units, footnotes.",
    "- Revisions: current and recent official HTSUS revisions (staff names are dropped).",
    `- Attribution: ${ATTRIBUTION}`,
    `- License: ${LICENSE_SUMMARY}`,
    "- Zero PII: tariff classification and duty-rate data only. Responses are cached in memory (default 15 minutes).",
    "",
    "## Payment & Settlement (x402 v2)",
    `- Price: $${config.priceUsd} USD (${config.amount} atomic ${config.assetSymbol})`,
    `- Network: ${config.network} (${config.networkLabel})`,
    `- Asset: ${config.asset}`,
    `- Facilitator: ${config.facilitatorUrl}`,
    "- Fail-closed policy: HTTP 503 with $0 settled on upstream error, or missing X402_PAY_TO.",
    "",
    "## Paid REST Endpoints",
    `- GET / POST ${baseUrl}/v1/hts-search`,
    `- GET / POST ${baseUrl}/v1/hts-tariff-lookup`,
    `- GET / POST ${baseUrl}/v1/hts-revisions`,
    "",
    "## MCP JSON-RPC 2.0",
    `- Endpoint: POST ${baseUrl}/mcp`,
    "- Free methods: initialize, tools/list",
    "- Paid tools (tools/call): search_us_hts_codes, lookup_us_hts_tariffs, list_us_hts_revisions",
    "",
    "## Free Discovery",
    `- ${baseUrl}/health`,
    `- ${baseUrl}/.well-known/x402.json`,
    `- ${baseUrl}/.well-known/mcp/server-card.json`,
    `- ${baseUrl}/openapi.json`,
    "",
  ].join("\n");
}
