# Webhook Replay Lab

A compact Node.js service that receives JSON webhooks, optionally verifies an HMAC signature, forwards the event to a configured endpoint, retries transient failures, and exposes recent delivery results for debugging.

It deliberately uses only Node.js built-ins. That keeps the demo easy to audit and deploy.

## Features

- Constant-time HMAC-SHA256 signature verification.
- Configurable forwarding endpoint through `FORWARD_URL`.
- Retry handling for network errors and HTTP 5xx responses.
- One-megabyte request limit.
- In-memory delivery history capped at 100 events.
- Health and event-inspection endpoints.
- Tests with injected network behavior; the test suite makes no external calls.

## Run locally

```bash
WEBHOOK_SECRET=demo-secret \
FORWARD_URL=https://example.com/webhook-target \
npm start
```

Windows PowerShell:

```powershell
$env:WEBHOOK_SECRET='demo-secret'
$env:FORWARD_URL='https://example.com/webhook-target'
npm start
```

Endpoints:

- `GET /health`
- `GET /events`
- `POST /webhooks`

The signature header format is `sha256=<hex digest>` over the exact request body.

## Test

```bash
npm test
```

## Client-friendly extension ideas

- Persist events in PostgreSQL or SQLite.
- Add a replay button and small dashboard.
- Support Stripe, GitHub, Shopify, or custom signature formats.
- Add dead-letter queues and delivery alerts.

