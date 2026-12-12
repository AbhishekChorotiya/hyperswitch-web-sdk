// Mock Hyperswitch backend: minimal v1 API for the SDK, backed by fixtures recorded by capture.ts.
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

import express from "express";
import type { Request, Response } from "express";

import { acsPage, methodPage, pollStatusPage, redirectFramePage } from "./mock-pages.ts";

export const MOCK_PUBLISHABLE_KEY = "pk_snd_0123456789abcdef0123456789abcdef"; // gitleaks:allow
export const MOCK_SECRET_KEY = "snd_mockPlaygroundSecretKey0001"; // gitleaks:allow
export const MOCK_PROFILE_ID = "pro_mockPlayground0001";
export const MOCK_MERCHANT_ID = "merchant_mock_0001";
export const MOCK_ORGANIZATION_ID = "org_mockOrganization01";

const sdkOrigin = "http://localhost:9050";
const playgroundOrigin = "http://localhost:5252";
// The same server reached through another host name: a different origin, so the ACS and 3DS method pages are really cross-origin.
const acsOrigin = "http://127.0.0.1:5252";
const ddcModes = ["ddc", "ddc-required", "ddc-timeout"];
const threeDsInvokeModes = [
  "three-ds-invoke-frictionless",
  "three-ds-invoke-challenge",
  // Negative: the ACS page posts poll_status itself.
  "three-ds-invoke-acs-poll",
];
// Scenarios that reuse a recorded fixture and only differ in the confirm outcome.
const cardsModes = [...ddcModes, ...threeDsInvokeModes, "hidden-iframe", "iframe-redirect"];
const fixtureOfScenario = (scenario: string): string =>
  cardsModes.includes(scenario) ? "cards" : scenario;
const fixtures = new URL("./fixtures/", import.meta.url);

// Only the fields the mock and capture.ts read or change are typed.
export interface Body {
  [field: string]: unknown;
  payment_id?: string;
  client_secret?: string;
  merchant_id?: string;
  status?: string;
  amount?: number;
  net_amount?: number;
  currency?: string;
  customer_id?: string | null;
  expires_on?: string;
  intent_data?: Record<string, unknown>;
  context_used?: { organization_id?: string };
}

export interface Recorded {
  readonly status: number;
  readonly body: Body;
}

interface Scenario {
  readonly payment: Recorded;
  readonly paymentMethods: Recorded;
  readonly sessionTokens: Recorded;
  readonly sdkConfig: Recorded;
}

interface Payment {
  readonly id: string;
  readonly clientSecret: string;
  readonly scenario: string;
  readonly isExpired: boolean;
  readonly amount: number;
  readonly currency: string;
  readonly customerId: string | null;
  readonly expiresAt: number;
  // The confirm body's return_url wins over the fixture's.
  returnUrl?: string;
  // Set by a confirm; retrieve then reports the same outcome.
  confirmed?: Outcome;
}

interface Outcome {
  readonly status: string;
  readonly next_action?: Record<string, unknown>;
  readonly is_iframe_redirection_enabled?: boolean;
  readonly error_code?: string;
  readonly error_message?: string;
}

// What a poll reports once it completes; each poll is started by a backend page.
interface Poll {
  readonly payment: Payment;
  readonly outcome: Outcome;
  hits: number;
}

interface NewPayment {
  readonly id: string;
  readonly clientSecret: string;
  readonly scenario: string;
  readonly isExpired?: boolean;
  readonly amount?: number | undefined;
  readonly currency?: string | undefined;
  readonly customerId?: string | undefined;
  readonly sessionExpiry?: number | undefined;
  readonly returnUrl?: string | undefined;
}

const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, fixtures), "utf8"));
const readRecorded = (path: string): Recorded => readJson(path) as Recorded;

const scenarios = new Map<string, Scenario>();
const payments = new Map<string, Payment>();
const polls = new Map<string, Poll>();
// The first E8 calls answer pending, so the SDK really polls.
const pendingPolls = 1;

const expired: Recorded = {
  status: 400,
  body: errorBody("IR_08", "The provided client_secret has expired"),
};

function loadScenarios(): void {
  for (const entry of readdirSync(fixtures, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const name = entry.name;
    scenarios.set(name, {
      payment: readRecorded(`${name}/payment.json`),
      paymentMethods: readRecorded(`${name}/payment-methods.json`),
      sessionTokens: readRecorded(`${name}/session-tokens.json`),
      // Large and shared between scenarios: the file names the stored config.
      sdkConfig: readRecorded((readJson(`${name}/sdk-config.json`) as { file: string }).file),
    });
  }
  for (const scenario of scenarios.keys()) {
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

function scenarioOf(name: string): Scenario {
  const scenario = scenarios.get(name);
  if (scenario === undefined) throw new Error(`no recorded scenario: ${name}`);
  return scenario;
}

function addPayment(input: NewPayment): Payment {
  const recorded = scenarioOf(fixtureOfScenario(input.scenario)).payment.body;
  const payment: Payment = {
    ...(input.returnUrl !== undefined && { returnUrl: input.returnUrl }),
    id: input.id,
    clientSecret: input.clientSecret,
    scenario: input.scenario,
    isExpired: input.isExpired ?? false,
    amount: input.amount ?? recorded.amount ?? 0,
    currency: input.currency ?? recorded.currency ?? "USD",
    customerId: input.customerId ?? recorded.customer_id ?? null,
    expiresAt: Date.now() + (input.sessionExpiry ?? 15 * 60) * 1000,
  };
  payments.set(payment.id, payment);
  return payment;
}

// Wallet session data keeps its recorded amounts; only the fields below are spliced in.
function respond(recorded: Recorded, payment: Payment): Recorded {
  const body = structuredClone(recorded.body);
  if (recorded.status !== 200) return { status: recorded.status, body };
  const fields = {
    payment_id: payment.id,
    client_secret: payment.clientSecret,
    amount: payment.amount,
    currency: payment.currency,
    customer_id: payment.customerId,
  };
  for (const [key, value] of Object.entries(fields)) if (key in body) body[key] = value;
  if ("net_amount" in body) body.net_amount = payment.amount;
  if ("expires_on" in body) body.expires_on = new Date(payment.expiresAt).toISOString();
  if (body.intent_data) {
    Object.assign(body.intent_data, fields);
    // Fixtures keep the expiry they were recorded with; a fresh payment must not start expired.
    if ("expires_on" in body.intent_data) {
      body.intent_data["expires_on"] = new Date(payment.expiresAt).toISOString();
    }
  }
  return { status: recorded.status, body };
}

function errorBody(code: string, message: string) {
  return { error: { type: "invalid_request", message, code } };
}

function fail(res: Response, status: number, code: string, message = ""): void {
  res.status(status).json(errorBody(code, message));
}

function invalidApiKey(res: Response): void {
  fail(res, 401, "IR_01", "API key not provided or invalid API key used");
}

function missingParam(res: Response, field: string): void {
  fail(res, 400, "IR_04", `Missing required param: ${field}`);
}

function findPayment(
  req: Request,
  res: Response,
  paymentId: string,
  clientSecret: unknown,
): Payment | undefined {
  if (req.get("api-key") !== MOCK_PUBLISHABLE_KEY) {
    invalidApiKey(res);
    return undefined;
  }
  const payment = payments.get(paymentId);
  if (payment === undefined) {
    fail(res, 404, "HE_02", "Payment does not exist in our records");
    return undefined;
  }
  if (clientSecret !== payment.clientSecret) {
    const message =
      "The client_secret provided does not match the client_secret associated with the Payment";
    fail(res, 400, "IR_09", message);
    return undefined;
  }
  return payment;
}

const succeeded: Outcome = { status: "succeeded" };
const authenticationFailed: Outcome = {
  status: "failed",
  error_code: "authentication_failed",
  error_message: "3DS authentication failed",
};

// The scenario implies the confirm result: the `three-ds` one asks for a customer action.
function outcomeOf(payment: Payment): Outcome {
  const pageQuery = `payment_id=${encodeURIComponent(payment.id)}`;
  if (payment.scenario === "three-ds") {
    return {
      status: "requires_customer_action",
      next_action: {
        type: "redirect_to_url",
        redirect_to_url: `${playgroundOrigin}/mock-3ds?${pageQuery}`,
      },
    };
  }
  if (threeDsInvokeModes.includes(payment.scenario)) {
    return {
      status: "requires_customer_action",
      next_action: {
        type: "three_ds_invoke",
        three_ds_data: {
          three_ds_authentication_url: `${playgroundOrigin}/payments/${payment.id}/3ds/authentication`,
          three_ds_authorize_url: `${playgroundOrigin}/mock-3ds-authorize?${pageQuery}`,
          three_ds_method_details: {
            three_ds_method_data_submission: true,
            three_ds_method_data: "eyJtb2NrIjoibWV0aG9kIn0",
            three_ds_method_url: `${acsOrigin}/mock-3ds-method?${pageQuery}`,
            three_ds_method_key: "threeDSMethodData",
            consume_post_message_for_three_ds_method_completion: true,
          },
          poll_config: { delay_in_secs: 1, frequency: 5 },
          message_version: "2.2.0",
          directory_server_id: "A000000003",
        },
      },
    };
  }
  if (payment.scenario === "hidden-iframe") {
    return {
      status: "requires_customer_action",
      next_action: {
        type: "invoke_hidden_iframe",
        iframe_data: {
          three_ds_method_url: `${acsOrigin}/mock-3ds-method?${pageQuery}`,
          three_ds_method_data_submission: true,
          three_ds_method_data: "eyJtb2NrIjoibWV0aG9kIn0",
          method_key: "threeDSMethodData",
          directory_server_id: "A000000003",
          message_version: "2.2.0",
        },
      },
    };
  }
  if (payment.scenario === "iframe-redirect") {
    return {
      status: "requires_customer_action",
      is_iframe_redirection_enabled: true,
      next_action: {
        type: "redirect_to_url",
        redirect_to_url: `${playgroundOrigin}/mock-redirect-frame?${pageQuery}`,
      },
    };
  }
  if (ddcModes.includes(payment.scenario)) {
    return {
      status: "requires_customer_action",
      next_action: {
        type: "invoke_ddc",
        ddc_data: {
          iframe_url: `${playgroundOrigin}/mock-ddc?${pageQuery}&mode=${payment.scenario}`,
          timeout_ms: 1000,
        },
      },
    };
  }
  return { status: "succeeded" };
}

function withOutcome(recorded: Recorded, outcome: Outcome | undefined): Recorded {
  if (outcome === undefined || recorded.status !== 200) return recorded;
  const body: Body = { ...recorded.body, ...outcome };
  // The payment-methods response carries the payment's status in intent_data, which a returning session reads.
  if (recorded.body.intent_data)
    body.intent_data = { ...recorded.body.intent_data, status: outcome.status };
  return { status: recorded.status, body };
}

function send(res: Response, payment: Payment | undefined, call: keyof Scenario): void {
  if (payment === undefined) return;
  const isExpired = payment.isExpired || Date.now() > payment.expiresAt;
  const { status, body } = isExpired
    ? expired
    : withOutcome(
        respond(scenarioOf(fixtureOfScenario(payment.scenario))[call], payment),
        payment.confirmed,
      );
  res.status(status).json(body);
}

const router = express.Router();
// Only these paths get CORS and the catch-all 404 below; everything else is the page or `/api`.
const backendPaths = ["/payments", "/v1", "/poll"];

// CORS for the SDK's controller frame, which makes the API calls.
router.use(backendPaths, (req, res, next) => {
  if (req.get("origin") === sdkOrigin) res.set("Access-Control-Allow-Origin", sdkOrigin);
  if (req.method !== "OPTIONS") {
    next();
    return;
  }
  res.set({
    "Access-Control-Allow-Methods": "GET, POST",
    "Access-Control-Allow-Headers": req.get("access-control-request-headers") ?? "",
  });
  res.sendStatus(204);
});
router.use(backendPaths, express.json());

interface CreatePaymentBody {
  amount?: number;
  currency?: string;
  customer_id?: string;
  session_expiry?: number;
  return_url?: string;
  metadata?: { mock_scenario?: string };
}

// Server-to-server create: the merchant server calls this with the secret key.
router.post("/payments", (req, res) => {
  if (req.get("api-key") !== MOCK_SECRET_KEY) {
    invalidApiKey(res);
    return;
  }
  const {
    amount,
    currency,
    customer_id: customerId,
    session_expiry: sessionExpiry,
    return_url: returnUrl,
    metadata,
  } = (req.body ?? {}) as CreatePaymentBody;
  if (amount === undefined) {
    missingParam(res, "amount");
    return;
  }
  if (currency === undefined) {
    missingParam(res, "currency");
    return;
  }
  const requested = metadata?.mock_scenario ?? "cards";
  const isExpired = requested === "expired";
  const scenario = isExpired ? "cards" : requested;
  if (!scenarios.has(scenario) && !cardsModes.includes(scenario)) {
    const names = [...scenarios.keys(), ...cardsModes, "expired"].join(", ");
    fail(res, 422, "IR_06", `mock_scenario must be one of: ${names}`);
    return;
  }
  const id = `pay_${randomBytes(10).toString("hex")}`;
  const payment = addPayment({
    id,
    clientSecret: `${id}_secret_${randomBytes(10).toString("hex")}`,
    scenario,
    isExpired,
    amount,
    currency,
    customerId,
    sessionExpiry,
    returnUrl,
  });
  res.json(respond(scenarioOf(fixtureOfScenario(scenario)).payment, payment).body);
});

interface SessionTokensBody {
  payment_id?: string;
  client_secret?: string;
}

router.post("/payments/session_tokens", (req, res) => {
  const { payment_id: paymentId = "", client_secret: clientSecret } = (req.body ??
    {}) as SessionTokensBody;
  send(res, findPayment(req, res, paymentId, clientSecret), "sessionTokens");
});

router.get("/v1/sdk/configs/:platform/sdk_config.json", (req, res) => {
  const clientSecret = req.query["client_secret"];
  if (typeof clientSecret !== "string") {
    missingParam(res, "client_secret");
    return;
  }
  const paymentId = clientSecret.split("_secret_")[0] ?? "";
  send(res, findPayment(req, res, paymentId, clientSecret), "sdkConfig");
});

router.get("/payments/:id/client", (req, res) => {
  send(res, findPayment(req, res, req.params.id, req.query["client_secret"]), "paymentMethods");
});

interface ConfirmBody {
  client_secret?: string;
  payment_method?: string;
  payment_method_data?: { card?: unknown; card_token?: { card_cvc?: unknown } };
  payment_token?: unknown;
  return_url?: unknown;
}

interface SavedCard {
  readonly payment_token?: string;
  readonly requires_cvv?: boolean;
  readonly payment_method_data?: { card?: { expiry_month?: string; expiry_year?: string } };
}

// doc 10 §4: the fields the SDK may send; the real backend rejects any other key with IR_06.
const confirmKeys = new Set([
  "client_secret",
  "payment_method",
  "payment_method_type",
  "payment_method_data",
  "payment_token",
  "payment_experience",
  "shipping",
  "email",
  "customer",
  "description",
  "return_url",
  "browser_info",
  "customer_acceptance",
  "mandate_data",
  "threeds_method_comp_ind",
  "retry_action",
]);

function savedCardOf(payment: Payment, token: string): SavedCard | undefined {
  const recorded = scenarioOf(fixtureOfScenario(payment.scenario)).paymentMethods.body;
  const cards = (recorded["customer_payment_methods"] ?? []) as SavedCard[];
  return cards.find((card) => card.payment_token === token);
}

// A card is usable through the last day of its expiry month.
function isCardExpired(card: SavedCard): boolean {
  const { expiry_month: month, expiry_year: year } = card.payment_method_data?.card ?? {};
  return Date.now() >= Date.UTC(Number(year), Number(month), 1);
}

// Returns false after it has answered with an error.
function checkSavedCard(res: Response, payment: Payment, body: ConfirmBody): boolean {
  const token = body.payment_token;
  const card = typeof token === "string" ? savedCardOf(payment, token) : undefined;
  if (card === undefined) {
    fail(res, 400, "HE_02", "Saved payment method does not exist in our records");
    return false;
  }
  if (isCardExpired(card)) {
    fail(res, 400, "IR_07", "The saved card has expired");
    return false;
  }
  if (
    card.requires_cvv === true &&
    typeof body.payment_method_data?.card_token?.card_cvc !== "string"
  ) {
    missingParam(res, "payment_method_data.card_token.card_cvc");
    return false;
  }
  return true;
}

// Card payments only, new or saved. The body is checked for shape; card values are never read or logged.
router.post("/payments/:id/confirm", (req, res) => {
  const body = (req.body ?? {}) as ConfirmBody;
  const { client_secret: clientSecret, payment_method: method, return_url: returnUrl } = body;
  const payment = findPayment(req, res, req.params.id, clientSecret);
  if (payment === undefined) return;
  const unknownKey = Object.keys(body).find((key) => !confirmKeys.has(key));
  if (unknownKey !== undefined) {
    fail(res, 422, "IR_06", `Json deserialize error: unknown field \`${unknownKey}\``);
    return;
  }
  const data = body.payment_method_data;
  const isSaved = body.payment_token !== undefined;
  const hasNewCard = typeof data?.card === "object" && data.card !== null;
  if (method !== "card" || (!isSaved && !hasNewCard)) {
    missingParam(res, "payment_method_data.card");
    return;
  }
  if (isSaved && !checkSavedCard(res, payment, body)) return;
  const isExpired = payment.isExpired || Date.now() > payment.expiresAt;
  if (typeof returnUrl === "string") payment.returnUrl = returnUrl;
  if (!isExpired) payment.confirmed = outcomeOf(payment);
  send(res, payment, "payment");
});

interface AuthenticationBody {
  client_secret?: string;
  device_channel?: string;
  threeds_method_comp_ind?: string;
}

const methodIndicators = ["Y", "N", "U"];

// Returns false after it has answered with an error.
function checkAuthenticationBody(res: Response, body: AuthenticationBody, isE6: boolean): boolean {
  if (isE6 && body.device_channel !== "BRW") {
    missingParam(res, "device_channel");
    return false;
  }
  if (!methodIndicators.includes(body.threeds_method_comp_ind ?? "")) {
    missingParam(res, "threeds_method_comp_ind");
    return false;
  }
  return true;
}

function sendExpired(res: Response): void {
  res.status(expired.status).json(expired.body);
}

// E6: a challenged payment gets the ACS page (another origin); the others are frictionless.
router.post("/payments/:id/3ds/authentication", (req, res) => {
  const body = (req.body ?? {}) as AuthenticationBody;
  const payment = findPayment(req, res, req.params.id, body.client_secret);
  if (payment === undefined) return;
  if (!threeDsInvokeModes.includes(payment.scenario)) {
    fail(res, 400, "IR_07", "3DS authentication is not available for this payment");
    return;
  }
  if (!checkAuthenticationBody(res, body, true)) return;
  if (payment.isExpired || Date.now() > payment.expiresAt) {
    sendExpired(res);
    return;
  }
  const isChallenge = payment.scenario !== "three-ds-invoke-frictionless";
  res.json({
    trans_status: isChallenge ? "C" : "Y",
    three_dsserver_trans_id: "mock-3ds-server-trans-id",
    acs_trans_id: "mock-acs-trans-id",
    ...(isChallenge && {
      acs_url: `${acsOrigin}/mock-acs?payment_id=${encodeURIComponent(payment.id)}`,
      challenge_request: "eyJtb2NrIjoiY3JlcSJ9",
      challenge_request_key: "creq",
    }),
  });
});

// E7: the method has run, the payment settles.
router.post("/payments/:id/complete_authorize", (req, res) => {
  const body = (req.body ?? {}) as AuthenticationBody;
  const payment = findPayment(req, res, req.params.id, body.client_secret);
  if (payment === undefined) return;
  if (payment.scenario !== "hidden-iframe") {
    fail(res, 400, "IR_07", "The payment is not waiting for authorization");
    return;
  }
  if (!checkAuthenticationBody(res, body, false)) return;
  if (!(payment.isExpired || Date.now() > payment.expiresAt)) payment.confirmed = succeeded;
  send(res, payment, "payment");
});

// E8: authenticated by the api-key only; unknown ids are a 200 `not_found`, like the backend.
router.get("/poll/status/:pollId", (req, res) => {
  if (req.get("api-key") !== MOCK_PUBLISHABLE_KEY) {
    invalidApiKey(res);
    return;
  }
  const pollId = req.params.pollId;
  const poll = polls.get(pollId);
  if (poll === undefined) {
    res.json({ poll_id: pollId, status: "not_found" });
    return;
  }
  poll.hits += 1;
  const isDone = poll.hits > pendingPolls;
  if (isDone) poll.payment.confirmed = poll.outcome;
  res.json({ poll_id: pollId, status: isDone ? "completed" : "pending" });
});

router.get("/payments/:id", (req, res) => {
  send(res, findPayment(req, res, req.params.id, req.query["client_secret"]), "payment");
});

// SECURITY: the mock pages only trust the payment id; where to go back to is what the confirm stored.
function returnTarget(payment: Payment, status: string): URL | undefined {
  const url = URL.parse(payment.returnUrl ?? `${playgroundOrigin}/`);
  if (url?.protocol !== "https:" && url?.protocol !== "http:") return undefined;
  url.searchParams.set("payment_id", payment.id);
  url.searchParams.set("status", status);
  url.searchParams.set("payment_intent_client_secret", payment.clientSecret);
  return url;
}

function mockPayment(req: Request, res: Response, scenarios: string[]): Payment | undefined {
  const id = req.query["payment_id"];
  const payment = typeof id === "string" ? payments.get(id) : undefined;
  if (payment === undefined || !scenarios.includes(payment.scenario)) {
    res.status(404).type("text").send("Unknown payment");
    return undefined;
  }
  return payment;
}

router.get("/mock-3ds", (req, res) => {
  const payment = mockPayment(req, res, ["three-ds"]);
  if (payment === undefined) return;
  payment.confirmed = { status: "succeeded" };
  const target = returnTarget(payment, "succeeded");
  if (target === undefined) res.status(400).type("text").send("Invalid return_url");
  else res.redirect(target.href);
});

// Mimics the backend's DDC page: it posts the redirect message to its parent with "*", like the real one.
router.get("/mock-ddc", (req, res) => {
  const payment = mockPayment(req, res, ddcModes);
  if (payment === undefined) return;
  const target = returnTarget(payment, "succeeded");
  if (target === undefined) {
    res.status(400).type("text").send("Invalid return_url");
    return;
  }
  if (payment.scenario === "ddc-timeout") {
    res.type("html").send("<!doctype html><title>mock ddc</title><p>DDC never answers.</p>");
    return;
  }
  payment.confirmed = { status: "succeeded" };
  const redirectMode = payment.scenario === "ddc-required" ? "required" : "if_required";
  const message = {
    next_action: { type: "redirect_to_url", url: target.href, redirect_mode: redirectMode },
  };
  const json = JSON.stringify(message).replaceAll("<", "\\u003c");
  res
    .type("html")
    .send(
      `<!doctype html><title>mock ddc</title><script>parent.postMessage(${json}, "*");</script>`,
    );
});

// The 3DS method, ACS and result pages; each looks the payment up by id and reads nothing else.
router.all("/mock-3ds-method", (req, res) => {
  if (mockPayment(req, res, [...threeDsInvokeModes, "hidden-iframe"]) === undefined) return;
  res.type("html").send(methodPage());
});

router.all("/mock-acs", (req, res) => {
  const payment = mockPayment(req, res, threeDsInvokeModes);
  if (payment === undefined) return;
  res.type("html").send(
    acsPage({
      paymentId: payment.id,
      resultUrl: `${playgroundOrigin}/mock-3ds-result`,
      isRogue: payment.scenario === "three-ds-invoke-acs-poll",
    }),
  );
});

// The authorize page and the result page are both backend pages that start a poll and post poll_status.
function pollPage(title: string, outcomeOf: (req: Request) => Outcome) {
  return (req: Request, res: Response): void => {
    const payment = mockPayment(req, res, threeDsInvokeModes);
    if (payment === undefined) return;
    const returnUrl = returnTarget(payment, "succeeded");
    if (returnUrl === undefined) {
      res.status(400).type("text").send("Invalid return_url");
      return;
    }
    const pollId = `poll_${randomBytes(10).toString("hex")}`;
    polls.set(pollId, { payment, outcome: outcomeOf(req), hits: 0 });
    res.type("html").send(pollStatusPage(title, { pollId, returnUrl: returnUrl.href }));
  };
}

router.get(
  "/mock-3ds-authorize",
  pollPage("mock 3DS authorize", () => succeeded),
);
router.get(
  "/mock-3ds-result",
  pollPage("mock 3DS result", (req) =>
    req.query["outcome"] === "failed" ? authenticationFailed : succeeded,
  ),
);

router.get("/mock-redirect-frame", (req, res) => {
  const payment = mockPayment(req, res, ["iframe-redirect"]);
  if (payment === undefined) return;
  const target = returnTarget(payment, "succeeded");
  if (target === undefined) {
    res.status(400).type("text").send("Invalid return_url");
    return;
  }
  payment.confirmed = succeeded;
  res.type("html").send(redirectFramePage(target.href));
});

router.use(backendPaths, (req, res) => {
  fail(res, 404, "IR_02", "Unrecognized request URL");
});

export function mockBackend(): express.Router {
  loadScenarios();
  return router;
}
