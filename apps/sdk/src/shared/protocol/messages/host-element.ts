import * as z from "zod/mini";

import type { EventMap, RequestMap } from "./maps.js";

// Loader ↔ element host link, protocol v1 (doc 05 §6). Host-link payloads are public: no card
// data, no credential (doc 05 §2). `element.configure`, `element.changed`, … are added in M1.

/** Requests the loader sends to an element. */
export const hostToElementRequests = {} satisfies RequestMap;

/** Events the loader sends to an element. */
export const hostToElementEvents = {} satisfies EventMap;

/** Requests an element sends to the loader. */
export const elementToHostRequests = {} satisfies RequestMap;

/**
 * Events an element pushes to the loader. The loader end of the element link validates them;
 * it arrives with elements in M1.
 * @public
 */
export const elementToHostEvents = {
  /** The element is linked to its controller and has its first `session.view`. */
  "element.ready": z.object({}),
} satisfies EventMap;

export type HostToElementRequests = typeof hostToElementRequests;
export type HostToElementEvents = typeof hostToElementEvents;
export type ElementToHostRequests = typeof elementToHostRequests;
export type ElementToHostEvents = typeof elementToHostEvents;
