import type { Env } from "./types";
import { runIngest } from "./ingest";
import { loadStore } from "./store";
import { renderPage } from "./render";

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/" || (request.method !== "GET" && request.method !== "HEAD")) {
      return env.ASSETS.fetch(request);
    }
    const store = await loadStore(env);

    // First visit after deploy: fill the store now instead of waiting for the next cron tick.
    if (!store && !(await env.LEAKS.get("bootstrap"))) {
      await env.LEAKS.put("bootstrap", "1", { expirationTtl: 120 });
      ctx.waitUntil(runIngest(env).catch((e) => console.error("bootstrap failed", e)));
    }

    return new Response(renderPage(store, new Date(), url.origin), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=60, s-maxage=300",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      },
    });
  },

  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(runIngest(env));
  },
} satisfies ExportedHandler<Env>;
