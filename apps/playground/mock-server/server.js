// Scripted mock of the Hyperswitch v1 backend for local SDK development.
// Wire formats, auth order and error codes follow the Rust backend; see README.md for sources.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const port = Number(process.env.MOCK_PORT ?? 9060);
const allowedOrigins = new Set(["http://localhost:9050"]);
const allowedMethods = ["GET", "POST"];
const corsMaxAgeSeconds = 30;
const sessionExpirySeconds = 15 * 60;

const merchantId = "merchant_mock_0001";
const profileId = "pro_mockPlayground0001";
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
  /** @param {keyof typeof errors} key */
  constructor(key) {
    super(key);
    this.key = key;
  }
}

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
 * `helpers::authenticate_client_secret`: the mock's intent secret is `<payment_id>_secret_<alnum>`
 * for any alnum suffix. Mismatch → IR_09, then expiry → IR_08.
 * @param {string} paymentId
 * @param {Scenario} scenario
 * @param {string | undefined} clientSecret
 */
function authenticateClientSecret(paymentId, scenario, clientSecret) {
  if (clientSecret === undefined) return;
  const prefix = `${paymentId}_secret_`;
  const isMatch =
    clientSecret.startsWith(prefix) &&
    clientSecretSuffixPattern.test(clientSecret.slice(prefix.length));
  if (!isMatch) throw new ApiError("client_secret_invalid");
  if (scenario.isExpired) throw new ApiError("client_secret_expired");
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
  const now = Date.now();
  body.intent_data.client_secret = clientSecret;
  body.intent_data.created = formatPrimitiveDateTime(now);
  body.intent_data.expires_on = formatPrimitiveDateTime(now + sessionExpirySeconds * 1000);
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

  const body = /** @type {any} */ (structuredClone(scenario.payment));
  const now = Date.now();
  body.client_secret = clientSecret;
  body.sdk_authorization = encodeSdkAuthorization({
    profile_id: body.profile_id,
    publishable_key: auth.publishableKey,
    client_secret: clientSecret,
    customer_id: body.customer_id ?? undefined,
    payment_id: paymentId,
  });
  body.created = formatIso8601(now);
  body.modified_at = formatIso8601(now);
  body.updated = formatIso8601(now);
  body.expires_on = formatIso8601(now + sessionExpirySeconds * 1000);
  return body;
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
 *   headers: import("node:http").IncomingHttpHeaders) => unknown>>} methods
 */

/** @type {Route[]} */
const routes = [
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
 * @returns {{ status: number, body: unknown }}
 */
function dispatch(method, pathname, query, headers) {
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
    return { status: 200, body: handler(params, query, headers) };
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
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 */
function handleRequest(req, res) {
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
    const { status, body } = dispatch(method, url.pathname, url.searchParams, req.headers);
    sendJson(res, status, body);
  } catch (error) {
    if (error instanceof ApiError) {
      const { status, body } = errors[error.key] ?? errors.internal_server_error;
      sendJson(res, status, body);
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
