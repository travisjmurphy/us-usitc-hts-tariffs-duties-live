import test from "node:test";
import assert from "node:assert/strict";
import {
  HtsError,
  clearCache,
  getHtsRevisions,
  getHtsSearch,
  getHtsTariffLookup,
  normalizeMode,
  parseDutyRate,
  parseSpecialPrograms,
} from "../packages/core/lib/index.js";
import { MOCK_SEARCH_COFFEE, makeMockFetch } from "./fixtures.ts";

const CORE_7 = ["product", "price", "currency", "store", "country", "url", "timestamp"] as const;

test("normalizeMode accepts the three HTS modes and rejects unknown modes", () => {
  assert.equal(normalizeMode(undefined), "hts_search");
  assert.equal(normalizeMode("hts-tariff-lookup"), "hts_tariff_lookup");
  assert.equal(normalizeMode("revisions"), "hts_revisions");
  assert.throws(() => normalizeMode("nope"), (err: unknown) => err instanceof HtsError && err.status === 400);
});

test("parseDutyRate handles Free, ad valorem, fractions, compound, specific, and chapter 99 references", () => {
  assert.deepEqual([parseDutyRate("Free").kind, parseDutyRate("Free").adValoremPct], ["free", 0]);
  assert.equal(parseDutyRate("2.5%").adValoremPct, 2.5);
  assert.equal(parseDutyRate("37.5% ").adValoremPct, 37.5);
  assert.equal(parseDutyRate("33 1/3%").adValoremPct, 33.3333);
  const compound = parseDutyRate("90¢/pr. + 37.5%");
  assert.equal(compound.kind, "compound");
  assert.equal(compound.adValoremPct, 37.5);
  assert.deepEqual(compound.specificComponents, ["90¢/pr."]);
  const specific = parseDutyRate("35.74¢/kg");
  assert.equal(specific.kind, "specific");
  assert.equal(specific.adValoremPct, null);
  const add = parseDutyRate("The duty provided in the applicable subheading + 25%");
  assert.equal(add.kind, "additional_to_base");
  assert.equal(add.additionalPct, 25);
  assert.equal(add.adValoremPct, null);
  assert.equal(parseDutyRate("The duty provided in the applicable subheading").kind, "reference");
  assert.equal(parseDutyRate("").kind, "none");
});

test("parseSpecialPrograms extracts program codes, program-specific rates, and See references", () => {
  const a = parseSpecialPrograms("Free (A*,AU,BH,CL,CO,D,E,IL,JO,KR,MA,OM,P,PA,PE,S,SG)");
  assert.deepEqual(a.map((p) => p.code), ["A*", "AU", "BH", "CL", "CO", "D", "E", "IL", "JO", "KR", "MA", "OM", "P", "PA", "PE", "S", "SG"]);
  assert.ok(a.every((p) => p.rate === "Free" && p.ratePct === 0));
  assert.ok(a.find((p) => p.code === "S")?.name.includes("USMCA"));

  const b = parseSpecialPrograms("Free (A,AU,BH,CL,CO,D,E,IL,KR,MA,OM,P,PA,PE,S,SG)8.8¢/liter(JO)");
  const jo = b.find((p) => p.code === "JO");
  assert.equal(jo?.rate, "8.8¢/liter");
  assert.equal(jo?.via, "program_rate");
  assert.ok(b.find((p) => p.code === "S"));

  const c = parseSpecialPrograms(
    "Free (BH,CL,JO,KR,OM,SG) See 9822.05.20 (P+) See 9822.06.10 (PE) See 9822.08.01 (CO) See 9822.09.17 (PA) See 9823.10.01-9823.10.45 (S+) See 9822.03.01(MA)"
  );
  const sPlus = c.find((p) => p.code === "S+");
  assert.equal(sPlus?.via, "see_reference");
  assert.equal(sPlus?.reference, "9823.10.01-9823.10.45");
  assert.equal(c.find((p) => p.code === "P+")?.reference, "9822.05.20");

  const d = parseSpecialPrograms("30.5¢/kg + 8.5% (S+)");
  assert.equal(d.length, 1);
  assert.equal(d[0].code, "S+");
  assert.equal(d[0].ratePct, 8.5);
  assert.deepEqual(parseSpecialPrograms("15%"), []);
});

test("hts_search returns shared fields, parsed duty, programs, and no unrelated ancestors", async () => {
  clearCache();
  const res = await getHtsSearch({ keyword: "coffee", limit: 20, cacheTtlMs: 0, fetchImpl: makeMockFetch() });
  assert.equal(res.mode, "hts_search");
  assert.equal(res.partial, false);
  assert.equal(res.count, 5);
  for (const row of res.items) {
    for (const f of CORE_7) assert.notEqual((row as Record<string, unknown>)[f], undefined, "missing " + f);
    assert.equal(row.store, "us_usitc_hts");
    assert.equal(row.country, "US");
    assert.equal(row.currency, "PERCENT");
  }
  const maker = res.items.find((r) => r.mode === "hts_search" && "hts_number" in r && r.hts_number === "8516.71.00");
  assert.ok(maker && "full_description" in maker);
  assert.equal(maker.full_description, "Coffee or tea makers");
  assert.equal(maker.price, 3.7);
  assert.ok("special_program_codes" in maker && maker.special_program_codes.includes("S"));
  assert.equal(maker.url, "https://hts.usitc.gov/?query=8516.71.00");
  const heading = res.items.find((r) => "hts_number" in r && r.hts_number === "0901");
  assert.equal(heading?.price, null);
  assert.equal((res.summary.currentRevision as { revisionName: string }).revisionName, "2026HTSRev24");
});

test("hts_search onlyRated drops heading rows; program filter keeps USMCA rows", async () => {
  clearCache();
  const rated = await getHtsSearch({ onlyRated: "true", limit: 20, cacheTtlMs: 0, fetchImpl: makeMockFetch() });
  assert.ok(rated.items.every((r) => "general_rate" in r && (r.general_rate || r.special_rate || r.column2_rate)));
  assert.equal(rated.items.length, 3);
  const prog = await getHtsSearch({ program: "s", limit: 20, cacheTtlMs: 0, fetchImpl: makeMockFetch() });
  assert.equal(prog.items.length, 1);
});

test("hts_tariff_lookup builds hierarchy, inherits statistical rates, default range end, program filter", async () => {
  clearCache();
  const res = await getHtsTariffLookup({ from: "0901", limit: 50, cacheTtlMs: 0, fetchImpl: makeMockFetch() });
  assert.equal(res.query.to, "0901.99.99");
  const stat = res.items.find((r) => "hts_number" in r && r.hts_number === "0901.11.00.15");
  assert.ok(stat && "general_rate" in stat);
  assert.equal(stat.general_rate, "Free");
  assert.equal(stat.price, 0);
  assert.ok(stat.full_description.includes("Coffee, not roasted"));
  assert.deepEqual(stat.units, ["kg"]);

  const noStat = await getHtsTariffLookup({ from: "0901", includeStatistical: false, limit: 50, cacheTtlMs: 0, fetchImpl: makeMockFetch() });
  assert.ok(noStat.items.every((r) => "hts_level" in r && r.hts_level !== "statistical"));

  const wine = await getHtsTariffLookup({ from: "2204", to: "2204.99", program: "JO", limit: 50, cacheTtlMs: 0, fetchImpl: makeMockFetch() });
  assert.equal(wine.count, 2);
  const spark = wine.items[0];
  assert.ok("general_rate_kind" in spark);
  assert.equal(spark.general_rate_kind, "specific");
  assert.equal(spark.price, null);
  assert.equal(spark.footnotes.length, 1);

  const shoes = await getHtsTariffLookup({ from: "6402", limit: 50, cacheTtlMs: 0, fetchImpl: makeMockFetch() });
  const compound = shoes.items.find((r) => "hts_number" in r && r.hts_number === "6402.19.50");
  assert.equal(compound?.price, 32);
});

test("hts_revisions lists current revision first and drops staff creator names", async () => {
  clearCache();
  const res = await getHtsRevisions({ limit: 10, cacheTtlMs: 0, fetchImpl: makeMockFetch() });
  assert.equal(res.count, 3);
  const first = res.items[0];
  assert.ok("is_current" in first && first.is_current);
  assert.ok("release_start_date" in first && first.release_start_date === "2026-12-07");
  assert.ok(!JSON.stringify(res).includes("creator"));
  assert.ok(!JSON.stringify(res).includes("Staff Member"));
  const cur = await getHtsRevisions({ status: "current", cacheTtlMs: 0, fetchImpl: makeMockFetch() });
  assert.equal(cur.count, 1);
});

test("partial-source fallback: search succeeds with partial:true when releaseList returns 503", async () => {
  clearCache();
  const res = await getHtsSearch({
    limit: 10,
    cacheTtlMs: 0,
    fetchImpl: makeMockFetch({ releases: () => new Response("Service Unavailable", { status: 503 }) }),
  });
  assert.equal(res.partial, true);
  assert.equal(res.fallback, true);
  assert.ok(res.items.length > 0);
  assert.ok(res.warnings.some((w) => w.includes("releaseList")));
  assert.ok(res.items.every((r) => "hts_revision" in r && r.hts_revision === null));
});

test("fail-closed 503 when the primary upstream fails; 404 when nothing matches", async () => {
  clearCache();
  await assert.rejects(
    () => getHtsTariffLookup({ cacheTtlMs: 0, fetchImpl: makeMockFetch({ export: () => new Response("Down", { status: 503 }) }) }),
    (err: unknown) => err instanceof HtsError && err.status === 503
  );
  clearCache();
  await assert.rejects(
    () => getHtsRevisions({ cacheTtlMs: 0, fetchImpl: makeMockFetch({ releases: () => new Response("Down", { status: 500 }) }) }),
    (err: unknown) => err instanceof HtsError && err.status === 503
  );
  clearCache();
  await assert.rejects(
    () => getHtsSearch({ keyword: "zzqxqv", cacheTtlMs: 0, fetchImpl: makeMockFetch({ search: () => new Response("[]", { status: 200 }) }) }),
    (err: unknown) => err instanceof HtsError && err.status === 404
  );
});

test("transient 503 retries and succeeds on second attempt + TTL cache works", async () => {
  clearCache();
  let calls = 0;
  const flakyFetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/reststop/search")) {
      calls++;
      if (calls === 1) return new Response("Busy", { status: 503 });
      return new Response(MOCK_SEARCH_COFFEE, { status: 200 });
    }
    return makeMockFetch()(input);
  }) as typeof fetch;

  const first = await getHtsSearch({ limit: 5, cacheTtlMs: 60_000, fetchImpl: flakyFetch });
  assert.equal(calls, 2);
  assert.equal(first.sources[0].cached, false);

  const second = await getHtsSearch({ limit: 5, cacheTtlMs: 60_000, fetchImpl: flakyFetch });
  assert.equal(calls, 2, "second call should hit 15-min cache");
  assert.equal(second.sources[0].cached, true);
});

test("invalid params throw 400 HtsError", async () => {
  await assert.rejects(
    () => getHtsTariffLookup({ from: "abc", fetchImpl: makeMockFetch() }),
    (err: unknown) => err instanceof HtsError && err.status === 400
  );
  await assert.rejects(
    () => getHtsTariffLookup({ from: "0902", to: "0901", fetchImpl: makeMockFetch() }),
    (err: unknown) => err instanceof HtsError && err.status === 400
  );
  await assert.rejects(
    () => getHtsSearch({ limit: 0, fetchImpl: makeMockFetch() }),
    (err: unknown) => err instanceof HtsError && err.status === 400
  );
  await assert.rejects(
    () => getHtsSearch({ onlyRated: "maybe", fetchImpl: makeMockFetch() }),
    (err: unknown) => err instanceof HtsError && err.status === 400
  );
});

test("LIVE smoke: all 3 USITC HTS endpoints return 2026 rows with 7 shared fields", async () => {
  clearCache();
  const [search, lookup, revisions] = await Promise.all([
    getHtsSearch({ keyword: "coffee", limit: 20, cacheTtlMs: 0 }),
    getHtsTariffLookup({ from: "0901", limit: 50, cacheTtlMs: 0 }),
    getHtsRevisions({ limit: 5, cacheTtlMs: 0 }),
  ]);

  for (const res of [search, lookup, revisions]) {
    assert.equal(res.partial, false, res.mode + " should not be partial");
    assert.ok(res.items.length >= 1, res.mode + " should return live rows");
    for (const row of res.items) {
      for (const f of CORE_7) assert.notEqual((row as Record<string, unknown>)[f], undefined, "missing " + f);
      assert.equal(row.store, "us_usitc_hts");
      assert.equal(row.country, "US");
      assert.ok(row.price === null || typeof row.price === "number");
      assert.ok(row.attribution.includes("U.S. International Trade Commission"));
      assert.ok(row.attribution.includes("US Government Public Domain"));
    }
  }
  const cur = revisions.items[0];
  assert.ok("published_date" in cur && cur.published_date?.startsWith("2026"), "current revision should be 2026");
  assert.ok("is_current" in cur && cur.is_current);
  const coffee = search.items.find((r) => "hts_number" in r && r.hts_number.startsWith("0901."));
  assert.ok(coffee, "coffee search should include heading 0901 lines");
  assert.ok(lookup.items.some((r) => "hts_number" in r && r.hts_number === "0901.11.00"));
  assert.ok(!JSON.stringify(revisions).includes("creator"));
});
