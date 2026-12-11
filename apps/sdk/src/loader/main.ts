// Entry point: installs window.OpenPurchase() once, even if this script loads twice.
import type { OpFactory } from "@openpurchase/core/public";

import { createOp } from "./api/open-purchase.js";

declare global {
  interface Window {
    OpenPurchase?: OpFactory;
  }
}

window.OpenPurchase ??= createOp;
