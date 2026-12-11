// Local stand-in for the site's paid default router. The hosted one is proxy/worker.mjs;
// both run the same rules from proxy/router.mjs.
//   OTARI_API_KEY=... [PANDEX_API_KEY=...] node proxy/dev-proxy.mjs   (listens on 127.0.0.1:8787)
import http from "node:http";
import { Readable } from "node:stream";
import { createRouter, memoryLimiter } from "./router.mjs";
import { createCaseFinder } from "./cases.mjs";

const PORT = Number(process.env.PORT || 8787);
const handle = createRouter({
  key: process.env.OTARI_API_KEY,
  upstream: process.env.UPSTREAM,
  origins: (process.env.SITE_ORIGINS || "http://localhost:8080,http://127.0.0.1:8080").split(","),
  maxTokens: Number(process.env.MAX_TOKENS || 900),
  limit: memoryLimiter(Number(process.env.PER_MINUTE || 30), Number(process.env.PER_DAY || 300)),
  cases: process.env.PANDEX_API_KEY ? createCaseFinder({ key: process.env.PANDEX_API_KEY }) : null,
  log: (level, ...parts) => (level === "error" ? console.error : console.log)(new Date().toISOString(), ...parts),
});

// A single failed request must never stop the proxy.
process.on("unhandledRejection", (e) => console.error(new Date().toISOString(), "unhandled", e?.message || e));

http
  .createServer(async (req, res) => {
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const request = new Request(`http://127.0.0.1:${PORT}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: hasBody ? Readable.toWeb(req) : undefined,
      duplex: hasBody ? "half" : undefined,
    });
    let response;
    try {
      response = await handle(request, req.socket.remoteAddress);
    } catch (e) {
      console.error(new Date().toISOString(), "handler", e?.message || e);
      response = new Response("The AI provider had a problem. Try again.", { status: 502 });
    }
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body) return res.end();
    try {
      for await (const c of response.body) res.write(c);
    } catch (e) {
      // The provider dropped the stream midway. End this reply; the proxy keeps serving.
      console.error(new Date().toISOString(), "stream cut", e.cause?.code || e.message);
    }
    res.end();
  })
  .listen(PORT, "127.0.0.1", () => console.log(`dev proxy on http://127.0.0.1:${PORT}/v1`));
