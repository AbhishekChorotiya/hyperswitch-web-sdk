---
"@openpurchase/react": minor
---

Add React bindings. `OpProvider` takes the `OpenPurchase` instance (or a promise of it, from `loadOpenPurchase()`), `PaymentSessionProvider` creates a payment session and its elements from a client secret or an SDK authorization, and `Card`, `CardNumber`, `CardExpiry`, `CardCvc` and `CardholderName` mount the secure fields. `useOpenPurchase`, `usePaymentSession` and `usePaymentMethods` read the state. The package is a client component library (`"use client"`), safe to import on the server, and renders the same placeholder on the server and on the first client render.
