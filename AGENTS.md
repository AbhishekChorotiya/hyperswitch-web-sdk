# AGENTS.md

Conventions for contributors and AI assistants. The design is in [`docs/`](./docs/README.md); read the doc for the area you touch before changing it.

## Commands

| Command                               | What it does                                                                                                                           |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`                        | Install (Node 26, pnpm 12; both pinned in `package.json`)                                                                              |
| `pnpm link:core` / `pnpm unlink:core` | Use the sibling `../hyperswitch-sdk-core` checkout instead of npm (set `HS_CORE_DIR` for another path). Needed until core is published |
| `pnpm build`                          | Build every package and the SDK (development config)                                                                                   |
| `pnpm dev`                            | SDK origin on http://localhost:9050 and playground on http://localhost:5252                                                            |
| `pnpm check`                          | Typecheck, lint, tests, package checks and size limits                                                                                 |
| `pnpm format`                         | Prettier                                                                                                                               |
| `pnpm changeset`                      | Describe a change for the changelog and version bump                                                                                   |

Release builds of the SDK (`pnpm --filter @hyperswitch/sdk build:release`) need `HS_SDK_ORIGIN` and `HS_API_ORIGINS` (doc 19 §3). A missing or invalid value fails the build.

## Rules

- **The loader runs on the merchant page** (`apps/sdk/src/loader`). No framework, `hyper.js` ≤ 15 kB (size-limit), no card data or credentials, and only `zod/mini` for validation.
- **Packages are SSR-safe** (doc 27): no DOM access at import time; `loadHyper()` returns `null` without a DOM.
- **Public types are authored in `@hyperswitch/core/public`** and re-exported by `@hyperswitch/hyper-js` (doc 07 §11).
- **Expected failures are values** (`HyperError`); integration mistakes throw `IntegrationError` (doc 14).
- **Names** follow doc 04: kebab-case files, named exports only, no enums, `is/has/can…` booleans.
- **Normal flow first.** Browser quirks go in a `with<Workaround>` wrapper in a `workarounds/` folder, with a JSDoc that says when to remove it (doc 04 §10).
- **Security** (doc 09): exact `targetOrigin`, no HTML sinks, no PII in logs or errors. Mark security reasoning with `// SECURITY:`.
- **Dependencies:** versions live in the catalog in `pnpm-workspace.yaml`; use `catalog:` in `package.json`. New versions must be at least 3 days old.

## Layout

```
apps/sdk/            CDN artifact; src/loader = hyper.js (merchant page)
apps/playground/     demo merchant page (different origin from the SDK)
packages/hyper-js/   @hyperswitch/hyper-js: loadHyper() + public types
tooling/             shared tsconfig, ESLint and Vite presets (copied from hyperswitch-sdk-core)
scripts/             link-core.js
docs/                design docs
```
