import {
  ATTRIBUTION,
  HtsError,
  LICENSE_SUMMARY,
  SCHEMA_VERSION,
  WORKER_MAX_LIMIT,
  getHtsSearch,
  getHtsTariffLookup,
  getHtsRevisions,
} from "../packages/core/lib/index.js";
import { handleMcpRequest } from "./mcp.ts";
import {
  SERVICE_DESCRIPTION,
  SERVICE_NAME,
  SERVICE_TITLE,
  SERVICE_VERSION,
  buildLlmsTxt,
  buildMcpServerCard,
  buildOpenApiSpec,
  buildWellKnownX402,
} from "./openapi.ts";
import {
  CORS_HEADERS,
  jsonResponse,
  resolveReceiptSigningKeys,
  resolveX402Config,
  withX402Payment,
  type X402Env,
} from "./x402.ts";

export interface WorkerDeps {
  fetchImpl?: typeof fetch;
  facilitatorFetchImpl?: typeof fetch;
}

async function readQueryOrBody(request: Request): Promise<Record<string, unknown>> {
  const url = new URL(request.url);
  const out: Record<string, unknown> = {};
  url.searchParams.forEach((value, key) => {
    out[key] = value;
  });

  if (request.method === "POST") {
    const raw = await request.text();
    if (raw.trim().length > 0) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new HtsError("INVALID_JSON", 400, "Invalid JSON request body");
      }
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        Object.assign(out, parsed as Record<string, unknown>);
      }
    }
  }
  return out;
}

function errorResponse(err: unknown): { response: Response; skipSettle: boolean } {
  if (err instanceof HtsError) {
    return {
      response: jsonResponse(
        {
          error: err.code,
          message: err.message,
          ...(err.sources ? { sources: err.sources } : {}),
        },
        err.status
      ),
      skipSettle: true,
    };
  }
  return {
    response: jsonResponse(
      {
        error: "UPSTREAM_ERROR",
        message: err instanceof Error ? err.message : String(err),
      },
      503
    ),
    skipSettle: true,
  };
}

const PARAM_KEYS = ["keyword", "q", "from", "to", "program", "onlyRated", "includeStatistical", "status", "limit", "maxItems", "cacheTtlMs", "timeoutMs"] as const;

function common(p: Record<string, unknown>, fetchImpl?: typeof fetch) {
  const out: Record<string, unknown> = { fetchImpl, maxLimit: WORKER_MAX_LIMIT };
  for (const k of PARAM_KEYS) if (p[k] !== undefined) out[k] = p[k];
  return out as Parameters<typeof getHtsSearch>[0];
}

export async function handleWorkerRequest(
  request: Request,
  env: X402Env = {},
  deps: WorkerDeps = {}
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const origin = url.origin;
  const config = resolveX402Config(env);

  if (path === "/health" && request.method === "GET") {
    return jsonResponse({
      status: config.payToCheck.ok ? "ok" : "degraded",
      service: SERVICE_NAME,
      title: SERVICE_TITLE,
      version: SERVICE_VERSION,
      schema_version: SCHEMA_VERSION,
      configured: config.payToCheck.ok,
      network: config.network,
      priceUsd: config.priceUsd,
      sources: ["usitc_hts_search", "usitc_hts_export_list", "usitc_hts_release_list"],
      attribution: ATTRIBUTION,
      license: LICENSE_SUMMARY,
      timestamp: new Date().toISOString(),
    });
  }

  if (path === "/" && request.method === "GET") {
    return jsonResponse({
      service: SERVICE_NAME,
      title: SERVICE_TITLE,
      version: SERVICE_VERSION,
      description: SERVICE_DESCRIPTION,
      schema_version: SCHEMA_VERSION,
      attribution: ATTRIBUTION,
      license: LICENSE_SUMMARY,
      x402: {
        version: 2,
        network: config.network,
        asset: config.asset,
        priceUsd: config.priceUsd,
        configured: config.payToCheck.ok,
      },
      endpoints: [
        "GET/POST /v1/hts-search",
        "GET/POST /v1/hts-tariff-lookup",
        "GET/POST /v1/hts-revisions",
        "POST /mcp",
      ],
      discovery: [
        "/health",
        "/openapi.json",
        "/.well-known/x402.json",
        "/.well-known/x402",
        "/.well-known/mcp.json",
        "/.well-known/mcp/server-card.json",
        "/llms.txt",
      ],
    });
  }

  if (path === "/openapi.json" && request.method === "GET") {
    return jsonResponse(buildOpenApiSpec(origin, config));
  }

  if ((path === "/.well-known/x402" || path === "/.well-known/x402.json") && request.method === "GET") {
    const signingKeys = await resolveReceiptSigningKeys(env);
    return jsonResponse(buildWellKnownX402(origin, config, signingKeys));
  }

  if (
    (path === "/.well-known/mcp.json" || path === "/.well-known/mcp/server-card.json") &&
    request.method === "GET"
  ) {
    return jsonResponse(buildMcpServerCard(origin, config));
  }

  if (path === "/llms.txt" && request.method === "GET") {
    return new Response(buildLlmsTxt(origin, config), {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        ...CORS_HEADERS,
      },
    });
  }

  if (path === "/mcp") {
    return await handleMcpRequest(request, env, deps);
  }

  const D_INF = "USITC HTS search by keyword or HTS code: HTS number, description, general/special/Column 2 duty rates, parsed special trade programs";
  const D_GDP = "USITC HTS tariff lookup for a chapter/heading range (from/to): full general, special (parsed trade programs) and Column 2 duty rates";
  const D_LAB = "USITC HTS revisions: current and recent official HTSUS revisions with publication and release dates";

  const paid: Record<string, { description: string; run: (p: Record<string, unknown>) => Promise<unknown> }> = {
    "/v1/hts-search": {
      description: D_INF,
      run: (p) => getHtsSearch(common(p, deps.fetchImpl)),
    },
    "/v1/hts-tariff-lookup": {
      description: D_GDP,
      run: (p) => getHtsTariffLookup(common(p, deps.fetchImpl)),
    },
    "/v1/hts-revisions": {
      description: D_LAB,
      run: (p) => getHtsRevisions(common(p, deps.fetchImpl)),
    },
  };

  const route = paid[path];
  if (route && (request.method === "GET" || request.method === "POST")) {
    return await withX402Payment({
      request,
      resource: { url: request.url, description: route.description },
      env,
      fetchImpl: deps.facilitatorFetchImpl,
      executeResource: async () => {
        try {
          const params = await readQueryOrBody(request);
          const data = await route.run(params);
          return { response: jsonResponse(data, 200) };
        } catch (err) {
          return errorResponse(err);
        }
      },
    });
  }

  return jsonResponse({ error: "Not Found", path }, 404);
}

export default {
  async fetch(request: Request, env: X402Env): Promise<Response> {
    return await handleWorkerRequest(request, env, {});
  },
};
