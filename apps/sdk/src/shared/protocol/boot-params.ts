import * as z from "zod/mini";

import { PROTOCOL_VERSION } from "./envelope.js";

/**
 * Parameters a frame needs to boot, passed in the URL fragment (doc 05 §3).
 * SECURITY: never put secrets here. The fragment is not sent to servers, but the host page
 * chooses it and can read it.
 */
const bootParamsSchema = z.strictObject({
  protocol: z.literal(PROTOCOL_VERSION),
  /** SDK runtime that runs in the frame. */
  runtime: z.enum(["controller", "element", "overlay"]),
  frameId: z.string().check(z.regex(/^(ctl|el|ov)_[0-9a-f]{16,32}$/)),
  controllerId: z.string().check(z.regex(/^ctl_[0-9a-f]{16,32}$/)),
  /** `location.origin` of the host page. Frames send to this origin only. */
  hostOrigin: z.url({ protocol: /^https?$/ }),
  /** 128-bit random value that binds the hello to this iframe. */
  bootNonce: z.string().check(z.regex(/^[0-9a-f]{32}$/)),
});

export type FrameBootParams = z.output<typeof bootParamsSchema>;

/** Builds the frame URL: `<sdkOrigin>/v<version>/<runtime>.html#<base64url(JSON)>`. */
export function toFrameUrl(sdkOrigin: string, version: string, params: FrameBootParams): string {
  const bytes = new TextEncoder().encode(JSON.stringify(params));
  const base64 = btoa(String.fromCharCode(...bytes));
  const fragment = base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${sdkOrigin}/v${version}/${params.runtime}.html#${fragment}`;
}

/** Reads and validates boot params from `location.hash`. Returns `undefined` when invalid. */
export function parseBootParams(hash: string): FrameBootParams | undefined {
  try {
    const base64 = hash.replace(/^#/, "").replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const result = bootParamsSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}
