// Rail 1 & 3: Apify Actor (Batch Dataset + PPE Standby HTTP/MCP server).
// Confirmed-save billing guard: charges 'run-start' ONLY after the first confirmed dataset push succeeds.
// On upstream failure, 0 matching rows, or pushData failure -> $0 charged.

import http from "node:http";
import {
  ATTRIBUTION,
  HtsError,
  LICENSE_SUMMARY,
  SCHEMA_VERSION,
  WORKER_MAX_LIMIT,
  getHtsSearch,
  getHtsTariffLookup,
  getHtsRevisions,
  normalizeMode,
  type AnyRecord,
} from "../packages/core/lib/index.js";
import { MCP_TOOLS, dispatchMcpTool } from "../worker/mcp.ts";

export type ActorDatasetItem = AnyRecord;
const SERVICE = "us-usitc-hts-tariffs-duties-live";

export interface ActorLike {
  getInput<T = Record<string, unknown>>(): Promise<T | null>;
  pushData(items: unknown): Promise<void>;
  setValue(key: string, value: unknown): Promise<void>;
  charge?(opts: { eventName: string; count?: number }): Promise<unknown>;
}

async function safeCharge(actor: ActorLike, eventName: string, count = 1): Promise<void> {
  if (typeof actor.charge === "function" && count > 0) {
    try {
      await actor.charge({ eventName, count });
    } catch {
      // Non-PPE run or local test harness where charging is disabled
    }
  }
}

type Params = Record<string, unknown>;
const PARAM_KEYS = ["keyword", "q", "from", "to", "program", "onlyRated", "includeStatistical", "status", "limit", "maxItems", "cacheTtlMs", "timeoutMs"] as const;

function pick(p: Params, keys: readonly string[]): Params {
  const out: Params = {};
  for (const k of keys) if (p[k] !== undefined) out[k] = p[k];
  return out;
}

export async function runHtsSearch(p: Params, fetchImpl?: typeof fetch, standby = false) {
  return await getHtsSearch({ ...pick(p, PARAM_KEYS), fetchImpl, ...(standby ? { maxLimit: WORKER_MAX_LIMIT } : {}) });
}

export async function runHtsTariffLookup(p: Params, fetchImpl?: typeof fetch, standby = false) {
  return await getHtsTariffLookup({ ...pick(p, PARAM_KEYS), fetchImpl, ...(standby ? { maxLimit: WORKER_MAX_LIMIT } : {}) });
}

export async function runHtsRevisions(p: Params, fetchImpl?: typeof fetch, standby = false) {
  return await getHtsRevisions({ ...pick(p, PARAM_KEYS), fetchImpl, ...(standby ? { maxLimit: WORKER_MAX_LIMIT } : {}) });
}

type CoreResult = Awaited<ReturnType<typeof getHtsSearch>>;

function pack(mode: string, data: CoreResult) {
  return {
    mode,
    summary: {
      schema_version: data.schema_version,
      query: data.query,
      count: data.count,
      partial: data.partial,
      fallback: data.fallback,
      ...data.summary,
    },
    sources: data.sources,
    warnings: data.warnings,
    items: data.items,
  };
}

export async function runCoreQueryFromInput(
  input: Record<string, unknown>,
  fetchImpl?: typeof fetch
): Promise<{
  mode: string;
  summary: Record<string, unknown>;
  sources: unknown;
  warnings: string[];
  items: ActorDatasetItem[];
}> {
  const mode = normalizeMode(input.mode);
  if (mode === "hts_search") return pack(mode, await runHtsSearch(input, fetchImpl));
  if (mode === "hts_tariff_lookup") return pack(mode, await runHtsTariffLookup(input, fetchImpl));
  return pack(mode, await runHtsRevisions(input, fetchImpl));
}

export async function runBatchActor(
  actor: ActorLike,
  deps: { fetchImpl?: typeof fetch } = {}
): Promise<{ ok: boolean; savedCount: number; charged: boolean; error?: string }> {
  const input = (await actor.getInput<Record<string, unknown>>()) ?? {};
  try {
    const result = await runCoreQueryFromInput(input, deps.fetchImpl);
    if (result.items.length === 0) {
      await actor.setValue("OUTPUT", {
        ok: false,
        mode: result.mode,
        savedCount: 0,
        charged: false,
        error: "0 matching items returned; fail-closed ($0 charged).",
        sources: result.sources,
        warnings: result.warnings,
      });
      return { ok: false, savedCount: 0, charged: false, error: "0 matching items" };
    }

    // Confirmed-save billing guard: charge ONLY after pushData succeeds.
    await actor.pushData(result.items);
    await safeCharge(actor, "run-start", 1);

    await actor.setValue("OUTPUT", {
      ok: true,
      mode: result.mode,
      savedCount: result.items.length,
      charged: true,
      summary: result.summary,
      sources: result.sources,
      warnings: result.warnings,
    });
    return { ok: true, savedCount: result.items.length, charged: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await actor.setValue("OUTPUT", {
      ok: false,
      savedCount: 0,
      charged: false,
      error: msg,
    });
    return { ok: false, savedCount: 0, charged: false, error: msg };
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createStandbyServer(
  actor: ActorLike,
  deps: { fetchImpl?: typeof fetch } = {}
): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (req.method === "GET" && (path === "/health" || path === "/")) {
      return sendJson(res, 200, {
        status: "ok",
        service: SERVICE,
        schema_version: SCHEMA_VERSION,
        attribution: ATTRIBUTION,
        license: LICENSE_SUMMARY,
        endpoints: ["/v1/hts-search", "/v1/hts-tariff-lookup", "/v1/hts-revisions", "/mcp"],
      });
    }

    if (path === "/mcp" && req.method === "POST") {
      try {
        const raw = await readBody(req);
        const rpc = JSON.parse(raw) as { id?: unknown; method?: string; params?: Record<string, unknown> };
        const id = rpc?.id ?? null;
        if (rpc.method === "initialize") {
          return sendJson(res, 200, {
            jsonrpc: "2.0",
            id,
            result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: SERVICE, version: "0.1.0" } },
          });
        }
        if (rpc.method === "tools/list") {
          return sendJson(res, 200, { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
        }
        if (rpc.method === "tools/call") {
          const toolName = String(rpc.params?.name ?? "");
          const args = (rpc.params?.arguments ?? {}) as Record<string, unknown>;
          const data = await dispatchMcpTool(toolName, args, deps.fetchImpl);
          await safeCharge(actor, "api-call", 1);
          return sendJson(res, 200, {
            jsonrpc: "2.0",
            id,
            result: { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data, isError: false },
          });
        }
        return sendJson(res, 400, { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${rpc.method}` } });
      } catch (err) {
        const status = err instanceof HtsError ? err.status : 503;
        return sendJson(res, status, { jsonrpc: "2.0", id: null, error: { code: -32000, message: err instanceof Error ? err.message : String(err) } });
      }
    }

    if (req.method === "GET" || req.method === "POST") {
      try {
        const params: Params = {};
        url.searchParams.forEach((v, k) => { params[k] = v; });
        if (req.method === "POST") {
          const raw = await readBody(req);
          if (raw.trim()) Object.assign(params, JSON.parse(raw));
        }
        let data: CoreResult | null = null;
        if (path === "/v1/hts-search") data = await runHtsSearch(params, deps.fetchImpl, true);
        else if (path === "/v1/hts-tariff-lookup") data = await runHtsTariffLookup(params, deps.fetchImpl, true);
        else if (path === "/v1/hts-revisions") data = await runHtsRevisions(params, deps.fetchImpl, true);
        if (data) {
          await safeCharge(actor, "api-call", 1);
          return sendJson(res, 200, data);
        }
      } catch (err) {
        const status = err instanceof HtsError ? err.status : 503;
        return sendJson(res, status, { error: err instanceof HtsError ? err.code : "UPSTREAM_ERROR", message: err instanceof Error ? err.message : String(err) });
      }
    }

    return sendJson(res, 404, { error: "Not Found", path });
  });
}

// Direct entrypoint when executed by Apify platform / node
const isMain = process.argv[1] && new URL(import.meta.url).pathname === process.argv[1];
if (isMain) {
  const { Actor } = await import("apify");
  await Actor.init();
  const isStandby = process.env.APIFY_META_ORIGIN === "STANDBY";
  if (isStandby) {
    const port = Number(process.env.ACTOR_STANDBY_PORT ?? process.env.PORT ?? 4321);
    const server = createStandbyServer(Actor);
    await new Promise<void>((resolve) => server.listen(port, resolve));
    console.log(`[${SERVICE}] Standby server listening on port ${port}`);
  } else {
    const outcome = await runBatchActor(Actor);
    if (!outcome.ok) {
      console.error(`[${SERVICE}] Run failed closed ($0 charged): ${outcome.error}`);
      await Actor.exit({ exitCode: 1, statusMessage: outcome.error });
    } else {
      console.log(`[${SERVICE}] Saved ${outcome.savedCount} rows.`);
      await Actor.exit();
    }
  }
}
