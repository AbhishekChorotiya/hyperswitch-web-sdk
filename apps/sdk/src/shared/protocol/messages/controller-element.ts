// Message schemas for the controller ↔ element sibling link.
import type { CardDetails } from "@openpurchase/core/session";
import type { Sensitive } from "@openpurchase/core/lib";
import * as z from "zod/mini";

import type { Messages } from "./maps.js";
import { sessionStateSchema } from "./session-state.js";
import { cardValidationCodeSchema } from "./validation-codes.js";

// Cast marks the card as Sensitive, so only a sibling link (both ends on the SDK origin) can carry it.
const cardSchema = z.strictObject({
  number: z.string().check(z.maxLength(32)),
  expiryMonth: z.string().check(z.maxLength(2)),
  expiryYear: z.string().check(z.maxLength(4)),
  cvc: z.string().check(z.maxLength(4)),
  holderName: z.exactOptional(z.string().check(z.maxLength(128))),
}) as unknown as z.ZodMiniType<Sensitive<CardDetails>, Sensitive<CardDetails>>;

const fieldErrorSchema = z.strictObject({
  field: z.enum(["cardNumber", "cardExpiry", "cardCvc"]),
  code: cardValidationCodeSchema,
});

export const controllerToElement = {
  requests: {
    // Invalid input is a value (`fieldErrors`), not a throw, so the element can focus the first bad field.
    "secure_input.collect": {
      request: z.strictObject({ flowId: z.string().check(z.maxLength(64)) }),
      response: z.union([
        z.strictObject({ card: cardSchema }),
        z.strictObject({ fieldErrors: z.array(fieldErrorSchema).check(z.maxLength(3)) }),
      ]),
    },
  },
  events: {
    "session.view": z.object({
      sessionId: z.string(),
      state: sessionStateSchema,
    }),
  },
} satisfies Messages;

export const elementToController = { requests: {}, events: {} } satisfies Messages;

// session.view carries form schemas, so it may be larger than other messages.
export const SESSION_VIEW_MAX_BYTES = 1024 * 1024;
