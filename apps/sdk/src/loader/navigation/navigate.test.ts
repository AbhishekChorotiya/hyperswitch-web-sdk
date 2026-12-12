// Tests for the loader's last-gate URL check and the single location.assign call.
import { afterEach, describe, expect, it, vi } from "vitest";

import { isNavigableUrl, navigatePage } from "./navigate.js";

const strict = { isLocalHttpAllowed: false };
const dev = { isLocalHttpAllowed: true };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isNavigableUrl", () => {
  it("accepts https and returns the parsed URL", () => {
    expect(isNavigableUrl("https://bank.example/a?b=1", strict)?.href).toBe(
      "https://bank.example/a?b=1",
    );
  });

  it("rejects other schemes, credentials, garbage and long urls", () => {
    for (const raw of [
      "javascript:alert(1)",
      "data:text/html,x",
      "http://bank.example/",
      "https://user:pw@bank.example/",
      "https://user@bank.example/",
      "not a url",
      `https://bank.example/${"a".repeat(8192)}`,
    ]) {
      expect(isNavigableUrl(raw, dev)).toBeUndefined();
    }
  });

  it("allows http localhost only when the build allows local APIs", () => {
    expect(isNavigableUrl("http://localhost:5252/x", strict)).toBeUndefined();
    expect(isNavigableUrl("http://localhost:5252/x", dev)).toBeDefined();
    expect(isNavigableUrl("http://127.0.0.1/x", dev)).toBeDefined();
    expect(isNavigableUrl("http://localhost.evil.example/x", dev)).toBeUndefined();
  });
});

describe("isNavigableUrl on the SDK origin", () => {
  it("rejects the SDK's own origin even when local http is allowed", () => {
    expect(
      isNavigableUrl(`${__OP_SDK_ORIGIN__}/v1/element.html`, { isLocalHttpAllowed: true }),
    ).toBe(undefined);
  });
});

describe("navigatePage", () => {
  it("assigns the normalized href", () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    navigatePage(new URL("https://bank.example"));
    expect(assign).toHaveBeenCalledWith("https://bank.example/");
  });
});
