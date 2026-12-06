import type { SessionSnapshot } from "@hyperswitch/core/session";
import * as z from "zod/mini";

import type { EventMap, RequestMap } from "./maps.js";

// Loader ↔ controller host link, protocol v1 (doc 05 §6). This file is the only place that
// defines these messages: add the type, its schema and its sensitivity here (doc 05 §10).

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
  canSave: z.enum(["yes", "some-connectors", "no"]),
  experience: z.array(z.enum(["redirect", "sdk", "qr", "one-click", "wait-screen", "payment-app"])),
});

// Both ends are built from one commit (doc 28 §6.5), so the controller's values are trusted to
// match the core types; the schema still checks shape and bounds before the loader stores them.
const sessionSnapshotSchema = z.object({
  id: z.string(),
  state: z.enum(["ready", "busy", "completed", "expired", "destroyed"]),
  payment: paymentSummarySchema,
  paymentMethods: z.array(paymentMethodSchema).check(z.maxLength(200)),
}) as unknown as z.ZodMiniType<SessionSnapshot>;

const frameRefSchema = z.object({
  frameId: z.string().check(z.regex(/^(el|ov)_[0-9a-f]{16,32}$/)),
});

/** Requests the loader sends to the controller, with request and response schemas. */
export const hostToControllerRequests = {
  /**
   * SECURITY: the one host-link message that carries a credential, inbound to the controller
   * only (doc 05 §2). Everything the controller returns is public.
   */
  "session.init": {
    request: z.object({
      publishableKey: z.string(),
      clientSecret: optionalString,
      sdkAuthorization: optionalString,
      nextActionUi: z.enum(["sdk", "merchant"]),
      /** Validated by the loader and checked again by the controller. */
      apiBaseUrl: z.string(),
      locale: z.string().check(z.maxLength(35)),
    }),
    response: sessionSnapshotSchema,
  },
  /**
   * Announces an element or overlay frame before it is created, so the controller accepts its
   * sibling link (doc 05 §4.2). Answered once the controller is ready for it.
   */
  "frame.expect": {
    request: frameRefSchema,
    response: z.object({}),
  },
} satisfies RequestMap;

/** Events the loader sends to the controller. */
export const hostToControllerEvents = {
  /** The merchant destroyed the session. The loader removes the frame right after sending it. */
  "session.destroy": z.object({}),
  /** A frame was removed; its sibling link is closed and flows waiting on it fail. */
  "frame.gone": frameRefSchema,
} satisfies EventMap;

/** Events the controller pushes to the loader. */
export const controllerToHostEvents = {
  "session.snapshot": sessionSnapshotSchema,
} satisfies EventMap;

export type HostToControllerRequests = typeof hostToControllerRequests;
export type HostToControllerEvents = typeof hostToControllerEvents;
export type ControllerToHostEvents = typeof controllerToHostEvents;
