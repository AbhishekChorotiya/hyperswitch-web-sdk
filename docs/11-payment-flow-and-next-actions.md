# 11 · Payment Flow, Next Actions and 3DS

## 1. Principles

1. **The server is the source of truth.** After any customer action the engine **reconciles** by retrieving the payment.
2. **Next actions are data.** `resolveNextAction(response)` is a pure function in core. It returns a `NextActionPlan`, which has two parts:
   - a **view**: what to show, a platform-neutral `NextActionView` ([25 §4.2](./25-headless-architecture.md#42-nextactionpresenter))
   - an **engine plan**: what to do after, such as poll, call a follow-up endpoint, or reconcile.
   Presenters show views. The engine runs plans.
3. **Exhaustive.** Every `NextActionData` variant has a resolver. Unknown types produce a safe failure.
4. **Bounded.** Every wait has a timeout, every poll has a maximum, and everything is abortable.
5. **One engine** for payments, setup payments, tokenization and headless.

## 2. Confirm pipeline

```ts
async function runConfirm(engine: Engine, params: ConfirmParams, signal: AbortSignal): Promise<ConfirmResult> {
  const method = resolvePaymentMethodInput(engine, params);                // integration / validation errors
  const collected = await collectInputs(engine, method, signal);           // secure inputs + form values
  const request = buildConfirmRequest(engine.session, method, collected);  // allowlisted builder (doc 10 §E4)
  let response = await engine.gateway.confirm(request, { signal }).catch(onNetworkError(reconcile));
  for (let hop = 0; hop < MAX_NEXT_ACTION_HOPS; hop++) {                   // 5
    const statusClass = classifyPaymentStatus(response.status);
    if (statusClass !== 'action_required') return toConfirmResult(response);
    const plan = resolveNextAction(response, engine.session);              // pure
    const outcome = plan.view                                               // hidden steps (3DS method, DDC) have no view
      ? await engine.presenter.present(plan.view, { signal })              // overlay | merchant | native | navigation
      : undefined;
    response = await runEnginePlan(engine, plan, outcome, signal);          // follow-up call / poll / reconcile
  }
  return failure('next_action_loop_exceeded');
}
```

## 3. Next-action catalog

Source: `NextActionData` in `api_models/src/payments.rs`, tagged by `type`.

| `type` | Payload | View | Engine plan |
|---|---|---|---|
| `redirect_to_url` | `redirect_to_url` | `redirect { target: 'page' }`, or `{ target: 'frame' }` when `is_iframe_redirection_enabled` | page: navigate (the promise does not settle). Frame: listen for backend messages (§6.2) → reconcile |
| `redirect_inside_popup` | `popup_url`, `redirect_response_url` | `popup` (behind a gate button for user activation) | watch the popup and poll the payment → reconcile |
| `three_ds_invoke` | `three_ds_data` | `three_ds_challenge` (only when challenged) | §5 |
| `invoke_hidden_iframe` | `iframe_data { three_ds_method_url, three_ds_method_data_submission, three_ds_method_data?, method_key, directory_server_id, message_version? }` | none (hidden) | 3DS method in a hidden frame → `POST complete_authorize { threeds_method_comp_ind }` → new response |
| `invoke_ddc` | `ddc_data { iframe_url, timeout_ms? }` | none (hidden) | Hidden frame. Wait for the backend message `{ next_action: { type: 'redirect_to_url', url, redirect_mode } }`. `if_required` → reconcile, else navigate |
| `display_bank_transfer_information` | `bank_transfer_steps_and_charges_details` | `bank_transfer` | Resolve when the view is done or dismissed; result status as returned (pending payment) |
| `display_voucher_information` | `voucher_details` | `voucher` | same |
| `qr_code_information` | `image_data_url?`, `qr_code_url?`, `display_to_timestamp?`, `display_text?`, `border_color?` | `qr_code` | poll the payment until terminal or expiry |
| `fetch_qr_code_information` | `qr_code_fetch_url` | ❓ (B4) | resolves to `unsupported` until the format is documented |
| `wait_screen_information` | `display_from_timestamp`, `display_to_timestamp?`, `poll_config?` | `wait` | poll per `poll_config` |
| `invoke_upi_intent_sdk` | `sdk_uri`, timestamps, `poll_config?` | `app_redirect { uri, fallbackQr }` (on desktop the QR is the main view) | poll |
| `invoke_upi_qr_flow` | `qr_code_url`, timestamps, `poll_config?` | `qr_code` | poll |
| `third_party_sdk_session_token` | `session_token` | none | wallet provider continuation (delayed Apple Pay / Google Pay token) → confirm again |
| `invoke_sdk_client` | `next_action_data { next_action, order_id? }` | none | the PayPal provider receives `order_id` → approval → confirm |
| `collect_otp` | `consent_data_required` | – | `unsupported` (no client submit endpoint; B3) |
| unknown | – | – | reconcile once; if still `requires_customer_action` → `next_action_unsupported` |

Each resolver lives in `core/next-action/resolvers/<type>.ts` as `{ type, schema, resolve(payload, session): NextActionPlan }`. The registry is typed with `satisfies Record<NextActionType, Resolver>`, so a missing resolver fails the build.

## 4. Poll policies

| Context | Source | Policy |
|---|---|---|
| External 3DS | `three_ds_data.poll_config { delay_in_secs, frequency }` | `GET /poll/status/{poll_id}` every `delay_in_secs`, `frequency` times → then retrieve (`force_sync=true`) |
| Wait / UPI | `poll_config` | retrieve every `delay_in_secs` until `display_to_timestamp` (cap 15 min) |
| QR | – | retrieve every 3 s until `display_to_timestamp` (cap 15 min) |
| After an iframe redirect or popup | – | 1 s with ×1.5 backoff, 8 attempts, the last with `force_sync=true` |
| After a confirm network error | – | 1 s with ×2 backoff, 5 attempts |

- Polling **pauses while the page is hidden** (`VisibilityPort`) and checks immediately when it becomes visible again.
- Every poll stops on its `AbortSignal`.

## 5. 3DS (browser)

Input is `three_ds_data` (`api_models/src/payments.rs`): `three_ds_authentication_url`, `three_ds_authorize_url`, `three_ds_method_details { three_ds_method_data_submission, three_ds_method_data?, three_ds_method_url?, three_ds_method_key?, consume_post_message_for_three_ds_method_completion }`, `poll_config`, `message_version?`, `directory_server_id?`.

The flow follows **EMV 3-D Secure Protocol 2.x**, browser channel:

```
1. 3DS Method   (if submission && url)
   hidden iframe; auto-POST form { [three_ds_method_key ?? 'threeDSMethodData']: three_ds_method_data } → url
   completion: postMessage from that frame (when consume_post_message…) or iframe load
   timeout 10 s → 'N'; completed → 'Y'; not applicable → 'U'
2. Authenticate  POST three_ds_authentication_url { client_secret, device_channel: 'BRW', threeds_method_comp_ind }
3. trans_status
   'C' challenge  → view three_ds_challenge: iframe auto-POSTs { [challenge_request_key ?? 'creq']: challenge_request } → acs_url
                    size per EMVCo challengeWindowSize ('05' full on mobile, '04' 600×400 desktop)
                    the ACS posts CRes to the backend → backend page messages { poll_status } | { openurl_if_required }
   'D' decoupled  → view wait ("approve in your banking app") → poll
   'Y' / 'A'      → frictionless: load three_ds_authorize_url in a hidden frame → poll
   other          → load the authorize URL as well (the backend decides) → poll
4. Poll /poll/status/{poll_id} until completed → retrieve(force_sync) → classify
```

- **Challenge placement:**
  - With `nextActionUi: 'sdk'` the challenge is in the overlay.
  - With `nextActionUi: 'merchant'`, the `nextaction` event carries `mount(container)`. The **SDK** still creates the challenge iframe and owns the form POST and the message checks ([25 §4.2](./25-headless-architecture.md#42-nextactionpresenter)).
- **Cancel:** the customer can cancel the challenge with an overlay close button. Then: reconcile → usually `failed` → `authentication_cancelled`.
- **React Native (mobile team):** the same resolver; the native presenter uses a 3DS SDK with `device_channel: 'APP'` + `sdk_information`.

## 6. Redirects

### 6.1 Page redirect (default)

The engine emits `navigate.request`. The loader re-checks the URL, flushes telemetry and navigates the top window. The `confirm()` promise does not settle. On `returnUrl` the merchant calls `openPurchase.retrievePayment({ clientSecret })`, or (better) checks on its server.

### 6.2 Frame redirect (`is_iframe_redirection_enabled`, set by the merchant server)

The page loads in a nested frame in the overlay. Backend completion messages (`openurl_if_required`, `poll_status`) are accepted only from that frame and the API origin. Then the engine reconciles.

### 6.3 `redirect` parameter

- `'if-required'` (default): navigate only when the method needs it. Otherwise resolve the promise with the result.
- `'always'`: after the flow ends, navigate to `returnUrl?payment_id=…&status=…`, which is useful for MPA checkouts.

## 7. Result mapping

| Final class | `ConfirmResult` |
|---|---|
| `succeeded` | `{ status, payment }` |
| `pending` | `{ status: 'processing', payment }` |
| display view dismissed (voucher, bank transfer) | `{ status: 'requires_customer_action', payment }` |
| `failed` | `{ status: 'failed' \| 'requires_payment_method', error, payment }` (`requires_payment_method` returns the session to `ready` for a retry with another method; `failed` is terminal) |
| `closed` | `{ status: 'expired', error: session_error }` |
| lost confirm response, and retrieving the payment failed too | `{ status: 'unknown', error: payment_outcome_unknown, payment }`: it may have gone through, so the customer must not pay again until the merchant has checked |

## 8. Saved methods

- The body carries `payment_token`, `payment_method`, `payment_method_type`, `browser_info`, `return_url`, plus `payment_method_data.card_token.card_cvc` when `requires_cvv`, collected from a secure `cardCvc`.
- `customer_acceptance` is sent only when the payment is a mandate or setup payment ([10 §4.3](./10-backend-api-contracts.md#43-customer_acceptance-decision)).
