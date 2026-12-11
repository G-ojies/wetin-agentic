// Tests for the Supreme Court judgment lookup (proxy/cases.mjs), its router route and the page
// action that calls it, with a fake Pandex and a fake router: no real calls.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createCaseFinder, namesSection } from "../proxy/cases.mjs";
import { createRouter } from "../proxy/router.mjs";

const SITE = "http://localhost:8070";

const HITS = [
  { id: "ng.supremecourt:331", element: "p_4", title: "COMMISSIONER OF POLICE SOKOTO STATE COMMAND & 2 ORS. v. BOBGA RONARD", date: "2026-05-22", url: "https://example.test/331.pdf", text: "… guaranteed under Section 35 of the Constitution of the Federal Republic of Nigeria, 1999 …" },
  { id: "ng.supremecourt:331", element: "p_9", title: "COMMISSIONER OF POLICE SOKOTO STATE COMMAND & 2 ORS. v. BOBGA RONARD", date: "2026-05-22", url: "https://example.test/331.pdf", text: "… section 35(4) of the Constitution …" },
  { id: "ng.supremecourt:12", element: "p_2", title: "A v. B", date: "2001-01-01", url: "https://example.test/12.pdf", text: "… under section 35 of the Evidence Act …" },
  { id: "ng.supremecourt:13", element: "p_2", title: "C v. D", date: "2002-01-01", url: "https://example.test/13.pdf", text: "… section 351 of the Constitution …" },
];

function fakePandex(hits = HITS, status = 200) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ hits }), { status, headers: { "content-type": "application/json" } });
  };
  return { calls, impl };
}

test("namesSection needs the section number and the statute in the passage", () => {
  assert.equal(namesSection("under Section 35 of the Constitution", "35", "constitution"), true);
  assert.equal(namesSection("S. 35(1) of the 1999 Constitution", "35", "constitution"), true);
  assert.equal(namesSection("section 35 of the Evidence Act", "35", "constitution"), false);
  assert.equal(namesSection("section 351 of the Constitution", "35", "constitution"), false);
  assert.equal(namesSection("section 3 of the Police Act", "35", "police-act"), false);
  assert.equal(namesSection("section 293 of the Administration of Criminal Justice Act", "293", "acja"), true);
  // Same name, other law or older version: never counts.
  assert.equal(namesSection("section 34 of the AMCON Act is contrary to section 43 of the Constitution", "34", "constitution"), false);
  assert.equal(namesSection("section 33 of the 1979 Constitution", "33", "constitution"), false);
  assert.equal(namesSection("S.4 of the Police Act Cap.19 2004 Laws of the Federation", "4", "police-act"), false);
  assert.equal(namesSection("section 4 of the Police Act, 2020", "4", "police-act"), true);
  assert.equal(namesSection("section 36(6)(a) of the 1999 Constitution", "36", "constitution"), true);
});

test("returns only judgments whose passage names this section of this statute, once each, and caches", async () => {
  const pandex = fakePandex();
  const find = createCaseFinder({ key: "pandex-key", fetchImpl: pandex.impl, upstream: "https://pandex.test/v1/" });
  const r = await find("constitution:35");
  assert.equal(r.ok, true);
  assert.deepEqual(r.cases.map((c) => c.case), ["COMMISSIONER OF POLICE SOKOTO STATE COMMAND & 2 ORS. v. BOBGA RONARD"]);
  assert.equal(r.cases[0].judgment, "https://example.test/331.pdf");
  assert.match(r.cases[0].passage, /Section 35 of the Constitution/);
  assert.equal(pandex.calls[0].url, "https://pandex.test/v1/search");
  assert.equal(pandex.calls[0].init.headers.authorization, "Bearer pandex-key");
  assert.equal(pandex.calls[0].body.source, "ng.supremecourt");
  assert.match(pandex.calls[0].body.query, /"section 35" Constitution/);
  await find("constitution:35");
  assert.equal(pandex.calls.length, 1, "the second lookup comes from the cache");
});

test("says none found, refuses bad ids and reports a failed search without throwing", async () => {
  const none = createCaseFinder({ key: "k", fetchImpl: fakePandex([]).impl });
  const empty = await none("tenancy-lagos:13");
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.cases, []);
  assert.match(empty.note, /No Supreme Court judgment/);

  const pandex = fakePandex();
  const find = createCaseFinder({ key: "k", fetchImpl: pandex.impl });
  assert.equal((await find("evidence-act:35")).ok, false);
  assert.equal((await find("constitution:35; drop")).ok, false);
  assert.equal(pandex.calls.length, 0);

  const down = createCaseFinder({ key: "k", fetchImpl: fakePandex([], 500).impl });
  const failed = await down("constitution:35");
  assert.equal(failed.ok, false);
  assert.match(failed.reason, /could not be reached/);
});

test("the router serves /v1/cases only to the site's origins, rate-limited", async () => {
  const seen = [];
  const handle = createRouter({ key: "site-key", origins: [SITE], cases: async (id) => (seen.push(id), { ok: true, section: id, cases: [] }) });
  const get = (origin) => new Request("https://router.test/v1/cases?section=constitution:35", { headers: origin ? { origin } : {} });

  const ok = await handle(get(SITE), "1.1.1.1");
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("access-control-allow-origin"), SITE);
  assert.deepEqual(seen, ["constitution:35"]);

  assert.equal((await handle(get("https://elsewhere.test"), "1.1.1.1")).status, 403);
  assert.equal((await handle(get(null), "1.1.1.1")).status, 403, "no origin: not the site's browser page");

  const limited = createRouter({ key: "k", origins: [SITE], limit: async () => "slow down", cases: async () => ({ ok: true, cases: [] }) });
  assert.equal((await limited(get(SITE), "1.1.1.1")).status, 429);

  const off = createRouter({ key: "k", origins: [SITE] });
  assert.equal((await off(get(SITE), "1.1.1.1")).status, 404, "off without a Pandex key");
});

test("the page and bridge action returns the router's cases for a real section, and checks the id first", async () => {
  const routerCalls = [];
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.protocol === "file:") return new Response(await readFile(u), { status: 200 });
    routerCalls.push(u);
    return Response.json({ ok: true, cases: [{ case: "X v. Y", court: "Supreme Court of Nigeria", date: "2026-01-30", passage: "Section 35 of the Constitution", judgment: "https://example.test/x.pdf", ref: "ng:1#p_1" }], note: "n", source: "s" });
  };
  const { WetinPage } = await import("../script.js");
  const { SiteActions } = await import("../site-actions.js");
  const page = new WetinPage();
  page.casesUrl = "https://router.test/v1/cases";
  const action = SiteActions.courtRulingsAction(page);
  assert.equal(action.effect, "read");

  const r = await action.execute({ id: "constitution:35" });
  assert.equal(r.ok, true);
  assert.equal(r.label, "section 35 of the Constitution");
  assert.deepEqual(r.cases.map((c) => c.case), ["X v. Y"]);
  assert.equal(r.cases[0].ref, undefined, "only the fields the page shows");
  assert.equal(routerCalls[0].searchParams.get("section"), "constitution:35");

  await action.execute({ id: "constitution:35" });
  assert.equal(routerCalls.length, 1, "kept for the visit");

  const bad = await action.execute({ id: "constitution:999" });
  assert.equal(bad.ok, false);
  assert.equal(routerCalls.length, 1, "an unknown section never reaches the router");
});
