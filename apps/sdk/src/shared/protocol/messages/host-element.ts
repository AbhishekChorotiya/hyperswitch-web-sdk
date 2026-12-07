import * as z from "zod/mini";

import type { Messages } from "./maps.js";

// Loader ↔ element host link, protocol v1 (doc 05 §6). Host-link payloads are public: no card
// data, no credential (doc 05 §2). `element.configure`, `element.changed`, … are added in M1.

/** What the loader sends to an element. */
export const hostToElement = { requests: {}, events: {} } satisfies Messages;

/** What an element sends to the loader. */
export const elementToHost = {
  requests: {},
  events: {
    /** The element is linked to its controller and has its first `session.view`. */
    "element.ready": z.object({}),
  },
} satisfies Messages;
