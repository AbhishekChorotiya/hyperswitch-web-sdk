---
"@openpurchase/js": minor
---

Renamed the SDK to OpenPurchase. The npm package `@hyperswitch/hyper-js` is now `@openpurchase/js`, and the CDN script `hyper.js` is now `openpurchase.js`. In code: `loadHyper()` → `loadOpenPurchase()`, `window.Hyper` → `window.OpenPurchase`, `Hyper` / `HyperOptions` / `HyperFactory` → `OpenPurchase` / `OpenPurchaseOptions` / `OpenPurchaseFactory`, `HyperError` / `HyperErrorCode` / `HyperErrorType` / `isHyperError` → `OpenPurchaseError` / `OpenPurchaseErrorCode` / `OpenPurchaseErrorType` / `isOpenPurchaseError`, and `LoadHyperOptions` → `LoadOpenPurchaseOptions`. Behavior and error codes are unchanged. Hyperswitch is still the backend.
