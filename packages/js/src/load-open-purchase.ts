// Loads openpurchase.js from the SDK origin and creates a OpenPurchase instance; SSR-safe and memoized.
import type {
  OpenPurchase,
  OpenPurchaseFactory,
  OpenPurchaseOptions,
} from "@openpurchase/core/public";
import { IntegrationError } from "@openpurchase/core/public";

/** Options for loading `openpurchase.js`. They choose the script; they are not passed to `OpenPurchase()`. */
export interface LoadOpenPurchaseOptions extends OpenPurchaseOptions {
  /** Exact SDK version (`1.4.2`). Default: the evergreen major (`v1`). */
  readonly version?: string;
  /** Subresource Integrity hash (`sha384-…`) of the pinned `version`. Requires `version`. */
  readonly integrity?: string;
  /** CSP nonce for the script tag, for frameworks that set a per-request nonce. */
  readonly nonce?: string;
  /** Origin that serves the SDK, for self-hosting. */
  readonly sdkOrigin?: string;
}

const scriptLoads = new Map<string, Promise<OpenPurchaseFactory>>();
const instances = new Map<string, Promise<OpenPurchase | null>>();

/** Loads `openpurchase.js` from the SDK origin and creates a `OpenPurchase` instance; null during SSR, memoized per key. */
export function loadOpenPurchase(
  publishableKey: string,
  options: LoadOpenPurchaseOptions = {},
): Promise<OpenPurchase | null> {
  if (typeof window === "undefined" || typeof document === "undefined")
    return Promise.resolve(null);

  const key = JSON.stringify([publishableKey, options]);
  let instance = instances.get(key);
  if (!instance) {
    instance = createOpenPurchase(publishableKey, options);
    instance.catch(() => instances.delete(key));
    instances.set(key, instance);
  }
  return instance;
}

async function createOpenPurchase(
  publishableKey: string,
  options: LoadOpenPurchaseOptions,
): Promise<OpenPurchase> {
  const { version, integrity, nonce, sdkOrigin, ...openPurchaseOptions } = options;
  // Inside the async function, so option errors reject like every other failure.
  const src = scriptUrl(sdkOrigin ?? __OP_DEFAULT_SDK_ORIGIN__, version, integrity);
  const factory = await loadScript(src, { integrity, nonce });
  return factory(publishableKey, openPurchaseOptions);
}

function scriptUrl(
  sdkOrigin: string,
  version: string | undefined,
  integrity: string | undefined,
): string {
  if (version !== undefined && !/^\d+\.\d+\.\d+(-[0-9a-z.-]+)?$/i.test(version)) {
    throw new IntegrationError(
      "invalid_option",
      `loadOpenPurchase(): \`version\` must be an exact version like 1.4.2.`,
    );
  }
  // The evergreen `v1` script changes with every release, so its hash would break.
  if (integrity !== undefined && version === undefined) {
    throw new IntegrationError(
      "invalid_option",
      "loadOpenPurchase(): `integrity` requires `version`.",
    );
  }
  let url: URL;
  try {
    // Not `URL.canParse`: Safari 16 does not have it.
    url = new URL(sdkOrigin);
  } catch {
    throw new IntegrationError("invalid_option", "loadOpenPurchase(): `sdkOrigin` must be a URL.");
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    throw new IntegrationError("invalid_option", "loadOpenPurchase(): `sdkOrigin` must be https.");
  }
  return `${url.origin}/v${version ?? "1"}/openpurchase.js`;
}

function loadScript(
  src: string,
  { integrity, nonce }: { integrity: string | undefined; nonce: string | undefined },
): Promise<OpenPurchaseFactory> {
  let load = scriptLoads.get(src);
  if (!load) {
    load = new Promise<OpenPurchaseFactory>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.crossOrigin = "anonymous";
      if (integrity) script.integrity = integrity;
      if (nonce) script.nonce = nonce;
      script.addEventListener("load", () => {
        if (window.OpenPurchase) resolve(window.OpenPurchase);
        else
          reject(
            new Error(`openpurchase.js loaded from ${src} but did not define window.OpenPurchase`),
          );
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
    OpenPurchase?: OpenPurchaseFactory;
  }
}
