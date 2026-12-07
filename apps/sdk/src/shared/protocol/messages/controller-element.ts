import * as z from "zod/mini";

import type { Messages } from "./maps.js";
import { sessionStateSchema } from "./session-state.js";

// Controller ↔ element sibling link, protocol v1 (doc 05 §6). Both ends are on the SDK origin,
// so these messages may carry `Sensitive` data (doc 05 §2). The M1 secure-field messages
// (`secure_input.collect`, `field.state`, …) are added here.

/** What the controller sends to an element. */
export const controllerToElement = {
  requests: {},
  events: {
    /** The projection of the session this element needs (doc 05 §6). */
    "session.view": z.object({
      sessionId: z.string(),
      state: sessionStateSchema,
    }),
  },
} satisfies Messages;

/** What an element sends to the controller. */
export const elementToController = { requests: {}, events: {} } satisfies Messages;

/** `session.view` carries form schemas, so it may be larger than other messages (doc 05 §5). */
export const SESSION_VIEW_MAX_BYTES = 1024 * 1024;
