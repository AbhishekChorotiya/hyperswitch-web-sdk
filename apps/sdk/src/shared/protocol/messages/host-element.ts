// Message schemas for the loader ↔ element host link.
import * as z from "zod/mini";

import type { Messages } from "./maps.js";
import { cardValidationCodeSchema } from "./validation-codes.js";

export const hostToElement = { requests: {}, events: {} } satisfies Messages;

export const elementToHost = {
  requests: {},
  events: {
    "element.ready": z.object({}),
    // SECURITY: the public change only; no values and no BIN (doc 09).
    "element.changed": z.strictObject({
      complete: z.boolean(),
      empty: z.boolean(),
      brand: z.exactOptional(
        z.enum([
          "visa",
          "mastercard",
          "amex",
          "discover",
          "diners",
          "jcb",
          "unionpay",
          "maestro",
          "rupay",
          "cartes_bancaires",
          "interac",
          "elo",
          "mir",
          "eftpos_au",
        ]),
      ),
      error: z.exactOptional(
        z.strictObject({
          code: cardValidationCodeSchema,
          message: z.string().check(z.maxLength(512)),
        }),
      ),
    }),
    // The iframe cannot size itself; the loader applies this height.
    "element.resize": z.strictObject({ height: z.int().check(z.nonnegative(), z.lte(2000)) }),
  },
} satisfies Messages;
