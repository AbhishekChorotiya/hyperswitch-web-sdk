// Mock Hyperswitch backend: just enough of the v1 API for the SDK, with payments kept in memory.
// Responses are real sandbox responses recorded by capture.js (fixtures/). See README.md.
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

import express from "express";

export const MOCK_PUBLISHABLE_KEY = "pk_snd_0123456789abcdef0123456789abcdef"; // gitleaks:allow
export const MOCK_SECRET_KEY = "snd_mockPlaygroundSecretKey0001"; // gitleaks:allow
export const MOCK_PROFILE_ID = "pro_mockPlayground0001";
export const MOCK_MERCHANT_ID = "merchant_mock_0001";
export const MOCK_ORGANIZATION_ID = "org_mockOrganization01";

const sdkOrigin = "http://localhost:9050";
const fixtures = new URL("./fixtures/", import.meta.url);

/** @param {string} path @returns {any} */
const readJson = (path) => JSON.parse(readFileSync(new URL(path, fixtures), "utf8"));

/**
 * One recorded sandbox payment: the response of each call, as `{ status, body }`.
 * @typedef {{ status: number, body: any }} Recorded
 * @typedef {{ payment: Recorded, paymentMethods: Recorded, sessionTokens: Recorded,
 *   sdkConfig: Recorded }} Scenario
 */

/** Recorded scenarios by name, loaded by `startMockBackend`. @type {Record<string, Scenario>} */
const scenarios = {};

function loadScenarios() {
  for (const entry of readdirSync(fixtures, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    scenarios[entry.name] = {
      payment: readJson(`${entry.name}/payment.json`),
      paymentMethods: readJson(`${entry.name}/payment-methods.json`),
      sessionTokens: readJson(`${entry.name}/session-tokens.json`),
      sdkConfig: readJson(readJson(`${entry.name}/sdk-config.json`).file),
    };
  }
  // Fixed payments, one per scenario, plus an expired one.
  for (const scenario of Object.keys(scenarios)) {
    const id = `pay_mock_${scenario.replaceAll("-", "_")}`;
    addPayment({ id, clientSecret: `${id}_secret_MockSecret`, scenario });
  }
  addPayment({
    id: "pay_mock_expired",
    clientSecret: "pay_mock_expired_secret_MockSecret",
    scenario: "cards",
    isExpired: true,
  });
}
/** Not recorded: the backend's answer once the client secret has expired. */
const expired = { status: 400, body: errorBody("IR_08", "The provided client_secret has expired") };

/**
 * @typedef {object} Payment
 * @property {string} id
 * @property {string} clientSecret
 * @property {string} scenario
 * @property {boolean} isExpired
 * @property {number} amount
 * @property {string} currency
 * @property {string | null} customerId
 * @property {number} createdAt
 * @property {number} expiresAt
 */

/** @type {Map<string, Payment>} */
const payments = new Map();

/**
 * @param {{ id: string, clientSecret: string, scenario: string, isExpired?: boolean,
 *   amount?: number, currency?: string, customerId?: string, sessionExpiry?: number }} input
 */
function addPayment({ id, clientSecret, scenario, isExpired = false, ...input }) {
  const recorded = /** @type {Scenario} */ (scenarios[scenario]).payment.body;
  const createdAt = Date.now();
  payments.set(id, {
    id,
    clientSecret,
    scenario,
    isExpired,
    amount: input.amount ?? recorded.amount,
    currency: input.currency ?? recorded.currency,
    customerId: input.customerId ?? recorded.customer_id,
    createdAt,
    expiresAt: createdAt + (input.sessionExpiry ?? 15 * 60) * 1000,
  });
}

/** The values a recorded body gets from the stored payment. @param {Payment} payment */
const paymentFields = (payment) => ({
  payment_id: payment.id,
  client_secret: payment.clientSecret,
  amount: payment.amount,
  currency: payment.currency,
  customer_id: payment.customerId,
});

/**
 * A recorded response, with this payment's values. Only the top level and `intent_data` are
 * updated; amounts inside wallet session data keep the recorded values.
 * @param {Recorded} recorded
 * @param {Payment} payment
 */
function respond(recorded, payment) {
  const body = structuredClone(recorded.body);
  if (recorded.status !== 200) return { status: recorded.status, body };
  const fields = paymentFields(payment);
  for (const [key, value] of Object.entries(fields)) if (key in body) body[key] = value;
  if ("net_amount" in body) body.net_amount = payment.amount;
  if ("expires_on" in body) body.expires_on = new Date(payment.expiresAt).toISOString();
  if (body.intent_data) Object.assign(body.intent_data, fields);
  return { status: recorded.status, body };
}

/** The backend's error envelope. @param {string} code @param {string} message */
function errorBody(code, message) {
  return { error: { type: "invalid_request", message, code } };
}

/** @param {import("express").Response} res @param {number} status @param {string} code */
function fail(res, status, code, message = "") {
  res.status(status).json(errorBody(code, message));
}

/**
 * The checks the backend makes for a browser call: publishable key, payment, client secret.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {string} paymentId
 * @param {unknown} clientSecret
 */
function findPayment(req, res, paymentId, clientSecret) {
  if (req.get("api-key") !== MOCK_PUBLISHABLE_KEY) {
    return fail(res, 401, "IR_01", "API key not provided or invalid API key used");
  }
  const payment = payments.get(paymentId);
  if (payment === undefined) {
    return fail(res, 404, "HE_02", "Payment does not exist in our records");
  }
  if (clientSecret !== payment.clientSecret) {
    const message =
      "The client_secret provided does not match the client_secret associated with the Payment";
    return fail(res, 400, "IR_09", message);
  }
  return payment;
}

/** @param {Payment} payment */
const isExpired = (payment) => payment.isExpired || Date.now() > payment.expiresAt;

/**
 * Sends a recorded response for a browser call.
 * @param {import("express").Response} res
 * @param {Payment | undefined} payment
 * @param {keyof Scenario} call
 */
function send(res, payment, call) {
  if (payment === undefined) return;
  const recorded = /** @type {Scenario} */ (scenarios[payment.scenario])[call];
  const { status, body } = isExpired(payment) ? expired : respond(recorded, payment);
  res.status(status).json(body);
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
app.use(express.json());

// Server-to-server create (the merchant server calls this with the secret key).
app.post("/payments", (req, res) => {
  if (req.get("api-key") !== MOCK_SECRET_KEY) {
    return fail(res, 401, "IR_01", "API key not provided or invalid API key used");
  }
  const { amount, currency, customer_id, session_expiry, metadata } = req.body ?? {};
  if (amount === undefined) return fail(res, 400, "IR_04", "Missing required param: amount");
  if (currency === undefined) return fail(res, 400, "IR_04", "Missing required param: currency");
  const requested = metadata?.mock_scenario ?? "cards";
  const isExpiredScenario = requested === "expired";
  const scenario = isExpiredScenario ? "cards" : requested;
  if (!Object.hasOwn(scenarios, scenario)) {
    const names = [...Object.keys(scenarios), "expired"].join(", ");
    return fail(res, 422, "IR_06", `mock_scenario must be one of: ${names}`);
  }
  const id = `pay_${randomBytes(10).toString("hex")}`;
  const clientSecret = `${id}_secret_${randomBytes(10).toString("hex")}`;
  addPayment({
    id,
    clientSecret,
    scenario,
    isExpired: isExpiredScenario,
    amount,
    currency,
    customerId: customer_id,
    sessionExpiry: session_expiry,
  });
  const payment = /** @type {Payment} */ (payments.get(id));
  res.json(respond(/** @type {Scenario} */ (scenarios[scenario]).payment, payment).body);
});

// Wallet session tokens (Apple Pay, Google Pay, PayPal).
app.post("/payments/session_tokens", (req, res) => {
  const { payment_id: paymentId, client_secret: clientSecret } = req.body ?? {};
  send(res, findPayment(req, res, String(paymentId), clientSecret), "sessionTokens");
});

// E2: SDK config. The payment comes from the client secret.
app.get("/v1/sdk/configs/:platform/sdk_config.json", (req, res) => {
  const clientSecret = String(req.query.client_secret ?? "");
  const paymentId = clientSecret.split("_secret_")[0] ?? "";
  send(res, findPayment(req, res, paymentId, clientSecret), "sdkConfig");
});

// E1: payment methods for the payment.
app.get("/payments/:id/client", (req, res) => {
  send(res, findPayment(req, res, req.params.id, req.query.client_secret), "paymentMethods");
});

// E5: retrieve the payment.
app.get("/payments/:id", (req, res) => {
  send(res, findPayment(req, res, req.params.id, req.query.client_secret), "payment");
});

app.use((_req, res) => {
  fail(res, 404, "IR_02", "Unrecognized request URL");
});

/** Starts the mock on loopback. */
export function startMockBackend(port = 9060) {
  loadScenarios();
  app.listen(port, "localhost", () => {
    console.log(`mock backend: http://localhost:${port}`);
  });
}
