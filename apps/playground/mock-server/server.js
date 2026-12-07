// Scripted mock of the Hyperswitch v1 backend for local SDK development.
// Wire formats, auth order and error codes follow the Rust backend; see README.md for sources.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

import {
  MOCK_MERCHANT_ID,
  MOCK_PROFILE_ID,
  MOCK_PUBLISHABLE_KEY,
  MOCK_SECRET_KEY,
} from "./credentials.js";

const port = Number(process.env.MOCK_PORT ?? 9060);
const allowedOrigins = new Set(["http://localhost:9050"]);
const allowedMethods = ["GET", "POST"];
const corsMaxAgeSeconds = 30;
const sessionExpirySeconds = 15 * 60;
const maxCreatedPayments = 1000;
const maxBodyBytes = 1024 * 1024;

const merchantId = MOCK_MERCHANT_ID;
const profileId = MOCK_PROFILE_ID;
const wrongPublishableKey = "pk_snd_00000000000000000000000000000000";
const publishableKeyPattern = /^pk_(dev|integ|snd|prd)_[0-9a-f]{32}$/;
const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
const clientSecretSuffixPattern = /^[A-Za-z0-9]+$/;
const requestIdPattern = /^[A-Za-z0-9._-]{1,128}$/;
const corsVary = "Origin, Access-Control-Request-Method, Access-Control-Request-Headers";

/** @param {string} name */
function loadFixture(name) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
}

/** @type {Record<string, { status: number, body: unknown }>} */
const errors = loadFixture("errors.json");

/**
 * @typedef {object} Scenario
 * @property {unknown} [paymentMethods] E1 response, absent when the client secret has expired
 * @property {unknown} [payment] E5 response, absent when the client secret has expired
 * @property {unknown} sdkConfig E2 response
 * @property {boolean} isExpired
 * @property {string} [clientSecret] set for created payments: the only secret accepted
 * @property {number} [createdAt] set for created payments; fixed scenarios use "now"
 * @property {number} [expiresAt] set for created payments; fixed scenarios use now + 15 min
 */

/** @type {Map<string, Scenario>} */
const scenarios = new Map([
  [
    "pay_mock_cards",
    {
      paymentMethods: loadFixture("payment-methods-cards.json"),
      payment: loadFixture("payment-cards.json"),
      sdkConfig: loadFixture("sdk-config-cards.json"),
      isExpired: false,
    },
  ],
  [
    "pay_mock_full",
    {
      paymentMethods: loadFixture("payment-methods-full.json"),
      payment: loadFixture("payment-full.json"),
      sdkConfig: loadFixture("sdk-config-full.json"),
      isExpired: false,
    },
  ],
  [
    "pay_mock_succeeded",
    {
      paymentMethods: loadFixture("payment-methods-succeeded.json"),
      payment: loadFixture("payment-succeeded.json"),
      sdkConfig: loadFixture("sdk-config-cards.json"),
      isExpired: false,
    },
  ],
  ["pay_mock_expired", { sdkConfig: loadFixture("sdk-config-cards.json"), isExpired: true }],
]);

/** Thrown by handlers; turned into the backend's error envelope. */
class ApiError extends Error {
  /** @param {keyof typeof errors} key @param {string} [message] replaces the fixture message */
  constructor(key, message) {
    super(key);
    this.key = key;
    this.detail = message;
  }
}

/**
 * A JSON body the backend cannot deserialize (`custom_json_error_handler`, router/src/utils.rs):
 * 400 `IR_06`, with `error_type` instead of `type` in the envelope.
 */
class JsonBodyError extends Error {}

/** A non-JSON error, like actix-web's query or CORS extractor errors. */
class PlainError extends Error {
  /** @param {number} status @param {string} text */
  constructor(status, text) {
    super(text);
    this.status = status;
  }
}

/**
 * @typedef {object} Auth
 * @property {string} publishableKey
 * @property {string | undefined} clientSecret set only for SDK authorization
 * @property {Record<string, string>} [sdkAuthorization]
 */

// ---------------------------------------------------------------------------
// Credentials
// ---------------------------------------------------------------------------

/** @param {string} key */
function isKnownPublishableKey(key) {
  return publishableKeyPattern.test(key) && key !== wrongPublishableKey;
}

const utf8 = new TextDecoder("utf-8", { fatal: true });

/**
 * `SdkAuthorization::decode` (hyperswitch_domain_models/src/sdk_auth.rs): standard base64 of
 * `k=v,k=v`. Returns undefined when the backend would fail to decode it.
 * @param {string} header
 * @returns {Record<string, string> | undefined}
 */
function decodeSdkAuthorization(header) {
  if (header.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(header)) return undefined;
  let text;
  try {
    text = utf8.decode(Buffer.from(header, "base64"));
  } catch {
    return undefined;
  }
  /** @type {Record<string, string>} */
  const parts = {};
  for (const part of text.split(",")) {
    const separator = part.indexOf("=");
    if (separator === -1) return undefined;
    parts[part.slice(0, separator).trim()] = part.slice(separator + 1).trim();
  }
  if (parts.profile_id === undefined || !idPattern.test(parts.profile_id)) return undefined;
  if (parts.publishable_key === undefined || parts.client_secret === undefined) return undefined;
  for (const optionalId of ["customer_id", "client_session_id", "payment_id"]) {
    const value = parts[optionalId];
    if (value !== undefined && !idPattern.test(value)) return undefined;
  }
  return parts;
}

/**
 * `SdkAuthorizationAuth::authenticate_and_fetch` (v1): unknown key or profile → IR_01.
 * @param {string} header
 * @returns {Auth}
 */
function authenticateSdkAuthorization(header) {
  const sdkAuthorization = decodeSdkAuthorization(header);
  if (sdkAuthorization === undefined) throw new ApiError("unauthorized");
  const platformKey = sdkAuthorization.platform_publishable_key;
  const initiatorKey = platformKey ?? sdkAuthorization.publishable_key ?? "";
  if (!isKnownPublishableKey(initiatorKey)) throw new ApiError("unauthorized");
  if (sdkAuthorization.profile_id !== profileId) throw new ApiError("unauthorized");
  return {
    publishableKey: sdkAuthorization.publishable_key ?? "",
    clientSecret: sdkAuthorization.client_secret,
    sdkAuthorization,
  };
}

/**
 * `PublishableKeyAuth::authenticate_and_fetch` (v1): unknown key → IR_01.
 * @param {string} key
 * @returns {Auth}
 */
function authenticatePublishableKey(key) {
  if (!isKnownPublishableKey(key)) throw new ApiError("unauthorized");
  return { publishableKey: key, clientSecret: undefined };
}

/**
 * `check_sdk_auth_or_client_secret_auth` + the chosen authenticator. Used by E1.
 * @param {import("node:http").IncomingHttpHeaders} headers
 * @param {string | null} clientSecret
 */
function authenticateClientOnly(headers, clientSecret) {
  const authorization = headerValue(headers, "authorization");
  if (authorization !== undefined) return authenticateSdkAuthorization(authorization);
  const apiKey = headerValue(headers, "api-key");
  if (apiKey === undefined) throw new ApiError("missing_api_key");
  if (!apiKey.startsWith("pk_")) throw new ApiError("unauthorized");
  if (clientSecret === null) throw new ApiError("missing_client_secret");
  return authenticatePublishableKey(apiKey);
}

/**
 * `check_sdk_auth_and_get_auth` → `check_client_secret_and_get_auth` + the chosen
 * authenticator. Used by E2 and E5. Secret keys are not supported by the mock (IR_01).
 * @param {import("node:http").IncomingHttpHeaders} headers
 * @param {string | null} clientSecret
 */
function authenticateClientOrMerchant(headers, clientSecret) {
  const authorization = headerValue(headers, "authorization");
  if (authorization !== undefined) return authenticateSdkAuthorization(authorization);
  const apiKey = headerValue(headers, "api-key");
  if (apiKey === undefined) throw new ApiError("missing_api_key");
  if (apiKey.startsWith("pk_")) {
    if (clientSecret === null) throw new ApiError("missing_client_secret");
    return authenticatePublishableKey(apiKey);
  }
  if (clientSecret !== null) throw new ApiError("client_secret_not_a_valid_parameter");
  throw new ApiError("unauthorized");
}

/**
 * `helpers::authenticate_client_secret`. A created payment accepts only its own secret; a fixed
 * scenario accepts `<payment_id>_secret_<alnum>` for any alnum suffix. Mismatch → IR_09, then
 * expiry → IR_08.
 * @param {string} paymentId
 * @param {Scenario} scenario
 * @param {string | undefined} clientSecret
 */
function authenticateClientSecret(paymentId, scenario, clientSecret) {
  if (clientSecret === undefined) return;
  const prefix = `${paymentId}_secret_`;
  const isMatch =
    scenario.clientSecret === undefined
      ? clientSecret.startsWith(prefix) &&
        clientSecretSuffixPattern.test(clientSecret.slice(prefix.length))
      : clientSecret === scenario.clientSecret;
  if (!isMatch) throw new ApiError("client_secret_invalid");
  const isPastExpiry = scenario.expiresAt !== undefined && Date.now() > scenario.expiresAt;
  if (scenario.isExpired || isPastExpiry) throw new ApiError("client_secret_expired");
}

/**
 * `helpers::get_payment_id_from_client_secret`: the part before the last `_secret_`.
 * @param {string} clientSecret
 */
function paymentIdFromClientSecret(clientSecret) {
  const index = clientSecret.lastIndexOf("_secret_");
  if (index === -1) throw new ApiError("client_secret_invalid");
  const paymentId = clientSecret.slice(0, index);
  if (!idPattern.test(paymentId)) throw new ApiError("invalid_payment_id");
  return paymentId;
}

/** @param {string} paymentId */
function findScenario(paymentId) {
  const scenario = scenarios.get(paymentId);
  if (scenario === undefined) throw new ApiError("payment_not_found");
  return scenario;
}

/** @param {Scenario} scenario */
function sessionTimes(scenario) {
  const now = Date.now();
  return {
    now,
    createdAt: scenario.createdAt ?? now,
    expiresAt: scenario.expiresAt ?? now + sessionExpirySeconds * 1000,
  };
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

/**
 * E1 · GET /payments/{payment_id}/client (routes/payment_methods.rs
 * `list_payment_methods_for_payments_client`, core/payment_methods/client.rs).
 * @param {string} paymentId
 * @param {URLSearchParams} query
 * @param {import("node:http").IncomingHttpHeaders} headers
 */
function listPaymentMethodsForClient(paymentId, query, headers) {
  const auth = authenticateClientOnly(headers, query.get("client_secret"));
  const clientSecret = auth.clientSecret ?? query.get("client_secret") ?? undefined;
  const scenario = findScenario(paymentId);
  authenticateClientSecret(paymentId, scenario, clientSecret);

  const body = /** @type {any} */ (structuredClone(scenario.paymentMethods));
  const { createdAt, expiresAt } = sessionTimes(scenario);
  body.intent_data.client_secret = clientSecret;
  body.intent_data.created = formatPrimitiveDateTime(createdAt);
  body.intent_data.expires_on = formatPrimitiveDateTime(expiresAt);
  return body;
}

/**
 * E2 · GET /v1/sdk/configs/{platform}/sdk_config.json (routes/superposition_sdk_config.rs
 * `get_sdk_config`, core/superposition_sdk_config.rs). The payment id comes from the
 * Authorization token's `payment_id`, else from the `client_secret` query; the client secret is
 * not compared with the payment's.
 * @param {URLSearchParams} query
 * @param {import("node:http").IncomingHttpHeaders} headers
 */
function getSdkConfig(query, headers) {
  const clientSecret = query.get("client_secret");
  const authorization = headerValue(headers, "authorization");
  let paymentId;
  if (authorization === undefined) {
    if (clientSecret === null) throw new ApiError("missing_client_secret");
    paymentId = paymentIdFromClientSecret(clientSecret);
  } else {
    const sdkAuthorization = decodeSdkAuthorization(authorization);
    if (sdkAuthorization === undefined) throw new ApiError("unauthorized");
    if (sdkAuthorization.payment_id === undefined) throw new ApiError("missing_payment_id");
    paymentId = sdkAuthorization.payment_id;
  }
  authenticateClientOrMerchant(headers, clientSecret);
  return structuredClone(findScenario(paymentId).sdkConfig);
}

const booleanQueryFields = [
  "force_sync",
  "expand_captures",
  "expand_attempts",
  "all_keys_required",
];

/**
 * E5 · GET /payments/{payment_id} (routes/payments.rs `payments_retrieve`,
 * core/payments/operations/payment_status.rs, transformers.rs `payments_to_payments_response`).
 * @param {string} paymentId
 * @param {URLSearchParams} query
 * @param {import("node:http").IncomingHttpHeaders} headers
 */
function retrievePayment(paymentId, query, headers) {
  for (const field of booleanQueryFields) {
    const value = query.get(field);
    if (value !== null && value !== "true" && value !== "false") {
      throw new PlainError(
        400,
        "Query deserialize error: provided string was not `true` or `false`",
      );
    }
  }
  const auth = authenticateClientOrMerchant(headers, query.get("client_secret"));
  const clientSecret = auth.clientSecret ?? query.get("client_secret") ?? undefined;
  const requestMerchantId = query.get("merchant_id");
  if (requestMerchantId !== null && requestMerchantId !== merchantId) {
    throw new ApiError("invalid_merchant_id");
  }
  const scenario = findScenario(paymentId);
  authenticateClientSecret(paymentId, scenario, clientSecret);

  return paymentResponse(scenario, clientSecret, auth.publishableKey);
}

/**
 * The E5 body of a scenario, with the per-request values filled in.
 * @param {Scenario} scenario
 * @param {string | undefined} clientSecret
 * @param {string} publishableKey
 */
function paymentResponse(scenario, clientSecret, publishableKey) {
  const body = /** @type {any} */ (structuredClone(scenario.payment));
  const { now, createdAt, expiresAt } = sessionTimes(scenario);
  body.client_secret = clientSecret;
  body.sdk_authorization = encodeSdkAuthorization({
    profile_id: body.profile_id,
    publishable_key: publishableKey,
    client_secret: clientSecret,
    customer_id: body.customer_id ?? undefined,
    payment_id: body.payment_id,
  });
  body.created = formatIso8601(createdAt);
  body.modified_at = formatIso8601(now);
  body.updated = formatIso8601(now);
  body.expires_on = formatIso8601(expiresAt);
  return body;
}

// ---------------------------------------------------------------------------
// Payment creation (server-to-server)
// ---------------------------------------------------------------------------

/** Templates for created payments, chosen by `metadata.mock_scenario` (default `cards`). */
const templates = {
  cards: { from: "pay_mock_cards", isExpired: false },
  full: { from: "pay_mock_full", isExpired: false },
  succeeded: { from: "pay_mock_succeeded", isExpired: false },
  expired: { from: "pay_mock_cards", isExpired: true },
};

/** Request fields the mock reads. The backend has many more; the mock rejects them as unknown. */
const createFields = new Set([
  "amount",
  "currency",
  "profile_id",
  "customer_id",
  "email",
  "description",
  "return_url",
  "authentication_type",
  "capture_method",
  "setup_future_usage",
  "session_expiry",
  "metadata",
  "confirm",
]);

/** @type {Record<string, readonly string[]>} */
const enumFields = {
  authentication_type: ["three_ds", "no_three_ds"],
  capture_method: ["automatic", "manual", "manual_multiple", "scheduled", "sequential_automatic"],
  setup_future_usage: ["off_session", "on_session"],
};
const currencies = new Set(Intl.supportedValuesOf("currency"));
const alphanumeric = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** `common_utils::generate_id` alphabet. @param {number} length */
function randomAlphanumeric(length) {
  return Array.from(randomBytes(length), (byte) => alphanumeric[byte % alphanumeric.length]).join(
    "",
  );
}

/**
 * Deserializes the create request like serde with `deny_unknown_fields` would, for the fields
 * the mock supports.
 * @param {string} rawBody
 */
function readCreateRequest(rawBody) {
  let request;
  try {
    request = JSON.parse(rawBody);
  } catch (error) {
    throw new JsonBodyError(/** @type {Error} */ (error).message);
  }
  if (typeof request !== "object" || request === null || Array.isArray(request)) {
    throw new JsonBodyError("invalid type: expected struct PaymentsRequest");
  }
  for (const [field, value] of Object.entries(request)) {
    if (!createFields.has(field)) throw new JsonBodyError(`unknown field \`${field}\``);
    const variants = enumFields[field];
    if (variants !== undefined && value !== null && !variants.includes(value)) {
      throw new JsonBodyError(`unknown variant \`${String(value)}\` for \`${field}\``);
    }
  }
  const { amount, currency, session_expiry: sessionExpiry, metadata } = request;
  if (amount != null && (!Number.isSafeInteger(amount) || amount < 0)) {
    throw new JsonBodyError(`invalid value for \`amount\`: expected a non-negative integer`);
  }
  if (currency != null && !currencies.has(currency)) {
    throw new JsonBodyError(`unknown variant \`${String(currency)}\` for \`currency\``);
  }
  if (sessionExpiry != null && !Number.isSafeInteger(sessionExpiry)) {
    throw new JsonBodyError("invalid type for `session_expiry`: expected u32");
  }
  if (metadata != null && (typeof metadata !== "object" || Array.isArray(metadata))) {
    throw new JsonBodyError("invalid type for `metadata`: expected a map");
  }
  for (const field of ["customer_id", "email", "description", "return_url", "profile_id"]) {
    if (request[field] != null && typeof request[field] !== "string") {
      throw new JsonBodyError(`invalid type for \`${field}\`: expected a string`);
    }
  }
  return request;
}

/**
 * POST /payments (routes/payments.rs `payments_create`, operations/payment_create.rs): creates a
 * payment from a template and stores it like the fixed scenarios. Secret key auth only.
 * @param {import("node:http").IncomingHttpHeaders} headers
 * @param {string} rawBody
 */
function createPayment(headers, rawBody) {
  const apiKey = headerValue(headers, "api-key");
  if (apiKey === undefined) throw new ApiError("missing_api_key");
  if (apiKey !== MOCK_SECRET_KEY) throw new ApiError("unauthorized");

  const request = readCreateRequest(rawBody);
  if (request.session_expiry != null) {
    const seconds = request.session_expiry;
    if (seconds < 60 || seconds > 7_890_000) throw new ApiError("session_expiry_out_of_range");
  }
  if (request.confirm === true) throw new ApiError("confirm_not_supported");
  if (request.profile_id != null && request.profile_id !== profileId) {
    throw new ApiError(
      "profile_not_found",
      `Business profile with the given id ${request.profile_id} does not exist`,
    );
  }
  if (request.amount == null) throw new ApiError("missing_amount");
  if (request.currency == null) throw new ApiError("missing_currency");
  if (request.customer_id != null && !idPattern.test(request.customer_id)) {
    throw new ApiError("invalid_customer_id");
  }

  const scenarioName = request.metadata?.mock_scenario ?? "cards";
  const template = Object.hasOwn(templates, scenarioName)
    ? templates[/** @type {keyof typeof templates} */ (scenarioName)]
    : undefined;
  if (template === undefined) {
    throw new ApiError(
      "invalid_mock_scenario",
      `metadata.mock_scenario must be one of: ${Object.keys(templates).join(", ")}`,
    );
  }
  const base = findScenario(template.from);

  const paymentId = `pay_${randomAlphanumeric(20)}`;
  const clientSecret = `${paymentId}_secret_${randomAlphanumeric(20)}`;
  const createdAt = Date.now();
  const expiresAt = createdAt + (request.session_expiry ?? sessionExpirySeconds) * 1000;

  const payment = /** @type {any} */ (structuredClone(base.payment));
  const paymentMethods = /** @type {any} */ (structuredClone(base.paymentMethods));
  const intent = paymentMethods.intent_data;
  const templateCustomerId = payment.customer_id;
  const customerId = request.customer_id ?? templateCustomerId;
  const isTemplateCustomer = customerId !== null && customerId === templateCustomerId;

  const shared = {
    payment_id: paymentId,
    amount: request.amount,
    currency: request.currency,
    customer_id: customerId,
    email: request.email ?? payment.email,
    description: request.description ?? payment.description,
    return_url: request.return_url ?? payment.return_url,
    capture_method: request.capture_method ?? payment.capture_method,
    setup_future_usage: request.setup_future_usage ?? payment.setup_future_usage,
    metadata: request.metadata ?? null,
    profile_id: profileId,
  };
  Object.assign(payment, shared, {
    net_amount: request.amount,
    amount_received: payment.amount_received === null ? null : request.amount,
    authentication_type: request.authentication_type ?? payment.authentication_type,
    customer: isTemplateCustomer
      ? payment.customer
      : customerId === null
        ? null
        : {
            id: customerId,
            name: null,
            email: request.email ?? null,
            phone: null,
            phone_country_code: null,
            customer_document_details: null,
          },
  });
  Object.assign(intent, shared, { is_guest_customer: customerId === null });
  if (!isTemplateCustomer) paymentMethods.customer_payment_methods = [];

  /** @type {Scenario} */
  const scenario = {
    payment,
    paymentMethods,
    sdkConfig: base.sdkConfig,
    isExpired: template.isExpired,
    clientSecret,
    createdAt,
    expiresAt,
  };
  scenarios.set(paymentId, scenario);
  dropOldestCreatedPayment();
  return paymentResponse(scenario, clientSecret, MOCK_PUBLISHABLE_KEY);
}

const fixedScenarioCount = scenarios.size;

/** Keeps memory bounded: the map keeps insertion order, fixed scenarios first. */
function dropOldestCreatedPayment() {
  if (scenarios.size - fixedScenarioCount <= maxCreatedPayments) return;
  const oldest = [...scenarios.keys()][fixedScenarioCount];
  if (oldest !== undefined) scenarios.delete(oldest);
}

/**
 * `SdkAuthorization::encode` (v1 field order).
 * @param {Record<string, string | undefined>} fields
 */
function encodeSdkAuthorization(fields) {
  const order = ["profile_id", "publishable_key", "client_secret", "customer_id", "payment_id"];
  const text = order
    .filter((key) => fields[key] !== undefined)
    .map((key) => `${key}=${fields[key]}`)
    .join(",");
  return Buffer.from(text, "utf8").toString("base64");
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

/**
 * @typedef {object} Route
 * @property {RegExp} pattern
 * @property {Partial<Record<string, (match: string[], query: URLSearchParams,
 *   headers: import("node:http").IncomingHttpHeaders, body: string) => unknown>>} methods
 */

/** @type {Route[]} */
const routes = [
  {
    pattern: /^\/payments$/,
    methods: { POST: (_match, _query, headers, body) => createPayment(headers, body) },
  },
  {
    pattern: /^\/payments\/([^/]+)\/client$/,
    methods: {
      GET: (match, query, headers) => listPaymentMethodsForClient(match[0] ?? "", query, headers),
    },
  },
  {
    pattern: /^\/v1\/sdk\/configs\/([^/]+)\/sdk_config\.json$/,
    methods: { GET: (_match, query, headers) => getSdkConfig(query, headers) },
  },
  {
    // POST (payment update) exists in the backend but is server-only; not mocked.
    pattern: /^\/payments\/([^/]+)$/,
    methods: { GET: (match, query, headers) => retrievePayment(match[0] ?? "", query, headers) },
  },
];

/**
 * @param {string} method
 * @param {string} pathname
 * @param {URLSearchParams} query
 * @param {import("node:http").IncomingHttpHeaders} headers
 * @param {string} body
 * @returns {{ status: number, body: unknown }}
 */
function dispatch(method, pathname, query, headers, body) {
  for (const route of routes) {
    const found = route.pattern.exec(pathname);
    if (found === null) continue;
    const handler = route.methods[method];
    if (handler === undefined) return errors.invalid_http_method;
    let params;
    try {
      params = found.slice(1).map((segment) => decodeURIComponent(segment));
    } catch {
      return errors.invalid_request_url;
    }
    return { status: 200, body: handler(params, query, headers, body) };
  }
  return errors.invalid_request_url;
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

/**
 * @param {import("node:http").IncomingHttpHeaders} headers
 * @param {string} name lower-case header name
 */
function headerValue(headers, name) {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** UUID v7, the format the backend generates for `x-request-id`. */
function uuidV7() {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(Date.now(), 0, 6);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** `time` crate human-readable `PrimitiveDateTime`, e.g. `2026-12-07 10:00:00.12`. @param {number} ms */
function formatPrimitiveDateTime(ms) {
  const iso = new Date(ms).toISOString();
  const subsecond = String(new Date(ms).getUTCMilliseconds() * 1_000_000)
    .padStart(9, "0")
    .replace(/0+$/, "");
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}.${subsecond === "" ? "0" : subsecond}`;
}

/** `common_utils::custom_serde::iso8601`, e.g. `2026-12-07T10:00:00.120Z`. @param {number} ms */
function formatIso8601(ms) {
  return new Date(ms).toISOString();
}

/**
 * CORS as actix-cors 0.6 does it for a configured origin list (router/src/cors.rs).
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @returns {boolean} true when the request was fully answered here
 */
function handleCors(req, res) {
  const origin = headerValue(req.headers, "origin");
  const requestMethod = headerValue(req.headers, "access-control-request-method");
  const isPreflight = req.method === "OPTIONS" && requestMethod !== undefined;
  res.setHeader("Vary", corsVary);

  if (isPreflight) {
    if (origin === undefined) {
      return sendPlain(res, 400, "Request header `Origin` is required but was not provided");
    }
    if (!allowedOrigins.has(origin)) {
      return sendPlain(res, 400, "Origin is not allowed to make this request");
    }
    if (!allowedMethods.includes(requestMethod)) {
      return sendPlain(res, 400, "Requested method is not allowed");
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", allowedMethods.join(", "));
    const requestHeaders = headerValue(req.headers, "access-control-request-headers");
    // Any header is allowed: echo what the browser asks for.
    if (requestHeaders !== undefined) res.setHeader("Access-Control-Allow-Headers", requestHeaders);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Max-Age", String(corsMaxAgeSeconds));
    res.writeHead(200).end();
    return true;
  }

  if (origin !== undefined) {
    if (!allowedOrigins.has(origin)) {
      return sendPlain(res, 400, "Origin is not allowed to make this request");
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Expose-Headers", "x-request-id");
  }
  return false;
}

/**
 * @param {import("node:http").ServerResponse} res
 * @param {number} status
 * @param {string} text
 */
function sendPlain(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(text);
  return true;
}

/**
 * @param {import("node:http").ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
}

/**
 * Reads the body, then answers. Bodies over 1 MB get 413, like actix-web's payload limit.
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 */
function handleRequest(req, res) {
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  req.on("data", (/** @type {Buffer} */ chunk) => {
    size += chunk.length;
    if (size <= maxBodyBytes) chunks.push(chunk);
  });
  req.on("end", () => {
    if (size > maxBodyBytes) {
      sendPlain(res, 413, "Payload too large");
      return;
    }
    answer(req, res, Buffer.concat(chunks).toString("utf8"));
  });
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {string} rawBody
 */
function answer(req, res, rawBody) {
  const method = req.method ?? "GET";
  let url;
  try {
    url = new URL(req.url ?? "/", "http://mock.invalid");
  } catch {
    url = undefined;
  }
  // SECURITY: log the path only. Query strings and headers carry client secrets and keys.
  const pathname = url?.pathname ?? "/";
  res.on("finish", () => {
    console.log(`${method} ${pathname} ${res.statusCode}`);
  });

  const incomingRequestId = headerValue(req.headers, "x-request-id");
  // SECURITY: echo only a plain token, never arbitrary header content.
  const requestId =
    incomingRequestId !== undefined && requestIdPattern.test(incomingRequestId)
      ? incomingRequestId
      : uuidV7();
  res.setHeader("x-request-id", requestId);
  res.setHeader("Via", "HyperSwitch");
  res.setHeader("Strict-Transport-Security", "max-age=31536000");

  if (handleCors(req, res)) return;
  if (url === undefined) {
    sendJson(res, errors.invalid_request_url.status, errors.invalid_request_url.body);
    return;
  }

  try {
    const { status, body } = dispatch(method, url.pathname, url.searchParams, req.headers, rawBody);
    sendJson(res, status, body);
  } catch (error) {
    if (error instanceof ApiError) {
      const { status, body } = errors[error.key] ?? errors.internal_server_error;
      const envelope = /** @type {{ error: Record<string, unknown> }} */ (structuredClone(body));
      if (error.detail !== undefined) envelope.error.message = error.detail;
      sendJson(res, status, envelope);
    } else if (error instanceof JsonBodyError) {
      sendJson(res, 400, {
        error: {
          error_type: "invalid_request",
          message: `Json deserialize error: ${error.message}`,
          code: "IR_06",
        },
      });
    } else if (error instanceof PlainError) {
      sendPlain(res, error.status, error.message);
    } else {
      console.error(error);
      sendJson(res, errors.internal_server_error.status, errors.internal_server_error.body);
    }
  }
}

// SECURITY: listen on loopback only; this mock accepts any well-formed key.
const servers = ["127.0.0.1", "::1"].map((host) => {
  const server = createServer(handleRequest);
  server.on("error", (error) => {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "EADDRNOTAVAIL" && host === "::1") {
      return;
    }
    console.error(`mock-server: cannot listen on ${host}:${port}: ${error.message}`);
    process.exit(1);
  });
  server.listen({ port, host });
  return server;
});
console.log(`mock-server: Hyperswitch mock listening on http://localhost:${port}`);

function shutdown() {
  for (const server of servers) server.close();
  for (const server of servers) server.closeAllConnections();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
