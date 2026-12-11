// Tests for the envelope and error-payload schemas.
import { describe, expect, it } from "vitest";

import { envelopeSchema, errorPayloadSchema, PROTOCOL_VERSION } from "./envelope.js";

const envelope = { protocol: PROTOCOL_VERSION, type: "session.view", id: 1, payload: {} };

describe("envelopeSchema", () => {
  it.each([
    ["a plain message", envelope],
    ["a reply", { ...envelope, replyTo: 0 }],
    ["an error reply", { ...envelope, replyTo: 3, isError: true }],
    ["a flow id", { ...envelope, flowId: "f".repeat(64) }],
  ])("accepts %s", (name, value) => {
    expect(envelopeSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    ["a different protocol major", { ...envelope, protocol: 2 }],
    ["a missing type", { protocol: PROTOCOL_VERSION, id: 1, payload: {} }],
    ["a type over 64 chars", { ...envelope, type: "x".repeat(65) }],
    ["a negative id", { ...envelope, id: -1 }],
    ["a fractional id", { ...envelope, id: 1.5 }],
    ["a negative replyTo", { ...envelope, replyTo: -2 }],
    ["isError false", { ...envelope, isError: false }],
    ["a flow id over 64 chars", { ...envelope, flowId: "f".repeat(65) }],
    ["a string", "hello"],
    ["null", null],
  ])("rejects %s", (name, value) => {
    expect(envelopeSchema.safeParse(value).success).toBe(false);
  });
});

describe("errorPayloadSchema", () => {
  const openPurchaseError = {
    type: "card_error",
    code: "card_declined",
    message: "Card declined",
    isRetryable: false,
  };

  it.each([
    ["a bare error", { error: { code: "internal_error", message: "Internal error" } }],
    [
      "a named error",
      { error: { code: "invalid_option", message: "m", name: "IntegrationError" } },
    ],
    [
      "a OpenPurchaseError",
      {
        error: {
          code: "card_declined",
          message: "m",
          name: "OpenPurchaseError",
          openPurchaseError,
        },
      },
    ],
  ])("accepts %s", (name, value) => {
    expect(errorPayloadSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    ["a missing code", { error: { message: "m" } }],
    ["a missing message", { error: { code: "c" } }],
    [
      "an openPurchaseError without isRetryable",
      {
        error: {
          code: "c",
          message: "m",
          openPurchaseError: { ...openPurchaseError, isRetryable: undefined },
        },
      },
    ],
    [
      "a message over 512 chars in openPurchaseError",
      {
        error: {
          code: "c",
          message: "m",
          openPurchaseError: { ...openPurchaseError, message: "x".repeat(513) },
        },
      },
    ],
  ])("rejects %s", (name, value) => {
    expect(errorPayloadSchema.safeParse(value).success).toBe(false);
  });
});
