// SecureInputProvider backed by the card element's iframe: asks it for the card over the sibling link.
import { toOpError } from "@openpurchase/core/api";
import { IntegrationError, type OpErrorCode } from "@openpurchase/core/public";
import { err, ok } from "@openpurchase/core/lib";
import type { SecureInputProvider } from "@openpurchase/core/session";

import { type ElementSiblingLink, RpcError } from "../../shared/index.js";

// Collecting only validates and reads the element's state, so a slow answer means a broken frame.
const COLLECT_TIMEOUT_MS = 5000;

export function createElementSecureInput(options: {
  /** Looked up on every collect: the element links after the engine is created. */
  getCardLink: () => ElementSiblingLink | undefined;
  nextId: () => string;
  messages: (code: OpErrorCode) => string;
  timeoutMs?: number;
}): SecureInputProvider {
  const { getCardLink, nextId, messages, timeoutMs = COLLECT_TIMEOUT_MS } = options;
  return {
    async collect() {
      const link = getCardLink();
      if (link === undefined) {
        throw new IntegrationError(
          "unknown_payment_method",
          "confirm(): mount the card element first.",
        );
      }
      let response;
      try {
        response = await link.request("secure_input.collect", { flowId: nextId() }, { timeoutMs });
      } catch (error) {
        // SECURITY: the cause is dropped; nothing from the element's side reaches the result.
        if (error instanceof RpcError) {
          return err(toOpError("internal_error", messages, { isRetryable: true }));
        }
        throw error;
      }
      if ("card" in response) return ok(response.card);
      // The element focuses the first invalid field itself; its error is the one reported.
      const first = response.fieldErrors[0];
      if (first === undefined) return err(toOpError("internal_error", messages));
      return err({ ...toOpError(first.code, messages), field: first.field });
    },
  };
}
