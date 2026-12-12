// The playground's merchant server: serves the page, the mock backend, and the /api/* merchant routes.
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

interface CreatePaymentRequest {
  backend?: string;
  scenario?: string;
  amount?: number;
  currency?: string;
  authenticationType?: string;
  customerId?: string;
  sessionExpiry?: number;
}

const seedCustomerId = "playground_customer";
// Sandbox test card, as in capture.ts.
const seedCard = {
  card_number: "4242424242424242", // gitleaks:allow
  card_exp_month: "12",
  card_exp_year: "2030",
  card_holder_name: "Test Customer",
  card_cvc: "123",
};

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

app.get("/api/backends", (req, res) => {
  const list = [...backends].map(([name, backend]) => [
    name,
    { publishableKey: backend.publishableKey, apiBaseUrl: backend.serverUrl },
  ]);
  res.json(Object.fromEntries(list));
});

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

// Seeds one saved card for the playground customer, using capture.ts's ensureSavedCard() recipe.
// SECURITY: sandbox only (the mock has its own saved-card fixtures); no config or upstream body reaches the log.
app.post("/api/saved-card/seed", async (req, res) => {
  // SECURITY: only the playground page may trigger this; another site open in the browser cannot.
  const requestOrigin = req.headers.origin;
  if (requestOrigin !== undefined && requestOrigin !== origin) {
    res.status(403).json({ error: { message: "cross-origin request refused" } });
    return;
  }
  const backend = backends.get("sandbox");
  if (backend === undefined) {
    res.status(400).json({ error: { message: "the sandbox backend is not configured" } });
    return;
  }
  const headers = { "Content-Type": "application/json", "api-key": backend.secretKey };
  const listed = await fetch(`${backend.serverUrl}/customers/${seedCustomerId}/payment_methods`, {
    headers,
  });
  if (listed.ok) {
    const { customer_payment_methods: saved = [] } = (await listed.json()) as {
      customer_payment_methods?: unknown[];
    };
    if (saved.length > 0) {
      res.json({ seeded: false, savedCount: saved.length });
      return;
    }
  }
  const response = await fetch(`${backend.serverUrl}/payments`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      amount: 100,
      currency: "USD",
      confirm: true,
      profile_id: backend.profileId,
      customer_id: seedCustomerId,
      setup_future_usage: "on_session",
      customer_acceptance: {
        acceptance_type: "online",
        online: { ip_address: "127.0.0.1", user_agent: req.get("user-agent") ?? "playground" },
      },
      payment_method: "card",
      payment_method_type: "credit",
      payment_method_data: { card: seedCard },
      capture_method: "automatic",
      return_url: `${origin}/`,
      description: "OpenPurchase playground",
    }),
  });
  if (!response.ok) {
    res.status(502).json({ error: { message: `seeding failed: ${response.status}` } });
    return;
  }
  res.json({ seeded: true });
});

app.use(mockBackend());

if (process.argv.includes("--prod")) {
  app.use(express.static(fileURLToPath(new URL("../dist", import.meta.url))));
} else {
  const vite = await createServer({ root, server: { middlewareMode: true } });
  app.use(vite.middlewares);
}

// The mock ACS and 3DS method pages are served from this loopback host: another origin than `localhost`.
app.listen(port, "127.0.0.1");
app.listen(port, "localhost", () => {
  const names = [...backends.keys()].join(", ");
  console.log(`playground: ${origin} (backends: ${names})`);
});
