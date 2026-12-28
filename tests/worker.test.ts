import test from "node:test";
import { existsSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { handleWorkerRequest } from "../worker/index.ts";
import {
  createCdpAuthHeaders,
  RECEIPT_HEADER,
  RECEIPT_SIG_HEADER,
  verifySignedReceipt,
} from "../worker/guard/index.js";
import { clearCache } from "../packages/core/lib/index.js";
import { makeMockFetch } from "./fixtures.ts";

const VALID_PAY_TO = "0x1111111111111111111111111111111111111111";

function makeFacilitatorFetch(opts: { verifyOk?: boolean; settleOk?: boolean } = {}) {
  const calls: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    if (url.endsWith("/verify")) {
      return new Response(JSON.stringify({ isValid: opts.verifyOk ?? true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.endsWith("/settle")) {
      return new Response(
        JSON.stringify({
          success: opts.settleOk ?? true,
          transaction: "0x" + "ab".repeat(32),
          network: "eip155:8453",
          payer: "0x2222222222222222222222222222222222222222",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;
  return { fn, calls };
}

function makePaymentHeader(): string {
  const payload = {
    x402Version: 2,
    scheme: "exact",
    network: "eip155:8453",
    payload: {
      signature: "0x" + "11".repeat(65),
      authorization: { from: "0x2222222222222222222222222222222222222222" },
    },
  };
  return Buffer.from(JSON.stringify(payload)).toString("base64");
}

test("free discovery endpoints (/health, /, /openapi.json, /.well-known/x402.json, /llms.txt) return 200", async () => {
  const env = { X402_PAY_TO: VALID_PAY_TO };
  for (const path of ["/health", "/", "/openapi.json", "/.well-known/x402.json", "/.well-known/mcp/server-card.json", "/llms.txt"]) {
    const res = await handleWorkerRequest(new Request("https://example.test" + path), env);
    assert.equal(res.status, 200, `${path} should return 200`);
  }
});

test("fail-closed HTTP 503 when X402_PAY_TO is missing or invalid (REST and MCP)", async () => {
  for (const env of [{}, { X402_PAY_TO: "not-an-address" }]) {
    const res = await handleWorkerRequest(
      new Request("https://example.test/v1/hts-search?keyword=coffee"),
      env,
      { fetchImpl: makeMockFetch() }
    );
    assert.equal(res.status, 503);
    const mcpRes = await handleWorkerRequest(
      new Request("https://example.test/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_us_hts_codes", arguments: {} } }),
      }),
      env,
      { fetchImpl: makeMockFetch() }
    );
    assert.equal(mcpRes.status, 503);
  }
});

test("unpaid REST returns 402; paid returns 200 + verifiable Ed25519 receipt", async () => {
  clearCache();
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const privPem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const env = { X402_PAY_TO: VALID_PAY_TO, X402_RECEIPT_PRIVATE_KEY: privPem };

  const unpaid = await handleWorkerRequest(
    new Request("https://example.test/v1/hts-search?keyword=coffee&cacheTtlMs=0"),
    env,
    { fetchImpl: makeMockFetch() }
  );
  assert.equal(unpaid.status, 402);
  assert.ok(unpaid.headers.get("PAYMENT-REQUIRED"));

  const fac = makeFacilitatorFetch();
  const paid = await handleWorkerRequest(
    new Request("https://example.test/v1/hts-search?keyword=coffee&cacheTtlMs=0", {
      headers: { "PAYMENT-SIGNATURE": makePaymentHeader() },
    }),
    env,
    { fetchImpl: makeMockFetch(), facilitatorFetchImpl: fac.fn }
  );
  assert.equal(paid.status, 200);
  assert.ok(paid.headers.get("PAYMENT-RESPONSE"));
  assert.equal(fac.calls.length, 2);

  const wkRes = await handleWorkerRequest(new Request("https://example.test/.well-known/x402.json"), env);
  const wk = (await wkRes.json()) as { signingKeys?: Array<{ kid: string; alg: string; kty: string; crv: string; x: string }> };
  assert.ok(wk.signingKeys && wk.signingKeys.length === 1);

  const receiptHdr = paid.headers.get(RECEIPT_HEADER);
  const sigHdr = paid.headers.get(RECEIPT_SIG_HEADER);
  assert.ok(receiptHdr && sigHdr);
  const verified = await verifySignedReceipt(receiptHdr, sigHdr, wk.signingKeys[0]);
  assert.equal(verified.ok, true);
});

test("post-fetch settlement skips /settle ($0 settled) when upstream fails with 503", async () => {
  clearCache();
  const env = { X402_PAY_TO: VALID_PAY_TO };
  const fac = makeFacilitatorFetch();
  const res = await handleWorkerRequest(
    new Request("https://example.test/v1/hts-search?cacheTtlMs=0", {
      headers: { "PAYMENT-SIGNATURE": makePaymentHeader() },
    }),
    env,
    {
      fetchImpl: makeMockFetch({ search: () => new Response("Down", { status: 503 }) }),
      facilitatorFetchImpl: fac.fn,
    }
  );
  assert.equal(res.status, 503);
  assert.equal(fac.calls.filter((u) => u.endsWith("/settle")).length, 0, "must NOT settle on 503");
});

test("POST /v1/hts-tariff-lookup and POST /v1/hts-revisions work with JSON body", async () => {
  clearCache();
  const env = { X402_PAY_TO: VALID_PAY_TO };
  for (const path of ["/v1/hts-tariff-lookup", "/v1/hts-revisions"]) {
    const fac = makeFacilitatorFetch();
    const res = await handleWorkerRequest(
      new Request("https://example.test" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": makePaymentHeader() },
        body: JSON.stringify({ from: "0901", limit: 6, cacheTtlMs: 0 }),
      }),
      env,
      { fetchImpl: makeMockFetch(), facilitatorFetchImpl: fac.fn }
    );
    assert.equal(res.status, 200);
    const data = (await res.json()) as { count: number; items: unknown[] };
    assert.ok(data.count >= 2);
  }
});

test("MCP tools/list is free (200), unpaid tools/call is 402, paid tools/call is 200", async () => {
  clearCache();
  const env = { X402_PAY_TO: VALID_PAY_TO };

  const listRes = await handleWorkerRequest(
    new Request("https://example.test/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }),
    env,
    { fetchImpl: makeMockFetch() }
  );
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
  assert.deepEqual(
    listJson.result.tools.map((t) => t.name),
    ["search_us_hts_codes", "lookup_us_hts_tariffs", "list_us_hts_revisions"]
  );

  const unpaidCall = await handleWorkerRequest(
    new Request("https://example.test/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_us_hts_revisions", arguments: { limit: 5, cacheTtlMs: 0 } },
      }),
    }),
    env,
    { fetchImpl: makeMockFetch() }
  );
  assert.equal(unpaidCall.status, 402);

  const fac = makeFacilitatorFetch();
  const paidCall = await handleWorkerRequest(
    new Request("https://example.test/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": makePaymentHeader() },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_us_hts_revisions", arguments: { limit: 5, cacheTtlMs: 0 } },
      }),
    }),
    env,
    { fetchImpl: makeMockFetch(), facilitatorFetchImpl: fac.fn }
  );
  assert.equal(paidCall.status, 200);
  const rpc = (await paidCall.json()) as { result: { structuredContent: { count: number; mode: string } } };
  assert.equal(rpc.result.structuredContent.mode, "hts_revisions");
  assert.ok(rpc.result.structuredContent.count >= 2);
});

test("CDP Facilitator JWT auth supports both Ed25519 (EdDSA) and P-256 (ES256)", async () => {
  const ed = crypto.generateKeyPairSync("ed25519");
  const edRaw = Buffer.concat([
    ed.privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32),
    ed.publicKey.export({ format: "der", type: "spki" }).subarray(-32),
  ]).toString("base64");

  const edHeaders = await createCdpAuthHeaders({
    keyId: "test-ed-key",
    keySecret: edRaw,
    method: "POST",
    url: "https://api.cdp.coinbase.com/platform/v2/x402/verify",
  });
  assert.ok(edHeaders.Authorization?.startsWith("Bearer "));
  const edHeaderObj = JSON.parse(Buffer.from(edHeaders.Authorization.slice(7).split(".")[0], "base64url").toString());
  assert.equal(edHeaderObj.alg, "EdDSA");

  const ec = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const ecPem = ec.privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const ecHeaders = await createCdpAuthHeaders({
    keyId: "test-ec-key",
    keySecret: ecPem,
    method: "POST",
    url: "https://api.cdp.coinbase.com/platform/v2/x402/settle",
  });
  assert.ok(ecHeaders.Authorization?.startsWith("Bearer "));
  const ecHeaderObj = JSON.parse(Buffer.from(ecHeaders.Authorization.slice(7).split(".")[0], "base64url").toString());
  assert.equal(ecHeaderObj.alg, "ES256");
});

test("worker: x402-preflight scores 100/100 discovery, Grade A, conformant settlement, and Ed25519 receipt ok on all paid endpoints", async (t) => {
  const preflightEntry = path.resolve("/workspace/onchain/x402-preflight/src/index.js");
  if (!existsSync(preflightEntry)) {
    t.skip("x402-preflight not present");
    return;
  }
  clearCache();
  const preflight = await import(pathToFileURL(preflightEntry).href);
  const { privateKey } = crypto.generateKeyPairSync("ed25519");
  const privateKeyPem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const fac = makeFacilitatorFetch();
  const env = { X402_PAY_TO: VALID_PAY_TO, X402_RECEIPT_PRIVATE_KEY: privateKeyPem };

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    const bodyBuf = Buffer.concat(chunks);
    const addr = server.address();
    const port = addr && typeof addr === "object" ? addr.port : 0;
    const origin = `http://127.0.0.1:${port}`;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
    }
    const webReq = new Request(new URL(req.url ?? "/", origin).toString(), {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : bodyBuf,
    });
    const webRes = await handleWorkerRequest(webReq, env, {
      fetchImpl: makeMockFetch(),
      facilitatorFetchImpl: fac.fn,
    });
    res.statusCode = webRes.status;
    webRes.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await webRes.arrayBuffer()));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const origin = `http://127.0.0.1:${addr.port}`;

  try {
    const wk = (await (await fetch(`${origin}/.well-known/x402.json`)).json()) as {
      signingKeys: Array<Record<string, unknown>>;
    };
    const mcpBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "search_us_hts_codes", arguments: { keyword: "coffee", limit: 5 } },
    });
    const targets: Array<{ route: string; method: string; body?: string }> = [
      { route: "/v1/hts-search", method: "GET" },
      { route: "/v1/hts-tariff-lookup", method: "GET" },
      { route: "/v1/hts-revisions", method: "GET" },
      { route: "/mcp", method: "POST", body: mcpBody },
    ];
    for (const tgt of targets) {
      const audit = await preflight.auditEndpoint(origin + tgt.route, {
        discover: true,
        method: tgt.method,
        ...(tgt.body ? { body: tgt.body, headers: { "Content-Type": "application/json" } } : {}),
      });
      assert.equal(audit.verdict, "pass", tgt.route + " " + JSON.stringify(audit.checks, null, 2));
      assert.equal(audit.discovery.score, 100, tgt.route);
      const badge = preflight.generateTrustBadge(audit);
      assert.equal(badge.json.grade, "A", tgt.route);
      assert.equal(badge.json.score, 100, tgt.route);
      assert.equal(badge.json.status, "verified", tgt.route);

      const paidRes = await fetch(origin + tgt.route, {
        method: tgt.method,
        headers: { "PAYMENT-SIGNATURE": makePaymentHeader(), ...(tgt.body ? { "Content-Type": "application/json" } : {}) },
        body: tgt.body,
      });
      assert.equal(paidRes.status, 200, tgt.route);
      const paidBody = await paidRes.text();
      const conformance = preflight.checkSettlementConformance({
        status: paidRes.status,
        headers: paidRes.headers,
        body: paidBody,
        expectedNetwork: "eip155:8453",
        expectedPayTo: VALID_PAY_TO,
        expectJson: true,
      });
      assert.equal(conformance.conformant, true, tgt.route + " " + JSON.stringify(conformance.checks, null, 2));
      const receiptCheck = await verifySignedReceipt(
        paidRes.headers.get(RECEIPT_HEADER) ?? "",
        paidRes.headers.get(RECEIPT_SIG_HEADER) ?? "",
        wk.signingKeys[0] as never,
        {
          expectedResponseBody: paidBody,
          expectedRoute: tgt.route,
          expectedPayTo: VALID_PAY_TO,
          expectedNetwork: "eip155:8453",
          expectedAmount: "4000",
        }
      );
      assert.equal(receiptCheck.ok, true, tgt.route + " " + receiptCheck.error);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
