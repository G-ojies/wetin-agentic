// Tests for each of Wetin's actions, on the page and through the bridge.
// Run: node --test "tests/*.test.mjs"
// They use the real corpus (data/corpus.json) and call no LLM provider.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";

// The page fetches data/corpus.json next to its module. Node cannot fetch a file: URL, so
// serve those from disk; every other request fails, so no test reaches the network.
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.protocol === "file:") return new Response(await readFile(u), { status: 200 });
  throw new Error(`No network in tests: ${u.href}`);
};

const { App } = await import("../script.js");
const { registerActions } = await import("../site-actions.js");
const bridge = await import("../bridge/bridge-actions.js");
const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));

const BASE = "http://localhost:8080";

class WetinActionTest {
  /** Collect the definitions a module registers, by name. */
  static collect(register) {
    const defs = new Map();
    register({ register: (d) => defs.set(d.name, d) });
    return defs;
  }

  /** Run one of the page's actions through the runtime's own registry, as the agent would. */
  static async call(name, args) {
    const registry = new ActionRegistry();
    await registerActions({ register: registry.register.bind(registry, { base: BASE, network: "wetin" }) });
    const entry = registry.catalog({ base: BASE, network: "wetin" }).find((a) => a.name === name);
    assert.ok(entry, `${name} is not registered`);
    const plan = registry.prepare({ kind: "action", action: entry.ref, arguments: args });
    const [receipt] = await registry.execute(plan, async () => true, "test");
    assert.equal(receipt.status, "succeeded", receipt.error);
    return receipt.result;
  }

  static async ids(query, statute) {
    const r = await WetinActionTest.call("search_statutes", statute ? { query, statute, limit: 8 } : { query, limit: 8 });
    assert.equal(r.ok, true, r.reason);
    return r.results.map((x) => x.id);
  }
}

test("every page action only reads, and agentTools lists exactly the page's actions", () => {
  const defs = WetinActionTest.collect(registerActions);
  assert.deepEqual([...defs.keys()].sort(), [...manifest.actions.agentTools].sort());
  for (const d of defs.values()) {
    assert.equal(d.effect, "read", `${d.name} must only read`);
    assert.equal(d.inputSchema.additionalProperties, false, `${d.name} must refuse unknown arguments`);
  }
});

test("search finds the section that settles a common question", async () => {
  assert.ok((await WetinActionTest.ids("notice to quit yearly tenant", "tenancy-lagos")).includes("tenancy-lagos:13"));
  assert.ok((await WetinActionTest.ids("arrested detained brought before court reasonable time")).includes("constitution:35"));
  assert.ok((await WetinActionTest.ids("wages absence temporary illness", "labour-act")).includes("labour-act:16"));
});

test("a situation's own words put the main section first, marked core", async () => {
  const first = async (query, statute) => {
    const r = await WetinActionTest.call("search_statutes", statute ? { query, statute } : { query });
    return r.results[0];
  };
  // The arrest question that once got only ACJA s.30: s.35 of the Constitution now leads.
  const arrest = await first("Police arrested my brother yesterday. How long can they hold him before court?");
  assert.equal(arrest.id, "constitution:35");
  assert.equal(arrest.core, true);
  // Its excerpt starts at subsection (4) and reaches the meaning of "a reasonable time" in (5).
  assert.match(arrest.excerpt, /^… \(4\) Any person who is arrested/);
  assert.match(arrest.excerpt, /forty kilometres/);
  assert.equal((await first("arrest without warrant time limit")).id, "constitution:35");
  assert.equal((await first("My landlord wan pursue me commot")).id, "tenancy-lagos:13");
  assert.equal((await first("employer refused to pay wages because I was sick")).id, "labour-act:16");
  // A statute filter keeps only that statute's core sections.
  const police = await first("arrest bail", "police-act");
  assert.equal(police.id, "police-act:62");
  // No topic: plain ranking, nothing marked core.
  const plain = await WetinActionTest.call("search_statutes", { query: "freedom of religion" });
  assert.ok(plain.results.every((r) => !r.core));
  // Never more results than asked, and no section twice.
  const r = await WetinActionTest.call("search_statutes", { query: "police arrested detained custody", limit: 4 });
  assert.equal(r.results.length, 4);
  assert.equal(new Set(r.results.map((x) => x.id)).size, 4);
});

test("a search result's excerpt shows the subsection that best matches the words", async () => {
  const r = await WetinActionTest.call("search_statutes", { query: "entitled to compensation and public apology from the appropriate authority", statute: "constitution", limit: 3 });
  const s35 = r.results.find((x) => x.id === "constitution:35");
  assert.ok(s35, "section 35 is found");
  assert.match(s35.excerpt, /^… \(6\) Any person who is unlawfully arrested or detained shall be entitled to compensation/);
});

test("search refuses an unknown statute and empty words", async () => {
  const bad = await WetinActionTest.call("search_statutes", { query: "notice", statute: "nonsense" }).catch((e) => ({ ok: false, reason: e.message }));
  assert.equal(bad.ok, false);
  const page = App.page;
  await page.ensureLoaded();
  assert.equal(page.searchStatutes("   ").ok, false);
});

test("read_section returns the full text and its source, and refuses an unknown id", async () => {
  const r = await WetinActionTest.call("read_section", { id: "constitution:35" });
  assert.equal(r.ok, true);
  assert.match(r.text, /forty kilometres/);
  assert.match(r.source, /^https:\/\//);
  const miss = await WetinActionTest.call("read_section", { id: "constitution:9999" });
  assert.equal(miss.ok, false);
});

test("check_quote accepts the law's own words and rejects a claim that is not in it", async () => {
  const real = await WetinActionTest.call("check_quote", {
    id: "labour-act:16",
    quote: "a worker shall be entitled to be paid wages up to twelve working days in any one calendar year",
  });
  assert.equal(real.verbatim, true);
  // Case, punctuation and line breaks are ignored, nothing else.
  const caps = await WetinActionTest.call("check_quote", { id: "labour-act:16", quote: "A WORKER shall be entitled, to be paid wages" });
  assert.equal(caps.verbatim, true);
  const fake = await WetinActionTest.call("check_quote", { id: "constitution:35", quote: "the police can detain anyone for one month without charge" });
  assert.equal(fake.verbatim, false);
  const short = await WetinActionTest.call("check_quote", { id: "constitution:35", quote: "reasonable time" });
  assert.equal(short.ok, false);
});

test("check_quote refuses the assistant a quote over 40 words, though the page's checker takes any length", async () => {
  const { App } = await import("../script.js");
  await App.page.ensureLoaded();
  const long = App.page.readSection("constitution:35").text.split(/\s+/).slice(0, 60).join(" ");
  const page = App.page.checkQuote("constitution:35", long);
  assert.equal(page.verbatim, true);
  const action = await WetinActionTest.call("check_quote", { id: "constitution:35", quote: long });
  assert.equal(action.ok, false);
  assert.match(action.reason, /at most 40/);
});

test("guardQuotes removes over-long and unchecked quotes from a finished answer", async () => {
  const { App, guardQuotes } = await import("../script.js");
  await App.page.ensureLoaded();
  const visitor = "My landlord for Lagos wan pursue me commot. How much notice he suppose give me?";
  const src = (q) => App.page.quoteSource(q, visitor);
  // A real answer from 18 Dec: section 13 copied past the checker, 44 words.
  const long = "“a week’s notice for a tenant at will; (b) one (1) month’s notice for a monthly tenant; (c) three (3) months notice for a quarterly tenant; (d) three (3) months notice for a half-yearly tenant; and (e) six months notice for a yearly tenant”";
  const ok = "\"six months notice for a yearly tenant\"";
  const fake = "\"the police can detain anyone for one month without charge\"";
  const own = "\"How much notice he suppose give me\"";
  const term = "\"tenant at will\"";
  const out = guardQuotes(`> ${long} — s.13\n${ok}\n${fake}\n${own}\n${term}`, src);
  assert.match(out, /^> \[quote left out: longer than 40 words/);
  assert.ok(out.includes(ok), "a checked quote of 40 words or fewer stays");
  assert.ok(!out.includes("detain anyone"), "a quote not in the law goes");
  assert.ok(out.includes(own), "the visitor's own words may be quoted");
  assert.ok(out.includes(term), "a short quoted term is left alone");
  assert.equal(guardQuotes("No quotes here.", src), "No quotes here.");
});

test("detect_language tells Pidgin from English", async () => {
  const cases = [
    ["My landlord for Lagos wan pursue me commot. How much notice he suppose give me?", "pidgin"],
    ["Police don arrest my brother since yesterday", "pidgin"],
    ["Oga no pay me salary", "pidgin"],
    ["Police arrested my brother yesterday. How long can they hold him?", "english"],
    ["Can my employer refuse to pay my salary because I was sick for a week?", "english"],
    ["Is that in the law?", "english"],
  ];
  for (const [message, language] of cases) {
    assert.equal((await WetinActionTest.call("detect_language", { message })).language, language, message);
  }
});

test("the agent's reads change nothing on the page", async () => {
  const page = App.page;
  page.showSearch("notice to quit");
  page.showSection("tenancy-lagos:13");
  const before = JSON.stringify(page.getState().page);
  await WetinActionTest.call("search_statutes", { query: "arrest without warrant" });
  await WetinActionTest.call("read_section", { id: "constitution:35" });
  await WetinActionTest.call("check_quote", { id: "constitution:35", quote: "brought before a court of law" });
  assert.equal(JSON.stringify(page.getState().page), before);
});

test("the bridge shares only reads, with every site, from a page of its own", async () => {
  const shared = WetinActionTest.collect(bridge.registerActions);
  assert.deepEqual([...shared.keys()].sort(), [...manifest.actions.agentTools].sort());
  for (const d of shared.values()) {
    assert.equal(d.effect, "read");
    assert.equal(d.availability, "bridge");
    // The owner agreed to share these public reads with every site. Writes never get "*".
    assert.deepEqual(d.callerOrigins, ["*"]);
  }
  // What one visitor has open on Wetin's page never reaches another site.
  App.page.showSearch("notice to quit");
  const info = await shared.get("get_site_info").execute({});
  assert.equal(info.page, undefined);
  assert.equal(info.statutes.length, 8);
  const r = await shared.get("search_statutes").execute({ query: "notice to quit yearly tenant", statute: "tenancy-lagos" });
  assert.ok(r.results.some((x) => x.id === "tenancy-lagos:13"));
});
