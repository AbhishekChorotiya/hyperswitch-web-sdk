// Tests for the scroll lock: the page's overflow is hidden while locked and restored exactly.
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { lockScroll } from "./scroll-lock.js";

const root = document.documentElement;
afterEach(() => {
  root.removeAttribute("style");
});

describe("lockScroll", () => {
  it("hides overflow with priority and removes it again when nothing was set", () => {
    const unlock = lockScroll(root);
    expect(root.style.getPropertyValue("overflow")).toBe("hidden");
    expect(root.style.getPropertyPriority("overflow")).toBe("important");
    unlock();
    expect(root.style.getPropertyValue("overflow")).toBe("");
  });

  it("restores the previous value and priority", () => {
    root.style.setProperty("overflow", "scroll", "important");
    const unlock = lockScroll(root);
    unlock();
    expect(root.style.getPropertyValue("overflow")).toBe("scroll");
    expect(root.style.getPropertyPriority("overflow")).toBe("important");
  });

  it("keeps the page locked until the last of overlapping locks is released", () => {
    root.style.setProperty("overflow", "auto");
    const first = lockScroll(root);
    const second = lockScroll(root);
    first();
    expect(root.style.getPropertyValue("overflow")).toBe("hidden");
    first();
    expect(root.style.getPropertyValue("overflow")).toBe("hidden");
    second();
    expect(root.style.getPropertyValue("overflow")).toBe("auto");
  });
});
