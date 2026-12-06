import type { SessionSnapshot } from "@hyperswitch/core/session";
import * as z from "zod/mini";

import type { EventMap, RequestMap } from "./maps.js";

// Loader ↔ controller host link, protocol v1 (doc 05 §6). This file is the only place that
// defines these messages: add the type, its schema and its sensitivity here (doc 05 §10).

// Typed as the core snapshot, so the build fails if the wire schema and core drift apart.
const sessionSnapshotSchema: z.ZodMiniType<SessionSnapshot> = z.object({
  id: z.string(),
  state: z.enum(["ready", "busy", "completed", "expired", "destroyed"]),
});

const frameRefSchema = z.object({
  frameId: z.string().check(z.regex(/^(el|ov)_[0-9a-f]{16,32}$/)),
});

/** Requests the loader sends to the controller, with request and response schemas. */
export const hostToControllerRequests = {
  /**
   * SECURITY: the one host-link message that carries a credential, inbound to the controller
   * only (doc 05 §2). Everything the controller returns is public.
   */
  "session.init": {
    request: z.object({
      publishableKey: z.string(),
      clientSecret: z.optional(z.string()),
      sdkAuthorization: z.optional(z.string()),
      nextActionUi: z.enum(["sdk", "merchant"]),
    }),
    response: sessionSnapshotSchema,
  },
  /**
   * Announces an element or overlay frame before it is created, so the controller accepts its
   * sibling link (doc 05 §4.2). Answered once the controller is ready for it.
   */
  "frame.expect": {
    request: frameRefSchema,
    response: z.object({}),
  },
} satisfies RequestMap;

/** Events the loader sends to the controller. */
export const hostToControllerEvents = {
  /** The merchant destroyed the session. The loader removes the frame right after sending it. */
  "session.destroy": z.object({}),
  /** A frame was removed; its sibling link is closed and flows waiting on it fail. */
  "frame.gone": frameRefSchema,
} satisfies EventMap;

/** Events the controller pushes to the loader. */
export const controllerToHostEvents = {
  "session.snapshot": sessionSnapshotSchema,
} satisfies EventMap;

export type HostToControllerRequests = typeof hostToControllerRequests;
export type HostToControllerEvents = typeof hostToControllerEvents;
export type ControllerToHostEvents = typeof controllerToHostEvents;
