import { json } from "./json.js";
import { runSendCycle } from "./sendCycle.js";
import { handleProviderWebhook } from "./webhook.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true });
    }

    if (request.method === "POST" && url.pathname === "/webhooks/provider") {
      return handleProviderWebhook(request, env);
    }

    return json({ error: "not_found" }, 404);
  },

  // Cron trigger: pull approved sends from Base44 and deliver them.
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      runSendCycle(env).catch((err) => {
        // Log the error class only. Never log request headers or secrets.
        console.error("send cycle failed", err?.name ?? "Error");
      }),
    );
  },
};
