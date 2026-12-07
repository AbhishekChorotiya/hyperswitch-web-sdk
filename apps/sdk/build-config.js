import { z } from "zod";

import hyperJsPkg from "@hyperswitch/hyper-js/package.json" with { type: "json" };

// Public, build-time configuration (doc 19 §3). One build per SDK origin, from the same commit.
// A missing or invalid value fails the build.
const httpsUrl = z
  .url({ protocol: /^https?$/ })
  .refine((value) => value.startsWith("https:") || isLocalhost(new URL(value).origin), {
    message: "must be https (http is allowed only for localhost)",
  })
  // Build values ship in the public bundle; `fetch` also rejects URLs with credentials.
  .refine((value) => !new URL(value).username && !new URL(value).password, {
    message: "must not contain credentials",
  });
const httpsOrigin = httpsUrl.transform((value) => new URL(value).origin);

const buildConfigSchema = z.object({
  HS_SDK_ORIGIN: httpsOrigin,
  HS_API_ORIGINS: z
    .string()
    .transform((value, ctx) => {
      try {
        return JSON.parse(value);
      } catch {
        ctx.addIssue({ code: "custom", message: "must be JSON" });
        return z.NEVER;
      }
    })
    .pipe(
      z.strictObject({ dev: httpsOrigin, integ: httpsOrigin, snd: httpsOrigin, prd: httpsOrigin }),
    ),
  // A full URL: OTLP collectors take logs on a path such as `/v1/logs`.
  HS_TELEMETRY_ENDPOINT: z.union([z.literal(""), httpsUrl]).default(""),
});

/** Local development defaults: the SDK origin is the local preview server. */
const DEVELOPMENT_DEFAULTS = {
  HS_SDK_ORIGIN: "http://localhost:9050",
  HS_API_ORIGINS: JSON.stringify({
    dev: "https://integ-api.hyperswitch.io",
    integ: "https://integ-api.hyperswitch.io",
    snd: "https://sandbox.hyperswitch.io",
    prd: "https://api.hyperswitch.io",
  }),
};

/**
 * Every runtime is served from its own version folder, so runtimes never mix versions.
 * The version is the `@hyperswitch/hyper-js` release version (doc 19 §1): `loadHyper()` builds
 * `/v<version>/hyper.js` URLs from it, and this package itself is never published or bumped.
 */
export const VERSION = hyperJsPkg.version;
export const OUT_DIR = `dist/v${VERSION}`;

/**
 * Reads `HS_*` variables and returns the Vite `define` map shared by all runtimes.
 * @param {string} mode Vite mode; development defaults apply outside `production`
 */
export function sdkDefines(mode) {
  const input = mode === "production" ? process.env : { ...DEVELOPMENT_DEFAULTS, ...process.env };
  const result = buildConfigSchema.safeParse(input);
  if (!result.success) {
    throw new Error(`Invalid SDK build config:\n${z.prettifyError(result.error)}`);
  }
  const config = result.data;
  return {
    __HS_VERSION__: JSON.stringify(VERSION),
    __HS_SDK_ORIGIN__: JSON.stringify(config.HS_SDK_ORIGIN),
    __HS_API_ORIGINS__: JSON.stringify(config.HS_API_ORIGINS),
    __HS_TELEMETRY_ENDPOINT__: JSON.stringify(config.HS_TELEMETRY_ENDPOINT),
    // Development builds accept an http://localhost `apiBaseUrl` (the playground mock backend).
    __HS_ALLOW_LOCAL_API__: JSON.stringify(mode !== "production"),
  };
}

function isLocalhost(origin) {
  const { hostname } = new URL(origin);
  return hostname === "localhost" || hostname === "127.0.0.1";
}
