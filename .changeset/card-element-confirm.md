---
"@openpurchase/js": minor
---

Add `session.elements().create('card')` and `session.confirm()`. The card element (`CardElement`) shows one secure field for the card number, expiry and security code in an SDK-origin iframe: `mount(target)`, `unmount()`, `destroy()` and `on('ready' | 'change')`. `session.confirm({ returnUrl?, signal? })` pays with the entered card and returns a `ConfirmResult`; invalid input comes back as `error` on the result. New public types: `Elements`, `CardElement`, `CardElementOptions`, `CardElementChangeEvent`, `MountTarget`, `ConfirmParams` and `ConfirmResult`. A second card element on one session throws `IntegrationError` `element_conflict`, and `confirm()` before a card element is mounted throws `unknown_payment_method`.
