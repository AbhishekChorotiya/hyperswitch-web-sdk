// Host-link handler for session.refresh: reloads the payment methods and answers with an error value, if any.
import { IntegrationError, type OpError } from "@openpurchase/core/public";
import type { SessionEngine } from "@openpurchase/core/session";

export function createSessionRefreshHandler(
  getEngine: () => SessionEngine | undefined,
): () => Promise<{ error?: OpError }> {
  return () => {
    const engine = getEngine();
    if (!engine) {
      throw new IntegrationError("invalid_option", "session.refresh needs session.init first.");
    }
    return engine.refresh();
  };
}
