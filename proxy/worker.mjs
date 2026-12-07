// The site's paid default router, hosted on Cloudflare Workers. Same rules as the local
// stand-in (proxy/router.mjs). Deploy from proxy/: npx wrangler deploy
// Secret: npx wrangler secret put OTARI_API_KEY   (never in code or in wrangler.jsonc)
import { createRouter } from "./router.mjs";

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
      log: (level, ...parts) => (level === "error" ? console.error : console.log)(...parts),
    });
    return cached(request, request.headers.get("cf-connecting-ip"));
  },
};
