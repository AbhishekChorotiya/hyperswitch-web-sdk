// The playground server, like the ReScript demo's server.js. One origin, three parts:
//   /api/...              merchant API: creates payments with a secret key (mock or sandbox)
//   /payments, /v1/...    mock Hyperswitch backend (mock-backend.ts)
//   everything else       the page, through Vite (hot reload), or from dist/ with --prod
//
//   node server/server.ts [--prod]
//
// Sandbox credentials come from apps/playground/.env (see .env.example).
// SECURITY: secret keys stay in this process; the page only gets publishable keys.
import { fileURLToPath } from "node:url";

import express from "express";
import { createServer } from "vite";

import type { Body } from "./mock-backend.ts";
import {
  MOCK_PROFILE_ID,
  MOCK_PUBLISHABLE_KEY,
  MOCK_SECRET_KEY,
  mockBackend,
} from "./mock-backend.ts";

interface Backend {
  readonly serverUrl: string;
  readonly publishableKey: string;
  readonly secretKey: string;
  readonly profileId: string;
}

/** What the page sends to create a payment (`src/merchant-api.ts`). */
interface CreatePaymentRequest {
  backend?: string;
  scenario?: string;
  amount?: number;
  currency?: string;
  authenticationType?: string;
  customerId?: string;
  sessionExpiry?: number;
}

const port = 5252;
const origin = `http://localhost:${port}`;
const root = fileURLToPath(new URL("..", import.meta.url));

try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch {
  // No .env: the mock backend only.
}

const backends = new Map<string, Backend>([
  [
    "mock",
    {
      serverUrl: origin,
      publishableKey: MOCK_PUBLISHABLE_KEY,
      secretKey: MOCK_SECRET_KEY,
      profileId: MOCK_PROFILE_ID,
    },
  ],
]);
const {
  HYPERSWITCH_PUBLISHABLE_KEY: publishableKey,
  HYPERSWITCH_SECRET_KEY: secretKey,
  PROFILE_ID: profileId,
  HYPERSWITCH_SERVER_URL: serverUrl = "https://sandbox.hyperswitch.io",
} = process.env;
if (publishableKey && secretKey && profileId) {
  backends.set("sandbox", { serverUrl, publishableKey, secretKey, profileId });
}

const app = express();

// Which backends work, with what the page needs for each.
app.get("/api/backends", (req, res) => {
  const list = [...backends].map(([name, backend]) => [
    name,
    { publishableKey: backend.publishableKey, apiBaseUrl: backend.serverUrl },
  ]);
  res.json(Object.fromEntries(list));
});

// Creates a payment, as a merchant backend does before showing the checkout.
app.post("/api/payments", express.json(), async (req, res) => {
  const input = (req.body ?? {}) as CreatePaymentRequest;
  const name = input.backend ?? "mock";
  const backend = backends.get(name);
  if (backend === undefined) {
    res.status(400).json({ error: { message: `backend not available: ${name}` } });
    return;
  }
  const response = await fetch(`${backend.serverUrl}/payments`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": backend.secretKey },
    body: JSON.stringify({
      amount: input.amount,
      currency: input.currency,
      confirm: false,
      profile_id: backend.profileId,
      authentication_type: input.authenticationType,
      customer_id: input.customerId === "" ? undefined : input.customerId,
      session_expiry: input.sessionExpiry,
      metadata: name === "mock" ? { mock_scenario: input.scenario } : undefined,
      return_url: `${origin}/`,
    }),
  });
  const payment = (await response.json()) as Body;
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

app.use(mockBackend());

if (process.argv.includes("--prod")) {
  app.use(express.static(fileURLToPath(new URL("../dist", import.meta.url))));
} else {
  const vite = await createServer({ root, server: { middlewareMode: true } });
  app.use(vite.middlewares);
}

app.listen(port, "localhost", () => {
  const names = [...backends.keys()].join(", ");
  console.log(`playground: ${origin} (backends: ${names})`);
});
