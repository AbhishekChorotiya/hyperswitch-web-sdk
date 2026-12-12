// Tests the value sanitizer against an attack corpus and the shapes it must keep.
import { describe, expect, it } from "vitest";

import { isVisibleColor, parseLength, sanitizeValue } from "./css-value.js";

const ATTACKS: readonly (readonly [string, string])[] = [
  ["url() with a space", "url( 'x' )"],
  ["URL uppercase", "URL(https://evil.test/x)"],
  ["unquoted url", "url(https://evil.test/x)"],
  ["CSS hex escape in url", "u\\72l(x)"],
  ["escape in an ident", "r\\65d"],
  ["declaration break-out", "red;position:fixed"],
  ["rule break-out", "red}@import url(x)"],
  ["@import", "@import 'x'"],
  ["!important", "red !important"],
  ["closing style tag", "red</style>"],
  ["expression()", "expression(alert(1))"],
  ["var()", "var(--x)"],
  ["var() inside calc", "calc(var(--x) + 1px)"],
  ["attr()", "attr(data-x)"],
  ["image-set()", "image-set('x' 1x)"],
  ["comment", "red/* x */"],
  ["bad string", 'red"'],
  ["string outside font-family", '"Inter"'],
  ["unicode range", "U+0025-00FF"],
  ["brackets", "[x]"],
  ["colon", "a:b"],
  ["CDO", "<!--"],
  ["nul", "red\u0000"],
  ["newline", "red\nblue"],
  ["bidi override", "re‮d"],
  ["bidi isolate", "⁦red"],
  ["byte order mark", "﻿red"],
  ["zero width space", "re​d"],
  ["delete", "red\u007F"],
  ["unknown function", "paint(x)"],
  ["unknown unit", "10vw"],
  ["huge number", "1e999px"],
  ["too long", "a".repeat(201)],
  ["reserved placeholder", "--op-ref-0"],
  ["custom property ident", "--x"],
  ["unknown token reference", "{color.nope}"],
  ["reference to a reference token", "{ref.color.blue.600}"],
  ["prototype reference", "{__proto__.x}"],
  ["empty", ""],
  ["unbalanced parenthesis", "calc(1px"],
  ["extra closing parenthesis", "1px)"],
  ["too deep", "calc(((((1px)))))"],
  ["invalid hash", "#12"],
];

describe("sanitizeValue", () => {
  it.each(ATTACKS)("rejects %s", (name, input) => {
    expect(sanitizeValue(input)).toHaveProperty("reason");
  });

  it("rejects more than 64 tokens", () => {
    expect(sanitizeValue(Array.from({ length: 70 }, () => "1px").join(","))).toHaveProperty(
      "reason",
    );
  });

  it.each([
    ["#2563eb", "#2563eb"],
    ["rgb(10 20 30 / 0.5)", "rgb(10 20 30 / 0.5)"],
    ["RGB(1,2,3)", "rgb(1,2,3)"],
    ["0 0 0 3px #2563eb", "0 0 0 3px #2563eb"],
    ["calc(1px + 2px)", "calc(1px + 2px)"],
    ["color-mix(in srgb, red 50%, blue)", "color-mix(in srgb, red 50%, blue)"],
    ["  1px    solid   red ", "1px solid red"],
  ])("keeps %s", (input, expected) => {
    expect(sanitizeValue(input)).toEqual({ value: expected });
  });

  it("turns a token reference into the token's variable", () => {
    expect(sanitizeValue("0 0 0 3px {color.focus.ring}")).toEqual({
      value: "0 0 0 3px var(--op-color-focus-ring)",
    });
  });

  it("allows quoted strings only in font-family values", () => {
    expect(sanitizeValue('"Inter", system-ui', true)).toEqual({ value: '"Inter", system-ui' });
    expect(sanitizeValue("'Inter'", true)).toEqual({ value: '"Inter"' });
    expect(sanitizeValue('"a\\"b"', true)).toHaveProperty("reason");
    expect(sanitizeValue('"a\'b"', true)).toHaveProperty("reason");
  });

  it("only ever returns characters from the safe set", () => {
    for (const [, input] of ATTACKS) {
      const result = sanitizeValue(input, true);
      if ("value" in result) expect(result.value).toMatch(/^[\w\s#%.,()+*/"-]*$/);
    }
  });
});

describe("parseLength", () => {
  it("reads lengths and a bare zero only", () => {
    expect(parseLength("2px")).toEqual({ amount: 2, unit: "px" });
    expect(parseLength("1.5rem")).toEqual({ amount: 1.5, unit: "rem" });
    expect(parseLength("0")).toEqual({ amount: 0, unit: "px" });
    expect(parseLength("5")).toBeUndefined();
    expect(parseLength("calc(1px)")).toBeUndefined();
  });
});

describe("isVisibleColor", () => {
  it.each([
    "transparent",
    "currentcolor",
    "#0000",
    "#12345600",
    "rgba(0,0,0,0)",
    "rgb(0 0 0 / 0)",
    "rgb(0 0 0 / 0.0)",
    "rgb(0 0 0 / .0)",
    "rgb(0 0 0 / 0e0)",
    "rgb(0 0 0 / 0%)",
    "rgb(0 0 0 / none)",
    "rgb(0 0 0 / 1e-9)",
    "rgb(1e2 0 0)",
    "hsl(0 0% 0% / 0%)",
    "rgb(calc(1) 0 0)",
    "color-mix(in srgb, red, blue)",
    "oklch(0.5 0.2 30 / 0)",
    "var(--x)",
    "notacolour",
  ])("rejects %s", (value) => {
    expect(isVisibleColor(value)).toBe(false);
  });

  it.each([
    "#2563eb",
    "#fff",
    "#00000080",
    "#0008",
    "red",
    "RebeccaPurple",
    "rgb(0 0 0 / 0.5)",
    "rgba(0, 0, 0, 0.1)",
    "rgb(10, 20, 30)",
    "hsl(210 50% 40% / 50%)",
    "hsla(210, 50%, 40%, 1)",
  ])("accepts %s", (value) => {
    expect(isVisibleColor(value)).toBe(true);
  });
});

describe("exponent notation", () => {
  it.each(["1e3px", "1E3px", "2e+1rem", "5e-1px", "1e3", "1e2%", "calc(1e3px)"])(
    "sanitizeValue rejects %s",
    (value) => {
      expect("reason" in sanitizeValue(value)).toBe(true);
    },
  );

  it("keeps the em unit, whose name starts with e", () => {
    expect(sanitizeValue("1em")).toEqual({ value: "1em" });
    expect(parseLength("1e3px")).toBeUndefined();
  });
});
