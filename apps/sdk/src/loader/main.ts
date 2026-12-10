// Entry point: installs window.Hyper() once, even if this script loads twice.
import type { HyperFactory } from "@hyperswitch/core/public";

import { createHyper } from "./api/hyper.js";

declare global {
  interface Window {
    Hyper?: HyperFactory;
  }
}

window.Hyper ??= createHyper;
