// Message schemas for the loader ↔ element host link.
import * as z from "zod/mini";

import { cardBrandSchema } from "./card-brand.js";
import type { Messages } from "./maps.js";
import { cardValidationCodeSchema } from "./validation-codes.js";

export const hostToElement = {
  requests: {},
  // Focus cannot cross frames from inside an iframe, so the loader asks the element to focus its input.
  events: { "element.focus": z.strictObject({}) },
} satisfies Messages;

export const elementToHost = {
  requests: {},
  events: {
    "element.ready": z.object({}),
    // SECURITY: the public change only; no values and no BIN (doc 09).
    "element.changed": z.strictObject({
      complete: z.boolean(),
      empty: z.boolean(),
      brand: z.exactOptional(cardBrandSchema),
      error: z.exactOptional(
        z.strictObject({
          code: cardValidationCodeSchema,
          message: z.string().check(z.maxLength(512)),
        }),
      ),
    }),
    // Typing at the end completed the field; the loader focuses the next element in mount order.
    "element.advance": z.strictObject({}),
    // The iframe cannot size itself; the loader applies this height.
    "element.resize": z.strictObject({ height: z.int().check(z.nonnegative(), z.lte(2000)) }),
  },
} satisfies Messages;
