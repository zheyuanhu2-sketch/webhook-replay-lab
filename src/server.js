import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const MAX_BODY_BYTES = 1_000_000;
const MAX_EVENTS = 100;

function json(response, statusCode, value) {
  const body = JSON.stringify(value);
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  response.end(body);
}

async function readBody(request) {
  const chunks = [];
  let bytes = 0;

  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) {
      const error = new Error("Request body exceeds 1 MB.");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  return Buffer.concat(chunks);
}

export function signPayload(body, secret) {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

export function verifySignature(body, signature, secret) {
  if (!secret) return true;
  if (!signature) return false;

  const expected = Buffer.from(signPayload(body, secret));
  const supplied = Buffer.from(signature);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function validateForwardUrl(value) {
  if (!value) return null;
  const parsed = new URL(value);
  if (!new Set(["http:", "https:"]).has(parsed.protocol)) {
    throw new Error("FORWARD_URL must use http or https.");
  }
  return parsed.toString();
}

async function forwardWithRetry({ fetchImpl, url, body, attempts = 3 }) {
  if (!url) return { status: "captured", attempts: 0, statusCode: null };

  let lastStatusCode = null;
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      lastStatusCode = response.status;
      if (response.ok || response.status < 500) {
        return {
          status: response.ok ? "delivered" : "rejected",
          attempts: attempt,
          statusCode: response.status,
        };
      }
    } catch (error) {
      lastError = error;
    }
  }

  return {
    status: "failed",
    attempts,
    statusCode: lastStatusCode,
    error: lastError?.message ?? null,
  };
}

export function createWebhookServer({
  secret = "",
  forwardUrl = "",
  fetchImpl = globalThis.fetch,
  now = () => new Date(),
} = {}) {
  const destination = validateForwardUrl(forwardUrl);
  const events = [];
  let sequence = 0;

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");

    if (request.method === "GET" && url.pathname === "/health") {
      return json(response, 200, { ok: true, forwarding: Boolean(destination) });
    }

    if (request.method === "GET" && url.pathname === "/events") {
      return json(response, 200, { events });
    }

    if (request.method !== "POST" || url.pathname !== "/webhooks") {
      return json(response, 404, { error: "Not found" });
    }

    try {
      const body = await readBody(request);
      const signature = request.headers["x-webhook-signature"];
      if (!verifySignature(body, signature, secret)) {
        return json(response, 401, { error: "Invalid webhook signature" });
      }

      let payload;
      try {
        payload = JSON.parse(body.toString("utf8"));
      } catch {
        return json(response, 400, { error: "Body must be valid JSON" });
      }

      const delivery = await forwardWithRetry({
        fetchImpl,
        url: destination,
        body,
      });
      const event = {
        id: String(++sequence),
        receivedAt: now().toISOString(),
        eventType: request.headers["x-event-type"] ?? "unknown",
        payload,
        delivery,
      };
      events.unshift(event);
      events.splice(MAX_EVENTS);

      return json(response, delivery.status === "failed" ? 502 : 202, event);
    } catch (error) {
      return json(response, error.statusCode ?? 500, { error: error.message });
    }
  });

  return server;
}

