// Host-link handler for session.confirm: runs the engine's confirm and returns the public result.
import { type ConfirmResult, IntegrationError } from "@openpurchase/core/public";
import {
  type ConfirmOptions,
  type SessionEngine,
  toSecureFieldRef,
} from "@openpurchase/core/session";

import type { FrameRegistry } from "../registry/frame-registry.js";

interface ConfirmRequest {
  returnUrl?: string | undefined;
  paymentMethod?: { savedPaymentMethodId: string; cvcFrameId?: string | undefined } | undefined;
}

export function createSessionConfirmHandler(
  getEngine: () => SessionEngine | undefined,
  registry: FrameRegistry,
  onSettled?: () => void,
): (request: ConfirmRequest) => Promise<ConfirmResult> {
  return ({ returnUrl, paymentMethod }) => {
    const engine = getEngine();
    if (!engine) {
      throw new IntegrationError("invalid_option", "session.confirm needs session.init first.");
    }
    const options: ConfirmOptions = {
      ...(returnUrl !== undefined && { returnUrl }),
      ...(paymentMethod !== undefined && {
        paymentMethod: {
          savedPaymentMethodId: paymentMethod.savedPaymentMethodId,
          ...(paymentMethod.cvcFrameId !== undefined && {
            cvc: toSecureFieldRef(checkSavedCvcFrame(registry, paymentMethod.cvcFrameId)),
          }),
        },
      }),
    };
    // The overlay (if one was shown) goes away with the confirm, whatever its result.
    return engine.confirm(options).finally(onSettled);
  };
}

// SECURITY: the host names the frame; only one announced as a saved-card security code field and linked may answer.
function checkSavedCvcFrame(registry: FrameRegistry, frameId: string): string {
  const frame = registry.get(frameId);
  if (frame?.type !== "cardCvc" || !frame.isSavedCvc) {
    throw new IntegrationError(
      "invalid_option",
      "confirm(): `paymentMethod.cvc` must be a security code element created with `brand`.",
    );
  }
  if (!registry.linked().some((linked) => linked.frameId === frameId)) {
    throw new IntegrationError(
      "required_field_missing",
      "confirm(): mount the security code element first.",
    );
  }
  return frameId;
}
