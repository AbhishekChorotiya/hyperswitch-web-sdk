import type {
  AvailablePaymentMethod,
  HyperError,
  PaymentSession,
  PaymentSessionOptions,
  PaymentSummary,
  SessionState,
} from "@hyperswitch/core/public";
import { IntegrationError } from "@hyperswitch/core/public";
import type { SessionSnapshot } from "@hyperswitch/core/session";

import { HandshakeError } from "../../shared/protocol/handshake.js";
import { createControllerLink } from "../../shared/protocol/links.js";
import { RpcError } from "../../shared/protocol/rpc-channel.js";
import { createControllerFrame } from "../frames/create-controller-frame.js";

/** Longer than the engine's worst case for E1: 3 attempts of 10 s plus backoff (doc 10 §8). */
const SESSION_INIT_TIMEOUT_MS = 45_000;

/**
 * Starts a session in a new controller frame and returns the merchant-facing proxy (doc 25 §3).
 * Snapshots pushed by the controller are mirrored here, so property reads stay synchronous.
 */
export async function initPaymentSession(
  page: { publishableKey: string; apiBaseUrl: string; locale: string },
  options: PaymentSessionOptions,
): Promise<PaymentSession> {
  const { clientSecret, sdkAuthorization, signal } = options;
  // Also checked by core; failing here saves creating a frame for an obvious mistake.
  if ((clientSecret === undefined) === (sdkAuthorization === undefined)) {
    throw new IntegrationError(
      "invalid_credential",
      "initPaymentSession(): pass exactly one of `clientSecret` or `sdkAuthorization`.",
    );
  }

  let frame;
  try {
    frame = await createControllerFrame(signal);
  } catch (error) {
    throw toPublicError(error);
  }
  const link = createControllerLink(frame.port);
  let snapshot: SessionSnapshot;
  try {
    snapshot = await link.request(
      "session.init",
      {
        ...page,
        ...(clientSecret !== undefined && { clientSecret }),
        ...(sdkAuthorization !== undefined && { sdkAuthorization }),
      },
      { signal, timeoutMs: SESSION_INIT_TIMEOUT_MS },
    );
  } catch (error) {
    link.close();
    frame.remove();
    throw toPublicError(error);
  }

  link.on("session.snapshot", (next) => {
    snapshot = next;
  });

  let isDestroyed = false;
  const session: PaymentSession = {
    get id(): string {
      return snapshot.id;
    },
    get state(): SessionState {
      return isDestroyed ? "destroyed" : snapshot.state;
    },
    get payment(): PaymentSummary {
      return snapshot.payment;
    },
    get paymentMethods(): readonly AvailablePaymentMethod[] {
      return snapshot.paymentMethods;
    },
    destroy() {
      if (isDestroyed) return;
      isDestroyed = true;
      // Removing the iframe ends the controller; its `pagehide` handler flushes telemetry.
      link.close();
      frame.remove();
    },
  };
  return Object.freeze(session);
}

/**
 * `initPaymentSession` rejects with `IntegrationError`, a `HyperError` or the abort reason
 * (doc 14 §1). Frame failures become `internal_error`; only a frame that did not answer is
 * worth retrying, not one that rejected the message.
 */
function toPublicError(error: unknown): unknown {
  if (!(error instanceof HandshakeError || error instanceof RpcError)) return error;
  return {
    type: "api_error",
    code: "internal_error",
    message: "Something went wrong. Try again.",
    isRetryable:
      error instanceof HandshakeError ||
      error.code === "rpc_timeout" ||
      error.code === "rpc_closed",
  } satisfies HyperError;
}
