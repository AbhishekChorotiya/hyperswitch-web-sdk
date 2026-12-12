// English labels, placeholders and error texts for the card fields (FormatJS and more locales come later).
const en = {
  "card.group.label": "Card details",
  "card.brand.generic": "Card",
  "card.number.label": "Card number",
  "card.number.placeholder": "1234 1234 1234 1234",
  "card.expiry.label": "Expiry date",
  "card.expiry.placeholder": "MM / YY",
  "card.cvc.label": "Security code",
  "card.cvc.placeholder": "CVC",
  "cardholder.label": "Name on card",
  "cardholder.placeholder": "Full name on card",
  "card.errors.summary": "Some card details need attention.",
  "error.card_number_incomplete": "Enter a complete card number.",
  "error.card_number_invalid": "Enter a valid card number.",
  "error.card_brand_unsupported": "This card network isn't supported.",
  "error.expiry_incomplete": "Enter a complete expiry date.",
  "error.expiry_invalid": "Enter a valid expiry date.",
  "error.expiry_in_past": "Your card has expired.",
  "error.cvc_incomplete": "Enter a complete security code.",
  "error.cvc_invalid": "Enter a valid security code.",
  "error.cvc_required": "Enter the security code.",
  "error.field_required": "Enter the name on the card.",
  "error.field_invalid": "Enter a valid name.",
  "overlay.title.three_ds_challenge": "Verify your payment",
  "overlay.title.redirect": "Complete your payment",
  "overlay.frame.three_ds_challenge": "Card authentication",
  "overlay.frame.redirect": "Payment provider",
  "overlay.close": "Close",
  "overlay.busy": "Confirming your payment…",
  "overlay.stalled":
    "This is taking longer than expected. You can close this window to check the payment.",
} as const;

/** Every key has an English text; a misspelled key is a compile error. */
export type MessageKey = keyof typeof en;

export function message(key: MessageKey): string {
  return en[key];
}
