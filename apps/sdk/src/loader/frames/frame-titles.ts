// Iframe titles for screen readers; the loader cannot import the catalogs, so these mirror `loader.title.*` and `overlay.label`.
import type { SecureFieldType } from "@openpurchase/core/public";

type Titles = Readonly<Record<SecureFieldType | "overlay", string>>;

const EN: Titles = {
  card: "Card payment details",
  cardNumber: "Card number",
  cardExpiry: "Card expiry date",
  cardCvc: "Card security code",
  cardholderName: "Name on card",
  overlay: "Payment verification",
};

const TITLES: Readonly<Record<string, Titles>> = {
  en: EN,
  ar: {
    card: "تفاصيل الدفع بالبطاقة",
    cardNumber: "رقم البطاقة",
    cardExpiry: "تاريخ انتهاء البطاقة",
    cardCvc: "رمز أمان البطاقة",
    cardholderName: "الاسم على البطاقة",
    overlay: "التحقق من الدفع",
  },
};

/** The title of a frame in a supported locale; any other locale gets English. */
export function frameTitle(locale: string, part: SecureFieldType | "overlay"): string {
  return (TITLES[locale] ?? EN)[part];
}
