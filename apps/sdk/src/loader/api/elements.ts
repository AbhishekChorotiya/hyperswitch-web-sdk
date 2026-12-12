// Implements session.elements(): creates the secure fields, enforces the conflict rules and tears them down with the session.
import {
  type CardFieldChangeEvent,
  type Elements,
  IntegrationError,
  type SecureFieldElement,
  type SecureFieldType,
} from "@openpurchase/core/public";
import { parseElementOptions } from "../../shared/index.js";
import type { CreateElementFrame } from "../frames/create-element-frame.js";
import { createFieldElement } from "./field-element.js";
import { createFocusRing } from "./focus-ring.js";
import type { ControllerLink } from "./payment-session-proxy.js";

const FIELD_TYPES: readonly string[] = [
  "card",
  "cardNumber",
  "cardExpiry",
  "cardCvc",
  "cardholderName",
] satisfies SecureFieldType[];

// The one security code field that belongs to a saved card sits outside the new-card set.
const SAVED_CVC_SLOT = "savedCvc";

export function createElements(deps: {
  controller: ControllerLink;
  controllerId: string;
  createFrame: CreateElementFrame;
}): Elements & { destroy(): void; focusFrame(frameId: string): void } {
  const ring = createFocusRing();
  const slots = new Map<string, SecureFieldElement<CardFieldChangeEvent>>();
  return {
    create(type: SecureFieldType, options?: object): SecureFieldElement<CardFieldChangeEvent> {
      // A JS caller may pass anything.
      if (!FIELD_TYPES.includes(type)) {
        throw new IntegrationError("invalid_option", "elements.create(): unknown element type.");
      }
      const frameOptions = parseElementOptions(options ?? {});
      if (frameOptions === undefined || (frameOptions.brand !== undefined && type !== "cardCvc")) {
        throw new IntegrationError(
          "invalid_option",
          "elements.create(): invalid options. `brand` is only for `cardCvc`.",
        );
      }
      const slot = type === "cardCvc" && frameOptions.brand !== undefined ? SAVED_CVC_SLOT : type;
      // One new-card set: the combined element or the split fields, never both; a field type at most once.
      const isCardSetTaken =
        slot !== SAVED_CVC_SLOT && (type === "card" ? hasNewCardField() : slots.has("card"));
      if (isCardSetTaken || slots.has(slot)) {
        throw new IntegrationError(
          "element_conflict",
          `elements.create(): this session already has ${
            slot === SAVED_CVC_SLOT
              ? "a saved-card security code element"
              : "that field or a conflicting card element"
          }. Destroy it first.`,
        );
      }
      const element = createFieldElement(type, frameOptions, {
        ...deps,
        ring,
        onDestroyed: () => {
          slots.delete(slot);
        },
      });
      slots.set(slot, element);
      return element;
    },
    focusFrame: (frameId) => {
      ring.focus(frameId);
    },
    destroy() {
      for (const element of [...slots.values()]) element.destroy();
    },
  };

  function hasNewCardField(): boolean {
    return [...slots.keys()].some((key) => key !== SAVED_CVC_SLOT);
  }
}
