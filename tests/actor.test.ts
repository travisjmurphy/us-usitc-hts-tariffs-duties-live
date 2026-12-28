import test from "node:test";
import assert from "node:assert/strict";
import { runBatchActor, type ActorLike } from "../src/main.ts";
import { clearCache } from "../packages/core/lib/index.js";
import { makeMockFetch } from "./fixtures.ts";

test("runBatchActor charges run-start ONLY after confirmed pushData succeeds", async () => {
  clearCache();
  const pushed: unknown[] = [];
  const charged: Array<{ eventName: string; count?: number }> = [];
  const kv: Record<string, unknown> = {};

  const actor: ActorLike = {
    async getInput() {
      return { mode: "hts_search", keyword: "coffee", maxItems: 10, cacheTtlMs: 0 } as never;
    },
    async pushData(items) {
      pushed.push(...(Array.isArray(items) ? items : [items]));
    },
    async setValue(k, v) {
      kv[k] = v;
    },
    async charge(opts) {
      charged.push(opts);
    },
  };

  const out = await runBatchActor(actor, { fetchImpl: makeMockFetch() });
  assert.equal(out.ok, true);
  assert.equal(out.charged, true);
  assert.ok(pushed.length > 0);
  assert.deepEqual(charged, [{ eventName: "run-start", count: 1 }]);
  assert.equal((kv.OUTPUT as { charged: boolean }).charged, true);
});

test("forced pushData failure charges $0", async () => {
  clearCache();
  const charged: Array<{ eventName: string; count?: number }> = [];
  const kv: Record<string, unknown> = {};

  const actor: ActorLike = {
    async getInput() {
      return { mode: "hts_tariff_lookup", from: "0901", maxItems: 10, cacheTtlMs: 0 } as never;
    },
    async pushData() {
      throw new Error("Simulated Apify dataset storage outage");
    },
    async setValue(k, v) {
      kv[k] = v;
    },
    async charge(opts) {
      charged.push(opts);
    },
  };

  const out = await runBatchActor(actor, { fetchImpl: makeMockFetch() });
  assert.equal(out.ok, false);
  assert.equal(out.charged, false);
  assert.equal(charged.length, 0, "must charge $0 when pushData fails");
  assert.equal((kv.OUTPUT as { charged: boolean }).charged, false);
});

test("upstream failure charges $0 and saves nothing", async () => {
  clearCache();
  const charged: unknown[] = [];
  let pushed = 0;
  const actor: ActorLike = {
    async getInput() {
      return { mode: "hts_revisions", cacheTtlMs: 0 } as never;
    },
    async pushData() {
      pushed++;
    },
    async setValue() {},
    async charge(opts) {
      charged.push(opts);
    },
  };
  const out = await runBatchActor(actor, { fetchImpl: makeMockFetch({ releases: () => new Response("Down", { status: 503 }) }) });
  assert.equal(out.ok, false);
  assert.equal(pushed, 0);
  assert.equal(charged.length, 0);
});
