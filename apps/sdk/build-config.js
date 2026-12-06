import { z } from "zod";

// Public, build-time configuration (doc 19 §3). One build per SDK origin, from the same commit.
// A missing or invalid value fails the build.
const httpsOrigin = z
  .url({ protocol: /^https?$/ })
  .transform((value) => new URL(value).origin)
  .refine((origin) => origin.startsWith("https:") || isLocalhost(origin), {
    message: "must be https (http is allowed only for localhost)",
  });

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
  HS_TELEMETRY_ENDPOINT: z.union([z.literal(""), httpsOrigin]).default(""),
});

/** Local development defaults: the SDK origin is the Vite dev server. */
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
 * Reads `HS_*` variables from the environment.
 * @param {{ isProduction: boolean }} options defaults are used only outside production builds
 */
export function readBuildConfig({ isProduction }) {
  const input = isProduction ? process.env : { ...DEVELOPMENT_DEFAULTS, ...process.env };
  const result = buildConfigSchema.safeParse(input);
  if (!result.success) {
    throw new Error(`Invalid SDK build config:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

function isLocalhost(origin) {
  const { hostname } = new URL(origin);
  return hostname === "localhost" || hostname === "127.0.0.1";
}
