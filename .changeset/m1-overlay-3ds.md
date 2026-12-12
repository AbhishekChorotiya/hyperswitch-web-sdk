---
"@openpurchase/js": minor
---

`session.confirm()` now completes payments that need 3-D Secure or a framed redirect. A 3DS challenge and an iframe redirect open in a modal dialog over the page while `confirm()` waits (the page scroll is locked and focus returns to where it was); the customer can cancel with the close button or Escape, and `confirm()` then resolves `failed` with `authentication_cancelled` unless the payment already settled. A challenge may take up to 10 minutes without hitting the confirm deadline. Frictionless 3DS, the 3DS method step and `invoke_hidden_iframe` run in hidden frames and need no change in your integration.
