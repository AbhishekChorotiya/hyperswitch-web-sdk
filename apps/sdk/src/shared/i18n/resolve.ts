// Picks the catalog locale for a requested tag and finds its text direction.

/** Locales with a shipped catalog; `en` is the source and the fallback. Keep in step with the loader's list. */
export const CATALOG_LOCALES = ["en", "ar"] as const;
export type CatalogLocale = (typeof CATALOG_LOCALES)[number];

// Used when the engine has no `Intl.Locale` text-info support; adding a right-to-left locale is data only.
const RTL_LANGUAGES = new Set(["ar", "he", "fa", "ur", "ps", "sd", "ug", "yi", "dv", "ckb"]);

/** The catalog serving `tag`: exact match, then its language subtag, then `en`. Never builds an import path from `tag`. */
export function resolveCatalogLocale(tag: string | undefined): CatalogLocale {
  const language = tag?.toLowerCase().split("-")[0];
  return CATALOG_LOCALES.find((locale) => locale === language) ?? "en";
}

/** True for a plausible BCP 47 tag; the frames re-check what the loader already validated. */
export function isLocaleTag(value: unknown): value is string {
  return typeof value === "string" && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/.test(value);
}

export function directionOf(tag: string): "ltr" | "rtl" {
  try {
    const locale = new Intl.Locale(tag) as Intl.Locale & {
      getTextInfo?: () => { direction?: string };
      textInfo?: { direction?: string };
    };
    const direction = (locale.getTextInfo?.() ?? locale.textInfo)?.direction;
    if (direction === "rtl" || direction === "ltr") return direction;
  } catch {
    // An invalid tag falls through to the static list.
  }
  return RTL_LANGUAGES.has(tag.toLowerCase().split("-")[0] ?? "") ? "rtl" : "ltr";
}

/** Sets `lang` and `dir` on the document element; attributes, so CSP-safe. */
export function setDocumentLocale(doc: Document, tag: string): void {
  doc.documentElement.setAttribute("lang", tag);
  doc.documentElement.setAttribute("dir", directionOf(tag));
}
