// The playground's merchant server: creates payments server-to-server, as a real merchant
// backend does, on the mock backend or on the Hyperswitch sandbox. Runs inside the Vite server.
//
//   GET  /api/backends   which backends can be used, with their publishable keys
//   POST /api/payments   { backend, amount, currency, authenticationType?, customerId?,
//                          sessionExpiry?, scenario? } → { paymentId, clientSecret, ... }
//
// SECURITY: secret keys stay in this process. Responses carry only publishable keys and client
// secrets, which the browser needs anyway. Nothing from requests or responses is logged.
import {
  MOCK_PROFILE_ID,
  MOCK_PUBLISHABLE_KEY,
  MOCK_SECRET_KEY,
} from "../mock-server/credentials.js";
import { readSandboxConfig } from "./env.js";

const maxBodyBytes = 16 * 1024;
const mockScenarios = ["cards", "full", "succeeded", "expired"];
const authenticationTypes = ["no_three_ds", "three_ds"];

/**
 * @typedef {object} Backend
 * @property {string} publishableKey
 * @property {string} apiBaseUrl the API origin the browser SDK calls
 * @property {string} serverUrl the API origin this server calls
 * @property {string} secretKey
 * @property {string} profileId
 */

/**
 * @param {{ mockUrl: string, envFile: URL }} options
 * @returns {import("vite").Plugin}
 */
export function merchantApi({ mockUrl, envFile }) {
  /** @type {Record<string, Backend>} */
  const backends = {
    mock: {
      publishableKey: MOCK_PUBLISHABLE_KEY,
      apiBaseUrl: mockUrl,
      serverUrl: mockUrl,
      secretKey: MOCK_SECRET_KEY,
      profileId: MOCK_PROFILE_ID,
    },
  };
  const sandbox = readSandboxConfig(envFile);
  if ("config" in sandbox) {
    backends.sandbox = { ...sandbox.config, apiBaseUrl: sandbox.config.serverUrl };
  }

  /** @type {import("vite").Connect.NextHandleFunction} */
  const handle = (req, res, next) => {
    const path = req.url?.split("?")[0];
    if (path === "/api/backends" && req.method === "GET") {
      sendJson(res, 200, {
        mock: {
          publishableKey: MOCK_PUBLISHABLE_KEY,
          apiBaseUrl: mockUrl,
          scenarios: mockScenarios,
        },
        sandbox:
          "config" in sandbox
            ? { publishableKey: sandbox.config.publishableKey, apiBaseUrl: "" }
            : { unavailable: sandbox.reason },
      });
      return;
    }
    if (path === "/api/payments" && req.method === "POST") {
      // SECURITY: only the playground page may create payments (no cross-site form posts).
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (origin !== undefined && origin !== `http://${host ?? ""}`) {
        sendJson(res, 403, { error: { message: "cross-origin request" } });
        return;
      }
      readBody(req)
        .then((body) => createPayment(backends, body))
        .then(({ status, body }) => {
          sendJson(res, status, body);
        })
        .catch((/** @type {unknown} */ error) => {
          sendJson(res, 500, { error: { message: String(error) } });
        });
      return;
    }
    next();
  };

  return {
    name: "playground-merchant-api",
    configureServer(server) {
      server.middlewares.use(handle);
      const note = "config" in sandbox ? "sandbox enabled" : `sandbox disabled (${sandbox.reason})`;
      server.config.logger.info(`  merchant api: /api/payments, mock + ${note}`);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle);
    },
  };
}

/**
 * @param {Record<string, Backend>} backends
 * @param {unknown} input
 * @returns {Promise<{ status: number, body: unknown }>}
 */
async function createPayment(backends, input) {
  const request = parseCreateRequest(input, backends);
  if (typeof request === "string") return { status: 400, body: { error: { message: request } } };
  const backend = /** @type {Backend} */ (backends[request.backend]);

  const response = await fetch(`${backend.serverUrl}/payments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "api-key": backend.secretKey,
    },
    body: JSON.stringify({
      amount: request.amount,
      currency: request.currency,
      confirm: false,
      profile_id: backend.profileId,
      authentication_type: request.authenticationType,
      capture_method: "automatic",
      ...(request.customerId !== undefined && { customer_id: request.customerId }),
      ...(request.sessionExpiry !== undefined && { session_expiry: request.sessionExpiry }),
      ...(request.backend === "mock" && { metadata: { mock_scenario: request.scenario } }),
      return_url: "http://localhost:5252/",
      description: "Hyperswitch playground",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const payment = /** @type {any} */ (await response.json().catch(() => undefined));
  if (!response.ok || typeof payment?.client_secret !== "string") {
    // The backend's own error envelope, so the page shows what the backend said.
    return {
      status: 502,
      body: payment?.error ? { error: payment.error } : { error: { message: "bad response" } },
    };
  }
  return {
    status: 200,
    body: {
      backend: request.backend,
      paymentId: payment.payment_id,
      clientSecret: payment.client_secret,
      status: payment.status,
      amount: payment.amount,
      currency: payment.currency,
      publishableKey: backend.publishableKey,
      apiBaseUrl: request.backend === "mock" ? backend.apiBaseUrl : "",
    },
  };
}

/**
 * @param {unknown} input
 * @param {Record<string, Backend>} backends
 */
function parseCreateRequest(input, backends) {
  if (typeof input !== "object" || input === null) return "body must be a JSON object";
  const body = /** @type {Record<string, unknown>} */ (input);
  const backend = body.backend ?? "mock";
  if (typeof backend !== "string" || !Object.hasOwn(backends, backend)) {
    return backend === "sandbox"
      ? "sandbox is not configured (apps/playground/.env)"
      : "backend must be mock or sandbox";
  }
  const amount = body.amount ?? 6540;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 0) {
    return "amount must be a non-negative integer (minor units)";
  }
  const currency = body.currency ?? "USD";
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) {
    return "currency must be an ISO 4217 code";
  }
  const authenticationType = body.authenticationType ?? "no_three_ds";
  if (typeof authenticationType !== "string" || !authenticationTypes.includes(authenticationType)) {
    return `authenticationType must be one of: ${authenticationTypes.join(", ")}`;
  }
  const customerId = body.customerId === "" ? undefined : body.customerId;
  if (customerId !== undefined && (typeof customerId !== "string" || customerId.length > 64)) {
    return "customerId must be a string of at most 64 characters";
  }
  const sessionExpiry = body.sessionExpiry;
  if (sessionExpiry !== undefined && !Number.isSafeInteger(sessionExpiry)) {
    return "sessionExpiry must be an integer (seconds)";
  }
  const scenario = body.scenario ?? "cards";
  if (typeof scenario !== "string" || !mockScenarios.includes(scenario)) {
    return `scenario must be one of: ${mockScenarios.join(", ")}`;
  }
  return {
    backend,
    amount,
    currency,
    authenticationType,
    customerId: /** @type {string | undefined} */ (customerId),
    sessionExpiry: /** @type {number | undefined} */ (sessionExpiry),
    scenario,
  };
}

/** @param {import("node:http").IncomingMessage} req */
function readBody(req) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    req.on("data", (/** @type {Buffer} */ chunk) => {
      size += chunk.length;
      if (size > maxBodyBytes) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        resolve(undefined);
      }
    });
    req.on("error", reject);
  });
}

/**
 * @param {import("node:http").ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}
