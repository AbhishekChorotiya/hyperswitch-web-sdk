"use client";

import type { Elements, PaymentSession, SessionState } from "@openpurchase/js";
import { createContext, type Context } from "react";

/**
 * State of the payment session the provider manages. Outcomes of a payment come from `ConfirmResult`,
 * not from here: this is a snapshot of `session.state` refreshed when the session is ready and after a
 * `paymentmethodschange`.
 * @since 0.1.0
 */
export type PaymentSessionStatus = "loading" | "error" | SessionState;

export interface PaymentSessionContextValue {
  readonly session: PaymentSession | null;
  readonly elements: Elements | null;
  readonly state: PaymentSessionStatus;
  readonly error?: unknown;
}

export const PaymentSessionContext: Context<PaymentSessionContextValue | null> =
  createContext<PaymentSessionContextValue | null>(null);
