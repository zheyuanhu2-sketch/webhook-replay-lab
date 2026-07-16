import { createWebhookServer } from "./server.js";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const server = createWebhookServer({
  secret: process.env.WEBHOOK_SECRET ?? "",
  forwardUrl: process.env.FORWARD_URL ?? "",
});

server.listen(port, () => {
  console.log(`Webhook Replay Lab listening on http://localhost:${port}`);
});

