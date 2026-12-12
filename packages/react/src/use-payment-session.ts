"use client";

import type { PaymentSession } from "@openpurchase/js";
import { useContext } from "react";

import { PaymentSessionContext, type PaymentSessionStatus } from "./payment-session-context.js";

/**
 * Reads the session `PaymentSessionProvider` created. Call `session.confirm(...)` on it to pay.
 * `state` is a snapshot refreshed when the session is ready and after a `paymentmethodschange`;
 * read payment outcomes from the `ConfirmResult`, not from `state`.
 * @throws Error when called outside a `PaymentSessionProvider`
 * @since 0.1.0
 */
export function usePaymentSession(): {
  readonly session: PaymentSession | null;
  readonly state: PaymentSessionStatus;
  readonly error: unknown;
} {
  const context = useContext(PaymentSessionContext);
  if (!context) throw new Error("usePaymentSession must be used inside <PaymentSessionProvider>.");
  return { session: context.session, state: context.state, error: context.error };
}
