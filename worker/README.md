# Watch Offer sending worker

A Cloudflare Worker that sends approved marketing email and forwards provider events back to the Base44 CRM. The CRM (the app at the repo root) owns the data and approvals. This worker owns delivery.

## What it does

- **Cron (every 5 minutes):** pulls approved, queued sends from the CRM (`GET /api/public-routes/worker/sends/pending`, following `next_cursor` in pages of up to 200), delivers each through the selected provider, and reports each result to `POST /api/public-routes/worker/sends/{id}/result`.
- **Webhook:** `POST /webhooks/provider` verifies the provider's HMAC-SHA256 signature in the `x-signature` header, builds a snake_case event, and forwards it to `POST /api/public-routes/worker/events`.
- **Safety:** suppressed or invalid addresses are never sent. A per-run cap limits volume. Permanent failures are reported as `failed`. Transient failures are not reported, so the send stays queued for the next run. A run of transient failures stops the cycle early. Every send carries an idempotency key (`send:{id}`).

## Contract with the CRM

The worker and the CRM agree on these routes. The CRM side lives in `src/routes/api/public-routes/worker/`.

| Route | Auth | Worker sends / reads |
| --- | --- | --- |
| `GET …/sends/pending?limit&cursor` | bearer `WORKER_API_TOKEN` | reads `data[]`, `next_cursor`, `has_more`; each item has `id`, `brand`, `contact.email`, `message.subject`, `message.body` |
| `POST …/sends/{id}/result` | bearer | `status` (`sent`, `failed`, `bounced`), `provider`, `provider_message_id`, `sent_at` |
| `POST …/events` | bearer | `idempotency_key`, `type`, `send_id`, `provider_message_id`, `positive` |

The CRM's routes sit under `/api/public-routes/`, so they stay reachable when the app is set to private. They check the worker's bearer token, not a user login.

The CRM does not return a From address, so the worker maps each brand slug to a sender using the `SENDERS` setting.

`test/contract.test.js` runs one synthetic queued send through a fake CRM with the same paths and validation rules: pending, mock provider, result update, and signed event callback. A live smoke test against a staging CRM is still pending.

## Local development

```bash
cd worker
npm install
npm test          # unit and contract tests, no network access needed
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
| `SENDERS` | JSON map of brand slug to sender, for example `{"watch-offer": "The Watch Offer <offers@example.com>"}` | empty |

Secrets are set with Wrangler and are never written to the repo:

```bash
npx wrangler secret put WORKER_API_TOKEN
npx wrangler secret put PROVIDER_WEBHOOK_SECRET
```

`WORKER_API_TOKEN` must be the same value in the CRM and in the worker. `PROVIDER_WEBHOOK_SECRET` is issued by the provider when webhooks are set up, and it's used only by the worker.

## Deploy

```bash
npm run deploy
```

Deploy only after the unit and contract tests pass, the CRM is live, and a staging smoke test has passed. Start with the mock provider.

## Layout

- `src/index.js`: Worker entry point (fetch and scheduled handlers)
- `src/sendCycle.js`: the send loop, with paging, caps, and back-off
- `src/webhook.js`: signed webhook intake and event normalization
- `src/base44Client.js`: calls to the CRM worker API
- `src/config.js`, `src/email.js`: settings, sender validation, and address checks
- `src/providers/`: provider adapters (`mock` today)
- `test/`: unit tests for signatures, webhooks, and the send cycle, plus the contract test

Keep this folder plain JavaScript, matching the rest of the repo.
