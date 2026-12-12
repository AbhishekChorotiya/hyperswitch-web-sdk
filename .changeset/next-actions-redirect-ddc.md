---
"@openpurchase/js": minor
---

`session.confirm()` now completes card payments that need a redirect (`redirect_to_url`, for example a 3DS challenge) or device data collection (`invoke_ddc`). For a redirect, the page navigates to the bank or 3DS page and `confirm()` does not settle; the customer comes back to your `returnUrl` with `payment_id`, `status` and `payment_intent_client_secret`, and a new session from that secret shows the final status. Other next actions still return `failed` with `next_action_unsupported`.
