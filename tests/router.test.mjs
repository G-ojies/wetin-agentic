// Tests for the site's paid router (proxy/router.mjs) with a fake provider: no real calls.
import assert from "node:assert/strict";
import test from "node:test";
import { createRouter, memoryLimiter, MODEL_MAP } from "../proxy/router.mjs";

const SITE = "http://localhost:8070";
const MODEL = Object.keys(MODEL_MAP)[0];
let sent = [];
let upstreamStatus = [200];
globalThis.fetch = async (url, init) => {
  sent.push({ url, init, body: JSON.parse(init.body) });
  const status = upstreamStatus.length > 1 ? upstreamStatus.shift() : upstreamStatus[0];
  const text = status === 200 ? "data: {}\n\n" : status === 403 ? '{"detail":"API key has $0.0005 of budget remaining"}' : "nope";
  return new Response(text, { status, headers: { "content-type": "text/event-stream" } });
};

function router(limit) {
  return createRouter({ key: "site-key", origins: [SITE], limit, upstream: "https://otari.test/api/v1/" });
}
function ask(body, headers = {}) {
  return new Request("https://router.test/v1/chat/completions", {
    method: "POST",
    headers: { origin: SITE, "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("maps the network's model to the site's policy and uses the site's key, never the browser's", async () => {
  sent = []; upstreamStatus = [200];
  const res = await router()(ask({ model: MODEL, messages: [], stream: true, max_tokens: 99999 }, { authorization: "Bearer visitor-key" }), "1.1.1.1");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), SITE);
  assert.equal(sent[0].url, "https://otari.test/api/v1/chat/completions");
  assert.equal(sent[0].body.model, MODEL_MAP[MODEL]);
  assert.equal(sent[0].body.max_tokens, 900);
  assert.equal(sent[0].init.headers.authorization, "Bearer site-key");
});

test("refuses other models, other sites, oversized bodies and other paths, without calling the provider", async () => {
  sent = [];
  const r = router();
  assert.equal((await r(ask({ model: "wetin-answer", messages: [] }), "ip")).status, 400);
  assert.equal((await r(ask({ model: "openai/gpt-5", messages: [] }), "ip")).status, 400);
  assert.equal((await r(ask({ model: MODEL, messages: [] }, { origin: "https://evil.example" }), "ip")).status, 403);
  assert.equal((await r(ask(JSON.stringify({ model: MODEL, messages: [{ content: "x".repeat(130_000) }] })), "ip")).status, 413);
  assert.equal((await r(new Request("https://router.test/v1/embeddings", { method: "POST", body: "{}" }), "ip")).status, 404);
  assert.equal(sent.length, 0);
});

test("a visitor over the limit gets a plain-text 429", async () => {
  sent = []; upstreamStatus = [200];
  const r = router(memoryLimiter(2, 300));
  for (let i = 0; i < 2; i++) assert.equal((await r(ask({ model: MODEL, messages: [] }), "9.9.9.9")).status, 200);
  const res = await r(ask({ model: MODEL, messages: [] }), "9.9.9.9");
  assert.equal(res.status, 429);
  assert.match(await res.text(), /Too many questions/);
  assert.equal((await r(ask({ model: MODEL, messages: [] }), "8.8.8.8")).status, 200);
});

test("retries once on a provider 5xx, and a spent key reads as the day's allowance", async () => {
  sent = []; upstreamStatus = [503, 200];
  assert.equal((await router()(ask({ model: MODEL, messages: [] }), "ip")).status, 200);
  assert.equal(sent.length, 2);
  sent = []; upstreamStatus = [402];
  const res = await router()(ask({ model: MODEL, messages: [] }), "ip");
  assert.equal(res.status, 429);
  assert.match(await res.text(), /allowance/);
});

test("a spent daily budget (Otari's 403) reads as the day's allowance, other 4xx as a provider problem", async () => {
  upstreamStatus = [403];
  const spent = await router()(ask({ model: MODEL, messages: [] }), "ip");
  assert.equal(spent.status, 429);
  assert.match(await spent.text(), /allowance/);
  upstreamStatus = [400];
  assert.equal((await router()(ask({ model: MODEL, messages: [] }), "ip")).status, 502);
});
