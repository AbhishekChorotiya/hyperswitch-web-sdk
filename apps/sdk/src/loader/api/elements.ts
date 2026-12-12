// Implements session.elements(): hands out the session's one card element and tears it down with the session.
import { type CardElement, type Elements, IntegrationError } from "@openpurchase/core/public";

import type { CreateElementFrame } from "../frames/create-element-frame.js";
import { createCardElement } from "./card-element.js";
import type { ControllerLink } from "./payment-session-proxy.js";

export function createElements(deps: {
  controller: ControllerLink;
  controllerId: string;
  createFrame: CreateElementFrame;
}): Elements & { destroy(): void } {
  let card: CardElement | undefined;
  return {
    create(type) {
      // Only "card" exists; a JS caller may pass anything.
      if ((type as string) !== "card") {
        throw new IntegrationError("invalid_option", "elements.create(): unknown element type.");
      }
      if (card !== undefined) {
        throw new IntegrationError(
          "element_conflict",
          "elements.create(): this session already has a card element. Destroy it first.",
        );
      }
      const element = createCardElement({
        ...deps,
        onDestroyed: () => {
          card = undefined;
        },
      });
      card = element;
      return element;
    },
    destroy() {
      card?.destroy();
    },
  };
}
