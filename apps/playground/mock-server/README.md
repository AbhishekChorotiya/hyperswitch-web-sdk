# Mock Hyperswitch backend

Just enough of the v1 backend for the SDK, on `http://localhost:9060`. `server/server.js` starts it.
Payments are kept in memory; the response bodies are copies of real backend responses (`fixtures/`).

| Method + path                                                   | Auth                                         | Returns            |
| --------------------------------------------------------------- | -------------------------------------------- | ------------------ |
| `POST /payments`                                                | `api-key: <MOCK_SECRET_KEY>` (merchant only) | new payment        |
| `GET /payments/{id}/client?client_secret=`                      | `api-key: <MOCK_PUBLISHABLE_KEY>`            | E1 payment methods |
| `GET /payments/{id}?client_secret=`                             | `api-key: <MOCK_PUBLISHABLE_KEY>`            | E5 payment         |
| `GET /v1/sdk/configs/{platform}/sdk_config.json?client_secret=` | `api-key: <MOCK_PUBLISHABLE_KEY>`            | E2 SDK config      |

The keys are exported from `server.js`. CORS allows the SDK origin `http://localhost:9050`.

## Creating payments

`POST /payments` takes `amount`, `currency`, `customer_id`, `session_expiry` (seconds, default 900)
and `metadata.mock_scenario`, which picks the fixtures:

| Scenario          | Payment methods                                                 | Payment status            |
| ----------------- | --------------------------------------------------------------- | ------------------------- |
| `cards` (default) | cards only                                                      | `requires_payment_method` |
| `full`            | cards, Apple Pay, Google Pay, PayPal, Klarna, iDEAL, saved card | `requires_payment_method` |
| `succeeded`       | cards                                                           | `succeeded`               |
| `expired`         | —                                                               | client secret expired     |

Four fixed payments exist from the start, one per scenario: `pay_mock_cards`, `pay_mock_full`,
`pay_mock_succeeded`, `pay_mock_expired` (client secrets in `server.js`).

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
| unknown payment                | 404    | HE_02 |
