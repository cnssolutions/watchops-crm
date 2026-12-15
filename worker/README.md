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

### Provider event retries

The CRM applies each event in steps (send status, suppression, reply status, agent task) and records each finished step. If a step fails, the CRM returns 500, the worker returns 502, and the provider retries. The retry skips finished steps and resumes at the first unfinished one. Each step also checks current state first, so re-running it writes nothing new. `test/event-retry.test.js` covers an opt-out that fails once: the retry suppresses the contact with no duplicate records.

The worker returns 422 (stop retrying) only when the CRM rejects the event as unusable (400, 404, 409, 422). Auth errors, rate limits, and 5xx responses return 502 so the provider keeps retrying.

### Website seller intake (CRM)

`POST /api/public-routes/events/seller` accepts `quote_requested` only in this first release. Offers, inspections, and payouts are updated by staff in the CRM. The route checks an HMAC-SHA256 signature (`x-signature`) made with `SELLER_EVENTS_SECRET`. The website's backend must compute that signature on the server. The secret must never reach a browser, so forms that post directly from the page won't work. A retry reuses the same quote id, so a failure partway through never creates a second quote.

### Tests and smoke

- `test/contract.test.js`: one synthetic queued send through a fake CRM with the CRM's validation rules: pending, mock provider, result update, signed event callback.
- `test/event-retry.test.js`: partial failures and retries against an in-memory CRM store.
- `test/scoped-mock-test.test.js`: the pre-launch mock test. It uses one fake contact and one test send, with `ALLOWED_SEND_IDS` limited to that send. The test checks that sending is off by default, that only the test send is sent and reported, that other queued sends are untouched, and that the test send's delivered event changes only that send and the fake contact. It runs the current CRM logic (`src/lib/worker-events.js`) against an in-memory store. It does not reach the live Base44 app.

### Live sending switch

Sending is off by default. The cron does nothing unless `SENDING_ENABLED` is exactly `true`. `ALLOWED_SEND_IDS` is an optional comma-separated allowlist. When set, the worker sends only those ids and leaves all other queued sends alone. Keep sending off until the mock test passes and you approve live sending.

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
| `SENDING_ENABLED` | Live sending switch; must be exactly `true` to send | `false` |
| `ALLOWED_SEND_IDS` | Comma-separated send ids the worker may send; empty means no allowlist | empty |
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
