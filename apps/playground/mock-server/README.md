# Mock Hyperswitch backend

A small scripted mock of the Hyperswitch v1 backend for local SDK development. It uses only Node.js
built-ins and replays JSON fixtures that copy the real wire format.

```sh
node apps/playground/mock-server/server.js            # http://localhost:9060
MOCK_PORT=9070 node apps/playground/mock-server/server.js
```

- CORS: allows the origin `http://localhost:9050` (preflight and actual requests), methods `GET, POST`,
  any request header (echoes `Access-Control-Request-Headers`), and exposes `x-request-id`.
- `X-Request-Id` is echoed back in `x-request-id`. Without one, the mock generates a UUID v7.
- Logs one line per request: `METHOD /path STATUS`. Never logs queries or headers.
- Listens on loopback only.

## Endpoints

| #   | Method + path                                           | Auth (same order as the backend)                                                                           |
| --- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| —   | `POST /payments` (server-to-server create)              | `api-key: snd_mockPlaygroundSecretKey0001` (`credentials.js`); anything else → `IR_01`                     |
| E1  | `GET /payments/{payment_id}/client`                     | `Authorization: <sdk authorization>`, else `api-key: pk_…` + query `client_secret` (secret keys → `IR_01`) |
| E2  | `GET /v1/sdk/configs/{platform}/sdk_config.json`        | payment id from the token's `payment_id`, else from query `client_secret`; then the same auth as E5        |
| E5  | `GET /payments/{payment_id}?client_secret=&force_sync=` | `Authorization`, else `api-key: pk_…` + `client_secret`                                                    |

Other paths → `IR_02` (404). A wrong method on a known path → `IR_03` (405).

## Creating payments

`POST /payments` works like the backend's create with `confirm: false`: it returns the full payment
(E5 shape) with a new `pay_<20 alnum>` id and a `<payment_id>_secret_<20 alnum>` client secret. Only
that exact secret is accepted for the created payment. The playground's merchant server
(`../server/merchant-api.js`) calls it, so the page normally does not.

- Fields read: `amount`, `currency`, `profile_id`, `customer_id`, `email`, `description`,
  `return_url`, `authentication_type`, `capture_method`, `setup_future_usage`, `session_expiry`,
  `metadata`, `confirm`. Any other field is a `deny_unknown_fields` error (400 `IR_06`, with
  `error_type` in the envelope, as the backend sends it).
- `metadata.mock_scenario` picks the template: `cards` (default), `full`, `succeeded` or `expired`.
  The template supplies the payment methods and the SDK config. The request supplies the amount,
  currency, customer and the other fields above.
- A customer other than the template's has no saved payment methods.
- `session_expiry` (60 to 7 890 000 s, else 422 `IR_06`) sets `expires_on`. After it passes,
  E1 and E5 return `IR_08`.
- `confirm: true` → 422: the mock does not confirm payments yet.
- Missing `amount` or `currency` → 400 `IR_04`. Wrong `profile_id` → 404 `HE_02`.
- The mock keeps the newest 1000 created payments in memory; a restart forgets them.

## Credentials

- Publishable key: any value matching `^pk_(dev|integ|snd|prd)_[0-9a-f]{32}$`, for example
  `pk_snd_0123456789abcdef0123456789abcdef`. The key `pk_snd_00000000000000000000000000000000` is the
  "wrong key" and always returns `IR_01`.
- Client secret: `<payment_id>_secret_<alnum>`. Any alphanumeric suffix works.
- SDK authorization: base64 of `profile_id=pro_mockPlayground0001,publishable_key=<pk>,client_secret=<cs>,payment_id=<id>`
  (`customer_id` is optional). Any other `profile_id` → `IR_01`. E2 with a token that has no `payment_id` → `IR_04`.

Example client secrets:

```
pay_mock_cards_secret_Ab12Cd34Ef56Gh78Ij90
pay_mock_full_secret_Zz9Yy8Xx7Ww6Vv5Uu4Tt
pay_mock_succeeded_secret_Q1w2E3r4T5y6U7i8O9p0
pay_mock_expired_secret_Expired000000000001
```

## Scenarios (chosen by payment id)

| Payment id           | E1                                                                                                                                                                                                                 | E2                                        | E5                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- | ---------------------------------------------- |
| `pay_mock_cards`     | `requires_payment_method`; card credit (Visa, Mastercard, AmericanExpress, Discover) and debit (Visa, Mastercard, Maestro); no saved methods; guest                                                                | `sdk-config-cards.json`                   | `requires_payment_method`                      |
| `pay_mock_full`      | card (with CartesBancaires), apple_pay, google_pay, paypal (SDK + redirect), klarna, ideal (14 bank names); one saved Visa card with `requires_cvv: true` for `cus_mockCustomer0001`; billing and shipping prefill | `sdk-config-full.json`                    | `requires_payment_method` (EUR, with customer) |
| `pay_mock_succeeded` | 200 with `intent_data.status: "succeeded"`. The backend does not check the status on this endpoint                                                                                                                 | `sdk-config-cards.json`                   | `succeeded`, paid by card                      |
| `pay_mock_expired`   | `IR_08` 400 "The provided client_secret has expired"                                                                                                                                                               | 200 (E2 does not check the client secret) | `IR_08` 400                                    |
| anything else        | `HE_02` 404 "Payment does not exist in our records"                                                                                                                                                                | `HE_02` 404                               | `HE_02` 404                                    |

Client secret for a different payment id (or a non-alnum suffix) → `IR_09` 400.

The server rewrites some values per request:

- `intent_data.client_secret` and the E5 `client_secret` are set to the secret that was sent.
- E1 `created` / `expires_on` are set to now / now + 15 min.
- E5 `created`, `modified_at`, `updated` and `expires_on` are set the same way.
- E5 `sdk_authorization` is encoded the way `SdkAuthorization::encode` does it.

## Errors

The envelope is `{"error":{"type","message","code"}}` with the real HTTP status (`fixtures/errors.json`).

| Key                                                                | Status | Code               | Message                                                                                 |
| ------------------------------------------------------------------ | ------ | ------------------ | --------------------------------------------------------------------------------------- |
| `unauthorized`                                                     | 401    | IR_01              | API key not provided or invalid API key used                                            |
| `invalid_request_url`                                              | 404    | IR_02              | Unrecognized request URL                                                                |
| `invalid_http_method`                                              | 405    | IR_03              | The HTTP method is not applicable for this API                                          |
| `missing_api_key` / `missing_client_secret` / `missing_payment_id` | 400    | IR_04              | Missing required param: {field}                                                         |
| `invalid_merchant_id`                                              | 422    | IR_05              | merchant_id contains invalid data. Expected format is merchant_id from merchant account |
| `client_secret_not_a_valid_parameter`                              | 422    | IR_06              | client_secret is not a valid parameter                                                  |
| `invalid_payment_id`                                               | 400    | IR_07              | Invalid value provided: payment_id                                                      |
| `client_secret_expired`                                            | 400    | IR_08              | The provided client_secret has expired                                                  |
| `client_secret_invalid`                                            | 400    | IR_09              | The client_secret provided does not match the client_secret associated with the Payment |
| `internal_server_error`                                            | 500    | HE_00 (type `api`) | Something went wrong                                                                    |
| `payment_not_found`                                                | 404    | HE_02              | Payment does not exist in our records                                                   |

An invalid boolean in the E5 query (for example `force_sync=yes`) returns a plain-text 400, the same
as actix-web's query extractor.

## Backend sources checked

All paths are relative to `hyperswitch/crates/`.

- Routes: `router/src/routes/app.rs` (1188 `/{payment_id}/client`, 1151 `/{payment_id}`, 3591–3599 `/v1/sdk/configs/{platform}[/{profile_id}]/sdk_config.json`), `router/src/lib.rs` (306).
- E1: `router/src/routes/payment_methods.rs` 2252, `router/src/core/payment_methods/client.rs` (414 not found, 782–873 orchestration, 793 client secret), `router/src/core/payment_methods/cards.rs` 4507–4608 (entry shapes), `router/src/core/payment_methods/utils.rs` 966 (`sdk_next_action`), `api_models/src/payment_methods.rs` 2165 (`CardDetailFromLocker`), 3152 (`PaymentMethodListIntentData`), 3255–3420 (client list structs), `hyperswitch_domain_models/src/payments.rs` 602 (`intent_data` building), `config/deployments/*.toml` `[customer_acceptance_support]`, `config/development.toml` `[bank_config.ideal]`.
- E2: `router/src/routes/superposition_sdk_config.rs` 19–95, `router/src/core/superposition_sdk_config.rs` 353–420, 466–700, `api_models/src/superposition_sdk_config.rs`, `superposition_types` `Config`.
- E5: `router/src/routes/payments.rs` 808, `router/src/core/payments/operations/payment_status.rs` 325, 693–717, 796, `router/src/core/payments/transformers.rs` 4077–4845 (incl. `sdk_authorization` 4631), `api_models/src/payments.rs` 7717–8370 (`PaymentsResponse`).
- Auth: `router/src/services/authentication.rs` 3322 (`PublishableKeyAuth` v1), 3471 (`SdkAuthorizationAuth` v1), 6000 (`check_client_secret_and_get_auth`), 6041 (`check_sdk_auth_and_get_auth`), 6075 (`check_sdk_auth_or_client_secret_auth`), 6152, 6370 (`get_api_key`); `hyperswitch_domain_models/src/sdk_auth.rs` 94 (encode), 134 (decode); `router/src/core/payments/helpers.rs` 5076 (`authenticate_client_secret`), 5269 (`get_payment_id_from_client_secret`).
- Errors: `hyperswitch_domain_models/src/errors/api_error_response.rs` 422, 459, 560–606 (wire code and message come from `switch()`, not the `#[error]` attributes); `api_models/src/errors/types.rs` 39–58, 113, 160–176; `api_models/src/errors/actix.rs` 5–22; `router/src/core/errors/error_handlers.rs` (404/405); `router/src/utils.rs` 63–105 (`IR_06` JSON body errors use `error_type`).
- CORS and headers: `router/src/cors.rs`, actix-cors 0.6.5 `middleware.rs`/`inner.rs`, `router/src/middleware.rs` 14–27 (`Via`, HSTS), `router_env/src/request_id.rs` 793, `config/development.toml` 181, 562.
- Timestamps: `common_utils/src/custom_serde.rs` (ISO 8601 with 3 fractional digits); `time` 0.3.41 `serde-human-readable` (enabled by `router/Cargo.toml`) for `intent_data.created`/`expires_on`, which have no custom serde.
