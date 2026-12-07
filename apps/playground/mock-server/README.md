# Mock Hyperswitch backend

Just enough of the v1 backend for the SDK, on `http://localhost:9060`. `server/server.ts` starts it.
Payments are kept in memory. The responses are real sandbox responses, recorded by `capture.ts`.

| Method + path                                                   | Auth                                         | Returns                 |
| --------------------------------------------------------------- | -------------------------------------------- | ----------------------- |
| `POST /payments`                                                | `api-key: <MOCK_SECRET_KEY>` (merchant only) | new payment             |
| `POST /payments/session_tokens` (`payment_id`, `client_secret`) | `api-key: <MOCK_PUBLISHABLE_KEY>`            | wallet session tokens   |
| `GET /v1/sdk/configs/{platform}/sdk_config.json?client_secret=` | `api-key: <MOCK_PUBLISHABLE_KEY>`            | E2 SDK config           |
| `GET /payments/{id}/client?client_secret=`                      | `api-key: <MOCK_PUBLISHABLE_KEY>`            | E1 payment methods list |
| `GET /payments/{id}?client_secret=`                             | `api-key: <MOCK_PUBLISHABLE_KEY>`            | E5 payment              |

The keys are exported from `server.ts`. CORS allows the SDK origin `http://localhost:9050`.

## Scenarios

`POST /payments` takes `amount`, `currency`, `customer_id`, `session_expiry` (seconds, default 900)
and `metadata.mock_scenario`. The scenario picks the recorded responses; the amount, currency,
customer and payment id of the new payment replace the recorded ones (top level and `intent_data`).

| Scenario          | Recorded from                   | Notes                                              |
| ----------------- | ------------------------------- | -------------------------------------------------- |
| `cards` (default) | USD, `no_three_ds`              | 26 methods; Google Pay, Apple Pay, PayPal sessions |
| `three-ds`        | USD, `three_ds`                 | same methods, `authentication_type: three_ds`      |
| `customer`        | USD, customer with a saved card | one saved Visa 4242                                |
| `eur`             | EUR                             | 40 methods; its own SDK config                     |
| `succeeded`       | confirmed with a test card      | status `succeeded`; session tokens → `IR_16`       |
| `expired`         | `cards`, client secret expired  | every call → `IR_08`                               |

A fixed payment exists per scenario from the start: `pay_mock_<scenario>` (dashes become `_`), with
the client secret `pay_mock_<scenario>_secret_MockSecret`. `pay_mock_expired` is the expired one.

## Recording the fixtures again

```sh
pnpm --filter @repo/playground capture   # needs apps/playground/.env (sandbox credentials)
```

For each scenario it creates a payment on the sandbox, then makes the browser calls with the headers
the SDK sends from Safari 26 (`User-Agent`, `Origin`, `X-Client-*`, `X-Browser-*`), and writes
`fixtures/<scenario>/*.json` as `{ status, body }`. The SDK config (~640 kB) is sorted and stored once
per distinct content (`fixtures/sdk-config-<n>.json`); each scenario's `sdk-config.json` names its
file. Add a scenario by adding an entry to `scenarios` in `capture.ts`.

Before writing, it replaces our keys, profile, merchant, organization, payment ids and client secrets
with the mock's values, and connector, card and wallet session values (other accounts' keys,
signatures, tokens) with `mock_<field>`. Run `gitleaks dir mock-server/fixtures` before committing.

## Errors

Same envelope and codes as the backend: `{"error":{"type","message","code"}}`.

| Case                           | Status | Code  |
| ------------------------------ | ------ | ----- |
| wrong or missing key           | 401    | IR_01 |
| unknown path                   | 404    | IR_02 |
| missing `amount` or `currency` | 400    | IR_04 |
| unknown `mock_scenario`        | 422    | IR_06 |
| client secret expired          | 400    | IR_08 |
| client secret does not match   | 400    | IR_09 |
| session tokens after success   | 400    | IR_16 |
| unknown payment                | 404    | HE_02 |
