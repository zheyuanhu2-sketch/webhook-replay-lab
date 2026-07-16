import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";

import { createWebhookServer, signPayload } from "../src/server.js";

async function startServer(options = {}) {
  const server = createWebhookServer(options);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

test("captures a valid signed webhook", async (context) => {
  const secret = "test-secret";
  const body = JSON.stringify({ orderId: "order_123" });
  const { server, baseUrl } = await startServer({ secret });
  context.after(() => server.close());

  const response = await fetch(`${baseUrl}/webhooks`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-event-type": "order.created",
      "x-webhook-signature": signPayload(body, secret),
    },
    body,
  });
  const event = await response.json();

  assert.equal(response.status, 202);
  assert.equal(event.eventType, "order.created");
  assert.equal(event.delivery.status, "captured");
});

test("rejects an invalid signature", async (context) => {
  const { server, baseUrl } = await startServer({ secret: "test-secret" });
  context.after(() => server.close());

  const response = await fetch(`${baseUrl}/webhooks`, {
    method: "POST",
    headers: { "x-webhook-signature": "sha256=wrong" },
    body: JSON.stringify({ ok: true }),
  });

  assert.equal(response.status, 401);
});

test("retries a transient forwarding failure", async (context) => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return { ok: calls === 3, status: calls === 3 ? 204 : 503 };
  };
  const { server, baseUrl } = await startServer({
    forwardUrl: "https://example.com/hooks",
    fetchImpl,
  });
  context.after(() => server.close());

  const response = await fetch(`${baseUrl}/webhooks`, {
    method: "POST",
    body: JSON.stringify({ ok: true }),
  });
  const event = await response.json();

  assert.equal(response.status, 202);
  assert.equal(calls, 3);
  assert.equal(event.delivery.status, "delivered");
  assert.equal(event.delivery.attempts, 3);
});

test("exposes a health endpoint", async (context) => {
  const { server, baseUrl } = await startServer();
  context.after(() => server.close());

  const response = await fetch(`${baseUrl}/health`);
  assert.deepEqual(await response.json(), { ok: true, forwarding: false });
});

