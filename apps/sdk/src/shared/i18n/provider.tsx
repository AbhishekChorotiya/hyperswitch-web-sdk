// React side of the message formatter: a hook that re-renders on a locale change, and the providers for the frame root.
import type { ReactNode } from "react";
import { I18nProvider as AriaI18nProvider } from "react-aria-components";
import { useSyncExternalStore } from "react";

import { currentLocaleTag, getLocaleVersion, message, subscribeToLocale } from "./intl.js";

/** Re-renders the component when the locale changes and returns the current message lookup. */
export function useMessage(): typeof message {
  useSyncExternalStore(subscribeToLocale, getLocaleVersion);
  return message;
}

/** The requested locale tag; changes re-render the caller. */
export function useLocaleTag(): string {
  useSyncExternalStore(subscribeToLocale, getLocaleVersion);
  return currentLocaleTag();
}

/** Wraps a frame root so React Aria follows the frame's locale. */
export function I18nProvider({ children }: { readonly children: ReactNode }) {
  const locale = useLocaleTag();
  return <AriaI18nProvider locale={locale}>{children}</AriaI18nProvider>;
}
