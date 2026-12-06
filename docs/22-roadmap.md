# 22 · Roadmap

There are no dates yet. We estimate after M0. Each milestone ends with playground scenarios and an updated coverage matrix ([23](./23-feature-coverage.md)).

## M0 · Foundations
- [x] Repos `hyperswitch-sdk-core` and `hyperswitch-web-sdk` per [29](./29-repository-build-and-toolchain.md): pnpm workspace + catalog, Turborepo, Vite presets, TS project references, Changesets, Lefthook, Renovate, GitHub Actions (`ci`, gated `release`), `pnpm link:core`.
- [ ] Repos, remaining: self-hosted Turborepo remote cache, `preview` (pkg.pr.new) and `canary` workflows, npm scope + trusted publishing (enable `NPM_PUBLISH_ENABLED`).
- [x] Tooling: tsconfig presets, ESLint + naming-convention + platform-neutral core rules, size-limit, knip, publint + Are The Types Wrong, Renovate, `AGENTS.md`.
- [ ] Tooling, remaining: `eslint-plugin-boundaries`, `eslint-plugin-hyperswitch` custom rules, API Extractor, Storybook.
- [x] Core lib: result, async (abort/timeout/retry/poll), ids.
- [ ] Core lib, remaining: XState + Zustand + Zod + generated wire types wired in.
- [x] Contract layer, part 1: `@hyperswitch/wire` (generated, pinned to a backend tag), `HttpPort`, API client + interceptor chain (request id, auth strategies, client headers, timeout, retry), tolerant readers bound to wire types (E1), backend error mapping (doc 14 §4), request composer, v1 gateway (E1), wire-sync workflow, lint boundary for wire imports.
- [ ] Contract layer, part 2: capability registry, remote flag registry, `contract-manifest.json`.
- [x] Errors (`HyperError`, `IntegrationError`, codes).
- [x] Telemetry (catalog, redaction, batcher, logger, console transport, `TelemetryTransportPort`). Web transport and wiring into the runtimes remain.
- [ ] Ports and provider interfaces (clock, random, storage, visibility, http, telemetry transport done; device, providers remaining).
- [x] Protocol, part 1: envelope, typed RPC channel with per-type schemas, boot params, host-link handshake, `Sensitive` / `NoSensitive` typing, credential parsing.
- [x] Protocol, part 2: sibling-link handshake (controller ↔ element, with `frame.expect` / `frame.gone`), element runtime stub, `listenToForeignWindow`, backend redirect-page schemas, per-type size limits.
- [ ] Protocol, part 3: report rejected messages as `security.message_rejected` telemetry.
- [x] Loader skeleton, part 1: `Hyper()` with key and option validation, preconnect; `@hyperswitch/hyper-js` `loadHyper()` (SSR-safe, memoized).
- [x] Loader skeleton, part 2: controller frame creation, controller link, `initPaymentSession` proxy over a stub engine.
- [x] Playground with mock backend (`apps/playground/mock-server`: E1, E2, E5, real error envelopes) and an `initPaymentSession` page.
- [x] Engine over the API layer: the controller loads E1 through core's v1 gateway; `session.payment` / `session.paymentMethods`; expiry timer; network / server failures reject with `HyperError`; controller telemetry (`fetch` keepalive / `sendBeacon`, `security.message_rejected`, `contract.*`).
- **Exit:** a session proxy talks to the controller engine stub over authenticated ports; size tracking runs in CI; packages pass the SSR import smoke test.

## M1 · Session engine + cards (v1)
- [ ] Auth strategies, headers, E1/E2/E4/E5, wire schemas, error mapping.
- [ ] Session machine, snapshots, `initPaymentSession`, `refresh`, `retrievePayment`.
- [ ] Card brands, validation, masking.
- [ ] Secure fields (`cardNumber`, `cardExpiry`, `cardCvc`, `cardholderName`, `card`), `SecureInputProvider`.
- [ ] Confirm builder (allowlist, browser info, customer acceptance).
- [ ] Next actions: `redirect_to_url`, `three_ds_invoke`, `invoke_hidden_iframe`, `invoke_ddc`; overlay presenter.
- [ ] Theming (Style Dictionary → Tailwind theme, parts, sanitizer, cascade layers); React Aria design-system components; FormatJS; `en` + one RTL locale.
- [ ] `@hyperswitch/react` (providers, card elements, hooks) + Next.js and Vite examples.
- **Exit:** sandbox card payments (frictionless, challenge, redirect) via split fields **and** headless saved card + CVC.

## M2 · Forms + payment element
- [ ] CAC evaluator, decoder, merge, semantics, plan, `FormSchema`; request paths; rules.
- [ ] TanStack form controller + React renderer; `getFormSchema` / `validateForm` / non-card headless confirm.
- [ ] Payment element: layouts, saved methods, save consent, mandate text, method forms.
- [ ] `address` element (P1, can slip to M5).
- [ ] Remaining next actions: display views, wait, UPI, popup; `nextActionUi: 'merchant'`.
- **Exit:** P0 payment methods via the payment element and via merchant-rendered forms.

## M3 · Wallets + express checkout
- [ ] Provider framework; Apple Pay, Google Pay, PayPal; E3/E9/E10.
- [ ] Express checkout element; events; amount integrity.
- [ ] Headless wallet bridge (`session.wallets`).
- **Exit:** the three P0 wallets in the element and headless.

## M4 · Tokenization + v2
- [ ] v2 gateway, `clientAuthV2`; `initPaymentMethodSession` + `tokenize`; v2 `required_fields` source.
- [ ] `handleNextAction`.
- **Exit:** v2 card tokenization with 3DS.

## M5 · Hardening → GA
- [ ] All locales; a11y audit; visual review of themes.
- [ ] Security review + penetration test; CSP headers; SRI.
- [ ] Telemetry collector and dashboards (including contract dashboards); staged rollout tooling.
- [ ] Compatibility matrix in CI (latest, `main`, oldest supported backend); publish the support window.
- [ ] P1 wallets as capacity allows; Vue / Nuxt bindings (P1).
- [ ] Test suites (doc 18) begin.
- **Exit:** coverage matrix done for in-scope items; performance targets (doc 15 §2) met; example apps green; no open P0/P1 security findings.

## Definition of done (per feature)

1. Behaviour matches the docs, or the docs are updated in the same PR.
2. Public types have TSDoc.
3. Telemetry and errors are wired.
4. A playground scenario exists.
5. Fixtures are saved.
6. Size report reviewed; SSR smoke test passes for touched packages.
7. Security checklist is ticked where relevant.
