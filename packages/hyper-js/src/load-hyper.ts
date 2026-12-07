import type { Hyper, HyperFactory, HyperOptions } from "@hyperswitch/core/public";
import { IntegrationError } from "@hyperswitch/core/public";

/** Options for loading `hyper.js`. They choose the script; they are not passed to `Hyper()`. */
export interface LoadHyperOptions extends HyperOptions {
  /** Exact SDK version (`1.4.2`). Default: the evergreen major (`v1`). */
  readonly version?: string;
  /** Subresource Integrity hash (`sha384-…`) of the pinned `version`. Requires `version`. */
  readonly integrity?: string;
  /** CSP nonce for the script tag, for frameworks that set a per-request nonce. */
  readonly nonce?: string;
  /** Origin that serves the SDK, for self-hosting. */
  readonly sdkOrigin?: string;
}

const scriptLoads = new Map<string, Promise<HyperFactory>>();
const instances = new Map<string, Promise<Hyper | null>>();

/**
 * Loads `hyper.js` from the SDK origin (once per script URL) and creates a `Hyper` instance.
 * Safe to import and call during SSR: without a DOM it resolves to `null` and loads nothing.
 * Memoized per `(publishableKey, options)`, so Strict Mode and HMR do not load twice.
 */
export function loadHyper(
  publishableKey: string,
  options: LoadHyperOptions = {},
): Promise<Hyper | null> {
  if (typeof window === "undefined" || typeof document === "undefined")
    return Promise.resolve(null);

  const key = JSON.stringify([publishableKey, options]);
  let instance = instances.get(key);
  if (!instance) {
    const { version, integrity, nonce, sdkOrigin, ...hyperOptions } = options;
    // Inside the promise, so option errors reject like every other failure.
    instance = Promise.resolve()
      .then(() => scriptUrl(sdkOrigin ?? __HS_DEFAULT_SDK_ORIGIN__, version, integrity))
      .then((src) => loadScript(src, { integrity, nonce }))
      .then((factory) => factory(publishableKey, hyperOptions));
    instance.catch(() => instances.delete(key));
    instances.set(key, instance);
  }
  return instance;
}

function scriptUrl(
  sdkOrigin: string,
  version: string | undefined,
  integrity: string | undefined,
): string {
  if (version !== undefined && !/^\d+\.\d+\.\d+(-[0-9a-z.-]+)?$/i.test(version)) {
    throw new IntegrationError(
      "invalid_option",
      `loadHyper(): \`version\` must be an exact version like 1.4.2.`,
    );
  }
  // The evergreen `v1` script changes with every release, so its hash would break.
  if (integrity !== undefined && version === undefined) {
    throw new IntegrationError("invalid_option", "loadHyper(): `integrity` requires `version`.");
  }
  let url: URL;
  try {
    // Not `URL.canParse`: Safari 16 does not have it.
    url = new URL(sdkOrigin);
  } catch {
    throw new IntegrationError("invalid_option", "loadHyper(): `sdkOrigin` must be a URL.");
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    throw new IntegrationError("invalid_option", "loadHyper(): `sdkOrigin` must be https.");
  }
  return `${url.origin}/v${version ?? "1"}/hyper.js`;
}

function loadScript(
  src: string,
  { integrity, nonce }: { integrity: string | undefined; nonce: string | undefined },
): Promise<HyperFactory> {
  let load = scriptLoads.get(src);
  if (!load) {
    load = new Promise<HyperFactory>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.crossOrigin = "anonymous";
      if (integrity) script.integrity = integrity;
      if (nonce) script.nonce = nonce;
      script.addEventListener("load", () => {
        if (window.Hyper) resolve(window.Hyper);
        else reject(new Error(`hyper.js loaded from ${src} but did not define window.Hyper`));
      });
      script.addEventListener("error", () => {
        script.remove();
        reject(new Error(`Failed to load ${src}`));
      });
      document.head.append(script);
    });
    load.catch(() => scriptLoads.delete(src));
    scriptLoads.set(src, load);
  }
  return load;
}

declare global {
  interface Window {
    Hyper?: HyperFactory;
  }
}
