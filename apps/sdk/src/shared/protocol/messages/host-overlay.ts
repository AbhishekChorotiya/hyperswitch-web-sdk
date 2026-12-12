// Message schemas for the loader ↔ overlay host link (events only, nothing sensitive).
import * as z from "zod/mini";

import type { Messages } from "./maps.js";

// The loader owns the dialog, so it tells the overlay when it is on screen and when Escape reached the host page.
export const hostToOverlay = {
  requests: {},
  events: {
    "overlay.shown": z.strictObject({}),
    "overlay.escape": z.strictObject({}),
  },
} satisfies Messages;

export const overlayToHost = {
  requests: {},
  // Sent once the overlay's link to the controller is up; the loader shows the dialog only after it.
  events: { "overlay.ready": z.strictObject({}) },
} satisfies Messages;
