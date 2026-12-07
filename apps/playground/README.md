# Playground

The demo merchant page for SDK development, on its own origin (`http://localhost:5252`), different
from the SDK origin (`http://localhost:9050`) on purpose.

```sh
pnpm dev                                  # from the repo root: SDK origin, playground, mock backend (9060)
pnpm --filter @repo/playground build      # then, for the built page:
pnpm --filter @repo/playground start      # Express serves dist/ (start the mock separately: `mock`)
```

## Backends

The page has two steps: **create a payment** through the playground's merchant server, then **start
the SDK session** with the returned client secret.

| Backend   | Where payments are created                                     | What the SDK calls           | Needs   |
| --------- | -------------------------------------------------------------- | ---------------------------- | ------- |
| `mock`    | `mock-server/` (`POST /payments`), scenario picked on the page | `http://localhost:9060`      | nothing |
| `sandbox` | `https://sandbox.hyperswitch.io` (or `HYPERSWITCH_SERVER_URL`) | the key's default API origin | `.env`  |

The fixed mock payments (`pay_mock_cards`, …, `unknown payment`) are still in the second step's
**Fixed mock payment** list, for error cases that a create cannot produce.

## Sandbox credentials

Copy `.env.example` to `.env` (git-ignored) and fill it in. The variable names match the ReScript
demo app (`Hyperswitch-React-Demo-App/.env`), so its values can be copied as they are:

| Variable                      | Used for                                                          |
| ----------------------------- | ----------------------------------------------------------------- |
| `HYPERSWITCH_PUBLISHABLE_KEY` | sent to the page; the SDK uses it                                 |
| `HYPERSWITCH_SECRET_KEY`      | server only: creates payments                                     |
| `PROFILE_ID`                  | server only: the profile payments are created in                  |
| `HYPERSWITCH_SERVER_URL`      | API origin for creates (default `https://sandbox.hyperswitch.io`) |

Process environment variables win over the file. Without valid values the sandbox option is
disabled and the page says why; the mock still works.

## Merchant server

`server/server.js` is an Express app, like the ReScript demo's `server.js`: the page and the merchant
API on one origin (`http://localhost:5252`, loopback only). In development it serves the page through
Vite in middleware mode (HMR); with `--prod` (`pnpm start`) it serves the built `dist/`. The API is
an Express router in `server/merchant-api.js`, rate limited to 300 requests a minute.

- `GET /api/backends`: which backends work, with their publishable keys and API base URLs.
- `POST /api/payments`: `{ backend, amount, currency, authenticationType?, customerId?,
sessionExpiry?, scenario? }` → `{ paymentId, clientSecret, status, amount, currency,
publishableKey, apiBaseUrl }`. Backend errors come back as `{ error }` with status 502.

Security: the secret key never leaves the server process, nothing from requests or responses is
logged, and `POST /api/payments` rejects requests from other origins.

## Browser testing (Playwright MCP)

Start `pnpm dev`, open `http://localhost:5252/`, pick the backend, then submit `#create-form`
(fills the key, client secret and API base URL) and `#session-form`. The result is JSON in
`#output`; `#destroy` ends the session. Do not print client secrets or keys in test output.
