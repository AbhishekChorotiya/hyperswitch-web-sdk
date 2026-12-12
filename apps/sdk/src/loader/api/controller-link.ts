// The loader's typed link to a session's controller frame.
import type { createControllerLink } from "../../shared/index.js";

export type ControllerLink = ReturnType<typeof createControllerLink>;
