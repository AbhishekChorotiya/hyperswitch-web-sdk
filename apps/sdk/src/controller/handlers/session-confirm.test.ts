// Tests for the session.confirm host-link handler.
import { IntegrationError } from "@openpurchase/core/public";
import type { SessionEngine } from "@openpurchase/core/session";
import { describe, expect, it, vi } from "vitest";

import { createSessionConfirmHandler } from "./session-confirm.js";

const payment = { id: "pay_1", status: "succeeded", amount: 100, kind: "payment" } as const;

function fakeEngine(confirm: SessionEngine["confirm"]): SessionEngine {
  return { confirm, destroy: vi.fn(), snapshot: {} as SessionEngine["snapshot"] };
}

describe("createSessionConfirmHandler", () => {
  it("passes returnUrl to the engine and returns its result", async () => {
    const confirm = vi.fn().mockResolvedValue({ status: "succeeded", payment });
    const handler = createSessionConfirmHandler(() => fakeEngine(confirm));
    await expect(handler({ returnUrl: "https://m.example/done" })).resolves.toEqual({
      status: "succeeded",
      payment,
    });
    expect(confirm).toHaveBeenCalledWith({ returnUrl: "https://m.example/done" });
  });

  it("passes no returnUrl key when the request has none", async () => {
    const confirm = vi.fn().mockResolvedValue({ status: "succeeded", payment });
    await createSessionConfirmHandler(() => fakeEngine(confirm))({});
    expect(confirm).toHaveBeenCalledWith({});
  });

  it("lets an IntegrationError from the engine through", async () => {
    const error = new IntegrationError("unknown_payment_method", "mount first");
    const handler = createSessionConfirmHandler(() => fakeEngine(() => Promise.reject(error)));
    await expect(handler({})).rejects.toBe(error);
  });

  it("throws before session.init has created the engine", () => {
    expect(() => createSessionConfirmHandler(() => undefined)({})).toThrow(IntegrationError);
  });
});
