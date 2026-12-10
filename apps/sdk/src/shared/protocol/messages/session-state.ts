// Schema for the session state shared across host and sibling messages.
import * as z from "zod/mini";

/** Matches core's `SessionState`. */
export const sessionStateSchema = z.enum(["ready", "busy", "completed", "expired", "destroyed"]);
