// Tests the English message lookup.
import { describe, expect, it } from "vitest";

import { message } from "./messages.js";

describe("message", () => {
  it("returns the English text for a key", () => {
    expect(message("card.number.label")).toBe("Card number");
  });
});
