// Message schemas for the loader ↔ element host link.
import * as z from "zod/mini";

import type { Messages } from "./maps.js";

export const hostToElement = { requests: {}, events: {} } satisfies Messages;

export const elementToHost = {
  requests: {},
  events: {
    "element.ready": z.object({}),
  },
} satisfies Messages;
