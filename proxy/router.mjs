// The site's paid default router: the rules shared by the Cloudflare Worker (worker.mjs) and
// the local stand-in (dev-proxy.mjs). Plain fetch API, so both runtimes run the same code.
//
// Rules:
// - The site's Otari key comes from the server's secrets, never from the browser, and the
//   browser's own Authorization header is never forwarded.
// - Only the models the network names. Each is mapped to the site's Otari routing policy, so
//   the network can name a widely available model (partner sites run Wetin on their own
//   router, where an Otari alias would not exist) while this site still pays for its policy.
// - max_tokens is set here; request size and per-visitor rate limits; CORS for the site's
//   origins only; a plain-text 429 when a limit is hit.

/** Network model name -> the Otari routing policy this site pays for. */
export const MODEL_MAP = {
  "alibaba/qwen3-30b-a3b-instruct-2507": "wetin-answer",
};

export const MAX_BODY = 120_000; // bytes
const ALLOWANCE_USED = "Today's free allowance on this site is used up. To keep going, add your own key in AI model settings.";

function text(status, message, headers = {}) {
  return new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8", ...headers } });
}

/**
 * Build the router.
 *
 * :param options.key: The site's Otari key.
 * :param options.upstream: Otari's OpenAI-compatible base URL.
 * :param options.origins: The site origins allowed to call it.
 * :param options.maxTokens: max_tokens for every call.
 * :param options.limit: async (ip) => a reason string when the visitor is over a limit, else null.
 * :param options.cases: optional async (sectionId) => result, from proxy/cases.mjs; serves
 *   GET /v1/cases?section=<id> to the site's own origins only.
 * :param options.log: (level, ...parts) => void.
 * :return: async (request, ip) => Response.
 */
export function createRouter({ key, upstream = "https://api.otari.ai/api/v1", origins, maxTokens = 900, limit = async () => null, cases = null, log = () => {} }) {
  if (!key) throw new Error("OTARI_API_KEY is not set");
  const base = upstream.replace(/\/+$/, "");
  const models = Object.keys(MODEL_MAP);

  return async function handle(request, ip) {
    const origin = request.headers.get("origin");
    const allowed = Boolean(origin && origins.includes(origin));
    const corsHeaders = allowed ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
    const reply = (status, message) => text(status, message, corsHeaders);
    const path = new URL(request.url).pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: { ...corsHeaders, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" },
      });
    }
    if (request.method === "GET" && path === "/v1/models") {
      return Response.json({ object: "list", data: models.map((id) => ({ id, object: "model" })) }, { headers: corsHeaders });
    }
    if (request.method === "GET" && path === "/v1/cases" && cases) {
      // The site's origins only, so nobody else spends the site's Pandex allowance.
      if (!allowed) return reply(403, "This lookup only serves the Wetin site.");
      const why = await limit(ip || "?");
      if (why) return reply(429, why);
      const section = new URL(request.url).searchParams.get("section") || "";
      const result = await cases(section);
      return Response.json(result, { status: result.ok ? 200 : 400, headers: { ...corsHeaders, "cache-control": "no-store" } });
    }
    if (request.method !== "POST" || path !== "/v1/chat/completions") return reply(404, "Not found");
    if (origin && !allowed) return reply(403, "This router only serves the Wetin site.");

    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > MAX_BODY) return reply(413, "That conversation is too long for the free router. Start a new chat.");
    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply(413, "That conversation is too long for the free router. Start a new chat.");
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return reply(400, "Bad request.");
    }
    const policy = MODEL_MAP[body.model];
    if (!policy) return reply(400, `Model "${body.model}" is not offered by this site's free router. Pick ${models[0]}, or add your own key.`);
    const why = await limit(ip || "?");
    if (why) return reply(429, why);

    const out = { model: policy, messages: body.messages, stream: body.stream === true, max_tokens: maxTokens };
    if (Array.isArray(body.tools) && body.tools.length) {
      out.tools = body.tools;
      out.tool_choice = body.tool_choice ?? "auto";
    }

    // One retry when the provider fails before sending anything (network drop or 5xx);
    // nothing has reached the browser yet, so a retry cannot duplicate output.
    let up = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        up = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
          body: JSON.stringify(out),
          signal: AbortSignal.timeout(90_000),
        });
      } catch {
        up = null;
      }
      if (up && (up.ok || up.status < 500)) break;
      log("error", "upstream attempt", attempt, up ? up.status : "network error");
      if (attempt === 1) await new Promise((r) => setTimeout(r, 1500));
    }
    if (!up) return reply(502, "The AI provider could not be reached. Try again in a moment.");
    if (!up.ok) {
      const detail = (await up.text()).slice(0, 300);
      log("error", "upstream", up.status, detail);
      // Otari answers 403 "API key has $... of budget remaining" when the key's daily cap is spent.
      const spent = up.status === 402 || up.status === 429 || (up.status === 403 && /budget/i.test(detail));
      return reply(spent ? 429 : 502, spent ? ALLOWANCE_USED : "The AI provider had a problem. Try again.");
    }
    log("info", "ok", body.model, "->", policy, `${raw.length}B`, `auth-from-browser=${request.headers.has("authorization")}`);
    return new Response(up.body, {
      status: 200,
      headers: { ...corsHeaders, "content-type": up.headers.get("content-type") || "text/event-stream", "cache-control": "no-cache" },
    });
  };
}

/** An in-memory per-visitor limiter: calls per minute and per day. */
export function memoryLimiter(perMinute = 30, perDay = 300) {
  const hits = new Map(); // ip -> timestamps
  return async (ip) => {
    const now = Date.now();
    const list = (hits.get(ip) || []).filter((t) => now - t < 86_400_000);
    list.push(now);
    hits.set(ip, list);
    if (list.filter((t) => now - t < 60_000).length > perMinute) return "Too many questions in a minute. Wait a little and ask again.";
    if (list.length > perDay) return ALLOWANCE_USED;
    return null;
  };
}
