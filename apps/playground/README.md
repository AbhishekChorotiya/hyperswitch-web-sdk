# Playground

The demo merchant page for SDK development, on `http://localhost:5252` (a different origin from the
SDK at `http://localhost:9050`, on purpose).

```sh
pnpm dev                               # repo root: SDK, playground and mock backend
pnpm --filter @repo/playground build   # then `start` serves the built page
pnpm --filter @repo/playground start
```

`server/server.ts` is a small Express server, like the ReScript demo's `server.js`. It serves the page
(through Vite, or from `dist/` with `--prod`), starts the mock backend, and has two routes:

- `GET /api/backends`: the backends that work, with their publishable key and API URL.
- `POST /api/payments`: creates a payment with the secret key and returns its client secret.

The page has two steps: **create a payment**, then **start the SDK session** with it.

## Backends

- `mock`: `mock-server/` on `http://localhost:9060`. Pick a scenario on the page
  ([mock-server/README.md](./mock-server/README.md)).
- `sandbox`: the real Hyperswitch sandbox. Copy `.env.example` to `.env` (git-ignored) and fill it in.
  The names match the ReScript demo app's `.env`, so its values can be copied as they are. Without
  them the sandbox option is greyed out.

The secret key stays on the server; the page only gets publishable keys and client secrets.

## Browser testing (Playwright MCP)

Start `pnpm dev` and open `http://localhost:5252/`. Submit `#create-form` (fills the key, client secret
and API URL), then `#session-form`. The result is JSON in `#output`; `#destroy` ends the session. Do
not print client secrets or keys in test output.

## TypeScript without a build

`server/` and `mock-server/` are TypeScript that Node 26 runs directly (type stripping), so there
is no build step. That allows only erasable syntax (no `enum`, no parameter properties) and imports
with the `.ts` extension; their `tsconfig.json` checks both (`erasableSyntaxOnly`).
