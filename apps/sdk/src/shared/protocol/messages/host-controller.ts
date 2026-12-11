// Message schemas for the loader ↔ controller host link.
import type { SessionSnapshot } from "@openpurchase/core/session";
import * as z from "zod/mini";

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
      request: frameRefSchema,
      response: z.object({}),
    },
  },
  events: {
    "frame.gone": frameRefSchema,
  },
} satisfies Messages;

export const controllerToHost = {
  requests: {},
  events: {
    "session.snapshot": sessionSnapshotSchema,
  },
} satisfies Messages;
