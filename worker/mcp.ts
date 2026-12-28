import {
  HtsError,
  WORKER_MAX_LIMIT,
  getHtsSearch,
  getHtsTariffLookup,
  getHtsRevisions,
} from "../packages/core/lib/index.js";
import { jsonResponse, withX402Payment, type X402Env } from "./x402.ts";

const LIMIT_PROP = { type: "integer", description: "Max rows returned (1-500, default 20)." };
const CACHE_PROP = { type: "integer", description: "In-memory cache TTL ms (default 900000; 0 disables cache)." };
const RATED_PROP = { type: "boolean", description: "If true, return only rows that carry a duty rate (drops heading/grouping rows)." };
const PROGRAM_PROP = { type: "string", description: "Optional special trade program code filter, e.g. S or S+ (USMCA), AU, KR, JP, IL, SG." };

export const MCP_TOOLS = [
  {
    name: "search_us_hts_codes",
    description:
      "Search the official USITC Harmonized Tariff Schedule (HTSUS) by keyword or HTS code: HTS number, hierarchical description, general duty rate (parsed ad valorem %), special trade program rates (USMCA S/S+, AU, KR, JP, IL, SG, ...), and Column 2 rate. US Government Public Domain.",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "Keyword or HTS code to search (alias: q). Default 'coffee'." },
        q: { type: "string", description: "Alias for keyword." },
        onlyRated: RATED_PROP,
        includeStatistical: { type: "boolean", description: "Include 10-digit statistical suffix rows (default false for search)." },
        program: PROGRAM_PROP,
        limit: LIMIT_PROP,
        cacheTtlMs: CACHE_PROP,
      },
    },
  },
  {
    name: "lookup_us_hts_tariffs",
    description:
      "Look up full USITC HTSUS tariff lines for a chapter/heading range (from/to): general, special (with parsed trade program codes), and Column 2 duty rates, units, footnotes, and the current HTS revision. US Government Public Domain.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Start HTS code, e.g. 0901 or 8471.30. Default '0901'." },
        to: { type: "string", description: "End HTS code. Default: end of the same heading/chapter as 'from' (e.g. 0901 -> 0901.99.99)." },
        program: PROGRAM_PROP,
        onlyRated: RATED_PROP,
        includeStatistical: { type: "boolean", description: "Include 10-digit statistical suffix rows (default true for tariff lookup)." },
        limit: LIMIT_PROP,
        cacheTtlMs: CACHE_PROP,
      },
    },
  },
  {
    name: "list_us_hts_revisions",
    description:
      "List current and recent official USITC HTSUS revisions (e.g. 2026 HTS Revision 24) with publication and effective release dates. Staff names are never returned. US Government Public Domain.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", description: "Filter by revision status: current, archive, or all (default all)." },
        limit: LIMIT_PROP,
        cacheTtlMs: CACHE_PROP,
      },
    },
  },
];

const PARAM_KEYS = ["keyword", "q", "from", "to", "program", "onlyRated", "includeStatistical", "status", "limit", "maxItems", "cacheTtlMs", "timeoutMs"] as const;

function pick(args: Record<string, unknown>, fetchImpl?: typeof fetch) {
  const out: Record<string, unknown> = { fetchImpl, maxLimit: WORKER_MAX_LIMIT };
  for (const k of PARAM_KEYS) if (args[k] !== undefined) out[k] = args[k];
  return out;
}

export async function dispatchMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  fetchImpl?: typeof fetch
) {
  const params = pick(args, fetchImpl);
  if (toolName === "search_us_hts_codes") return await getHtsSearch(params);
  if (toolName === "lookup_us_hts_tariffs") return await getHtsTariffLookup(params);
  if (toolName === "list_us_hts_revisions") return await getHtsRevisions(params);
  throw new HtsError(
    "UNKNOWN_TOOL",
    400,
    `Unknown MCP tool '${toolName}'. Available: search_us_hts_codes, lookup_us_hts_tariffs, list_us_hts_revisions`
  );
}

function rpcResult(id: unknown, result: unknown, status = 200): Response {
  return jsonResponse({ jsonrpc: "2.0", id: id ?? null, result }, status);
}

function rpcError(id: unknown, code: number, message: string, status = 400): Response {
  return jsonResponse({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, status);
}

export async function handleMcpRequest(
  request: Request,
  env: X402Env = {},
  deps: { fetchImpl?: typeof fetch; facilitatorFetchImpl?: typeof fetch } = {}
): Promise<Response> {
  if (request.method !== "POST") {
    return rpcError(null, -32600, "MCP endpoint requires POST", 405);
  }

  let body: { id?: unknown; method?: unknown; params?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return rpcError(null, -32700, "Parse error: invalid JSON body", 400);
  }

  const id = body?.id ?? null;
  const method = String(body?.method ?? "");
  const params = (body?.params && typeof body.params === "object" ? body.params : {}) as Record<string, unknown>;

  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "us-usitc-hts-tariffs-duties-live", version: "0.1.0" },
    });
  }

  if (method === "notifications/initialized" || method === "ping") {
    return rpcResult(id, {});
  }

  if (method === "tools/list") {
    return rpcResult(id, { tools: MCP_TOOLS });
  }

  if (method === "tools/call") {
    const toolName = String(params.name ?? "");
    const args =
      params.arguments && typeof params.arguments === "object" ? (params.arguments as Record<string, unknown>) : {};

    return await withX402Payment({
      request,
      resource: { url: request.url, description: `MCP tools/call: ${toolName || "unknown"}` },
      env,
      fetchImpl: deps.facilitatorFetchImpl,
      executeResource: async () => {
        try {
          const data = await dispatchMcpTool(toolName, args, deps.fetchImpl);
          return {
            response: rpcResult(id, {
              content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
              structuredContent: data,
              isError: false,
            }),
          };
        } catch (err) {
          if (err instanceof HtsError) {
            return { response: rpcError(id, err.status === 400 ? -32602 : -32000, err.message, err.status), skipSettle: true };
          }
          return { response: rpcError(id, -32000, err instanceof Error ? err.message : String(err), 503), skipSettle: true };
        }
      },
    });
  }

  return rpcError(id, -32601, `Method not found: ${method}`, 400);
}
