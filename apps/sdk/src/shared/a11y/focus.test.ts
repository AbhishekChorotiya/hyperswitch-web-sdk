// @vitest-environment jsdom
// Tests focusing the first invalid input and the polite live region.
import { afterEach, describe, expect, it } from "vitest";

import { focusFirstInvalid } from "./focus.js";
import { announce } from "./live-region.js";

afterEach(() => {
  document.body.replaceChildren();
});

function makeInput(isInvalid: boolean): HTMLInputElement {
  const input = document.createElement("input");
  if (isInvalid) input.setAttribute("aria-invalid", "true");
  document.body.append(input);
  return input;
}

describe("focusFirstInvalid", () => {
  it("focuses the first invalid input in the given order", () => {
    const a = makeInput(false);
    const b = makeInput(true);
    const c = makeInput(true);
    expect(focusFirstInvalid([a, null, b, c])).toBe(true);
    expect(document.activeElement).toBe(b);
  });

  it("does nothing when every input is valid", () => {
    const input = makeInput(false);
    expect(focusFirstInvalid([input])).toBe(false);
    expect(document.activeElement).not.toBe(input);
  });
});

describe("announce", () => {
  it("writes into one polite status region", () => {
    announce("2 errors");
    document.body.replaceChildren();
    announce("1 error");
    const regions = document.querySelectorAll('[aria-live="polite"]');
    expect(regions).toHaveLength(1);
    expect(regions[0]?.textContent).toBe("1 error");
  });
});
