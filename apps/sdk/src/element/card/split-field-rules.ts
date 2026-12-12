// Pure rules for the split field elements: one value per element, so validation, change summaries and collect parts are per part.
import {
  getCardBrandSpec,
  validateCardholderName,
  validateExpiry,
} from "@openpurchase/core/domain";
import type { CardBrand } from "@openpurchase/core/public";
import type { SecureParts, SecurePart } from "@openpurchase/core/session";

import { message } from "../../shared/i18n/index.js";
import {
  brandOf,
  type CardChange,
  digitsOf,
  EMPTY_VALUES,
  type FieldErrorCode,
  isFieldFull,
  validateField,
} from "./card-fields.js";

/** What an unbranded security code field learns from the controller; a branded one never uses it. */
export interface CvcContext {
  readonly brand?: CardBrand | undefined;
  readonly cvcLength?: 3 | 4 | undefined;
}

/** The exact code length when known; undefined means 3 or 4 digits are both acceptable. */
export type CvcLength = number | undefined;

const MAX_CVC_LENGTH = 4;

export function cvcLengthOf(brandOption: CardBrand | undefined, context: CvcContext): CvcLength {
  if (brandOption !== undefined) return cardCvcLength(brandOption);
  if (context.cvcLength !== undefined) return context.cvcLength;
  return context.brand === undefined ? undefined : cardCvcLength(context.brand);
}

function cardCvcLength(brand: CardBrand): number {
  return getCardBrandSpec(brand).cvcLength;
}

export function maxCvcLength(length: CvcLength): number {
  return length ?? MAX_CVC_LENGTH;
}

export function validatePart(
  part: SecurePart,
  value: string,
  cvcLength: CvcLength,
  now: number,
): FieldErrorCode | undefined {
  switch (part) {
    case "cardNumber":
    case "cardExpiry":
      return validateField(part, { ...EMPTY_VALUES, [part]: value }, now);
    case "cardCvc":
      return validateCvcValue(digitsOf(value), cvcLength);
    case "cardholderName": {
      const result = validateCardholderName(value);
      if (result.ok) return undefined;
      return result.error === "field_required" ? "field_required" : "field_invalid";
    }
  }
}

function validateCvcValue(digits: string, length: CvcLength): FieldErrorCode | undefined {
  if (digits === "") return "cvc_required";
  const minimum = length ?? 3;
  if (digits.length < minimum) return "cvc_incomplete";
  return digits.length > maxCvcLength(length) ? "cvc_invalid" : undefined;
}

/** True once the customer has typed every character the field can take, so an error is no longer premature. */
export function isPartFull(part: SecurePart, value: string, cvcLength: CvcLength): boolean {
  switch (part) {
    case "cardNumber":
    case "cardExpiry":
      return isFieldFull(part, { ...EMPTY_VALUES, [part]: value });
    case "cardCvc":
      return digitsOf(value).length >= maxCvcLength(cvcLength);
    case "cardholderName":
      return false;
  }
}

export function toPartChange(
  part: SecurePart,
  value: string,
  error: FieldErrorCode | undefined,
  cvcLength: CvcLength,
  now: number,
): CardChange {
  const brand = part === "cardNumber" ? brandOf({ ...EMPTY_VALUES, cardNumber: value }) : undefined;
  return {
    complete: validatePart(part, value, cvcLength, now) === undefined,
    empty: value === "",
    ...(brand !== undefined && { brand }),
    ...(error !== undefined && { error: { code: error, message: message(`error.${error}`) } }),
  };
}

/** The part's value for the collect reply, or undefined when it is invalid (the caller reports the code from `validatePart`). */
export function toSecureParts(
  part: SecurePart,
  value: string,
  cvcLength: CvcLength,
  now: number,
): SecureParts | undefined {
  if (validatePart(part, value, cvcLength, now) !== undefined) return undefined;
  switch (part) {
    case "cardNumber":
      return { cardNumber: digitsOf(value) };
    case "cardExpiry": {
      const digits = digitsOf(value);
      const expiry = validateExpiry(digits.slice(0, 2), digits.slice(2), now);
      return expiry.ok ? { cardExpiry: expiry.value } : undefined;
    }
    case "cardCvc":
      return { cardCvc: digitsOf(value) };
    case "cardholderName":
      return { cardholderName: value.trim() };
  }
}
