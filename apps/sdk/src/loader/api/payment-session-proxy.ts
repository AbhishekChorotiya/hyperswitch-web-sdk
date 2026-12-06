import type {
  AvailablePaymentMethod,
  PaymentSession,
  PaymentSessionOptions,
  PaymentSummary,
  SessionState,
} from "@hyperswitch/core/public";
import { IntegrationError } from "@hyperswitch/core/public";
import type { SessionSnapshot } from "@hyperswitch/core/session";

import { createControllerLink } from "../../shared/protocol/links.js";
import { createControllerFrame } from "../frames/create-controller-frame.js";

/**
 * Starts a session in a new controller frame and returns the merchant-facing proxy (doc 25 §3).
 * Snapshots pushed by the controller are mirrored here, so property reads stay synchronous.
 */
export async function initPaymentSession(
  page: { publishableKey: string; apiBaseUrl: string; locale: string },
  options: PaymentSessionOptions,
): Promise<PaymentSession> {
  const { clientSecret, sdkAuthorization, nextActionUi = "sdk", signal } = options;
  if ((clientSecret === undefined) === (sdkAuthorization === undefined)) {
    throw new IntegrationError(
      "invalid_credential",
      "initPaymentSession(): pass exactly one of `clientSecret` or `sdkAuthorization`.",
    );
  }

  const frame = await createControllerFrame(signal ? { signal } : {});
  const link = createControllerLink(frame.port);
  let snapshot: SessionSnapshot;
  try {
    snapshot = await link.request(
      "session.init",
      {
        ...page,
        nextActionUi,
        ...(clientSecret !== undefined && { clientSecret }),
        ...(sdkAuthorization !== undefined && { sdkAuthorization }),
      },
      signal ? { signal } : {},
    );
  } catch (error) {
    link.close();
    frame.remove();
    throw error;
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
      // Tell the controller to abort flows and flush telemetry, then tear down without waiting:
      // removing the iframe ends the controller in any case (doc 05 §9).
      link.emit("session.destroy", {});
      link.close();
      frame.remove();
    },
  };
  return Object.freeze(session);
}
