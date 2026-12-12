// @vitest-environment jsdom
// Tests applying a theme: the adopted sheet path, and the token-only CSSOM fallback.
import { afterEach, describe, expect, it, vi } from "vitest";

import { applyTheme } from "./apply.js";
import { compileAppearance } from "./compile.js";
import { createThemeApplier } from "./presentation.js";

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("style");
});

// A document without constructable stylesheets, backed by jsdom's root element for the CSSOM writes.
function legacyDocument(): Document {
  return {
    defaultView: {
      CSSStyleSheet: class {
        readonly isLegacy = true;
      },
    },
    documentElement: document.documentElement,
    fonts: { add: () => undefined, delete: () => undefined },
  } as unknown as Document;
}

describe("applyTheme", () => {
  it("falls back to token-only CSSOM writes without constructable stylesheets", () => {
    const { sheet, vars } = compileAppearance({
      tokens: { "color.action.primary": "#0a5" },
      parts: { input: { color: "red" } },
    });
    const note = applyTheme(legacyDocument(), sheet, vars);
    expect(note).toContain("only token overrides");
    expect(document.documentElement.style.getPropertyValue("--op-color-action-primary")).toBe(
      "#0a5",
    );
    // Parts are not applied: the fallback never creates a style element or a style rule.
    expect(document.querySelectorAll("style")).toHaveLength(0);
    expect(document.documentElement.getAttribute("style")).not.toContain("color: red");
    expect(document.documentElement.getAttribute("style")).toBe("--op-color-action-primary: #0a5;");
  });

  it("removes a token that a later update no longer sets", () => {
    const doc = legacyDocument();
    applyTheme(doc, "", new Map([["--op-radius-control", "1px"]]));
    applyTheme(doc, "", new Map());
    expect(document.documentElement.style.getPropertyValue("--op-radius-control")).toBe("");
  });

  it("keeps one adopted sheet and replaces its text", () => {
    const replaced: string[] = [];
    class FakeSheet {
      replaceSync(text: string) {
        replaced.push(text);
      }
    }
    const adopted: unknown[] = [];
    const fakeDoc = {
      defaultView: { CSSStyleSheet: FakeSheet },
      get adoptedStyleSheets() {
        return adopted;
      },
      set adoptedStyleSheets(value: unknown[]) {
        adopted.splice(0, adopted.length, ...value);
      },
    } as unknown as Document;
    expect(applyTheme(fakeDoc, "a", new Map())).toBeUndefined();
    expect(applyTheme(fakeDoc, "b", new Map())).toBeUndefined();
    expect(adopted).toHaveLength(1);
    expect(replaced).toEqual(["a", "b"]);
  });
});

describe("createThemeApplier", () => {
  it("does nothing for an empty presentation until something was applied", async () => {
    const applier = createThemeApplier(legacyDocument(), []);
    expect(await applier.apply({})).toEqual([]);
    expect(document.documentElement.getAttribute("style")).toBeNull();
    await applier.apply({ appearance: { tokens: { "radius.control": "2px" } } });
    expect(document.documentElement.style.getPropertyValue("--op-radius-control")).toBe("2px");
    // `{}` resets: the earlier override is gone.
    await applier.apply({ appearance: {} });
    expect(document.documentElement.style.getPropertyValue("--op-radius-control")).toBe("");
  });

  it("reports dropped items by name", async () => {
    const applier = createThemeApplier(legacyDocument(), []);
    const issues = await applier.apply({
      appearance: { tokens: { "color.nope": "red" } },
      fonts: [{ family: "Inter", src: "https://evil.test/x.woff2" }],
    });
    expect(issues.join()).toContain("tokens.color.nope");
    expect(issues.join()).toContain("fonts[0]");
  });
});
