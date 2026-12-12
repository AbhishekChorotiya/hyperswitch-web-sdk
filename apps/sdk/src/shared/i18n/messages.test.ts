// Tests the English message lookup.
import { describe, expect, it } from "vitest";

import { message } from "./messages.js";

describe("message", () => {
  it("returns the English text for a key", () => {
    expect(message("card.number.label")).toBe("Card number");
  });

  it("has a text for every split-field error", () => {
    expect(message("error.cvc_required")).toBe("Enter the security code.");
    expect(message("error.field_required")).toBe("Enter the name on the card.");
    expect(message("error.field_invalid")).toBe("Enter a valid name.");
  });
});
