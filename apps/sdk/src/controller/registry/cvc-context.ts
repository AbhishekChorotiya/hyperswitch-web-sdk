// Forwards the detected card brand from the number field to unbranded security code fields.
import { CARD_BRAND_SPECS } from "@openpurchase/core/domain";
import type { CardBrand } from "@openpurchase/core/public";

import type { FrameRegistry, LinkedFrame } from "./frame-registry.js";

export interface CvcContext {
  /** Handles a `field.state` from `frameId`; only a number field's brand counts. */
  onFieldState(frameId: string, state: { field: string; brand?: CardBrand | undefined }): void;
  /** Tells a newly linked security code field what is already known. */
  sendTo(frame: LinkedFrame): void;
  /** The number field went away, so the brand is stale. */
  clear(): void;
}

export function createCvcContext(registry: FrameRegistry): CvcContext {
  let brand: CardBrand | undefined;

  // SECURITY: the brand and its code length are all an unbranded cvc field learns; no digits, no BIN (doc 06).
  const send = (frame: LinkedFrame): void => {
    if (frame.type !== "cardCvc" || frame.isSavedCvc) return;
    const cvcLength = brand === undefined ? undefined : CARD_BRAND_SPECS[brand].cvcLength;
    frame.link.emit("field.context", {
      ...(brand !== undefined && { brand }),
      ...((cvcLength === 3 || cvcLength === 4) && { cvcLength }),
    });
  };
  const sendToAll = (): void => {
    for (const frame of registry.linked()) send(frame);
  };

  return {
    onFieldState(frameId, state) {
      // SECURITY: trust the announced type, never what the frame says about itself.
      const type = registry.get(frameId)?.type;
      if ((type !== "cardNumber" && type !== "card") || state.field !== "cardNumber") return;
      if (state.brand === brand) return;
      brand = state.brand;
      sendToAll();
    },
    sendTo: send,
    clear() {
      if (brand === undefined) return;
      brand = undefined;
      sendToAll();
    },
  };
}
