// Schemas naming the secure field types an element frame can render and the card parts it can answer for.
import * as z from "zod/mini";

export const secureFieldTypeSchema = z.enum([
  "card",
  "cardNumber",
  "cardExpiry",
  "cardCvc",
  "cardholderName",
]);

export const securePartSchema = z.enum(["cardNumber", "cardExpiry", "cardCvc", "cardholderName"]);
