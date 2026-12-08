import { afterEach, describe, expect, it, vi } from "vitest";

import type { Hyper, HyperFactory } from "@hyperswitch/core/public";

const publishableKey = `pk_snd_${"a".repeat(32)}`;
const integrationError = { name: "IntegrationError", code: "invalid_option" };

class FakeScript {
  src = "";
  async = false;
  crossOrigin: string | null = null;
  integrity = "";
  nonce = "";
  isRemoved = false;
  private readonly listeners = new Map<string, () => void>();

  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, listener);
  }

  remove(): void {
    this.isRemoved = true;
  }

  fire(type: "load" | "error"): void {
    this.listeners.get(type)?.();
  }
}

interface FakeDom {
  readonly appended: FakeScript[];
  readonly window: { Hyper?: HyperFactory };
}

function installDom(): FakeDom {
  const appended: FakeScript[] = [];
  const fakeWindow: { Hyper?: HyperFactory } = {};
  vi.stubGlobal("document", {
    createElement: () => new FakeScript(),
    head: {
      append: (script: FakeScript) => {
        appended.push(script);
      },
    },
  });
  vi.stubGlobal("window", fakeWindow);
  return { appended, window: fakeWindow };
}

function appendedScript(dom: FakeDom, index = 0): FakeScript {
  const script = dom.appended[index];
  if (script === undefined) throw new Error(`no script appended at index ${index}`);
  return script;
}

// Module-level memoization maps: a fresh module per test.
async function freshLoadHyper() {
  vi.resetModules();
  const { loadHyper } = await import("./load-hyper.js");
  return loadHyper;
}

// The script element is appended a few microtasks after the call.
const settle = (): Promise<void> =>
  new Promise((resolveSettled) => {
    setTimeout(resolveSettled);
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadHyper", () => {
  it("resolves to null without a DOM (SSR)", async () => {
    const loadHyper = await freshLoadHyper();
    await expect(loadHyper(publishableKey)).resolves.toBeNull();
  });

  describe("option validation", () => {
    it("rejects a version that is not exact", async () => {
      const loadHyper = await freshLoadHyper();
      installDom();
      for (const version of ["1", "v1.2.3", "latest"]) {
        await expect(loadHyper(publishableKey, { version })).rejects.toMatchObject(
          integrationError,
        );
      }
    });

    it("rejects integrity without a pinned version", async () => {
      const loadHyper = await freshLoadHyper();
      installDom();
      await expect(loadHyper(publishableKey, { integrity: "sha384-abc" })).rejects.toMatchObject(
        integrationError,
      );
    });

    it("rejects an sdkOrigin that is not a URL", async () => {
      const loadHyper = await freshLoadHyper();
      installDom();
      await expect(loadHyper(publishableKey, { sdkOrigin: "not a url" })).rejects.toMatchObject(
        integrationError,
      );
    });

    it("rejects an http sdkOrigin that is not localhost", async () => {
      const loadHyper = await freshLoadHyper();
      installDom();
      await expect(
        loadHyper(publishableKey, { sdkOrigin: "http://example.com" }),
      ).rejects.toMatchObject(integrationError);
    });

    it("accepts an http localhost sdkOrigin", async () => {
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      void loadHyper(publishableKey, { sdkOrigin: "http://localhost:9050" });
      await settle();
      expect(appendedScript(dom).src).toBe("http://localhost:9050/v1/hyper.js");
    });
  });

  describe("script URL and attributes", () => {
    it("loads the evergreen v1 from the default origin", async () => {
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      void loadHyper(publishableKey);
      await settle();
      const script = appendedScript(dom);
      expect(script.src).toBe(`${__HS_DEFAULT_SDK_ORIGIN__}/v1/hyper.js`);
      expect(script.async).toBe(true);
      expect(script.crossOrigin).toBe("anonymous");
      expect(script.integrity).toBe("");
    });

    it("pins an exact version and sets integrity and nonce", async () => {
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      void loadHyper(publishableKey, {
        version: "1.2.3",
        integrity: "sha384-abc",
        nonce: "nonce-1",
      });
      await settle();
      const script = appendedScript(dom);
      expect(script.src).toBe(`${__HS_DEFAULT_SDK_ORIGIN__}/v1.2.3/hyper.js`);
      expect(script.integrity).toBe("sha384-abc");
      expect(script.nonce).toBe("nonce-1");
    });

    it("uses only the origin of sdkOrigin", async () => {
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      void loadHyper(publishableKey, { sdkOrigin: "https://cdn.example.com/some/path" });
      await settle();
      expect(appendedScript(dom).src).toBe("https://cdn.example.com/v1/hyper.js");
    });
  });

  describe("script loading", () => {
    it("resolves with the factory's instance and strips loader-only options", async () => {
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      const instance = { version: "1.2.3" } as Hyper;
      const factory = vi.fn<HyperFactory>(() => instance);
      const promise = loadHyper(publishableKey, {
        version: "1.2.3",
        sdkOrigin: "https://cdn.example.com",
        locale: "en",
        apiBaseUrl: "https://api.example.com",
      });
      await settle();
      dom.window.Hyper = factory;
      appendedScript(dom).fire("load");
      await expect(promise).resolves.toBe(instance);
      expect(factory).toHaveBeenCalledTimes(1);
      expect(factory).toHaveBeenCalledWith(publishableKey, {
        locale: "en",
        apiBaseUrl: "https://api.example.com",
      });
    });

    it("rejects when the script does not define window.Hyper", async () => {
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      const promise = loadHyper(publishableKey);
      await settle();
      appendedScript(dom).fire("load");
      await expect(promise).rejects.toThrow("did not define window.Hyper");
    });

    it("rejects on a script error and removes the element", async () => {
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      const promise = loadHyper(publishableKey);
      await settle();
      const script = appendedScript(dom);
      script.fire("error");
      await expect(promise).rejects.toThrow("Failed to load");
      expect(script.isRemoved).toBe(true);
    });
  });

  describe("memoization", () => {
    it("returns the same promise for the same key and loads one script", async () => {
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      const first = loadHyper(publishableKey, { version: "1.2.3" });
      const second = loadHyper(publishableKey, { version: "1.2.3" });
      expect(second).toBe(first);
      await settle();
      expect(dom.appended).toHaveLength(1);
      dom.window.Hyper = vi.fn<HyperFactory>(() => ({ version: "1.2.3" }) as Hyper);
      appendedScript(dom).fire("load");
      await expect(first).resolves.not.toBeNull();
    });

    it("creates one instance per publishable key from a single script", async () => {
      const otherKey = `pk_snd_${"b".repeat(32)}`;
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      const factory = vi.fn<HyperFactory>(() => ({ version: "1.2.3" }) as Hyper);
      const first = loadHyper(publishableKey);
      const second = loadHyper(otherKey);
      expect(second).not.toBe(first);
      await settle();
      expect(dom.appended).toHaveLength(1);
      dom.window.Hyper = factory;
      appendedScript(dom).fire("load");
      await Promise.all([first, second]);
      expect(factory).toHaveBeenCalledTimes(2);
      expect(factory).toHaveBeenCalledWith(publishableKey, {});
      expect(factory).toHaveBeenCalledWith(otherKey, {});
    });

    it("retries with a fresh script after a failure", async () => {
      const loadHyper = await freshLoadHyper();
      const dom = installDom();
      const first = loadHyper(publishableKey);
      await settle();
      appendedScript(dom).fire("error");
      await expect(first).rejects.toThrow("Failed to load");
      await settle();

      const second = loadHyper(publishableKey);
      expect(second).not.toBe(first);
      await settle();
      expect(dom.appended).toHaveLength(2);
      dom.window.Hyper = vi.fn<HyperFactory>(() => ({ version: "1.2.3" }) as Hyper);
      appendedScript(dom, 1).fire("load");
      await expect(second).resolves.not.toBeNull();
    });
  });
});
