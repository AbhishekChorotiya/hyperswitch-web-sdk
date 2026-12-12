// Builds the PaymentSession proxy: starts a controller frame and mirrors its snapshots locally.
import {
  type AvailablePaymentMethod,
  type ConfirmParams,
  type ConfirmResult,
  type Elements,
  type OpError,
  IntegrationError,
  type PaymentSession,
  type PaymentSessionOptions,
  type PaymentSummary,
  type SessionState,
} from "@openpurchase/core/public";
import type { SessionSnapshot } from "@openpurchase/core/session";

import { createControllerLink, HandshakeError, RpcError } from "../../shared/index.js";
import { createControllerFrame } from "../frames/create-controller-frame.js";
import { createElementFrame } from "../frames/create-element-frame.js";
import { isNavigableUrl, navigatePage } from "../navigation/navigate.js";
import { createElements } from "./elements.js";

export type ControllerLink = ReturnType<typeof createControllerLink>;

// Longer than the engine's worst case for E1: 3 attempts of 10 s plus backoff.
const SESSION_INIT_TIMEOUT_MS = 45_000;
// Longer than the controller's confirm worst case: the request, then reconcile (about 31 s of backoff plus calls).
const CONFIRM_TIMEOUT_MS = 120_000;

// Snapshots are mirrored locally so property reads on the proxy stay synchronous.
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
  let confirmsInFlight = 0;
  // SECURITY: the controller may only move the page while the merchant's confirm() is waiting; the loader re-checks the URL.
  link.handle("navigate.request", ({ url }) => {
    const target =
      confirmsInFlight > 0
        ? isNavigableUrl(url, { isLocalHttpAllowed: __OP_ALLOW_LOCAL_API__ })
        : undefined;
    if (!target) return { accepted: false };
    // Later than the reply, so the controller hears `accepted` before the page unloads.
    setTimeout(() => {
      navigatePage(target);
    }, 0);
    return { accepted: true };
  });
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

  const elements = createElements({
    controller: link,
    controllerId: frame.controllerId,
    createFrame: createElementFrame,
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
    elements(): Elements {
      return elements;
    },
    async confirm(params?: ConfirmParams): Promise<ConfirmResult> {
      if (isDestroyed) {
        throw new IntegrationError("session_destroyed", "confirm(): the session was destroyed.");
      }
      const { returnUrl, signal } = params ?? {};
      confirmsInFlight += 1;
      try {
        // The signal only stops this wait; it is never sent to the controller.
        return await link.request("session.confirm", returnUrl === undefined ? {} : { returnUrl }, {
          signal,
          timeoutMs: CONFIRM_TIMEOUT_MS,
        });
      } catch (error) {
        if (error instanceof RpcError && ["rpc_timeout", "rpc_closed"].includes(error.code)) {
          // The payment may have gone through: say so rather than suggest paying again.
          return {
            status: "unknown",
            payment: snapshot.payment,
            error: {
              type: "api_error",
              code: "payment_outcome_unknown",
              message:
                "We could not confirm the result of this payment. Do not pay again until it has been checked.",
              isRetryable: false,
            },
          };
        }
        throw toPublicError(error);
      } finally {
        confirmsInFlight -= 1;
      }
    },
    destroy() {
      if (isDestroyed) return;
      isDestroyed = true;
      elements.destroy();
      // Removing the iframe ends the controller; its `pagehide` handler flushes telemetry.
      link.close();
      frame.remove();
    },
  };
  return Object.freeze(session);
}

// Only a frame that didn't answer (timeout/closed) is worth retrying, not one that rejected the message.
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
  } satisfies OpError;
}
