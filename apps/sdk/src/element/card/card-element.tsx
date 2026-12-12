// The combined card element: number, expiry and security code in one field group, with masking and validation.
import { maskCardNumber, maskExpiry } from "@openpurchase/core/domain";
import { markSensitive, type Sensitive } from "@openpurchase/core/lib";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";

import { announce, focusFirstInvalid } from "../../shared/a11y/index.js";
import { message } from "../../shared/i18n/index.js";
import { BrandBadge, FieldGroup, TextInputField } from "../../shared/ui/index.js";
import { BRAND_NAMES } from "./brand-names.js";
import {
  brandOf,
  CARD_FIELDS,
  type CardChange,
  type CardField,
  collectCard,
  cvcLengthOf,
  digitsOf,
  EMPTY_VALUES,
  type FieldErrors,
  type FieldValues,
  isFieldFull,
  toChange,
  validateField,
} from "./card-fields.js";

import type { CardDetails } from "@openpurchase/core/domain";

type CardCollectResult =
  | { readonly card: Sensitive<CardDetails> }
  | { readonly fieldErrors: { field: CardField; code: NonNullable<FieldErrors[CardField]> }[] };

export interface CardElementHandle {
  /** Validates all three fields, focuses the first invalid one and returns the card or the errors. */
  collect(): CardCollectResult;
  /** Empties every field, e.g. after the payment succeeded (doc 09 §4). */
  clear(): void;
}

export interface CardElementProps {
  readonly ref?: Ref<CardElementHandle>;
  /** Called only when the public change differs from the last one; it never carries values. */
  readonly onChange: (change: CardChange) => void;
}

const NEXT_FIELD: Partial<Record<CardField, CardField>> = {
  cardNumber: "cardExpiry",
  cardExpiry: "cardCvc",
};

const INPUT_NAMES: Record<CardField, string> = {
  cardNumber: "cardnumber",
  cardExpiry: "exp-date",
  cardCvc: "cvc",
};

const EMPTY_CHANGE_KEY = JSON.stringify({ complete: false, empty: true });

export function CardElement({ ref, onChange }: CardElementProps) {
  // SECURITY: card values live only in this component's state; they are never logged or sent to the host.
  const [values, setValues] = useState<FieldValues>(EMPTY_VALUES);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [caretRequest, setCaretRequest] = useState<{ field: CardField; caret: number }>();
  // Focus moves after the commit, so the field it leaves blurs with this update's values, not the previous ones.
  const [advanceRequest, setAdvanceRequest] = useState<{ field: CardField }>();
  const lastChangeKey = useRef(EMPTY_CHANGE_KEY);
  const brand = brandOf(values);

  // The caret is restored after React has written the masked value into the input.
  useLayoutEffect(() => {
    const input = caretRequest && inputOf(caretRequest.field);
    if (caretRequest && input && document.activeElement === input) {
      input.setSelectionRange(caretRequest.caret, caretRequest.caret);
    }
  }, [caretRequest]);

  useLayoutEffect(() => {
    if (advanceRequest) inputOf(advanceRequest.field)?.focus();
  }, [advanceRequest]);

  useEffect(() => {
    const change = toChange(values, errors, readClock());
    const key = JSON.stringify(change);
    if (key === lastChangeKey.current) return;
    lastChangeKey.current = key;
    onChange(change);
  }, [values, errors, onChange]);

  useImperativeHandle(
    ref,
    () => ({
      collect() {
        const outcome = collectCard(values, readClock());
        if ("card" in outcome) {
          setErrors({});
          return { card: markSensitive(outcome.card) };
        }
        flushSync(() => {
          setErrors(Object.fromEntries(outcome.fieldErrors.map((e) => [e.field, e.code])));
        });
        focusFirstInvalid(CARD_FIELDS.map((field) => inputOf(field)));
        announce(message("card.errors.summary"));
        return outcome;
      },
      clear() {
        setValues(EMPTY_VALUES);
        setErrors({});
      },
    }),
    [values],
  );

  // Masks `raw` with the caret kept in place, then shows an error only once the field is full (the rest wait for blur or collect).
  function update(field: CardField, raw: string, caret: number, canAdvance = true): void {
    const masked = maskField(field, raw, caret, brand);
    let next: FieldValues = { ...values, [field]: masked.value };
    // A new brand can take a shorter security code (Amex 4 → Visa 3), so an old longer one would never validate.
    if (field === "cardNumber") {
      next = { ...next, cardCvc: digitsOf(next.cardCvc).slice(0, cvcLengthOf(brandOf(next))) };
    }
    setCaretRequest({ field, caret: masked.caret });
    setValues(next);
    const now = readClock();
    const code = validateField(field, next, now);
    setErrors((current) => ({
      ...current,
      [field]: isFieldFull(field, next) ? code : undefined,
    }));
    // Advance only when typing at the end just made the field valid, never on a paste or a mid-field edit.
    const following = NEXT_FIELD[field];
    const hasJustBecomeValid =
      code === undefined && validateField(field, values, now) !== undefined;
    if (following && canAdvance && hasJustBecomeValid && masked.caret === masked.value.length) {
      setAdvanceRequest({ field: following });
    }
  }

  function onFieldChange(field: CardField, raw: string): void {
    update(field, raw, inputOf(field)?.selectionStart ?? raw.length);
  }

  function onBlur(field: CardField): void {
    if (values[field] === "") return;
    setErrors((current) => ({ ...current, [field]: validateField(field, values, readClock()) }));
  }

  // Backspace over a group space would only move the caret; delete the digit before it instead.
  function onNumberKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const { selectionStart: start, selectionEnd: end, value } = event.currentTarget;
    if (event.key !== "Backspace" || start === null || start !== end || start < 2) return;
    if (value[start - 1] !== " ") return;
    event.preventDefault();
    update("cardNumber", value.slice(0, start - 2) + value.slice(start), start - 2);
  }

  // Pasted text may carry spaces and dashes; the masker keeps only digits.
  function onNumberPaste(event: ClipboardEvent<HTMLInputElement>): void {
    const text = event.clipboardData.getData("text");
    const { selectionStart: start, selectionEnd: end, value } = event.currentTarget;
    if (start === null || end === null) return;
    event.preventDefault();
    update(
      "cardNumber",
      value.slice(0, start) + text + value.slice(end),
      start + text.length,
      false,
    );
  }

  function fieldProps(field: CardField) {
    const code = errors[field];
    return {
      value: values[field],
      isInvalid: code !== undefined,
      errorMessage: code === undefined ? undefined : message(`error.${code}`),
      onChange: (raw: string) => {
        onFieldChange(field, raw);
      },
    };
  }

  return (
    <FieldGroup label={message("card.group.label")}>
      <TextInputField
        {...fieldProps("cardNumber")}
        className="basis-full"
        label={message("card.number.label")}
        name={INPUT_NAMES.cardNumber}
        autoComplete="cc-number"
        inputMode="numeric"
        inputProps={{
          dir: "ltr",
          placeholder: message("card.number.placeholder"),
          onBlur: () => {
            onBlur("cardNumber");
          },
          onKeyDown: onNumberKeyDown,
          onPaste: onNumberPaste,
        }}
        adornment={
          <BrandBadge label={brand ? BRAND_NAMES[brand] : message("card.brand.generic")}>
            {brand && <span className="text-caption font-medium">{BRAND_NAMES[brand]}</span>}
          </BrandBadge>
        }
      />
      <TextInputField
        {...fieldProps("cardExpiry")}
        className="min-w-0 flex-1"
        label={message("card.expiry.label")}
        name={INPUT_NAMES.cardExpiry}
        autoComplete="cc-exp"
        inputMode="numeric"
        inputProps={{
          dir: "ltr",
          placeholder: message("card.expiry.placeholder"),
          onBlur: () => {
            onBlur("cardExpiry");
          },
        }}
      />
      <TextInputField
        {...fieldProps("cardCvc")}
        className="min-w-0 flex-1"
        label={message("card.cvc.label")}
        name={INPUT_NAMES.cardCvc}
        autoComplete="cc-csc"
        inputMode="numeric"
        inputProps={{
          dir: "ltr",
          placeholder: message("card.cvc.placeholder"),
          maxLength: cvcLengthOf(brand),
          onBlur: () => {
            onBlur("cardCvc");
          },
        }}
      />
    </FieldGroup>
  );
}

// Inputs are found by name: the frame holds only this element, and it keeps refs out of render.
function inputOf(field: CardField): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(`input[name="${INPUT_NAMES[field]}"]`);
}

function readClock(): number {
  return Date.now();
}

function maskField(
  field: CardField,
  raw: string,
  caret: number,
  brand: ReturnType<typeof brandOf>,
) {
  switch (field) {
    case "cardNumber":
      return maskCardNumber(raw, caret, brandOf({ ...EMPTY_VALUES, cardNumber: raw }) ?? brand);
    case "cardExpiry":
      return maskExpiry(raw, caret);
    case "cardCvc": {
      const digits = digitsOf(raw).slice(0, cvcLengthOf(brand));
      return { value: digits, caret: Math.min(caret, digits.length) };
    }
  }
}
