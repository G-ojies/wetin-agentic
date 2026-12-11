// The site's paid default router, hosted on Cloudflare Workers. Same rules as the local
// stand-in (proxy/router.mjs). Deploy from proxy/: npx wrangler deploy
// Secrets: npx wrangler secret put OTARI_API_KEY, and PANDEX_API_KEY for court judgments
// (never in code or in wrangler.jsonc). Without PANDEX_API_KEY, /v1/cases is off.
import { createRouter } from "./router.mjs";
import { createCaseFinder } from "./cases.mjs";

let cached; // one router per isolate, built from the environment on first use

export default {
  async fetch(request, env) {
    cached ??= createRouter({
      key: env.OTARI_API_KEY,
      origins: String(env.SITE_ORIGINS || "").split(",").filter(Boolean),
      maxTokens: Number(env.MAX_TOKENS || 900),
      // Cloudflare's rate limiting binding: calls per visitor IP per minute. The key's own
      // daily spend cap on Otari is the hard limit on cost.
      limit: async (ip) => {
        const { success } = await env.PER_MINUTE.limit({ key: ip });
        return success ? null : "Too many questions in a minute. Wait a little and ask again.";
      },
      cases: env.PANDEX_API_KEY ? createCaseFinder({ key: env.PANDEX_API_KEY, log: (...p) => console.error(...p) }) : null,
      log: (level, ...parts) => (level === "error" ? console.error : console.log)(...parts),
    });
    return cached(request, request.headers.get("cf-connecting-ip"));
  },
};
