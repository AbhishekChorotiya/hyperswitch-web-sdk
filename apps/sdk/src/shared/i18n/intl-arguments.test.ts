// @vitest-environment jsdom
// Tests that an override substitutes only the placeholders its message declares, using a catalog that has arguments.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./catalogs.js", () => ({
  en: { "test.greeting": "Hello {name}", "test.plain": "Plain" },
  loadCatalog: () => Promise.resolve({ "test.greeting": "Bonjour {name}", "test.plain": "Simple" }),
}));

const { configureLocale, message } = await import("./intl.js");

afterEach(async () => {
  await configureLocale(document, {});
});

describe("override arguments", () => {
  it("fills the declared placeholder and leaves any other literal", async () => {
    await configureLocale(document, {
      localeOverrides: {
        en: { "test.greeting": "Welcome {name} {other}", "test.plain": "No {name}" },
      },
    });
    // @ts-expect-error the mocked catalog has its own keys
    expect(message("test.greeting", { name: "Ada", other: "x" })).toBe("Welcome Ada {other}");
    // @ts-expect-error the mocked catalog has its own keys
    expect(message("test.plain", { name: "Ada" })).toBe("No {name}");
  });

  it("formats the catalog text with its arguments", async () => {
    await configureLocale(document, {});
    // @ts-expect-error the mocked catalog has its own keys
    expect(message("test.greeting", { name: "Ada" })).toBe("Bonjour Ada");
  });
});
