// Tests for the card-confirm message schemas and the rule that card data stays off host links.
import { markSensitive, type NoSensitive } from "@openpurchase/core/lib";
import type { CardDetails } from "@openpurchase/core/session";
import { describe, expect, it } from "vitest";
import type * as z from "zod/mini";

import { controllerToElement } from "./controller-element.js";
import { controllerToHost, hostToController } from "./host-controller.js";
import { elementToHost } from "./host-element.js";

const collect = controllerToElement.requests["secure_input.collect"];
const confirm = hostToController.requests["session.confirm"];
const expectFrame = hostToController.requests["frame.expect"];
const changed = elementToHost.events["element.changed"];
const resize = elementToHost.events["element.resize"];

const card = { number: "4242424242424242", expiryMonth: "12", expiryYear: "2030", cvc: "123" }; // gitleaks:allow
const payment = { id: "pay_1", status: "succeeded", amount: 100, kind: "payment" };

describe("frame.expect", () => {
  const frameId = `el_${"a".repeat(16)}`;

  it("requires an element frame id and the card type", () => {
    expect(expectFrame.request.safeParse({ frameId, elementType: "card" }).success).toBe(true);
    expect(expectFrame.request.safeParse({ frameId }).success).toBe(false);
    expect(expectFrame.request.safeParse({ frameId, elementType: "iban" }).success).toBe(false);
    expect(
      expectFrame.request.safeParse({ frameId: `ov_${"a".repeat(16)}`, elementType: "card" })
        .success,
    ).toBe(false);
    expect(expectFrame.request.safeParse({ frameId, elementType: "card", extra: 1 }).success).toBe(
      false,
    );
  });
});

describe("session.confirm", () => {
  it("accepts an optional returnUrl and rejects extra keys or a huge url", () => {
    expect(confirm.request.safeParse({}).success).toBe(true);
    expect(confirm.request.safeParse({ returnUrl: "https://m.example/done" }).success).toBe(true);
    expect(confirm.request.safeParse({ signal: {} }).success).toBe(false);
    expect(confirm.request.safeParse({ returnUrl: "x".repeat(2049) }).success).toBe(false);
  });

  it("accepts a success result and a failure result with an error", () => {
    expect(confirm.response.safeParse({ status: "succeeded", payment }).success).toBe(true);
    const error = {
      type: "card_error",
      code: "card_declined",
      message: "Declined",
      isRetryable: false,
    };
    expect(
      confirm.response.safeParse({
        status: "failed",
        payment: { ...payment, status: "failed" },
        error,
      }).success,
    ).toBe(true);
  });

  it("rejects a failure status without an error and an unknown status", () => {
    expect(confirm.response.safeParse({ status: "failed", payment }).success).toBe(false);
    expect(confirm.response.safeParse({ status: "done", payment }).success).toBe(false);
  });
});

describe("secure_input.collect", () => {
  it("accepts a flow id", () => {
    expect(collect.request.safeParse({ flowId: "flow_1" }).success).toBe(true);
    expect(collect.request.safeParse({ flowId: "x".repeat(65) }).success).toBe(false);
    expect(collect.request.safeParse({ flowId: "f", extra: 1 }).success).toBe(false);
  });

  it("accepts a card", () => {
    expect(collect.response.safeParse({ card }).success).toBe(true);
  });

  it("rejects a card with an oversized string or an extra key", () => {
    expect(collect.response.safeParse({ card: { ...card, number: "4".repeat(33) } }).success).toBe(
      false,
    );
    expect(collect.response.safeParse({ card: { ...card, cvc: "12345" } }).success).toBe(false);
    expect(collect.response.safeParse({ card: { ...card, binPrefix: "424242" } }).success).toBe(
      false,
    );
    expect(collect.response.safeParse({ card, extra: 1 }).success).toBe(false);
  });

  it("accepts field errors with card validation codes only", () => {
    const fieldErrors = [{ field: "cardNumber", code: "card_number_invalid" }];
    expect(collect.response.safeParse({ fieldErrors }).success).toBe(true);
    expect(
      collect.response.safeParse({ fieldErrors: [{ field: "cardNumber", code: "card_declined" }] })
        .success,
    ).toBe(false);
    expect(
      collect.response.safeParse({ fieldErrors: [{ field: "holder", code: "cvc_invalid" }] })
        .success,
    ).toBe(false);
    expect(
      collect.response.safeParse({
        fieldErrors: Array.from({ length: 4 }, () => fieldErrors[0]),
      }).success,
    ).toBe(false);
  });
});

describe("element.changed / element.resize", () => {
  it("accepts the public change and rejects values, BIN or extra keys", () => {
    expect(changed.safeParse({ complete: false, empty: true }).success).toBe(true);
    expect(
      changed.safeParse({
        complete: false,
        empty: false,
        brand: "visa",
        error: { code: "cvc_incomplete", message: "Incomplete" },
      }).success,
    ).toBe(true);
    expect(changed.safeParse({ complete: false, empty: false, bin: "424242" }).success).toBe(false);
    expect(changed.safeParse({ complete: true, empty: false, brand: "bitcoin" }).success).toBe(
      false,
    );
    expect(
      changed.safeParse({
        complete: false,
        empty: false,
        error: { code: "cvc_incomplete", message: "x".repeat(513) },
      }).success,
    ).toBe(false);
  });

  it("bounds the height", () => {
    expect(resize.safeParse({ height: 44 }).success).toBe(true);
    expect(resize.safeParse({ height: -1 }).success).toBe(false);
    expect(resize.safeParse({ height: 100_000 }).success).toBe(false);
    expect(resize.safeParse({ height: 44.5 }).success).toBe(false);
  });
});

describe("host links never carry Sensitive", () => {
  const sensitive = markSensitive<CardDetails>({ ...card });

  it("turns the collect response into `never` under NoSensitive, so a host link cannot send it", () => {
    type CollectResponse = z.input<typeof collect.response>;
    // @ts-expect-error a payload that contains Sensitive is not NoSensitive
    const rejected: NoSensitive<CollectResponse> = { card: sensitive };
    expect(rejected).toBeDefined();
  });

  it("keeps every host message payload sendable", () => {
    type ConfirmResponse = NoSensitive<z.input<typeof confirm.response>>;
    const accepted: ConfirmResponse = { status: "succeeded", payment: payment as never };
    expect(accepted).toBeDefined();
  });
});

describe("navigate.request", () => {
  const navigate = controllerToHost.requests["navigate.request"];

  it("accepts a url with a known reason and rejects extra keys, other reasons or huge urls", () => {
    expect(
      navigate.request.safeParse({ url: "https://b.example/x", reason: "redirect_to_url" }).success,
    ).toBe(true);
    expect(
      navigate.request.safeParse({ url: "https://b.example/x", reason: "ddc_redirect" }).success,
    ).toBe(true);
    expect(
      navigate.request.safeParse({ url: "https://b.example/x", reason: "other" }).success,
    ).toBe(false);
    expect(
      navigate.request.safeParse({ url: "https://b.example/x", reason: "ddc_redirect", extra: 1 })
        .success,
    ).toBe(false);
    expect(
      navigate.request.safeParse({ url: "x".repeat(8193), reason: "ddc_redirect" }).success,
    ).toBe(false);
  });

  it("answers with exactly { accepted: boolean }", () => {
    expect(navigate.response.safeParse({ accepted: false }).success).toBe(true);
    expect(navigate.response.safeParse({ accepted: "yes" }).success).toBe(false);
    expect(navigate.response.safeParse({ accepted: true, url: "x" }).success).toBe(false);
  });
});
