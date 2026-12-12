// Turns a `ConfirmResult` into a message and shows it.
import type { ConfirmResult } from "@openpurchase/js";

export interface Outcome {
  readonly message: string;
}

export function confirmOutcome(result: ConfirmResult): Outcome {
  return {
    message:
      result.error === undefined
        ? `Payment ${result.status}.`
        : `Payment ${result.status}: ${result.error.message} (${result.error.code})`,
  };
}

export function ConfirmOutcome({ outcome }: { readonly outcome: Outcome | undefined }) {
  return outcome === undefined ? null : <p role="status">{outcome.message}</p>;
}
