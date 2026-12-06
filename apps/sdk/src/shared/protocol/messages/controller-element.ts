import * as z from "zod/mini";

import type { EventMap, RequestMap } from "./maps.js";

// Controller ↔ element sibling link, protocol v1 (doc 05 §6). Both ends are on the SDK origin,
// so these messages may carry `Sensitive` data (doc 05 §2). The M1 secure-field messages
// (`secure_input.collect`, `field.state`, …) are added here.

/** Requests the controller sends to an element. */
export const controllerToElementRequests = {} satisfies RequestMap;

/** Events the controller pushes to an element. */
export const controllerToElementEvents = {
  /** The projection of the session this element needs (doc 05 §6). */
  "session.view": z.object({
    sessionId: z.string(),
    state: z.enum(["ready", "busy", "completed", "expired", "destroyed"]),
  }),
} satisfies EventMap;

/** Requests an element sends to the controller. */
export const elementToControllerRequests = {} satisfies RequestMap;

/** Events an element pushes to the controller. */
export const elementToControllerEvents = {} satisfies EventMap;

/** `session.view` carries form schemas, so it may be larger than other messages (doc 05 §5). */
export const SESSION_VIEW_MAX_BYTES = 1024 * 1024;

export type ControllerToElementRequests = typeof controllerToElementRequests;
export type ControllerToElementEvents = typeof controllerToElementEvents;
export type ElementToControllerRequests = typeof elementToControllerRequests;
export type ElementToControllerEvents = typeof elementToControllerEvents;
