// Loads the message catalogs: English is bundled, other locales arrive as separate chunks.
import en from "@openpurchase/assets/locales/en.json";

import type { CatalogLocale } from "./resolve.js";

export { en };
export type MessageKey = keyof typeof en;
export type Catalog = Readonly<Record<string, unknown>>;

/** The catalog for `locale`; the `switch` keeps every import path a literal. */
export async function loadCatalog(locale: CatalogLocale): Promise<Catalog> {
  switch (locale) {
    case "ar":
      return (await import("@openpurchase/assets/locales/ar.json")).default;
    case "en":
      return en;
  }
}
