// Entry point: installs window.OpenPurchase() once, even if this script loads twice.
import type { OpenPurchaseFactory } from "@openpurchase/core/public";

import { createOpenPurchase } from "./api/open-purchase.js";

declare global {
  interface Window {
    OpenPurchase?: OpenPurchaseFactory;
  }
}

window.OpenPurchase ??= createOpenPurchase;
