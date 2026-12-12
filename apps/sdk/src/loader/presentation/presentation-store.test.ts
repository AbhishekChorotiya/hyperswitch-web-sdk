// Tests for the presentation store: replace/omit semantics, locale resolution, and what listeners are told.
import { afterEach, describe, expect, it, vi } from "vitest";

import { createPresentationStore } from "./presentation-store.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

function browserLanguages(...languages: string[]): void {
  vi.stubGlobal("navigator", { languages });
}

describe("createPresentationStore", () => {
  it("starts with only the resolved locale, so configure is never empty", () => {
    browserLanguages("en-US");
    const store = createPresentationStore({ requestedLocale: undefined });
    expect(store.snapshot()).toEqual({ locale: "en-US" });
    expect(store.bootLocale()).toBe("en");
  });

  it("replaces a given key, keeps an omitted one, and resets a key with an empty value", () => {
    browserLanguages("en");
    const store = createPresentationStore({ requestedLocale: undefined });
    store.update({ appearance: { density: "compact" }, fonts: [{ family: "A", src: "s" }] });
    store.update({ appearance: { labels: "hidden" } });
    expect(store.snapshot()).toEqual({
      appearance: { labels: "hidden" },
      fonts: [{ family: "A", src: "s" }],
      locale: "en",
    });
    store.update({ fonts: [] });
    expect(store.snapshot()).toMatchObject({ appearance: { labels: "hidden" }, fonts: [] });
  });

  it("tells listeners only the given keys, and nothing for an empty update", () => {
    browserLanguages("en");
    const store = createPresentationStore({ requestedLocale: undefined });
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.update({});
    store.update({ appearance: { density: "compact" } });
    expect(listener.mock.calls).toEqual([[{ appearance: { density: "compact" } }]]);
    stop();
    store.update({ appearance: {} });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  describe("locale", () => {
    it("prefers the page locale over the browser's languages, and best-fits a region to its language", () => {
      browserLanguages("en-US");
      const store = createPresentationStore({ requestedLocale: "ar-EG" });
      expect(store.snapshot()).toEqual({ locale: "ar-EG" });
      expect(store.bootLocale()).toBe("ar");
    });

    it("lets Elements' own locale win, and tells listeners the re-resolved tag", () => {
      browserLanguages("en-US");
      const store = createPresentationStore({ requestedLocale: "en-GB" });
      const listener = vi.fn();
      store.subscribe(listener);
      store.update({ locale: "ar" });
      expect(listener).toHaveBeenCalledWith({ locale: "ar" });
      expect(store.snapshot()).toEqual({ locale: "ar" });
      expect(store.bootLocale()).toBe("ar");
    });

    it("treats 'auto' as the browser's languages, ignoring the page locale", () => {
      browserLanguages("ar-SA", "en");
      const store = createPresentationStore({ requestedLocale: "en-GB" });
      store.update({ locale: "auto" });
      expect(store.snapshot()).toEqual({ locale: "ar-SA" });
    });

    it("falls through unsupported and invalid tags to the next language the SDK serves", () => {
      browserLanguages("fr-FR", "ar-EG");
      expect(createPresentationStore({ requestedLocale: "en_US" }).snapshot()).toEqual({
        locale: "ar-EG",
      });
      expect(createPresentationStore({ requestedLocale: "de" }).bootLocale()).toBe("ar");
    });

    it("keeps the first requested tag when no catalog serves any, and en when none is valid", () => {
      browserLanguages("fr-FR");
      const unserved = createPresentationStore({ requestedLocale: "de-DE" });
      expect(unserved.snapshot()).toEqual({ locale: "de-DE" });
      expect(unserved.bootLocale()).toBe("en");
      browserLanguages();
      expect(createPresentationStore({ requestedLocale: "x_y" }).snapshot()).toEqual({
        locale: "en",
      });
    });
  });
});
