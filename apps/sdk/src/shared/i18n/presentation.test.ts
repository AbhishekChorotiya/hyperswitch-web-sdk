// Tests reading and merging the presentation a frame receives.
import { describe, expect, it } from "vitest";

import { mergePresentation, readPresentation } from "./presentation.js";

describe("readPresentation", () => {
  it("copies only the known keys, as own properties", () => {
    const payload: unknown = JSON.parse(
      '{"appearance":{"theme":"none"},"locale":"ar","extra":1,"__proto__":{"fonts":[1]}}',
    );
    expect(readPresentation(payload)).toEqual({ appearance: { theme: "none" }, locale: "ar" });
  });

  it("returns nothing for anything that is not an object", () => {
    for (const payload of [undefined, null, "x", 1, [1]])
      expect(readPresentation(payload)).toEqual({});
  });
});

describe("mergePresentation", () => {
  it("keeps what an update omits and replaces what it gives, including with {}", () => {
    const current = { appearance: { density: "compact" }, locale: "ar" };
    expect(mergePresentation(current, { locale: "en" })).toEqual({
      appearance: { density: "compact" },
      locale: "en",
    });
    expect(mergePresentation(current, { appearance: {} })).toEqual({
      appearance: {},
      locale: "ar",
    });
    expect(mergePresentation(current, {})).toEqual(current);
  });
});
