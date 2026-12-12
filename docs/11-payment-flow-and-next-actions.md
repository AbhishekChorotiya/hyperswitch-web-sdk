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
| `redirect_to_url` | `redirect_to_url` | `redirect { target: 'page' }` (always; the frame target is not implemented, §6.2) | Implemented. Navigate the page (§6.1). The promise does not settle normally; a 30 s fallback returns `unknown` if the page is still alive |
| `redirect_inside_popup` | `popup_url`, `redirect_response_url` | `popup` (behind a gate button for user activation) | watch the popup and poll the payment → reconcile |
| `three_ds_invoke` | `three_ds_data` | `three_ds_challenge` (only when challenged) | §5 |
| `invoke_hidden_iframe` | `iframe_data { three_ds_method_url, three_ds_method_data_submission, three_ds_method_data?, method_key, directory_server_id, message_version? }` | none (hidden) | 3DS method in a hidden frame → `POST complete_authorize { threeds_method_comp_ind }` → new response |
| `invoke_ddc` | `ddc_data { iframe_url, timeout_ms? }` | none (hidden) | Implemented. Hidden frame nested in the controller (§4). Wait for the backend message `{ next_action: { type: 'redirect_to_url', url, redirect_mode } }`. `if_required`, timeout or frame error → bounded poll (§4); `required` with a URL that passes the check → navigate (`ddc_redirect`) |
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
| any type not implemented, and unknown types | – | – | **Deviation:** fails immediately with `failed` + `next_action_unsupported`; no reconcile first (the plan was "reconcile once"). Only `redirect_to_url` and `invoke_ddc` are implemented today |

Implemented resolvers live in `core/packages/core/src/session/next-action/resolve.ts` (hop loop in `run-next-actions.ts`). The registry is typed `satisfies Record<NextActionTypeWire, Resolver>`, with an explicit `unsupported` stub for each of the 13 other types, so a missing entry fails the build. `NextActionTypeWire` is hand-written in `api/wire/payments.ts` and is not yet checked against the spec's `NextActionData['type']`. A missing `next_action` on an action-required status is `unsupported`; a known type with a bad payload is `failed` + `api_unexpected_response`. The hop cap is 5 (`next_action_loop_exceeded`), and the whole confirm has a 100 s deadline (below the loader's 120 s) that returns `unknown` + `payment_outcome_unknown`. The DDC `timeout_ms` is clamped to 1 s to 15 s (default 10 s). The effective `returnUrl` is validated before the confirm request; an invalid one throws `IntegrationError('return_url_invalid')`.

## 4. Poll policies

| Context | Source | Policy |
|---|---|---|
| External 3DS | `three_ds_data.poll_config { delay_in_secs, frequency }` | `GET /poll/status/{poll_id}` every `delay_in_secs`, `frequency` times → then retrieve (`force_sync=true`) |
| Wait / UPI | `poll_config` | retrieve every `delay_in_secs` until `display_to_timestamp` (cap 15 min) |
| QR | – | retrieve every 3 s until `display_to_timestamp` (cap 15 min) |
| After DDC (`if_required` message, timeout, frame error, or a `required` message whose URL fails the check) | – | 1 s with ×1.5 backoff, 8 attempts, the last with `force_sync=true`. Stops when the status leaves `requires_customer_action`. The same `invoke_ddc` is not re-run; a new next action continues the hop loop; still action-required after 8 attempts → `unknown` + `payment_outcome_unknown` |
| After an iframe redirect or popup | – | same (not implemented yet) |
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

The engine flushes telemetry (`isUnloading`), then the host sends `navigate.request` `{ url, reason: 'redirect_to_url' | 'ddc_redirect' }` (5 s timeout; an RPC error counts as refused). The loader re-checks the URL (`loader/navigation/navigate.ts`, the only caller of `location.assign`), accepts only while a `confirm()` is in flight, replies `{ accepted }` and navigates the top window from a `setTimeout(0)` so the reply goes out first. The engine navigates to the normalized `url.href`. A refused navigation returns `failed` + `next_action_unsupported`. After an accepted navigation the `confirm()` promise does not settle normally: a 30 s fallback on the injected clock ends the flow with `unknown` + `payment_outcome_unknown` if the page is still alive. Telemetry logs the reason only, never a URL or query string. On `returnUrl` the merchant calls `op.retrievePayment({ clientSecret })`, or (better) checks on its server.

### 6.2 Frame redirect (`is_iframe_redirection_enabled`, set by the merchant server)

**Not implemented.** Every `redirect_to_url` is a page redirect, whatever the flag says. The design below is the plan for later.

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
