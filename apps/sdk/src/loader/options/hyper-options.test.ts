import { IntegrationError } from "@hyperswitch/core/public";
import { describe, expect, it } from "vitest";

import { parseHyperOptions } from "./hyper-options.js";

function failure(options: unknown): IntegrationError {
  try {
    parseHyperOptions(options);
  } catch (error) {
    if (error instanceof IntegrationError) return error;
  }
  throw new Error("expected parseHyperOptions to throw an IntegrationError");
}

describe("parseHyperOptions", () => {
  it("defaults to no options", () => {
    expect(parseHyperOptions()).toEqual({});
    expect(parseHyperOptions({})).toEqual({});
  });

  it("accepts a locale and an allowed API origin", () => {
    expect(parseHyperOptions({ locale: "en-GB" })).toEqual({ locale: "en-GB" });
    expect(parseHyperOptions({ apiBaseUrl: "https://sandbox.hyperswitch.io" })).toEqual({
      apiBaseUrl: "https://sandbox.hyperswitch.io",
    });
    // Development build: the playground mock backend is allowed.
    expect(parseHyperOptions({ apiBaseUrl: "http://localhost:5252" })).toEqual({
      apiBaseUrl: "http://localhost:5252",
    });
  });

  it("names an unknown option (typo guard)", () => {
    const error = failure({ localee: "en" });
    expect(error.code).toBe("invalid_option");
    expect(error.message).toContain("unknown option `localee`");
  });

  it.each([
    ["an API URL with a path", { apiBaseUrl: "https://api.example.com/v1" }, "apiBaseUrl"],
    ["a plain-http API origin", { apiBaseUrl: "http://api.example.com" }, "apiBaseUrl"],
    ["a one-letter locale", { locale: "x" }, "locale"],
  ])("rejects %s", (name, options, field) => {
    const error = failure(options);
    expect(error.code).toBe("invalid_option");
    expect(error.message).toContain(`invalid option \`${field}\``);
  });

  it("rejects a non-object", () => {
    expect(failure("en-GB").code).toBe("invalid_option");
  });
});
