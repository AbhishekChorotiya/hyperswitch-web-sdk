// Builds the PaymentSession proxy: starts a controller frame and mirrors its snapshots locally.
import {
  type AvailablePaymentMethod,
  type ConfirmParams,
  type ConfirmResult,
  type Elements,
  type ElementsOptions,
  type OpError,
  IntegrationError,
  isOpError,
  type PaymentMethodsChange,
  type PaymentSession,
  type PaymentSessionOptions,
  type PaymentSummary,
  type SavedPaymentMethod,
  type SessionState,
} from "@openpurchase/core/public";
import type { SessionSnapshot } from "@openpurchase/core/session";

import { createControllerLink, HandshakeError, RpcError } from "../../shared/index.js";
import { createControllerFrame } from "../frames/create-controller-frame.js";
import { createElementFrame } from "../frames/create-element-frame.js";
import { createOverlayFrame } from "../frames/create-overlay-frame.js";
import { isNavigableUrl, navigatePage } from "../navigation/navigate.js";
import { createOverlayManager } from "../overlay/overlay-manager.js";
import { createPresentationStore } from "../presentation/presentation-store.js";
import { createElements } from "./elements.js";
import { frameIdOf } from "./field-element.js";

export type ControllerLink = ReturnType<typeof createControllerLink>;

// Longer than the engine's worst case for E1: 3 attempts of 10 s plus backoff.
const SESSION_INIT_TIMEOUT_MS = 45_000;
// Longer than the controller's confirm worst case: the engine's 100 s deadline, which pauses while a 3DS challenge is
// shown, plus that challenge's 10 min inactivity cap, plus the reconcile after it.
const CONFIRM_TIMEOUT_MS = 12 * 60_000;
const OVERLAY_EXPECT_TIMEOUT_MS = 10_000;

// Snapshots are mirrored locally so property reads on the proxy stay synchronous.
export async function initPaymentSession(
  // `locale` goes to the backend; `requestedLocale` is the merchant's own choice, which the UI resolves itself.
  page: {
    publishableKey: string;
    apiBaseUrl: string;
    locale: string;
    requestedLocale?: string | undefined;
  },
  options: PaymentSessionOptions,
): Promise<PaymentSession> {
  const { requestedLocale, ...sessionPage } = page;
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
  // SECURITY: like navigation, an overlay is honoured only while the merchant's confirm() is waiting.
  const presentation = createPresentationStore({ requestedLocale });
  const overlay = createOverlayManager({
    isConfirmInFlight: () => confirmsInFlight > 0,
    createFrame: () =>
      createOverlayFrame({
        controllerId: frame.controllerId,
        presentation,
        announce: async (frameId) => {
          await link.request(
            "overlay.expect",
            { frameId },
            { timeoutMs: OVERLAY_EXPECT_TIMEOUT_MS },
          );
        },
      }),
    onRemoved: (frameId) => {
      link.emit("frame.gone", { frameId });
    },
  });
  link.handle("overlay.request", () => overlay.request());
  link.on("overlay.release", () => {
    overlay.release();
  });
  let snapshot: SessionSnapshot;
  try {
    snapshot = await link.request(
      "session.init",
      {
        ...sessionPage,
        ...(clientSecret !== undefined && { clientSecret }),
        ...(sdkAuthorization !== undefined && { sdkAuthorization }),
      },
      { signal, timeoutMs: SESSION_INIT_TIMEOUT_MS },
    );
  } catch (error) {
    overlay.destroy();
    link.close();
    frame.remove();
    throw toPublicError(error);
  }

  const changeListeners = new Set<(change: PaymentMethodsChange) => void>();
  link.on("session.snapshot", (next) => {
    snapshot = next;
  });
  // The controller sends this after the snapshot that holds the new lists, so the mirror is already current.
  link.on("session.event", () => {
    const change = {
      paymentMethods: snapshot.paymentMethods,
      savedPaymentMethods: snapshot.savedPaymentMethods,
    };
    for (const listener of changeListeners) listener(change);
  });

  const elements = createElements({
    controller: link,
    controllerId: frame.controllerId,
    createFrame: createElementFrame,
    presentation,
  });
  link.on("frame.focus", ({ frameId }) => {
    elements.focusFrame(frameId);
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
    get savedPaymentMethods(): readonly SavedPaymentMethod[] {
      return snapshot.savedPaymentMethods;
    },
    elements(options?: ElementsOptions): Elements {
      // A bare call never resets what an earlier `elements({ appearance })` set.
      if (options !== undefined) elements.update(options);
      return elements;
    },
    async refresh(options): Promise<{ error?: OpError }> {
      if (isDestroyed) {
        throw new IntegrationError("session_destroyed", "refresh(): the session was destroyed.");
      }
      try {
        return await link.request(
          "session.refresh",
          {},
          { signal: options?.signal, timeoutMs: SESSION_INIT_TIMEOUT_MS },
        );
      } catch (error) {
        // A frame that did not answer is a failed refresh, not a broken integration.
        const mapped = toPublicError(error);
        if (isOpError(mapped)) return { error: mapped };
        throw mapped;
      }
    },
    on(type, listener) {
      if ((type as string) !== "paymentmethodschange") {
        throw new IntegrationError("invalid_option", "on(): unknown event type.");
      }
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    },
    async confirm(params?: ConfirmParams): Promise<ConfirmResult> {
      if (isDestroyed) {
        throw new IntegrationError("session_destroyed", "confirm(): the session was destroyed.");
      }
      const { returnUrl, paymentMethod, signal } = params ?? {};
      const request = {
        ...(returnUrl !== undefined && { returnUrl }),
        ...(paymentMethod !== undefined && {
          paymentMethod: {
            savedPaymentMethodId: paymentMethod.savedPaymentMethodId,
            // SECURITY: the element handle becomes its frame id; the code itself never reaches this page's JS.
            ...(paymentMethod.cvc !== undefined && { cvcFrameId: frameIdOf(paymentMethod.cvc) }),
          },
        }),
      };
      confirmsInFlight += 1;
      try {
        // The signal only stops this wait; it is never sent to the controller.
        return await link.request("session.confirm", request, {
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
        // Also on an RPC timeout: the overlay must not outlive the confirm, and scroll and focus come back.
        if (confirmsInFlight === 0) overlay.release();
      }
    },
    destroy() {
      if (isDestroyed) return;
      isDestroyed = true;
      elements.destroy();
      changeListeners.clear();
      overlay.destroy();
      // Removing the iframe ends the controller; its `pagehide` handler flushes telemetry.
      link.close();
      frame.remove();
    },
  };
  return Object.freeze(session);
}

// Only a frame that didn't answer (timeout/closed) is worth retrying, not one that rejected the message.
export function toPublicError(error: unknown): unknown {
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
