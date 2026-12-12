import type { PaymentSession } from "@openpurchase/js";

import { readElementsOptions } from "./appearance.js";
import { elements, showIn } from "./dom.js";

// Mounted new-card elements (one combined, or four split).
let fieldElements: { destroy(): void }[] = [];

const isSplit = (): boolean => elements.modeSelect?.value === "split";

// The events carry completeness, brand and an error code, never card values.
export const mountNewCard = (next: PaymentSession): void => {
  const fields = next.elements(readElementsOptions());
  if (isSplit()) {
    const splitElements = [
      ["cardholderName", "#split-name", fields.create("cardholderName")],
      ["cardNumber", "#split-number", fields.create("cardNumber")],
      ["cardExpiry", "#split-expiry", fields.create("cardExpiry")],
      ["cardCvc", "#split-cvc", fields.create("cardCvc")],
    ] as const;
    for (const [type, selector, element] of splitElements) {
      element.on("change", (event) => {
        showIn(elements.cardEvents, { [type]: event });
      });
      element.mount(selector);
      fieldElements.push(element);
    }
  } else {
    const element = fields.create("card");
    element.on("change", (event) => {
      showIn(elements.cardEvents, event);
    });
    element.mount("#card");
    fieldElements.push(element);
  }
};

export const destroyNewCard = (): void => {
  for (const element of fieldElements) element.destroy();
  fieldElements = [];
};
