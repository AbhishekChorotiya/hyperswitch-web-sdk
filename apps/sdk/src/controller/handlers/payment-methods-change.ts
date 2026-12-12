// Decides whether a snapshot changed the payment method lists, by value: a list-only refresh counts.
import type { SessionSnapshot } from "@openpurchase/core/session";

type Lists = Pick<SessionSnapshot, "paymentMethods" | "savedPaymentMethods">;

const fingerprint = ({ paymentMethods, savedPaymentMethods }: Lists): string =>
  JSON.stringify([paymentMethods, savedPaymentMethods]);

/** Returns a function that is true when its snapshot's lists differ from the previous call's (or the first). */
export function createPaymentMethodsChangeDetector(first: Lists): (next: Lists) => boolean {
  let previous = fingerprint(first);
  return (next) => {
    const current = fingerprint(next);
    if (current === previous) return false;
    previous = current;
    return true;
  };
}
