// Tests for the shared api origin check: same message per caller, injectable predicate.
import { describe, expect, it } from "vitest";

import { assertAllowedApiOrigin } from "./assert-allowed-api-origin.js";

describe("assertAllowedApiOrigin", () => {
  it("passes an origin the predicate allows", () => {
    expect(() => {
      assertAllowedApiOrigin("https://ok.example", "retrievePayment", () => true);
    }).not.toThrow();
  });

  it("names the caller in the invalid_option error", () => {
    const refuse = (): boolean => false;
    expect(() => {
      assertAllowedApiOrigin("https://x.example", "OpenPurchase", refuse);
    }).toThrow(
      expect.objectContaining({
        code: "invalid_option",
        message:
          "OpenPurchase(): `apiBaseUrl` must be one of this SDK build's API origins (`OP_API_ORIGINS`).",
      }) as Error,
    );
    expect(() => {
      assertAllowedApiOrigin("https://x.example", "retrievePayment", refuse);
    }).toThrow(
      "retrievePayment(): `apiBaseUrl` must be one of this SDK build's API origins (`OP_API_ORIGINS`).",
    );
  });

  it("uses the build's allowlist by default", () => {
    expect(() => {
      assertAllowedApiOrigin("https://evil.example", "OpenPurchase");
    }).toThrow("OpenPurchase()");
  });
});
