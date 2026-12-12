// Tests for the by-value change detection of the payment method lists.
import { describe, expect, it } from "vitest";

import { createPaymentMethodsChangeDetector } from "./payment-methods-change.js";

const method = { type: "card", category: "card", saveSupport: "yes", experience: ["sdk"] } as const;
const saved = {
  id: "tok_1",
  type: "card",
  card: { last4: "4242", expiryMonth: 12, expiryYear: 2030, isExpired: false }, // gitleaks:allow
  isDefault: true,
  requiresCvc: true,
} as const;

describe("createPaymentMethodsChangeDetector", () => {
  it("is false for an equal copy of the lists, and for the first call with the same lists", () => {
    const first = { paymentMethods: [method], savedPaymentMethods: [saved] };
    const hasChanged = createPaymentMethodsChangeDetector(first);
    expect(hasChanged(first)).toBe(false);
    expect(hasChanged(JSON.parse(JSON.stringify(first)) as unknown as typeof first)).toBe(false);
  });

  it("is true once for a list-only change, then false until the next change", () => {
    const hasChanged = createPaymentMethodsChangeDetector({
      paymentMethods: [method],
      savedPaymentMethods: [saved],
    });
    const next = { paymentMethods: [method], savedPaymentMethods: [] };
    expect(hasChanged(next)).toBe(true);
    expect(hasChanged({ ...next })).toBe(false);
    expect(hasChanged({ paymentMethods: [], savedPaymentMethods: [] })).toBe(true);
  });

  it("notices an expiry change inside a saved method", () => {
    const hasChanged = createPaymentMethodsChangeDetector({
      paymentMethods: [],
      savedPaymentMethods: [saved],
    });
    const expired = { ...saved, card: { ...saved.card, isExpired: true } };
    expect(hasChanged({ paymentMethods: [], savedPaymentMethods: [expired] })).toBe(true);
  });
});
