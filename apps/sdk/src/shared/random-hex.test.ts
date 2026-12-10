// Tests for the random-hex generator.
import { describe, expect, it } from "vitest";

import { randomHex } from "./random-hex.js";

describe("randomHex", () => {
  it("returns two lowercase hex characters per byte", () => {
    expect(randomHex(16)).toMatch(/^[0-9a-f]{32}$/);
    expect(randomHex(8)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("returns a different value each call", () => {
    expect(randomHex(16)).not.toBe(randomHex(16));
  });
});
