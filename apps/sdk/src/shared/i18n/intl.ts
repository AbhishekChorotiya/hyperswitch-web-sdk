// The frame-wide message formatter: one FormatJS instance, switched by `configureLocale`, with merchant overrides.
import { createIntl, createIntlCache, type IntlShape } from "@formatjs/intl";

import { en, loadCatalog, type MessageKey } from "./catalogs.js";
import { isLocaleTag, resolveCatalogLocale, setDocumentLocale } from "./resolve.js";

export type { MessageKey };

const MAX_OVERRIDE_TAGS = 8;
const MAX_OVERRIDE_KEYS = 64;
const MAX_OVERRIDE_LENGTH = 256;

type Overrides = ReadonlyMap<string, ReadonlyMap<string, string>>;

const cache = createIntlCache();
let tag = "en";
let catalogLocale = "en";
let intl: IntlShape = makeIntl("en", en);
let overrides: Overrides = new Map();
let version = 0;
const listeners = new Set<() => void>();

function makeIntl(locale: string, messages: Record<string, unknown>): IntlShape {
  // The English catalog sits under every locale, so a missing key shows English instead of a key name.
  return createIntl({ locale, messages: { ...en, ...messages }, onError: () => undefined }, cache);
}

/** Looks up `key` in the current locale. `values` fill only the key's own `{name}` placeholders. */
export function message(
  key: MessageKey,
  values?: Readonly<Record<string, string | number>>,
): string {
  const override = overrideFor(key, values);
  if (override !== undefined) return override;
  return intl.formatMessage({ id: key }, values);
}

function overrideFor(
  key: MessageKey,
  values: Readonly<Record<string, string | number>> | undefined,
): string | undefined {
  // Lookup order: the exact requested tag, the resolved catalog locale, then the language subtag.
  const language = tag.split("-")[0] ?? tag;
  for (const candidate of [tag, catalogLocale, language]) {
    const text = overrides.get(candidate.toLowerCase())?.get(key);
    if (text === undefined) continue;
    const declared = declaredArguments(key);
    return text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
      declared.has(name) && values?.[name] !== undefined ? String(values[name]) : placeholder,
    );
  }
  return undefined;
}

// Only placeholders the source message declares are substituted; everything else in an override is literal.
function declaredArguments(key: MessageKey): Set<string> {
  // The source is plain text in tests and a parsed message in the build, so both shapes are read.
  const source = JSON.stringify(en[key]);
  return new Set(
    [...source.matchAll(/\{(\w+)[,}]|"type":1,"value":"(\w+)"/g)].map(
      (match) => match[1] ?? match[2] ?? "",
    ),
  );
}

// Control characters and bidi controls would let a replacement text spoof its neighbours.
function hasForbiddenChars(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (
      code < 0x20 ||
      code === 0x7f ||
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x2028 && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0xfeff
    ) {
      return true;
    }
  }
  return false;
}

export function getLocaleVersion(): number {
  return version;
}

export function subscribeToLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface LocaleOptions {
  /** The requested tag (for example `ar-EG`); anything invalid means English. */
  readonly locale?: unknown;
  readonly localeOverrides?: unknown;
}

/** Switches the frame to `options.locale`, loading its catalog first. Returns names of dropped items. */
export async function configureLocale(doc: Document, options: LocaleOptions): Promise<string[]> {
  const issues: string[] = [];
  const nextTag = isLocaleTag(options.locale) ? options.locale : "en";
  const nextCatalogLocale = resolveCatalogLocale(nextTag);
  const catalog = await loadCatalog(nextCatalogLocale);
  for (const key of Object.keys(en)) {
    if (!Object.hasOwn(catalog, key)) issues.push(`i18n: ${nextCatalogLocale} is missing ${key}`);
  }
  tag = nextTag;
  catalogLocale = nextCatalogLocale;
  intl = makeIntl(nextCatalogLocale, catalog);
  overrides = parseOverrides(options.localeOverrides, issues);
  setDocumentLocale(doc, nextTag);
  version += 1;
  for (const listener of [...listeners]) listener();
  return issues;
}

function parseOverrides(input: unknown, issues: string[]): Overrides {
  const result = new Map<string, Map<string, string>>();
  if (input === undefined) return result;
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    issues.push("localeOverrides: not an object");
    return result;
  }
  for (const [overrideTag, entries] of Object.entries(input).slice(0, MAX_OVERRIDE_TAGS)) {
    if (!isLocaleTag(overrideTag) || typeof entries !== "object" || entries === null) {
      issues.push("localeOverrides: invalid locale entry");
      continue;
    }
    const texts = new Map<string, string>();
    for (const [key, text] of Object.entries(entries as Record<string, unknown>).slice(
      0,
      MAX_OVERRIDE_KEYS,
    )) {
      const isKnown = Object.hasOwn(en, key);
      const isValid =
        typeof text === "string" &&
        text.length > 0 &&
        text.length <= MAX_OVERRIDE_LENGTH &&
        !hasForbiddenChars(text);
      if (isKnown && isValid) texts.set(key, text);
      else
        issues.push(
          `localeOverrides.${overrideTag}: ${isKnown ? "invalid text for" : "unknown key"} ${key.slice(0, 40).replace(/[^\w.-]/g, "?")}`,
        );
    }
    result.set(overrideTag.toLowerCase(), texts);
  }
  return result;
}

/** The requested tag the frame currently uses. */
export function currentLocaleTag(): string {
  return tag;
}
