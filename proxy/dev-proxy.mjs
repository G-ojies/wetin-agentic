// Local stand-in for the site's paid default router ("Paying for visitors' model calls" in
// the agentify-website skill). The hosted version is a Cloudflare Worker with the same rules.
//   OTARI_API_KEY=... node proxy/dev-proxy.mjs   (listens on 127.0.0.1:8787)
// Rules: the site's key comes from the environment, never from the browser; only the models
// the network names; max_tokens set here; request size and per-visitor rate limits; CORS for
// the site's origin only; plain-text 429 when a limit is hit.
import http from "node:http";

const PORT = Number(process.env.PORT || 8787);
const UPSTREAM = (process.env.UPSTREAM || "https://otari.ai/api/v1").replace(/\/+$/, "");
const KEY = process.env.OTARI_API_KEY;
const ORIGINS = (process.env.SITE_ORIGINS || "http://localhost:8080,http://127.0.0.1:8080").split(",");
const MODELS = (process.env.ALLOWED_MODELS || "wetin-answer,wetin-fast,alibaba/qwen3-30b-a3b-instruct-2507").split(",");
const MAX_TOKENS = Number(process.env.MAX_TOKENS || 900);
const MAX_BODY = 120_000; // bytes
const PER_MINUTE = Number(process.env.PER_MINUTE || 30); // model calls per visitor (IP) per minute
const PER_DAY = Number(process.env.PER_DAY || 300);
if (!KEY) throw new Error("OTARI_API_KEY is not set");

const hits = new Map(); // ip -> timestamps
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 86_400_000);
  list.push(now);
  hits.set(ip, list);
  const lastMinute = list.filter((t) => now - t < 60_000).length;
  if (lastMinute > PER_MINUTE) return "Too many questions in a minute. Wait a little and ask again.";
  if (list.length > PER_DAY) return "Today's free allowance on this site is used up. To keep going, add your own key in AI model settings.";
  return null;
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
}

function text(res, code, msg) {
  res.writeHead(code, { "content-type": "text/plain; charset=utf-8" });
  res.end(msg);
}

// A single failed request must never stop the proxy.
process.on("unhandledRejection", (e) => console.error(new Date().toISOString(), "unhandled", e?.message || e));

http
  .createServer(async (req, res) => {
    cors(req, res);
    const path = new URL(req.url, "http://x").pathname;
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" });
      return res.end();
    }
    if (req.method === "GET" && path === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ object: "list", data: MODELS.map((id) => ({ id, object: "model" })) }));
    }
    if (req.method !== "POST" || path !== "/v1/chat/completions") return text(res, 404, "Not found");
    if (req.headers.origin && !ORIGINS.includes(req.headers.origin)) return text(res, 403, "This router only serves the Wetin site.");

    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) return text(res, 413, "That conversation is too long for the free router. Start a new chat.");
      chunks.push(c);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return text(res, 400, "Bad request.");
    }
    if (!MODELS.includes(body.model)) return text(res, 400, `Model "${body.model}" is not offered by this site's free router. Pick ${MODELS[0]}, or add your own key.`);
    const why = limited(req.socket.remoteAddress || "?");
    if (why) return text(res, 429, why);

    const out = { model: body.model, messages: body.messages, stream: body.stream === true, max_tokens: MAX_TOKENS };
    if (Array.isArray(body.tools) && body.tools.length) {
      out.tools = body.tools;
      out.tool_choice = body.tool_choice ?? "auto";
    }
    let up;
    // One retry when the provider fails before sending anything (network drop or 5xx);
    // nothing has reached the browser yet, so a retry cannot duplicate output.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        // The browser's own Authorization header, if any, is never forwarded.
        up = await fetch(`${UPSTREAM}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
          body: JSON.stringify(out),
          signal: AbortSignal.timeout(90_000),
        });
      } catch (e) {
        up = null;
      }
      if (up && (up.ok || up.status < 500)) break;
      console.error(new Date().toISOString(), "upstream attempt", attempt, up ? up.status : "network error");
      if (attempt === 1) await new Promise((r) => setTimeout(r, 1500));
    }
    if (!up) return text(res, 502, "The AI provider could not be reached. Try again in a moment.");
    if (!up.ok) {
      const detail = (await up.text()).slice(0, 200);
      console.error(new Date().toISOString(), "upstream", up.status, detail);
      return text(res, up.status === 402 || up.status === 429 ? 429 : 502, up.status === 402 || up.status === 429 ? "Today's free allowance on this site is used up. To keep going, add your own key in AI model settings." : "The AI provider had a problem. Try again.");
    }
    res.writeHead(200, { "content-type": up.headers.get("content-type") || "text/event-stream", "cache-control": "no-cache" });
    try {
      for await (const c of up.body) res.write(c);
    } catch (e) {
      // The provider dropped the stream midway. End this reply; the browser reports the
      // incomplete answer, and the proxy keeps serving other requests.
      console.error(new Date().toISOString(), "stream cut", e.cause?.code || e.message);
    }
    res.end();
    console.log(new Date().toISOString(), "ok", body.model, `${size}B`, `auth-from-browser=${Boolean(req.headers.authorization)}`);
  })
  .listen(PORT, "127.0.0.1", () => console.log(`dev proxy on http://127.0.0.1:${PORT}/v1 -> ${UPSTREAM}`));
