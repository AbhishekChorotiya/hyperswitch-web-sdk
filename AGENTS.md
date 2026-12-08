# AGENTS.md

Conventions for contributors and AI assistants. The design is in [`docs/`](./docs/README.md); read the doc for the area you touch before changing it.

AI assistants: load the `pragmatic-implementation` skill before any coding work.

## Commands

| Command                              | What it does                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `pnpm install`                       | Install (Node 26, pnpm 12; both pinned in `package.json`)                       |
| `pnpm build`                         | Build every package and the SDK (development config)                            |
| `pnpm dev`                           | SDK origin on http://localhost:9050 and playground on http://localhost:5252     |
| `pnpm check`                         | Typecheck, lint, tests, package checks and size limits                          |
| `pnpm format`                        | Prettier                                                                        |
| `pnpm changeset`                     | Describe a change to `@hyperswitch/hyper-js` for the changelog and version bump |
| `git submodule update --remote core` | Move `core/` to the latest core `main` (commit the new pointer)                 |
| `node scripts/setup-hooks.js`        | Reinstall the git hooks here and in `core/` (`pnpm install` runs it)            |

Release builds of the SDK (`pnpm --filter @hyperswitch/sdk build:release`) need `HS_SDK_ORIGIN` and `HS_API_ORIGINS` (doc 19 §3). A missing or invalid value fails the build.

## Rules

- **The loader runs on the merchant page** (`apps/sdk/src/loader`). No framework, `hyper.js` ≤ 15 kB (size-limit), no card data or credentials, and only `zod/mini` for validation.
- **Packages are SSR-safe** (doc 27): no DOM access at import time; `loadHyper()` returns `null` without a DOM.
- **Public types are authored in `@hyperswitch/core/public`** and re-exported by `@hyperswitch/hyper-js` (doc 07 §11).
- **Expected failures are values** (`HyperError`); integration mistakes throw `IntegrationError` (doc 14).
- **Imports:** another top-level folder of `src` only through its `index.ts` (`../shared/index.js`); files in the same folder import each other directly. Lint enforces it (doc 03 §5).
- **Names** follow doc 04: kebab-case files, named exports only, no enums, `is/has/can…` booleans.
- **Unit tests are colocated** (`foo.test.ts` next to `foo.ts`, Vitest); new parsing, mapping or protocol behavior comes with them (doc 18). `pnpm test` runs every package's, core's included.
- **Normal flow first.** Browser quirks go in a `with<Workaround>` wrapper in a `workarounds/` folder, with a JSDoc that says when to remove it (doc 04 §10).
- **Security** (doc 09): exact `targetOrigin`, no HTML sinks, no PII in logs or errors. Mark security reasoning with `// SECURITY:`.
- **Core is a git submodule** (`core/`). Change it in its own repo first, then commit the new pointer here (CONTRIBUTING.md). Shared tsconfig, ESLint and Vite presets come from `core/tooling`.
- **Browser testing:** `pnpm dev`, then the playground at http://localhost:5252 (`apps/playground/README.md`): mock backend, or the Hyperswitch sandbox when `apps/playground/.env` is filled in. Never print or commit `.env` values, client secrets or keys.
- **Dependencies:** versions live in the catalog in `pnpm-workspace.yaml`; use `catalog:` in `package.json`. New versions must be at least 3 days old. Entries core also pins must match `core/pnpm-workspace.yaml` (`pnpm catalog:check`, run by CI).

## Layout

```
apps/sdk/            CDN artifact; src/loader = hyper.js (merchant page)
apps/playground/     demo merchant page (different origin from the SDK) + merchant server (mock or sandbox, .env)
packages/hyper-js/   @hyperswitch/hyper-js: loadHyper() + public types
core/                git submodule: hyperswitch-sdk-core (core packages, wire check, shared tooling)
scripts/             ssr-smoke.js, size-report.js, check-catalog-sync.js, check-workspace-scripts.js
docs/                design docs
```
