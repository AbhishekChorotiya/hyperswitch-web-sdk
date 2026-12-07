// Mock Hyperswitch backend: just enough of the v1 API for the SDK, with payments kept in memory.
// The response bodies are copies of real backend responses (fixtures/). See README.md.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import express from "express";

export const MOCK_PUBLISHABLE_KEY = "pk_snd_0123456789abcdef0123456789abcdef"; // gitleaks:allow
export const MOCK_SECRET_KEY = "snd_mockPlaygroundSecretKey0001"; // gitleaks:allow
export const MOCK_PROFILE_ID = "pro_mockPlayground0001";

const sdkOrigin = "http://localhost:9050";

/** @param {string} name */
const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

const cards = {
  payment: fixture("payment-cards"),
  paymentMethods: fixture("payment-methods-cards"),
  sdkConfig: fixture("sdk-config-cards"),
  isExpired: false,
};

/** What a created payment looks like, picked with `metadata.mock_scenario`. */
const scenarios = {
  cards,
  full: {
    payment: fixture("payment-full"),
    paymentMethods: fixture("payment-methods-full"),
    sdkConfig: fixture("sdk-config-full"),
    isExpired: false,
  },
  succeeded: {
    payment: fixture("payment-succeeded"),
    paymentMethods: fixture("payment-methods-succeeded"),
    sdkConfig: fixture("sdk-config-cards"),
    isExpired: false,
  },
  expired: { ...cards, isExpired: true },
};

/**
 * @typedef {object} Payment
 * @property {string} id
 * @property {string} clientSecret
 * @property {keyof typeof scenarios} scenario
 * @property {number} amount
 * @property {string} currency
 * @property {string | null} customerId
 * @property {number} createdAt
 * @property {number} expiresAt
 */

/** @type {Map<string, Payment>} */
const payments = new Map();

/**
 * @param {{ id: string, clientSecret: string, scenario: keyof typeof scenarios, amount?: number,
 *   currency?: string, customerId?: string | null, sessionExpiry?: number }} input
 */
function addPayment({ id, clientSecret, scenario, amount, currency, customerId, sessionExpiry }) {
  const template = scenarios[scenario].payment;
  const createdAt = Date.now();
  payments.set(id, {
    id,
    clientSecret,
    scenario,
    amount: amount ?? template.amount,
    currency: currency ?? template.currency,
    customerId: customerId ?? template.customer_id,
    createdAt,
    expiresAt: createdAt + (sessionExpiry ?? 15 * 60) * 1000,
  });
}

// Fixed payments, for the page's "Fixed mock payment" list.
for (const clientSecret of [
  "pay_mock_cards_secret_Ab12Cd34Ef56Gh78Ij90",
  "pay_mock_full_secret_Zz9Yy8Xx7Ww6Vv5Uu4Tt",
  "pay_mock_succeeded_secret_Qq1Ww2Ee3Rr4Tt5Yy6",
  "pay_mock_expired_secret_Pp0Oo9Ii8Uu7Yy6Tt5",
]) {
  const id = clientSecret.split("_secret_")[0] ?? "";
  const scenario = /** @type {keyof typeof scenarios} */ (id.replace("pay_mock_", ""));
  addPayment({ id, clientSecret, scenario });
}

/** The fields every response shares, from the stored payment. @param {Payment} payment */
const paymentFields = (payment) => ({
  payment_id: payment.id,
  client_secret: payment.clientSecret,
  amount: payment.amount,
  currency: payment.currency,
  customer_id: payment.customerId,
  created: new Date(payment.createdAt).toISOString(),
  expires_on: new Date(payment.expiresAt).toISOString(),
});

/** E5 body. @param {Payment} payment */
const paymentBody = (payment) => ({
  ...structuredClone(scenarios[payment.scenario].payment),
  ...paymentFields(payment),
  net_amount: payment.amount,
});

/** E1 body. @param {Payment} payment */
function paymentMethodsBody(payment) {
  const body = structuredClone(scenarios[payment.scenario].paymentMethods);
  Object.assign(body.intent_data, paymentFields(payment));
  return body;
}

/** The backend's error envelope. @param {import("express").Response} res */
function fail(res, /** @type {number} */ status, /** @type {string} */ code, message = "") {
  res.status(status).json({ error: { type: "invalid_request", message, code } });
}

/**
 * The checks the backend makes for a browser call: publishable key, payment, client secret, expiry.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {string} paymentId
 */
function findPayment(req, res, paymentId) {
  if (req.get("api-key") !== MOCK_PUBLISHABLE_KEY) {
    return fail(res, 401, "IR_01", "API key not provided or invalid API key used");
  }
  const payment = payments.get(paymentId);
  if (payment === undefined)
    return fail(res, 404, "HE_02", "Payment does not exist in our records");
  if (req.query.client_secret !== payment.clientSecret) {
    return fail(
      res,
      400,
      "IR_09",
      "The client_secret provided does not match the client_secret associated with the Payment",
    );
  }
  if (scenarios[payment.scenario].isExpired || Date.now() > payment.expiresAt) {
    return fail(res, 400, "IR_08", "The provided client_secret has expired");
  }
  return payment;
}

const app = express();

// CORS for the SDK's controller frame, which makes the API calls.
app.use((req, res, next) => {
  if (req.get("origin") === sdkOrigin) res.set("Access-Control-Allow-Origin", sdkOrigin);
  if (req.method !== "OPTIONS") return next();
  res.set({
    "Access-Control-Allow-Methods": "GET, POST",
    "Access-Control-Allow-Headers": req.get("access-control-request-headers") ?? "",
  });
  res.sendStatus(204);
});

// Server-to-server create (the merchant server calls this with the secret key).
app.post("/payments", express.json(), (req, res) => {
  if (req.get("api-key") !== MOCK_SECRET_KEY) {
    return fail(res, 401, "IR_01", "API key not provided or invalid API key used");
  }
  const { amount, currency, customer_id, session_expiry, metadata } = req.body ?? {};
  if (amount === undefined) return fail(res, 400, "IR_04", "Missing required param: amount");
  if (currency === undefined) return fail(res, 400, "IR_04", "Missing required param: currency");
  const scenario = metadata?.mock_scenario ?? "cards";
  if (!Object.hasOwn(scenarios, scenario)) {
    return fail(
      res,
      422,
      "IR_06",
      `mock_scenario must be one of: ${Object.keys(scenarios).join(", ")}`,
    );
  }
  const id = `pay_${randomBytes(10).toString("hex")}`;
  const clientSecret = `${id}_secret_${randomBytes(10).toString("hex")}`;
  addPayment({
    id,
    clientSecret,
    scenario,
    amount,
    currency,
    customerId: customer_id,
    sessionExpiry: session_expiry,
  });
  res.json(paymentBody(/** @type {Payment} */ (payments.get(id))));
});

// E1: payment methods for the payment.
app.get("/payments/:id/client", (req, res) => {
  const payment = findPayment(req, res, req.params.id);
  if (payment) res.json(paymentMethodsBody(payment));
});

// E5: retrieve the payment.
app.get("/payments/:id", (req, res) => {
  const payment = findPayment(req, res, req.params.id);
  if (payment) res.json(paymentBody(payment));
});

// E2: SDK config. The payment comes from the client secret.
app.get("/v1/sdk/configs/:platform/sdk_config.json", (req, res) => {
  const paymentId = String(req.query.client_secret ?? "").split("_secret_")[0] ?? "";
  const payment = findPayment(req, res, paymentId);
  if (payment) res.json(scenarios[payment.scenario].sdkConfig);
});

app.use((_req, res) => {
  fail(res, 404, "IR_02", "Unrecognized request URL");
});

/** Starts the mock on loopback. */
export function startMockBackend(port = 9060) {
  app.listen(port, "localhost", () => {
    console.log(`mock backend: http://localhost:${port}`);
  });
}
