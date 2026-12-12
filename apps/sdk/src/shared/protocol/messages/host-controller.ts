// Message schemas for the loader ↔ controller host link.
import type { ConfirmResult } from "@openpurchase/core/public";
import type { SessionSnapshot } from "@openpurchase/core/session";
import * as z from "zod/mini";

import { opErrorSchema } from "../envelope.js";
import type { Messages } from "./maps.js";
import { sessionStateSchema } from "./session-state.js";

const optionalString = z.exactOptional(z.string());

const paymentSummarySchema = z.object({
  id: z.string(),
  status: z.string(),
  amount: z.number(),
  currency: optionalString,
  merchantName: optionalString,
  kind: z.enum(["payment", "setup", "payment-and-save", "recurring"]),
  returnUrl: optionalString,
  expiresAt: optionalString,
});

const paymentMethodSchema = z.object({
  type: z.string(),
  category: z.string(),
  cardNetworks: z.exactOptional(z.array(z.string())),
  banks: z.exactOptional(z.array(z.string())),
  saveSupport: z.enum(["yes", "some-connectors", "no"]),
  experience: z.array(z.enum(["redirect", "sdk", "qr", "one-click", "wait-screen", "payment-app"])),
});

// Cast lets the schema's input type satisfy the NoSensitive check on the sending side.
const sessionSnapshotSchema = z.object({
  id: z.string(),
  state: sessionStateSchema,
  payment: paymentSummarySchema,
  paymentMethods: z.array(paymentMethodSchema).check(z.maxLength(200)),
}) as unknown as z.ZodMiniType<SessionSnapshot, SessionSnapshot>;

// Cast lets the schema's output type be the public ConfirmResult, whose `error` is tied to `status`.
const confirmResultSchema = z.union([
  z.object({
    status: z.enum(["succeeded", "requires_capture", "processing"]),
    payment: paymentSummarySchema,
  }),
  z.object({
    status: z.enum(["failed", "requires_payment_method", "expired", "unknown"]),
    payment: paymentSummarySchema,
    error: opErrorSchema,
  }),
]) as unknown as z.ZodMiniType<ConfirmResult, ConfirmResult>;

const frameRefSchema = z.object({
  frameId: z.string().check(z.regex(/^(el|ov)_[0-9a-f]{16,32}$/)),
});

export const hostToController = {
  requests: {
    // SECURITY: the only host-link message carrying a credential; everything the controller returns is public.
    "session.init": {
      request: z.object({
        publishableKey: z.string(),
        clientSecret: optionalString,
        sdkAuthorization: optionalString,
        apiBaseUrl: z.string(),
        locale: z.string().check(z.maxLength(35)),
      }),
      response: sessionSnapshotSchema,
    },
    "frame.expect": {
      request: z.strictObject({
        frameId: z.string().check(z.regex(/^el_[0-9a-f]{16,32}$/)),
        elementType: z.literal("card"),
      }),
      response: z.object({}),
    },
    "session.confirm": {
      request: z.strictObject({ returnUrl: z.exactOptional(z.string().check(z.maxLength(2048))) }),
      response: confirmResultSchema,
    },
  },
  events: {
    "frame.gone": frameRefSchema,
  },
} satisfies Messages;

export const controllerToHost = {
  requests: {
    // The loader re-checks the URL and only accepts while a confirm is in flight.
    "navigate.request": {
      request: z.strictObject({
        url: z.string().check(z.maxLength(8192)),
        reason: z.enum(["redirect_to_url", "ddc_redirect"]),
      }),
      response: z.strictObject({ accepted: z.boolean() }),
    },
  },
  events: {
    "session.snapshot": sessionSnapshotSchema,
  },
} satisfies Messages;
