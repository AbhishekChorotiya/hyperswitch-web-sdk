# 21 · Decision Log (ADRs)

Format: **Context → Decision → Consequences**. Status: `accepted` | `proposed` | `superseded`.

### ADR-001 · Build a new TypeScript SDK; the ReScript SDK is a capability reference only — accepted
- **Context:** The ReScript SDK works, but its API, protocol and structure have security and maintainability debt (doc 23 §2).
- **Decision:** A new SDK with its own API and contracts, designed from first principles. Fixed external contracts: the Hyperswitch backend, the Superposition config, and the wallet/3DS protocols.
- **Consequences:** Merchants follow a move guide (doc 23 §3). We get freedom to design a cleaner API.

### ADR-002 · Headless session engine is the core; all UI is built on the public session API — accepted
- **Consequences:** Headless is complete by construction. Elements cannot take private shortcuts. The engine is shared with RN.

### ADR-003 · Session-first public API (`initPaymentSession` → `session.elements()`) — accepted
- **Context:** Inputs belong where data is owned (doc 07 §1). The credential defines the session, not the UI.
- **Consequences:** A single `confirm` path for headless and elements.

### ADR-004 · Controller iframe hosts the engine on the SDK origin — accepted

### ADR-005 · MessageChannel after authenticated handshake; `'*'` banned; boot data in URL fragment — accepted

### ADR-006 · Server-owned payment fields are never accepted by the SDK nor sent from the client — accepted
- **Context:** `amount`, `customer_id`, `setup_future_usage`, `mandate_data`, `metadata`, … are on the intent (merchant server). Client overrides are a risk, and some are rejected by the backend under client auth.
- **Consequences:** Mandates work from the intent's `setup_future_usage` plus customer consent (verified, doc 10 §4.4). The only mandate field the client sends is `mandate_data: { customer_acceptance }`, and only when the merchant set mandate terms; this is customer consent, not a payment fact.

### ADR-007 · Superposition forms are compiled to a serializable `FormSchema` — accepted
- **Consequences:** One schema for web, RN and merchant-rendered headless forms. Behaviour that used to be hard-coded becomes declarative field semantics.

### ADR-008 · Required-ness across eligible connectors = "any connector requires" — accepted

### ADR-009 · No API accepts raw card data or CVC from merchant code — accepted

### ADR-010 · Never auto-retry confirm POST; reconcile via retrieve — accepted

### ADR-011 · `change` events carry no BIN/last4 — accepted

### ADR-012 · Theming via W3C DTCG design tokens + named parts; no free CSS — accepted
- Tokens compile to CSS variables and the Tailwind theme (Style Dictionary). Merchant `parts` are sanitized and applied in the highest cascade layer (doc 16 §3.3).

### ADR-013 · Naming per Google TypeScript Style Guide + OTel semantic conventions + DOM event naming — accepted

### ADR-014 · Telemetry: OTel-compatible records, typed catalog, three-layer redaction, OTLP/HTTP JSON, no raw UA — accepted

### ADR-015 · Mainstream, maintained libraries over custom code and size-first choices — accepted
- **Context:** The SDK will be maintained for years by open-source contributors and AI assistants. Niche or custom-built pieces cost more over time than the KB they save.
- **Decision:** React 19 (+ React Compiler) and React Aria Components in frames; Tailwind v4 + tailwind-variants; XState v5 for flows; Zustand for data; TanStack Form; Zod v4; openapi-typescript (HTTP client: see ADR-024); FormatJS. Selection criteria and alternatives in doc 26. The merchant-page loader stays framework-free.
- **Consequences:** Larger frame bundles (tracked, not capped; doc 15). Shared React hooks with the RN team. Each new runtime dependency must pass the doc 26 §1 checklist. Supersedes the earlier "Preact + in-house store + Valibot" proposal.

### ADR-016 · Shared code as npm packages (`@hyperswitch/core`, `@hyperswitch/core-react`, `@hyperswitch/assets`, `@hyperswitch/wire`) — accepted
- Built in the `hyperswitch-sdk-core` repo (ADR-023). The web SDK and React Native consume them from npm instead of a git submodule.

### ADR-017 · Headless wallet sheets run in the merchant page via the loader bridge; tokens forwarded sealed — accepted
- **Context:** User activation for Apple Pay and Google Pay sheets lives in the frame that received the click. Headless merchants own their buttons.
- **Decision:** The loader bridge opens the sheet synchronously and forwards the processor-encrypted token over the host link (typed exception `wallet.sealed_token`). Card PAN never passes through the host.
- **Consequences:** Wallet vendor scripts load on the merchant page for headless wallet users (documented CSP). Element-hosted wallets keep everything in the iframe.

### ADR-018 · One build, runtime v1/v2 gateway selection — accepted
- Wire types for both versions are generated from the backend OpenAPI specs (`@hyperswitch/wire`).

### ADR-019 · Same-commit builds promoted per environment; staged evergreen rollout with auto-rollback — accepted

### ADR-020 · `nextActionUi: 'merchant'` exposes display views; 3DS challenge and navigation stay SDK-owned — accepted

### ADR-021 · SSR / SSG-safe packages and first-party framework bindings — accepted
- **Context:** Merchants use Next.js, Remix / React Router, Nuxt, SvelteKit, Angular SSR, Astro and static sites.
- **Decision:** All npm packages are safe to import on servers and edge runtimes. `@hyperswitch/react` (P0) supports RSC and hydration without mismatch; Vue (P1), Angular and Svelte (P2) follow. Payment UI still runs only in the browser, in our iframes (doc 27).
- **Consequences:** Example apps per framework run in CI. Bindings stay thin over `hyper-js`.

### ADR-022 · Anti-corruption layer for the backend contract — accepted
- **Context:** The backend contract changes often. The SDK flows also change often.
- **Decision:** Only `core/api` knows wire types. Tolerant readers for responses (unknown fields and values degrade safely), strict requests built from one contributor per rule, an interceptor chain for HTTP, capability detection for different backend versions, a nightly wire-sync bot and a contract manifest. Flows are XState definitions with injected steps; variable behaviour lives in registries; risky changes go behind backend-served flags (doc 28).
- **Consequences:** Most backend changes touch one or two files, found by the compiler. Each SDK release supports backends from the last 12 months.

### ADR-023 · Two repos (`hyperswitch-sdk-core`, `hyperswitch-web-sdk`); pnpm + Turborepo + Vite + Changesets — accepted
- **Context:** Core and web change together (contract changes, refactors). RN has native toolchains. We publish several npm packages and one CDN artifact. Supply-chain safety is required.
- **Decision:** `hyperswitch-sdk-core` holds the platform-neutral packages; `hyperswitch-web-sdk` holds the web SDK, bindings, examples and the design docs. Both use pnpm (catalogs, release-age delay, build allowlist), Turborepo (cached, affected-only tasks), Vite 8, TypeScript 6 with project references and API Extractor, Vitest, Changesets, npm trusted publishing, Lefthook, Renovate and GitHub Actions. Web and RN consume core as versioned packages (doc 29).
- **Consequences:** Core changes reach web through local linking, per-PR preview packages and canaries (doc 29 §3.2). If coordinated cross-repo PRs become a weekly burden, merge core into the web repo; package names stay the same. Move to TypeScript 7 when typescript-eslint and API Extractor support it.

### ADR-024 · Own HTTP client over `HttpPort` instead of openapi-fetch — accepted
- **Context:** Core must run unchanged on web and React Native, with no DOM types (doc 17 §3). openapi-fetch builds `Request` / `Response` / `Headers` objects and calls the global `fetch`.
- **Decision:** `@hyperswitch/core` sends plain-data requests through `HttpPort` with a small client of its own (`core/api/http/api-client.ts`) and an interceptor chain. Endpoint paths are typed from the generated wire `paths`; response bodies are read by Zod readers bound to the wire types (`forWire`). `@hyperswitch/wire` is types only.
- **Consequences:** One less runtime dependency in core. The client is about 150 lines that we own. If core ever drops React Native support, openapi-fetch can replace it behind the same interceptor interface.
