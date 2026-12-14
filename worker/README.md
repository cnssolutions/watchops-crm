# Watch Offer sending worker

A Cloudflare Worker that sends approved marketing email and forwards provider events back to the Base44 CRM. The CRM (the app at the repo root) owns the data and approvals. This worker owns delivery.

## What it does

- **Cron (every 5 minutes):** calls `GET /api/worker/sends/pending` on Base44, delivers each send through the selected provider, and reports each result to `POST /api/worker/sends/{id}/result`.
- **Webhook:** `POST /webhooks/provider` verifies the provider's HMAC-SHA256 signature in the `x-signature` header, normalizes the event, and forwards it to `POST /api/worker/events`.
- **Safety:** suppressed or invalid addresses are never sent. A per-run cap limits volume. A run of transient failures stops the cycle early. Each send carries an idempotency key.

Only the `mock` provider exists today. It sends nothing. Real providers are added once they are chosen and their keys are set.

## Local development

```bash
cd worker
npm install
npm test          # runs the unit tests, no network access needed
npm run dev       # local dev server
```

## Configuration

Non-secret settings live in `wrangler.jsonc` under `vars`:

| Name | Purpose | Default |
| --- | --- | --- |
| `BASE44_API_URL` | Base address of the CRM app, https only | empty (required) |
| `PROVIDER` | Provider adapter to use | `mock` |
| `MAX_PER_RUN` | Maximum sends per cron run (1–1000) | `100` |
| `MAX_CONSECUTIVE_FAILURES` | Transient failures in a row before the run stops | `5` |

Secrets are set with Wrangler and are never written to the repo:

```bash
npx wrangler secret put WORKER_API_TOKEN
npx wrangler secret put PROVIDER_WEBHOOK_SECRET
```

`WORKER_API_TOKEN` must match the token the CRM expects on `/api/worker/*`. `PROVIDER_WEBHOOK_SECRET` is issued by the provider when webhooks are set up.

## Deploy

```bash
npm run deploy
```

Deploy only after the unit tests pass and the CRM endpoints are live. Test with the mock provider first.

## Layout

- `src/index.js`: Worker entry point (fetch and scheduled handlers)
- `src/sendCycle.js`: the send loop, with caps and back-off
- `src/webhook.js`: signed webhook intake and event normalization
- `src/base44Client.js`: calls to the CRM worker API
- `src/providers/`: provider adapters (`mock` today)
- `test/`: unit tests for signatures, webhooks, and the send cycle

Keep this folder plain JavaScript, matching the rest of the repo.
