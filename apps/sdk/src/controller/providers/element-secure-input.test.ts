// Tests for the SecureInputProvider that asks the card element for its card over the sibling link.
import { markSensitive } from "@openpurchase/core/lib";
import { IntegrationError, type OpErrorCode } from "@openpurchase/core/public";
import { ERROR_MESSAGES_EN } from "@openpurchase/core/session";
import { afterEach, describe, expect, it } from "vitest";

import { createControllerSiblingLink, createElementSiblingLink } from "../../shared/index.js";
import { createElementSecureInput } from "./element-secure-input.js";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const CARD = { number: "4242424242424242", expiryMonth: "12", expiryYear: "2030", cvc: "123" }; // gitleaks:allow

function setup(options: { timeoutMs?: number; hasElement?: boolean } = {}) {
  const { port1, port2 } = new MessageChannel();
  // Names say which end the link talks to: the controller holds the link to the element.
  const controller = createElementSiblingLink(port1);
  const element = createControllerSiblingLink(port2);
  cleanups.push(() => {
    controller.close();
    element.close();
  });
  const provider = createElementSecureInput({
    getCardLink: () => (options.hasElement === false ? undefined : controller),
    nextId: () => "flow_1",
    messages: (code: OpErrorCode) => ERROR_MESSAGES_EN[code],
    ...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
  });
  return { provider, element };
}

describe("createElementSecureInput", () => {
  it("returns the card the element sends, for the flow id", async () => {
    const { provider, element } = setup();
    let seenFlowId = "";
    element.handle("secure_input.collect", ({ flowId }) => {
      seenFlowId = flowId;
      return { card: markSensitive(CARD) };
    });
    const result = await provider.collect();
    expect(result).toEqual({ ok: true, value: CARD });
    expect(seenFlowId).toBe("flow_1");
  });

  it("maps the first field error to a validation OpError with the catalog message", async () => {
    const { provider, element } = setup();
    element.handle("secure_input.collect", () => ({
      fieldErrors: [
        { field: "cardExpiry", code: "expiry_in_past" },
        { field: "cardCvc", code: "cvc_incomplete" },
      ],
    }));
    const result = await provider.collect();
    expect(result).toEqual({
      ok: false,
      error: {
        type: "validation_error",
        code: "expiry_in_past",
        message: ERROR_MESSAGES_EN.expiry_in_past,
        field: "cardExpiry",
        isRetryable: false,
      },
    });
  });

  it("returns a retryable internal_error when the element does not answer in time", async () => {
    const { provider, element } = setup({ timeoutMs: 20 });
    element.handle("secure_input.collect", () => new Promise(() => undefined));
    const result = await provider.collect();
    expect(result).toMatchObject({
      ok: false,
      error: { code: "internal_error", isRetryable: true },
    });
  });

  it("returns internal_error for an answer that breaks the schema, without echoing it", async () => {
    const { provider, element } = setup();
    element.handle(
      "secure_input.collect",
      () => ({ card: { ...CARD, number: "9".repeat(40) } }) as never,
    );
    const result = await provider.collect();
    expect(JSON.stringify(result)).not.toContain("9999");
    expect(result).toMatchObject({ ok: false, error: { code: "internal_error" } });
  });

  it("throws unknown_payment_method when no card element is linked", async () => {
    const { provider } = setup({ hasElement: false });
    await expect(provider.collect()).rejects.toSatisfy(
      (error) => error instanceof IntegrationError && error.code === "unknown_payment_method",
    );
  });
});
