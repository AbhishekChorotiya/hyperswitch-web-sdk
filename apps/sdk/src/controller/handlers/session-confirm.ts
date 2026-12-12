// Host-link handler for session.confirm: runs the engine's confirm and returns the public result.
import { type ConfirmResult, IntegrationError } from "@openpurchase/core/public";
import type { SessionEngine } from "@openpurchase/core/session";

export function createSessionConfirmHandler(
  getEngine: () => SessionEngine | undefined,
): (request: { returnUrl?: string | undefined }) => Promise<ConfirmResult> {
  return ({ returnUrl }) => {
    const engine = getEngine();
    if (!engine) {
      throw new IntegrationError("invalid_option", "session.confirm needs session.init first.");
    }
    return engine.confirm(returnUrl === undefined ? {} : { returnUrl });
  };
}
