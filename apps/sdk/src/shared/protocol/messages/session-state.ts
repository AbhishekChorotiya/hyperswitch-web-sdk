import * as z from "zod/mini";

/** `SessionState` of core (doc 07 §5.1), shared by the host and sibling messages. */
export const sessionStateSchema = z.enum(["ready", "busy", "completed", "expired", "destroyed"]);
