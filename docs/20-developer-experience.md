# 20 · Developer Experience and Contributing

## 1. Setup

Requirements: Node.js 26 (pnpm installs it from `devEngines.runtime`) and pnpm (pinned in `package.json`).

```bash
pnpm i
pnpm dev        # SDK runtimes on http://localhost:9050 (SDK origin)
                # playground on http://localhost:5252 (merchant origin; different origin on purpose)
                # scripted mock backend on http://localhost:9060 (apps/playground/mock-server)
pnpm storybook  # design-system and element components in isolation (mock session)
pnpm check      # types + lint + unit tests + publint/attw, one command (also used by AI assistants)
pnpm --filter @hyperswitch/wire generate   # (core repo) regenerate backend types; the wire-sync bot runs it nightly
pnpm contract   # rebuild contract-manifest.json and show which SDK files a spec diff affects
pnpm example <name>   # run an example app (next-app-router, nuxt, sveltekit, …) against the local SDK
```

- Local HTTPS with `mkcert`. Wallets, secure-context checks and `ancestorOrigins` need it.
- Hot reload works across runtimes: Vite HMR in frames; the loader rebuilds and the playground reloads.
- XState machines can be opened in the Stately inspector in development builds, to see flows live.
- `AGENTS.md` (root and key folders) documents the conventions for contributors and AI assistants ([26 §13](./26-tech-stack.md#13-writing-code-with-ai-assistants)).
- Playground scenarios:
  - card frictionless / challenge
  - redirect
  - QR / voucher / bank transfer / wait
  - wallets (mocked)
  - split fields
  - headless: saved card + CVC, merchant-rendered form, merchant-rendered next actions
  - tokenization
  - session expiry
  - custom Superposition configs

## 2. Tooling

| Tool | Purpose |
|---|---|
| Repo tooling (pnpm, Turborepo, Vite, TypeScript, Changesets, Lefthook, CI) | decided in [29](./29-repository-build-and-toolchain.md) |
| TypeScript strict (+ `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `isolatedDeclarations` for packages) | correctness, fast declaration emit |
| ESLint flat + typescript-eslint `strict-type-checked` + `@typescript-eslint/naming-convention` | style ([04](./04-naming-conventions.md)) |
| `eslint-plugin-boundaries`, `dependency-cruiser` | architecture rules |
| `eslint-plugin-hyperswitch` (ours) | security and architecture rules below |
| Prettier | formatting |
| size-limit | size tracking (hard limit for `hyper.js`) |
| Storybook | component development, a11y checks |
| publint, Are The Types Wrong | package exports, `'use client'` directives |
| Renovate | dependency updates |
| API Extractor | public API report and docs |
| Changesets | versioning |
| knip | unused code |
| gitleaks, pnpm audit, Socket | supply chain |
| commitlint (Conventional Commits) | history and changelogs |

**Custom lint rules:**
- `no-wildcard-target-origin`: bans `postMessage(…, '*')`.
- `no-html-sinks`: bans `innerHTML`, `insertAdjacentHTML`, `document.write`, `dangerouslySetInnerHTML`, `eval`, `new Function`.
- `message-listener-requires-helper`: `addEventListener('message')` is allowed only inside the protocol helpers.
- `no-platform-globals-in-core`.
- `no-sensitive-in-telemetry`: type-aware.
- `no-server-owned-fields`: request builders may not set denylisted wire fields.
- `workaround-requires-docs`: `with*` functions in `workarounds/` need JSDoc with `@remarks` (removal condition).
- `navigation-only-in-loader`: `location.assign`, `location.href =` and `window.open` are allowed only in `loader/navigation` and overlay popup views.

The plugin is `tooling/eslint-plugin` (`@repo/eslint-plugin`). `createConfig` turns on its `recommended` set in every package; `apps/sdk` also turns on `navigation-only-in-loader` and sets `allowedFiles` for the listener rule. `no-platform-globals-in-core` is covered by the `platformNeutral` preset and `no-sensitive-in-telemetry` by the `Sensitive` types. `no-server-owned-fields` is added with the first request builders (M1).

**Layer rules** (`boundaries()` helper in `tooling/eslint-config`): in `apps/sdk/src`, `loader`, `controller`, `element` and `overlay` import only `shared`. In core, `public`, `errors`, `lib`, `ports` and `domain` are the lower layers; `api`, `flags`, `providers` and `telemetry` build on them, and `session` may import everything. `dependency-cruiser` is not used yet.

## 3. PR checklist

- [ ] One concern; the description explains *why*.
- [ ] Layering respected; core stays pure.
- [ ] Naming per [04](./04-naming-conventions.md).
- [ ] Normal flow first; deviations in `with*` wrappers.
- [ ] Security checklist ([09 §10](./09-security-and-privacy.md#10-pr-security-checklist)) if frames, protocol, URLs, telemetry, builders or forms are touched.
- [ ] Telemetry events for new states and errors.
- [ ] Public API change → API report, docs, changeset, two approvals.
- [ ] Size report reviewed (`hyper.js` limit passes; >10% growth explained).
- [ ] Fixtures added for new endpoints and configs.
- [ ] `/docs` updated when behaviour or contracts change.

## 4. Debugging

- `logLevel: 'debug'` prints protocol traffic (type, direction, size; **no payloads**) and flow transitions with timing.
- In development builds, `globalThis.__HYPERSWITCH_DEVTOOLS__` in each frame shows its store snapshots. It is not present in production.

## 5. How-to guides (in `CONTRIBUTING.md`)

**Add a payment method:**
1. Builder in `core/payment-methods/<type>.ts` (variant skeleton + reference to the Rust struct).
2. Register it.
3. Add field-kind semantics if needed.
4. Icon and strings in `@hyperswitch/assets`.
5. Fixtures.

The UI comes from the form schema. A custom view is needed only when the method needs special UI.

**Add a next action:**
1. Resolver + view type.
2. Overlay view.
3. Note for the RN team.
4. Update the `NextActionView` docs.

**Add a field kind:**
1. Semantics in `core/forms/field-kinds/`.
2. One component per renderer.
3. Document it for headless merchants.

**Handle a backend contract change:** follow the playbook in [28 §8](./28-contract-evolution-and-changeability.md#8-playbook-what-to-do-for-each-kind-of-backend-change). Start from the wire-sync PR: its type errors list the files to change.

**Change a flow:** edit the XState machine definition; put new steps in their own actor files; gate risky changes behind a remote flag ([28 §6](./28-contract-evolution-and-changeability.md#6-making-sdk-flow-changes-easy)).

**Add a wallet:**
1. `WalletProvider` (core).
2. `WalletRuntime` (web).
3. CSP origins.
4. Doc 12 row.

## 6. Open-source hygiene

- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, CLA.
- Issue templates ask for SDK version, browser and `X-Request-Id`.
- "Good first issue" labels for locales, payment-method builders and docs.
