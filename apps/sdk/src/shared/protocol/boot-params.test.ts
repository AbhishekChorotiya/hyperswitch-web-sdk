import { describe, expect, it } from "vitest";

import { type FrameBootParams, parseBootParams, toFrameUrl } from "./boot-params.js";
import { PROTOCOL_VERSION } from "./envelope.js";

const boot: FrameBootParams = {
  protocol: PROTOCOL_VERSION,
  runtime: "element",
  frameId: `el_${"a".repeat(16)}`,
  controllerId: `ctl_${"b".repeat(16)}`,
  hostOrigin: "https://merchant.example",
  bootNonce: "c".repeat(32),
};

/** The fragment exactly as `toFrameUrl` encodes it, for schema-invalid values. */
function fragmentOf(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const base64 = btoa(String.fromCharCode(...bytes));
  return `#${base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

describe("toFrameUrl / parseBootParams", () => {
  it("round-trips through the frame URL fragment", () => {
    const url = toFrameUrl("https://sdk.example", "1.2.3", boot);
    expect(url.startsWith("https://sdk.example/v1.2.3/element.html#")).toBe(true);
    expect(parseBootParams(new URL(url).hash)).toEqual(boot);
  });

  it("accepts an http host origin (localhost development)", () => {
    const hash = fragmentOf({ ...boot, hostOrigin: "http://localhost:5252" });
    expect(parseBootParams(hash)?.hostOrigin).toBe("http://localhost:5252");
  });

  it.each([
    ["not base64", "#!!!"],
    ["base64 of non-JSON", `#${btoa("hello")}`],
    ["an empty hash", ""],
  ])("returns undefined for %s", (name, hash) => {
    expect(parseBootParams(hash)).toBeUndefined();
  });

  it.each([
    ["a different protocol major", { ...boot, protocol: 2 }],
    ["an unknown runtime", { ...boot, runtime: "popup" }],
    ["a malformed frame id", { ...boot, frameId: "el_XYZ" }],
    ["a malformed controller id", { ...boot, controllerId: "el_" + "a".repeat(16) }],
    ["a non-URL host origin", { ...boot, hostOrigin: "javascript:alert(1)" }],
    ["a short boot nonce", { ...boot, bootNonce: "abc" }],
    ["an extra key", { ...boot, extra: true }],
    ["a non-object", "element"],
  ])("rejects %s", (name, params) => {
    expect(parseBootParams(fragmentOf(params))).toBeUndefined();
  });
});
