// What the controller tells the API about itself, and the browser ports every core call uses.
import type { RetrievePaymentConfig } from "@openpurchase/core/session";

import { browserClock, browserDevice } from "./ports/browser-ports.js";
import { createFetchHttp } from "./ports/fetch-http.js";

export const CLIENT_INFO: RetrievePaymentConfig["client"] = {
  version: __OP_VERSION__,
  source: "hyperswitch-web",
  platform: "web",
};

/** The ports shared by a session engine and a payment retrieval. */
export function createBasePorts(): Pick<
  RetrievePaymentConfig["ports"],
  "http" | "clock" | "device"
> {
  return { http: createFetchHttp(), clock: browserClock, device: browserDevice };
}
