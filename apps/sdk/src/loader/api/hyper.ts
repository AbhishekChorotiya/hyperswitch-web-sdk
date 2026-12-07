import type { Hyper, HyperFactory } from "@hyperswitch/core/public";
import { IntegrationError } from "@hyperswitch/core/public";

import { preconnect } from "../frames/preconnect.js";
import { parseHyperOptions } from "../options/hyper-options.js";
import { parsePublishableKey } from "../options/publishable-key.js";
import { initPaymentSession } from "./payment-session-proxy.js";

/** `window.Hyper(publishableKey, options)`: validates input and starts connecting (doc 07 §4). */
export const createHyper: HyperFactory = (publishableKey, options) => {
  if (!window.isSecureContext) {
    throw new IntegrationError("insecure_context", "Hyper(): the page must be served over https.");
  }
  const environment = parsePublishableKey(publishableKey);
  const { apiBaseUrl, locale } = parseHyperOptions(options);
  const apiOrigin = apiBaseUrl ? new URL(apiBaseUrl).origin : __HS_API_ORIGINS__[environment];

  preconnect(__HS_SDK_ORIGIN__, { isAnonymous: false });
  preconnect(apiOrigin, { isAnonymous: true });

  const page = {
    publishableKey,
    apiBaseUrl: apiOrigin,
    locale: locale === undefined || locale === "auto" ? navigator.language : locale,
  };
  const hyper: Hyper = {
    version: __HS_VERSION__,
    initPaymentSession: (sessionOptions) => initPaymentSession(page, sessionOptions),
  };
  return Object.freeze(hyper);
};
