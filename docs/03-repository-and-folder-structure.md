# 03 · Repository and Folder Structure

## 1. Principles

1. **Feature-first, then layer.** Folders name a business capability (`confirm/`, `next-action/`, `forms/`), not a file kind (`utils/`, `helpers/`). This follows "screaming architecture" and feature-sliced design.
2. **Runtime boundaries are visible in the tree.** Host-page code (`loader/`) is physically separate from SDK-origin code, and lint blocks wrong imports.
3. **Small modules.** Aim for at most 300 lines. Over 500 lines needs a reason in the PR.
4. **One public entry per feature** (`index.ts`). Code outside a feature imports only from its entry.
5. **Colocation.** Types, schemas, constants, and later tests and stories live next to the code they belong to.
6. Names follow [04](./04-naming-conventions.md): `kebab-case` files, named exports, no `utils` dumping grounds.

## 2. `hyperswitch-sdk-core` (shared packages)

The repository layout, package manager and build tools are decided in [29](./29-repository-build-and-toolchain.md). This doc shows the folders inside the packages and apps of both repos.

```
packages/
├─ core/                                  @hyperswitch/core  (no DOM, no React; lib: ES2022)
│  └─ src/
│     ├─ public/                          public API types (PaymentSession, ConfirmParams, HyperError, NextActionView, …), re-exported by hyper-js
│     ├─ ports/                           http.ts, clock.ts, random.ts, storage.ts, telemetry-transport.ts, visibility.ts
│     ├─ providers/                       secure-input.ts, next-action-presenter.ts, wallet-provider.ts (interfaces)
│     ├─ domain/
│     │  ├─ money.ts                      minor units, ISO 4217 exponents
│     │  ├─ payment-status.ts             IntentStatus classification
│     │  ├─ payment-method.ts             public payment-method types (domain only; wire mapping lives in api/readers)
│     │  ├─ address.ts
│     │  └─ card/                         brands.ts (IIN table), card-number.ts, expiry.ts, cvc.ts
│     ├─ validation/                      thin wrappers over card-validator, libphonenumber-js, ibantools, postcode-validator + own checksums (aba-routing.ts, cpf.ts, cnpj.ts, …)
│     ├─ formatting/                      card-number-mask.ts, expiry-mask.ts (caret-aware, pure)
│     ├─ api/                             the ONLY code that knows the backend wire format (doc 28)
│     │  ├─ create-api-client.ts          own client over HttpPort + interceptor chain
│     │  ├─ interceptors/                 request-id.ts, authorization.ts, locale.ts, client-headers.ts, trace-context.ts, timeout.ts, retry.ts, version-probe.ts, telemetry.ts
│     │  ├─ auth-strategy.ts              publishableKeyV1 | sdkAuthorization | clientAuthV2
│     │  ├─ capabilities/                 registry.ts + detection (which backend features exist)
│     │  ├─ gateways/                     payments-gateway.ts (interface), v1-gateway.ts, v2-gateway.ts
│     │  ├─ requests/                     <request>/contributors/*.ts + compose.ts (strict writer, one rule per file)
│     │  ├─ readers/                      <endpoint>.ts: tolerant Zod schema (only fields we read) + wire → domain
│     │  └─ errors.ts                     error envelope → HyperError
│     ├─ session/                         create-session-engine.ts, session-machine.ts (XState), snapshot-store.ts (Zustand), events.ts
│     ├─ forms/                           (doc 24)
│     │  ├─ cac/                          compile-cac-config.ts, evaluate-cac.ts
│     │  ├─ sources/                      superposition-source.ts, required-fields-source.ts
│     │  ├─ decode-field-spec.ts, merge-field-specs.ts, plan-visibility.ts, compile-form-schema.ts
│     │  ├─ field-kinds/                  registry.ts, full-name.ts, email.ts, phone.ts, country.ts, state.ts, …
│     │  ├─ rules/                        registry.ts: RuleRef → Zod schema, using validation/*
│     │  ├─ request-path.ts               parse + allowlist + write
│     │  ├─ form-controller.ts            createFormController(schema) over TanStack form-core
│     │  └─ validate-form.ts
│     ├─ payment-methods/                 registry.ts, card.ts, wallet.ts, bank-redirect.ts, bank-debit.ts, …
│     ├─ confirm/                         run-confirm.ts, confirm-machine.ts (XState), reconcile.ts
│     ├─ tokenize/                        run-tokenize.ts
│     ├─ next-action/                     resolve-next-action.ts, views.ts, resolvers/<type>.ts, poll-policy.ts
│     ├─ wallets/                         session-token parsing, sdk-next-action routing, amount checks
│     ├─ flags/                           registry.ts: typed remote flags from checkout_sdk.* (doc 28 §6.4)
│     ├─ telemetry/                       logger.ts, catalog.ts, redact.ts, batcher.ts
│     ├─ errors/                          hyper-error.ts, codes.ts
│     └─ lib/                             result.ts, async.ts (timeout, retry, poll with AbortSignal), ids.ts (uuid v7 via RandomPort)
├─ core-react/                            @hyperswitch/core-react: hooks over core (useSessionSnapshot, useFormField,
│                                         useNextActionView, …) for React DOM and React Native
├─ assets/                                @hyperswitch/assets
│  ├─ locales/<bcp47>.json                ICU messages
│  ├─ tokens/                             DTCG: base.tokens.json, themes/<name>.<scheme>.tokens.json
│  ├─ geo/subdivisions/<cc>.json          ISO 3166-2
│  └─ icons/                              card-brands/, payment-methods/, banks/ (SVG)
└─ wire/                                  @hyperswitch/wire (importable only from core/api, lint-enforced)
   ├─ generated/                          openapi-typescript output from api-reference/v1 and v2 specs (synced by the wire bot, doc 28 §7)
   ├─ manual/                             zod schemas for endpoints missing from the specs (sdk config, calculate_tax)
   └─ contract-manifest.json              endpoints + fields the SDK uses (generated; shared with backend CI)
tooling/                                  tsconfig presets (core: lib ES2022, no DOM), eslint config
scripts/                                  wire sync, contract manifest
fixtures/                                 anonymized backend responses, CAC conformance cases, golden form schemas
AGENTS.md · CONTRIBUTING.md · SECURITY.md
```

The web SDK imports these as npm packages (`@hyperswitch/core`, …), pinned through the pnpm catalog.

`exports` subpaths: `@hyperswitch/core/{public,session,api,forms,validation,domain,next-action,telemetry,errors,ports,providers}`. `sideEffects: false`.

## 3. `hyperswitch-web-sdk`

```
apps/
├─ sdk/
│  └─ src/
│     ├─ loader/                          HOST origin (strictest rules)
│     │  ├─ main.ts                       IIFE: defines window.Hyper
│     │  ├─ api/                          hyper.ts, payment-session-proxy.ts, payment-method-session-proxy.ts,
│     │  │                                elements.ts, element.ts, wallets-proxy.ts
│     │  ├─ options/                      merchant option schemas + normalization
│     │  ├─ frames/                       create-frame.ts, frame-registry.ts, overlay-host.ts, auto-height.ts
│     │  ├─ links/                        controller-link.ts, element-link.ts, overlay-link.ts
│     │  ├─ navigation/                   navigate.ts (URL policy re-check)
│     │  ├─ wallet-bridge/                apple-pay-bridge.ts, google-pay-bridge.ts (headless sheets)
│     │  └─ workarounds/
│     ├─ controller/                      SDK origin, hidden
│     │  ├─ main.ts
│     │  ├─ ports/                        fetch-http.ts, beacon-telemetry.ts, session-storage.ts, page-visibility.ts
│     │  ├─ providers/                    element-secure-input.ts, overlay-presenter.ts, merchant-presenter.ts
│     │  ├─ links/                        loader-link.ts, element-link.ts, overlay-link.ts
│     │  └─ workarounds/
│     ├─ elements/                        SDK origin, visible
│     │  ├─ main.ts                       reads boot params → lazy-loads element type
│     │  ├─ payment/                      payment-element.tsx, layouts/, method-list/, saved-methods/, save-consent/
│     │  ├─ card/                         card-element.tsx, fields/ (card-number, card-expiry, card-cvc, cardholder-name)
│     │  ├─ express-checkout/
│     │  ├─ address/
│     │  ├─ forms/                        schema renderer: render-form.tsx, field-components/
│     │  └─ wallets/                      apple-pay/, google-pay/, paypal/, samsung-pay/, paze/, klarna/
│     ├─ overlay/                         SDK origin, fullscreen
│     │  ├─ main.ts
│     │  └─ views/                        three-ds-challenge/, qr-code/, voucher/, bank-transfer/, wait/, app-redirect/, popup-gate/
│     ├─ shared/                          shared by SDK-origin runtimes (loader may import only protocol/)
│     │  ├─ protocol/                     envelope.ts, rpc-channel.ts, handshake.ts, foreign-window.ts, messages/*.ts, schemas/
│     │  ├─ ui/                           design-system components on React Aria + tailwind-variants (text-field, select, …)
│     │  ├─ theme/                        token normalize/resolve, part compiler, sanitizer, cascade layers, adopted-stylesheets
│     │  ├─ styles/                       tailwind entry (generated @theme from tokens, @layer order)
│     │  ├─ i18n/                         locale resolver, react-intl provider (precompiled catalogs)
│     │  ├─ a11y/                         live-region.ts, focus.ts
│     │  ├─ dom/                          safe DOM helpers, script-loader.ts
│     │  └─ config/                       build-time config
│     ├─ types/                           ambient types for Apple Pay JS, Google Pay, PayPal, …
│     └─ html/                            controller.html, element.html, overlay.html (+ build-time prerendered skeletons)
└─ playground/
packages/
├─ hyper-js/                              @hyperswitch/hyper-js: loadHyper() + re-export of the public types from @hyperswitch/core/public (SSR-safe)
├─ react/                                 @hyperswitch/react: providers, element components, hooks ('use client')
└─ vue/ · angular/ · svelte/              merchant bindings (P1/P2)
tooling/                                  eslint-config, eslint-plugin-hyperswitch, tsconfig presets, vite presets, size-limit presets
examples/                                 next-app-router, react-router, vite-spa, nuxt, sveltekit, angular-ssr, astro, html
AGENTS.md                                 conventions for contributors and AI assistants (doc 26 §13)
docs/                                     design docs
```

## 4. Inside a feature folder

```
next-action/
├─ index.ts                     public surface
├─ views.ts                     NextActionView union (public type re-exported by hyper-js)
├─ resolve-next-action.ts       wire next_action → NextActionView + engine plan (poll, follow-up call)
├─ resolvers/
│  ├─ redirect-to-url.ts
│  ├─ three-ds-invoke.ts
│  └─ … one per backend type
└─ poll-policy.ts
```

## 5. Dependency rules

Enforced with `eslint-plugin-boundaries` + `dependency-cruiser`:

| From ↓ / may import → (`core/*` = the `@hyperswitch/core` package) | core/domain | core features | shared/protocol | shared/ui,theme,i18n | loader | controller | elements | overlay |
|---|---|---|---|---|---|---|---|---|
| core/domain | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| core features | ✓ | ✓ (via index, acyclic) | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |
| loader | types | types (`public`) | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| controller | ✓ | ✓ | ✓ | ✗ | ✗ | ✓ | ✗ | ✗ |
| elements | ✓ | `validation`, `formatting`, `forms` (runtime only), `domain`, `public`; `@hyperswitch/core-react` | ✓ | ✓ | ✗ | ✗ | ✓ | ✗ |
| overlay | ✓ | `public` (NextActionView) | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ |

Also enforced:
- No cycles.
- No default exports.
- `index.ts` barrels only at feature boundaries.
- `loader/**` cannot import `core/api`, `core/confirm` or `core/forms` (it stays small and holds no data).
- Only `core/api/**` can import `@hyperswitch/wire`. Everything else uses domain types ([28 §2](./28-contract-evolution-and-changeability.md#2-architecture-an-anti-corruption-layer)).

## 6. Build outputs (CDN)

```
/v1/hyper.js                      evergreen within major (short cache)
/v1.4.2/hyper.js                  pinned, immutable, SRI published
/v1.4.2/{controller,element,overlay}.html
/v1.4.2/assets/[name].[hash].{js,css}
/v1.4.2/locales/[lang].[hash].json
/v1.4.2/tokens/[theme].[hash].json
/v1.4.2/manifest.json             file list + sha384
```

The loader opens the frame HTML for **its own exact version**, so the runtimes never disagree.
