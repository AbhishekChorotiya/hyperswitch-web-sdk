// The playground's merchant server, like the ReScript demo's server.js: serves the page and creates
// payments with a secret key, on the mock backend or on the Hyperswitch sandbox.
//
//   node server/server.js          page through Vite (hot reload)
//   node server/server.js --prod   page from dist/ (run `pnpm build` first)
//
// Sandbox credentials come from apps/playground/.env (see .env.example).
// SECURITY: secret keys stay in this process; the page only gets publishable keys.
import { fileURLToPath } from "node:url";

import express from "express";
import { createServer } from "vite";

import {
  MOCK_PROFILE_ID,
  MOCK_PUBLISHABLE_KEY,
  MOCK_SECRET_KEY,
  startMockBackend,
} from "../mock-server/server.js";

const port = 5252;
const mockUrl = "http://localhost:9060";
const root = fileURLToPath(new URL("..", import.meta.url));

try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch {
  // No .env: the mock backend only.
}

const backends = new Map([
  [
    "mock",
    {
      serverUrl: mockUrl,
      publishableKey: MOCK_PUBLISHABLE_KEY,
      secretKey: MOCK_SECRET_KEY,
      profileId: MOCK_PROFILE_ID,
    },
  ],
]);
const env = process.env;
if (env.HYPERSWITCH_PUBLISHABLE_KEY && env.HYPERSWITCH_SECRET_KEY && env.PROFILE_ID) {
  backends.set("sandbox", {
    serverUrl: env.HYPERSWITCH_SERVER_URL ?? "https://sandbox.hyperswitch.io",
    publishableKey: env.HYPERSWITCH_PUBLISHABLE_KEY,
    secretKey: env.HYPERSWITCH_SECRET_KEY,
    profileId: env.PROFILE_ID,
  });
}

const app = express();

// Which backends work, with what the page needs for each.
app.get("/api/backends", (_req, res) => {
  const list = [...backends].map(([name, backend]) => [
    name,
    { publishableKey: backend.publishableKey, apiBaseUrl: backend.serverUrl },
  ]);
  res.json(Object.fromEntries(list));
});

// Creates a payment, as a merchant backend does before showing the checkout.
app.post("/api/payments", express.json(), async (req, res) => {
  const {
    backend: name = "mock",
    scenario,
    amount,
    currency,
    authenticationType,
    customerId,
    sessionExpiry,
  } = req.body ?? {};
  const backend = backends.get(name);
  if (backend === undefined) {
    res.status(400).json({ error: { message: `backend not available: ${name}` } });
    return;
  }
  const response = await fetch(`${backend.serverUrl}/payments`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": backend.secretKey },
    body: JSON.stringify({
      amount,
      currency,
      confirm: false,
      profile_id: backend.profileId,
      authentication_type: authenticationType,
      customer_id: customerId || undefined,
      session_expiry: sessionExpiry,
      metadata: name === "mock" ? { mock_scenario: scenario } : undefined,
      return_url: `http://localhost:${port}/`,
    }),
  });
  const payment = await response.json();
  if (!response.ok) {
    res.status(response.status).json(payment);
    return;
  }
  res.json({
    paymentId: payment.payment_id,
    clientSecret: payment.client_secret,
    status: payment.status,
    amount: payment.amount,
    currency: payment.currency,
    publishableKey: backend.publishableKey,
    apiBaseUrl: backend.serverUrl,
  });
});

if (process.argv.includes("--prod")) {
  app.use(express.static(fileURLToPath(new URL("../dist", import.meta.url))));
} else {
  const vite = await createServer({ root, server: { middlewareMode: true } });
  app.use(vite.middlewares);
}

startMockBackend();
app.listen(port, "localhost", () => {
  console.log(
    `playground: http://localhost:${port} (backends: ${[...backends.keys()].join(", ")})`,
  );
});
