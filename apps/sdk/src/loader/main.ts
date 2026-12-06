import type { HyperFactory } from "@hyperswitch/core/public";

import { createHyper } from "./api/hyper.js";

declare global {
  interface Window {
    Hyper?: HyperFactory;
  }
}

// If the script is included twice, keep the first copy so existing instances keep working.
window.Hyper ??= createHyper;
