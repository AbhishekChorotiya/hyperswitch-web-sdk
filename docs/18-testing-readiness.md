# 18 · Testing Readiness

The unit layer is running in core (Vitest; `pnpm test` there, part of `pnpm check`), starting with `src/lib`. The other layers come later. This doc sets the rules that make them cheap to add, with no refactoring first.

## 1. Rules for code written now

1. **Pure core.** Validation, mapping, request building, form compilation, next-action resolution and state transitions are pure functions.
2. **Effects through ports.** No direct `fetch`, timers, `Date.now()` or `Math.random()` in core (lint-enforced).
3. **Machines take their effects as input.** XState machines declare actors and actions by name; the engine provides real ones with `machine.provide()`, tests provide fakes. Actors use the injected clock.
4. **Factories, no singletons.** Every service is created per instance.
5. **Protocol handlers are separate from transport.** Handlers are plain functions; the link factories in `shared/protocol/links.ts` only wire them.
6. **Stable DOM hooks.** Prefer accessible queries (role + name), which React Aria makes reliable. `data-testid="hs-<element>-<part>"` only where no accessible query fits.
7. **Deterministic ids** via `RandomPort`.
8. **Fixtures as you go.** Every endpoint mapper and form compilation adds an anonymized fixture to `fixtures/` in the core repo ([03 §2](./03-repository-and-folder-structure.md#2-hyperswitch-sdk-core-shared-packages)).
9. **SSR-safe modules.** No DOM access at import time in packages (lint-enforced), so packages can be imported in Node tests and SSR smoke tests.

## 2. Planned test layers

| Layer | Tool | Scope |
|---|---|---|
| Unit | Vitest | core: brands, validation, masking, request contributors (incl. allowlist), readers (incl. unknown-value fallbacks), CAC evaluator, form compiler, resolvers, machines, redaction |
| Contract | Vitest + fixtures, live sandbox smoke test, compatibility matrix | readers vs real responses; contributor list vs doc 10 table; unknown-value fallbacks; capability variants; superposition seed → golden schemas ([28 §7](./28-contract-evolution-and-changeability.md#7-detecting-backend-changes-early)) |
| Protocol | Vitest + MessageChannel | handshake, origin checks, schema rejection, timeouts, sensitivity typing |
| Component | Vitest + Testing Library (React) + axe + Storybook interaction tests | fields, form renderer, payment element layouts |
| E2E | Playwright (Chromium, WebKit, Firefox) | playground + sandbox: card, 3DS challenge, redirects, wallets (mocked), split fields, headless forms and saved cards, tokenization |
| Security | Playwright | hostile host page: spoofed messages, data exfiltration attempts, CSP reports |
| Visual | Playwright screenshots | themes × color schemes × locales (incl. RTL) |
| Performance | size-limit, Lighthouse CI | `hyper.js` limit, size regressions, load targets |
| SSR | Node + edge import smoke tests, example apps (doc 27 §9) | server import safety, hydration |

## 3. Mock backend

The playground has a mock backend: part of the playground's Express server (`apps/playground/server/mock-backend.ts`, on the playground origin) that keeps payments in memory and answers with real sandbox responses, recorded by `server/capture.ts` with the headers the SDK sends from Safari (ids, keys and wallet tokens replaced). It will be able to return any `next_action` and any Superposition config (today: E1, E2, E5, wallet session tokens, payment create with a chosen scenario, and the backend's error envelope). This lets us develop every flow without connector access. Unit and component tests may use MSW with the same fixtures.

The playground's merchant server (`apps/playground/server/server.ts`, a small Express app that also serves the page) creates payments on the mock or on the Hyperswitch sandbox, like a merchant backend. Sandbox credentials come from `apps/playground/.env` (git-ignored; same variable names as the ReScript demo app). The secret key stays in the server process. Playwright runs (CI and MCP) use the same page for both backends.
