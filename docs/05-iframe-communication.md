# 05 · Iframe Communication and Security

Read this fully before you change `shared/protocol` (including `links.ts`) or any `message` listener.

## 1. Goals

1. **Confidentiality.** Card data, credentials, server prefill and API responses never reach the host page.
2. **Authenticity.** A frame acts only on messages from the expected peer: exact origin, exact window, exact channel instance.
3. **Integrity.** Every message is typed, versioned and schema-checked. Unknown messages are dropped.
4. **Robustness.** Handshakes, timeouts, cancellation and reloads are explicit.
5. **Traceability.** Every message carries correlation ids. Payloads are never logged.

Standards used: HTML **`postMessage` / `MessageChannel` / `MessagePort`** (transferable ports), the iframe **`sandbox`** attribute, **Permissions Policy** (`allow`), **Referrer Policy**, **Popover API** (top layer). For RPC semantics we use a request/response correlation model like JSON-RPC 2.0 (`id`, `result` / `error`), without the JSON-RPC envelope.

## 2. Channels

```
                         Host page (origin M)
  ┌─────────────────────────────────────────────────────────────────────────┐
  │ Loader ── host link (port) ──► Controller   ◄═ sibling link ═╗          │
  │   │                                 ▲  ▲                     ║          │
  │   ├── host link ──► Element(s) ═════╝  ║                     ║          │
  │   └── host link ──► Overlay ═══════════╝  ┌────────────┐     ║          │
  │                        └── nested ──────► │ ACS / DDC /│ (foreign window)│
  │                                           │ PSP / API  │                 │
  │                                           └────────────┘                 │
  └─────────────────────────────────────────────────────────────────────────┘
```

| Channel | Peers | Created by | Allowed data |
|---|---|---|---|
| **Host link** | Loader ↔ each SDK frame | Loader, after a verified hello | **Public** (`NoSensitive<T>`). Two typed exceptions, each a named message: `session.init` (credential → controller) and `wallet.sealed_token` (headless wallet bridge → controller, ADR-017) |
| **Sibling link** | Element / Overlay ↔ Controller | The element or overlay creates the channel and posts the port to the controller window with `targetOrigin = SDK_ORIGIN` | Any, including `Sensitive<T>` |
| **Foreign window** | Overlay or Controller ↔ nested third-party frame | – (plain window messages) | Inbound only, schema-checked, exact source window + origin |

**Why the sibling link is safe even when the host is hostile:** the browser delivers a message posted with `targetOrigin = SDK_ORIGIN` **only** to a document on that origin. A host script can rename or replace frames, but it can never make a non-SDK document receive the port. The controller also checks `event.origin`, its own `controllerId`, and that the `frameId` was announced by the loader (`frame.expect`).

**Not used:** `BroadcastChannel` (reaches every same-origin context, including other tabs), `SharedWorker`, `localStorage` events, and any DOM access across frames.

## 3. Boot parameters: in the URL fragment, never secrets

`https://<sdk-origin>/<version>/<runtime>.html#<base64url(JSON)>`

```ts
interface FrameBootParams {
  protocol: 1;
  runtime: 'controller' | 'element' | 'overlay';
  frameId: string;          // ctl_…, el_…, ov_…
  controllerId: string;
  hostOrigin: string;       // location.origin of the host page
  bootNonce: string;        // 128-bit random; binds hello to this iframe
  // Added with elements and telemetry in M1:
  elementType?: ElementType;
  locale?: string;
  telemetry?: { sessionId: string; level: TelemetryLevel };
}
```

- **Why the fragment:** it is never sent to servers, never appears in Referer, and is not in CDN logs.
- **Host-origin pinning:**
  - Frames only ever *send* to `hostOrigin`. If a page lies about its origin, the browser drops the message.
  - Where available (Chromium, WebKit), `location.ancestorOrigins[0]` is cross-checked. A mismatch aborts the boot and logs `security.host_origin_mismatch`.
- Iframes get `referrerpolicy="origin"`.

## 4. Handshakes

### 4.1 Host link

```
Loader                                                        Frame (SDK origin S)
  create <iframe src="S/…#boot">; add one temporary window listener
                                                              parse fragment
  ◄── postMessage({protocol:1,type:'frame.hello',frameId,bootNonce}, hostOrigin) ──
  verify: event.origin === S && event.source === iframe.contentWindow && nonce/frameId match
  const { port1, port2 } = new MessageChannel()
  ── iframe.contentWindow.postMessage({protocol:1,type:'frame.init',frameId}, S, [port2]) ──►
                                                              verify origin === hostOrigin && source === parent
                                                              adopt port2; ignore further window messages from host
  ◄════════════════════ all traffic on ports ═══════════════════════►
```

- 10 s timeout after the iframe `load` event → `loaderror { code: 'frame_handshake_timeout' }`.
- One `frame.init` per frame instance. Duplicates are ignored and logged.
- A reload (navigation or back-forward cache) produces a fresh hello with a new nonce. The loader re-links and drops the old port.

### 4.2 Sibling link

```
Element (S)                                                         Controller (S)
  const target = parent.frames[`op-ctl-${controllerId}`]
  const { port1, port2 } = new MessageChannel()
  target.postMessage({protocol:1,type:'link.hello',frameId,controllerId,linkNonce}, S, [port2]) ─►
                                                                    verify origin === S, controllerId matches,
                                                                    frameId announced via 'frame.expect'
  ◄═ port: {type:'link.ready', linkNonce} ═══════════════════════════
```

If the controller is still booting, the element retries the hello with backoff (50 ms → 1 s, up to 10 s). Every retry uses a new `MessageChannel` but the same `linkNonce`; the first port the controller answers on wins and the others are closed. The controller ignores a repeated nonce for a linked frame. A **new** nonce for a known `frameId` means the element reloaded, so the controller links it again and closes the old port.

A hello for a frame that has not been announced yet is refused (its port is closed). The element keeps retrying, so an element created before its `frame.expect` arrives still links once it does.

### 4.3 Foreign windows

Implemented in `apps/sdk/src/shared/protocol/foreign-window.ts` for the DDC frame (the controller's `createNextActionHost`); the redirect-page `openurl_if_required` and `poll_status` messages are not handled yet.

```ts
// SECURITY: only the exact nested window and origin(s) are accepted.
listenToForeignWindow({
  source: nestedFrame.contentWindow,
  origins: [apiOrigin],            // or the exact ACS / DDC origin
  schema: BackendRedirectMessageSchema,
  maxBytes,                        // size cap
  signal,                          // flow AbortSignal
  onMessage,
  onReject,                        // reason only: source | origin | size | schema
});
```

**Backend redirect pages** (`router/src/core/utils.rs`) post these with `'*'`:
- `{ next_action: { type: 'redirect_to_url', url, redirect_mode } }`
- `{ openurl_if_required: url }`
- `{ poll_status: { poll_id, frequency, delay_in_secs, return_url_with_query_params } }` (`frequency` and `delay_in_secs` arrive as **numeric strings**: the page renders them quoted)
- `next_action.redirect_mode` is `"required"` or `"if_required"`.

One module-level `message` listener serves all entries (added on the first, removed on the last). Each entry checks the exact `source`, the exact `origins`, size, schema and its AbortSignal; the first valid message wins. Rejections are reported by reason, never with `event.data`. The DDC message schema is a strict outer `{ next_action }` with an inner loose object reading only `type: 'redirect_to_url'`, `url` (≤ 4096) and `redirect_mode`. The SDK accepts them only from the nested frame it created and only from the API origin. Every URL inside goes through the URL policy ([09 §7](./09-security-and-privacy.md#7-url-policy)). Backend ask B1: post to the exact SDK origin instead of `'*'`.

## 5. Message envelope

```ts
interface Envelope<Type extends string, Payload> {
  protocol: 1;           // major version; mismatch → drop + log
  type: Type;            // 'session.confirm'
  id: number;            // per-channel monotonic
  replyTo?: number;      // response correlation
  isError?: true;        // the request failed; payload is ErrorPayload
  flowId?: string;
  payload: Payload;
}
interface ErrorPayload { error: { code: string; message: string; name?: string; opError?: OpError } }
```

- `createRpcChannel(port, { name, incoming, outgoing, timeoutMs?, maxBytesByType?, onReject? })` (`shared/protocol/rpc-channel.ts`) gives typed `request(type, payload, { signal })`, `emit(type, payload)`, `handle(type, handler)`, `on(type, listener)` and `close()`. `incoming` and `outgoing` are `{ requests, events }` message sets (`messages/*.ts`, one per direction, for example `hostToController`): this side answers and accepts `incoming`, sends `outgoing`, and checks the peer's responses against `outgoing.requests`.
- **Sensitivity in the type system** (`Sensitive` / `NoSensitive` live in `@openpurchase/core/lib`):

```ts
declare const sensitiveBrand: unique symbol;
// Opaque: a Sensitive<string> is not a string, so it cannot fill a plain message field.
export interface Sensitive<T> { readonly [sensitiveBrand]: T }
export function revealSensitive<T>(value: Sensitive<T>): T; // only where the value leaves on purpose
export type NoSensitive<T> = /* resolves to never if any nested property is Sensitive */;
// links.ts: host links type every outgoing payload as NoSensitive; sibling links allow Sensitive.
export function createHostLink(port: MessagePort, onReject?: OnReject): HostLink;
```

- Every inbound message is checked against the Zod schema registered for its `type`. Failures are dropped and logged as `security.message_rejected { channel, type, reason }`.
- Errors thrown by a request handler cross the link as `ErrorPayload`, and only two kinds keep their data:
  - `IntegrationError` keeps its code and message and is rebuilt on the other side.
  - An `OpError` (a plain, customer-safe object) is passed through as is.
  - Any other error becomes `internal_error` with a fixed message, so nothing unexpected leaks across the boundary.
- An aborted `request()` rejects with the signal's `reason`, like `fetch`.
- Messages over 256 KB are dropped, except `session.view` on sibling links (form schemas), which has a 1 MB limit.
- Sibling links are created with `AllowsSensitive = true`: both ends are on the SDK origin, so their payloads may contain `Sensitive` values. All link factories live in `shared/protocol/links.ts`, so both ends of a link always use the same message maps.

## 6. Message catalog (protocol v1)

Implemented: `session.init`, `payment.retrieve`, `session.snapshot`, `session.confirm`, `session.refresh`, `session.event` (only `paymentmethodschange`), `frame.expect`, `frame.gone`, `frame.focus`, `session.view`, `secure_input.collect`, `field.state`, `field.context`, `element.ready`, `element.changed`, `element.resize`, `element.focus` and `element.advance`. The other messages are added with their features. `SessionSnapshot` carries the masked `savedPaymentMethods` (strict, at most 200 items, every string length-capped).

### Loader ↔ Controller (host link)

| Type | Dir | Payload / response |
|---|---|---|
| `session.init` | L→C | `{ publishableKey, clientSecret? \| sdkAuthorization?, locale, apiBaseUrl }` → `SessionSnapshot` (**credential exception**). `nextActionUi` and `profileId` (v2) are added with their features. `apiBaseUrl` is always set: the merchant's option or the key environment's default; the controller checks again that it is one of the build's API origins (ADR-027). The controller parses the credential and checks it against `publishableKey`; failures come back as `IntegrationError`, network and server failures as `OpError`. The loader waits up to 45 s (longer than the engine's worst-case E1 retries); a handshake or request timeout rejects `initPaymentSession` with a retryable `internal_error` `OpError` |
| `session.snapshot` | C→L | `SessionSnapshot` (public: payment summary, methods, masked saved methods, state) |
| `payment.retrieve` | L→C | `{ publishableKey, clientSecret? \| sdkAuthorization?, apiBaseUrl, locale }` → `ConfirmResult \| { error }` (**credential exception**, ADR-030). Same credential fields and checks as `session.init`; a controller frame accepts one credential, from either message. The loader creates a temporary controller frame per call and removes it in `finally` |
| `session.refresh` | L→C | `{}` → `{ error? }`. Transport failures resolve `{ error }`; `flow_in_progress`, `session_destroyed` and abort reject |
| `session.form_schema` | L→C | `{ paymentMethodType, billingCountry?, fields? }` → `FormSchema` (headless; prefill values excluded) |
| `session.validate_form` | L→C | `{ paymentMethodType, values }` → `{ errors }` |
| `session.confirm` | L→C | Today `{ returnUrl?, paymentMethod?: { savedPaymentMethodId ≤ 200, cvcFrameId? } }` (strict, `returnUrl` max 2048 characters) → `ConfirmResult` (the public type; `error` is an `OpError`). The controller reads the new card from the card elements' sibling links, so no card data crosses this link. `cvcFrameId` must be a frame announced as a saved-card CVC (`isSavedCvc`) with a live link, else `invalid_option` (or `required_field_missing` when it has no link yet) The loader waits up to 120 s; a timeout or closed link becomes `status: 'unknown'` with `payment_outcome_unknown`. Later: `ConfirmCommand` with form values for non-card methods and redirect |
| `session.handle_next_action` | L→C | → `ConfirmResult` |
| `session.tokenize` | L→C | → `TokenizeResult` |
| `wallets.availability` | L→C | → `Record<WalletType, WalletAvailability>` |
| `wallets.payment_request` | L→C | `{ walletType }` → wallet sheet request (amounts, networks, merchant ids; public) for the headless bridge |
| `wallet.sealed_token` | L→C | `{ walletType, sealed: string, contacts? }` → continues confirm (**wallet exception**, ADR-017) |
| `wallet.merchant_validation` | L↔C | Apple Pay `onvalidatemerchant` → merchant session (the session itself is fine to give to the host) |
| `frame.expect` | L→C | `{ frameId, elementType, isSavedCvc }` → `{}` (request: the loader creates the frame after the reply). Strict; `frameId` is `el_` + hex, `elementType` is `'card'`, `'cardNumber'`, `'cardExpiry'`, `'cardCvc'` or `'cardholderName'`, `isSavedCvc` is true only for a branded `cardCvc`. The controller takes the element type only from here, never from the element's hello. Overlay frames are not announced this way yet |
| `frame.gone` | L→C | `{ frameId }` (event) |
| `next_action.view` | C→L | `NextActionView` (only with `nextActionUi: 'merchant'`) → `{ outcome }` |
| `navigate.request` | C→L | Implemented. Request `{ url ≤ 8192, reason: 'redirect_to_url' \| 'ddc_redirect' }` → `{ accepted }`. The loader re-checks the URL policy and accepts only while a `confirm()` is in flight |
| `overlay.request` / `overlay.release` | C→L | `{ view }` |
| `frame.focus` | C→L | `{ frameId }` (event): focus the first invalid field after a failed collect |
| `session.event` | C→L | Built: `{ type: 'paymentmethodschange' }` only, sent after the `session.snapshot` that holds the new lists (the loader builds the change from its mirrored snapshot). Later: `statuschange`, `expire`, `error` |

### Loader ↔ Element (host link)

| Type | Dir | Payload |
|---|---|---|
| `element.configure` / `element.update` | L→E | validated element options, appearance, locale |
| `element.focus` | L→E | `{}`. Built: focuses the element's input (used by auto-advance) |
| `element.blur` / `.clear` | L→E | not built yet |
| `element.advance` | E→L | `{}`. Sent only when typing at the end completes number, expiry or an unbranded CVC; never on paste, with `autoAdvance: false`, for the cardholder name or for a branded CVC. The loader focuses the next frame in mount order (`iframe.focus()` + `element.focus`); no wrap, no backward move |
| `element.ready` (sent once the sibling link is up and the first `session.view` arrived) | E→L | `{}` |
| `element.resize` | E→L | `{ height }`: integer 0..2000; the loader applies it to the iframe (the iframe cannot size itself) |
| `element.changed` | E→L | Strict: `{ complete, empty, brand?, error?: { code, message } }`. `brand` is the `CardBrand` enum, `code` one of the 9 card validation codes. No values and no BIN |
| `.focused` / `.blurred` / `.escaped` / `.load_failed` | E→L | not built yet |
| `wallet.click` (RPC) | E→L | `{ walletType }` → merchant `click` resolution (must reply in 1 s) |
| `wallet.shipping_address_changed` / `.shipping_option_changed` (RPC) | E→L | redacted address (country, region, city, postal code) / option id → merchant update |
| `wallet.confirm_requested` (RPC) | E→L | `confirmation: 'manual'` only: public contact summary → merchant `confirm` event; the authorization stays in the element until `session.confirm()` |
| `wallet.cancelled` | E→L | – |

### Controller ↔ Element (sibling link)

| Type | Dir | Payload |
|---|---|---|
| `session.view` | C→E | the projection for this element type: methods, masked saved methods, form schemas **with prefill defaults**, wallet tokens for its wallets |
| `secure_input.collect` (RPC) | C→E | `{ flowId, parts }` (1 to 4 of `cardNumber`, `cardExpiry`, `cardCvc`, `cardholderName`) → `{ card }` (combined `card` element), `{ parts: { cardNumber?, cardExpiry?: { month, year }, cardCvc?, cardholderName? } }` (split elements, exactly the parts asked) or `{ fieldErrors: { field, code }[] }` (max 4, only the frame's own fields; `code` is a card validation code, `cvc_required`, `field_required` or `field_invalid`). The controller asks only the frames whose type renders the part, with one shared 5 s deadline, merges errors in the order number, expiry, cvc, name, and never returns a half card. A saved-card CVC frame never answers for a new card. Strict schemas with a maximum length on every string. Invalid input is a value, not a throw, so the element can focus the first invalid field. The controller turns `fieldErrors` into a validation `OpError`; a timeout (5 s) or closed link returns a retryable `internal_error` (transport failure wins over field errors from other frames) |
| `form.collect` (RPC) | C→E | `{ flowId }` → `{ paymentMethodType, values, saveConsent }` |
| `flow.state` (not built) | C→E | `{ flowId, phase }` |
| `field.state` | E→C | Built: `{ field, complete, brand? }`. The controller takes the brand only from a `cardNumber` or `card` frame. `binPrefix` is not built |
| `field.context` | C→E | `{ brand?, cvcLength?: 3 \| 4 }`, sent only to unbranded `cardCvc` frames (also when one links later). A branded `cardCvc` ignores it |
| `wallet.authorized` | E→C | `Sensitive<WalletAuthorization>` |
| `wallet.tax_request` (RPC) | E→C | `{ shipping }` → totals |

### Controller ↔ Overlay (sibling link)

| Type | Dir | Payload |
|---|---|---|
| `view.show` | C→O | `NextActionView` (+ engine-only data such as the `creq` form for 3DS) |
| `view.outcome` | O→C | `PresenterOutcome` |

### Loader ↔ Overlay (host link)

`overlay.shown`, `overlay.hidden`, `overlay.escape`. The loader manages the top layer, scroll lock and focus restore.

## 7. User activation (gestures)

- Wallet sheets and popups need **transient user activation** in the frame that calls the API.
- **Element-rendered wallet buttons:** the click happens in the element iframe, so the sheet opens there.
- **Headless `session.wallets.start()`:** the click happens in the host page. The loader's **wallet bridge** opens the Apple Pay or Google Pay sheet **synchronously** in the click handler (no `await` before the call). It gets merchant validation and payment request data from the controller, which were prefetched by `wallets.availability()` (required before `start`). Any delay over the activation window (~5 s) means the merchant did not prefetch, so it fails with `wallet_activation_lost`.
- **`redirect_inside_popup` and UPI app links:** the overlay shows a `popup-gate` view with a button. The customer's click inside the overlay opens the popup.
- Clipboard (copy buttons) needs `allow="clipboard-write"` on the overlay.

## 8. Iframe attributes

| Frame | `sandbox` | `allow` | Other |
|---|---|---|---|
| Controller | `allow-scripts allow-same-origin allow-forms` | – | `name="op-ctl-<id>"`, `aria-hidden`, `tabindex=-1`, hidden |
| Element | `allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox` | `payment` (+ `publickey-credentials-get` for Paze if required ❓) | localized `title`, `referrerpolicy="origin"`. **Built differs:** `sandbox="allow-scripts allow-same-origin"` (no forms, no popups; wallets need the wider set later), `allow="payment"`, `referrerpolicy="no-referrer"`, and an English `title` per element type (not localized yet) |
| Overlay | same as element | `payment; clipboard-write` | Popover API (`popover="manual"`) when supported, else `position: fixed` at max z-index |
| Nested ACS/DDC/PSP | inherits overlay sandbox (not yet implemented for ACS/PSP) | – | `referrerpolicy="no-referrer"` |
| Nested DDC (implemented) | `allow-scripts allow-same-origin allow-forms`, nested in the **controller** (no overlay yet) | – | `referrerpolicy="no-referrer"`, `aria-hidden`, `tabindex=-1`, empty `title`, hidden |

`allow-same-origin` keeps the real SDK origin. Without it the origin is opaque `null`, which breaks origin checks. `allow-top-navigation` is **never** granted; only the loader navigates the top window. The controller sandbox gains `allow-forms` only because the nested DDC frame auto-submits a form; popups and top navigation are never granted (a security deviation from the earlier table).

## 9. Lifecycle

- `element.destroy()` → teardown, ports closed, iframe removed, `frame.gone` sent to the controller. A flow that is waiting on that element fails with `element_destroyed`.
- `session.destroy()` → the loader closes the link and removes every frame of the session. No message is sent: removing the controller frame fires `pagehide` in it, which flushes telemetry, and its flows end with the frame.
- Back-forward cache: frames re-hello on `pageshow` and links are rebuilt.
- One window `message` listener per runtime, removed when idle.

## 10. Checklist: adding a message

1. Add the type to the sending direction's `requests` or `events` in `shared/protocol/messages/*.ts` (for example `hostToController.requests`).
2. Add its Zod schema there (request and response schemas for a request).
3. Decide sensitivity. Host-link messages must type-check as `NoSensitive`. Exceptions need an ADR.
4. One handler (`link.handle(…)` or `link.on(…)`) in the runtime that receives it. The factories in `shared/protocol/links.ts` pick up the new map entry.
5. Add a telemetry event if the message changes flow state.
6. Update §6.
