---
"@openpurchase/js": minor
---

New `OpenPurchaseErrorCode` `payment_outcome_unknown`: a confirm's response was lost and retrieving the payment failed too, so it may have gone through. Do not let the customer pay again until your server has checked the payment.
