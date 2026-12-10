// Message schemas for the controller ↔ element sibling link.
import * as z from "zod/mini";

import type { Messages } from "./maps.js";
import { sessionStateSchema } from "./session-state.js";

export const controllerToElement = {
  requests: {},
  events: {
    "session.view": z.object({
      sessionId: z.string(),
      state: sessionStateSchema,
    }),
  },
} satisfies Messages;

export const elementToController = { requests: {}, events: {} } satisfies Messages;

// session.view carries form schemas, so it may be larger than other messages.
export const SESSION_VIEW_MAX_BYTES = 1024 * 1024;
