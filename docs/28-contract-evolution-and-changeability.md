# 28 · Contract Evolution and Changeability

The backend changes often, in small and large ways. The SDK also needs to change its own flows often. Both kinds of change must be **small, local, and safe**: usually one or two files, found by the compiler, and checked by CI.

## 1. Goals

1. **A backend change touches one layer.** Only `core/api` and `@hyperswitch/wire` know the backend's JSON. Nothing above them changes unless the product behaviour changes.
2. **We hear about changes early.** We find out from CI, not from a production incident.
3. **New SDK + older backend works.** Self-hosters run many backend versions, and the CDN script is evergreen ([19](./19-versioning-release-deployment.md)).
4. **Unknown is not fatal.** New enum values, fields and next actions from a newer backend degrade safely.
5. **SDK flow changes are edits to data, not rewrites.** Flows, requests and HTTP behaviour are built from small named parts.

## 2. Architecture: an anti-corruption layer

```
 Backend JSON (changes)
        │
 ┌──────▼──────────────────────────────── core/api (the ONLY code that knows the wire) ──────────────┐
 │ @hyperswitch/wire   generated types (openapi-typescript) + manual Zod schemas                       │
 │ http client         own client over HttpPort + interceptors (§6.3)                                  │
 │ capabilities        what this backend supports (§5)                                                 │
 │ gateways            PaymentsGateway interface → V1Gateway / V2Gateway                               │
 │ readers             wire → domain, tolerant (§3)                                                    │
 │ request builders    domain → wire, strict, composed of contributors (§4)                            │
 └──────┬──────────────────────────────────────────────────────────────────────────────────────────────┘
        │ domain types only (stable, camelCase)
 session engine · confirm · next actions · forms · wallets · UI   ← never import wire types (lint)
```

This is the **anti-corruption layer** pattern (Domain-Driven Design). The rest of the SDK depends on the `PaymentsGateway` interface and domain types, which change only when the product changes.

**Enforced by lint** (`no-restricted-imports`): only `core/api/**` may import `@hyperswitch/wire`.

## 3. Reading responses: tolerant reader

We follow the **Tolerant Reader** pattern (Fowler) and Postel's robustness principle for responses:

| Rule | How |
|---|---|
| Read only what we use | Each response has a Zod schema with **only the fields the SDK reads**. Zod objects drop unknown keys, so new fields never break us |
| Optional by default | A field is required in our schema only if the flow cannot work without it. A missing optional field gets a documented default |
| Unknown enum values | Enums are read with a catch-all: `z.enum([...]).or(z.string().transform(toUnknown))`. Each enum site has a defined fallback (table below) |
| One reader per endpoint | `readers/<endpoint>.ts`: wire → domain. A renamed field is one line here |
| Schema failure is reported | `contract.schema_mismatch { endpoint, path }` telemetry, without values. The flow then fails with `api_unexpected_response` (never a crash) |
| Reader schemas are bound to wire types | `forWire<ClientPaymentMethodsListWire>()(z.object({…}))` compiles only when every wire value fits the reader schema. A renamed or removed field, a field that became nullable, or a changed type fails to compile at that reader. Reader enums are read as `string` + `readEnum(…)`, so a new backend enum value never fails parsing |

**Fallbacks for unknown values from a newer backend:**

| Where | Unknown value | Behaviour |
|---|---|---|
| `IntentStatus` | e.g. a new status | Classified as `pending`; the engine reconciles with bounded polling, then returns `processing` |
| `next_action.type` | new action | Reconcile once; if still `requires_customer_action` → `next_action_unsupported` ([11 §3](./11-payment-flow-and-next-actions.md#3-next-action-catalog)) |
| `payment_method_type` in the list | new method | Hidden from the payment element; still visible in `session.paymentMethods` with `supported: false` |
| `SessionToken.wallet_name` | new wallet | Ignored |
| `sdk_next_action` | new value | Treated as `confirm` (the backend's default path) and logged |
| Superposition attribute / field kind / rule | new | Ignored / `text` / `required + max_length` ([24](./24-form-builder.md)) |
| Error `code` | new | Mapped by HTTP status and `type` ([14 §4](./14-error-handling.md#4-mapping-backend-errors)) |

Every fallback emits `contract.unknown_value { location, value }`. Enum values are not PII. A dashboard on this event tells us about backend changes **in production within minutes**, even when nobody announced them.

## 4. Writing requests: strict writer, built from contributors

The backend rejects unknown request fields (`deny_unknown_fields`), so requests must be exact. Instead of one large builder, each request is assembled from small **contributors**:

```ts
interface RequestContributor<Ctx, Req> {
  readonly id: string;                                   // 'browser_info', 'customer_acceptance', …
  readonly requires?: readonly CapabilityName[];          // only when this backend supports it (§5)
  appliesTo(ctx: Ctx): boolean;
  contribute(ctx: Ctx): DeepPartial<Req>;
}

export const confirmContributors = [
  clientSecret, paymentMethodAndType, paymentMethodData, savedMethodToken, savedCardCvc,
  formPatch, shipping, email, returnUrl, browserInfo, customerAcceptance, mandateConsent, paymentExperience,
] as const satisfies readonly RequestContributor<ConfirmContext, PaymentsRequestWire>[];

export function buildConfirmRequest(ctx: ConfirmContext): PaymentsRequestWire {
  return composeRequest(confirmContributors, ctx);       // merge; two contributors writing one key = error
}
```

- **Typed against the generated request type.** If the backend removes or renames a request field, the contributor that writes it stops compiling. The compiler points to the exact file.
- **One contributor = one rule from [10](./10-backend-api-contracts.md).** A new required field is one new file plus one line in the list. Removing behaviour is deleting a line.
- **Conflicts fail loudly.** Two contributors writing the same key throws in development and logs `contract.request_conflict` in production.
- **The allowlist is the list.** The set of keys contributors can write is the "fields the SDK sends" table in doc 10. A test compares them, so the doc cannot drift from the code.
- The same pattern is used for `session_tokens`, `3ds/authentication`, `complete_authorize`, `calculate_tax` and the v2 requests.

## 5. Backend capabilities: one SDK, many backend versions

```ts
type CapabilityName =
  | 'clientPaymentMethodList'      // GET /payments/{id}/client
  | 'superpositionSdkConfig'       // GET /v1/sdk/configs/{platform}/sdk_config.json
  | 'resolvedSdkConfig'            // resolved_configs filled (ask B8)
  | 'routedConnectorBeforeConfirm' // ask B7
  | …;

interface CapabilityDefinition {
  sinceVersion?: string;                                  // backend git tag where it shipped
  detect: (probe: ResponseProbe) => boolean | undefined;  // undefined: this response says nothing
  fallback: 'variant' | 'disable';                        // use an older variant, or switch the feature off
  assumed: boolean;                                       // value until a response decides
}
```

- **Where:** `core/api/capabilities.ts` (`CAPABILITIES`, `createCapabilityRegistry()`). The gateway's outermost interceptor (`capabilityProbe`) shows every final response to the registry; a capability that turns out to be missing logs `contract.capability_fallback`.
- M0 ships `clientPaymentMethodList` and `resolvedSdkConfig`; the others arrive with the features that need them.

- **Feature detection first, version second.** Each capability is detected from responses we already make (a field is present, an endpoint does not return 404). The `x-hyperswitch-version` response header (set by the backend when built with `vergen`; CORS exposes it) is used only to pre-select and for telemetry, because self-built backends may not send it.
- **Variants, not branches.** When a contract changed in a breaking way, the gateway holds both implementations behind the capability, for example `readers/payment-method-list.client.ts` and `readers/payment-method-list.account.ts`. Flow code never checks versions.
- **Removal is planned.** Each variant has a `@remarks Remove when` note with the backend version, like the `with*` workarounds ([04 §10](./04-naming-conventions.md#10-exceptions-quirks-and-workarounds)). `contract.capability_fallback { name }` telemetry shows when the old variant is no longer used.
- **Support window:** each SDK release supports backend releases from the **last 12 months**. Older self-hosted backends use a pinned SDK version (`/vX.Y.Z/hyper.js`). The compatibility matrix is published with every release.

## 6. Making SDK flow changes easy

### 6.1 Flows are declarations

- Each flow (session, confirm, tokenize, next action, wallet) is an **XState machine** whose steps are **named** actors, guards and actions. The implementations live in separate small files and are injected with `machine.provide()`.
- To add, remove or reorder a step, you edit the machine definition (one file). The Stately editor shows the change visually in review.

```ts
// confirm-machine.ts: only the shape of the flow
states: {
  validating:  { invoke: { src: 'validateInput',  onDone: 'collecting', onError: 'failed' } },
  collecting:  { invoke: { src: 'collectInputs',  onDone: 'preflight',  onError: 'failed' } },
  preflight:   { always: [{ guard: 'needsEligibilityCheck', target: 'checkingEligibility' }, { target: 'submitting' }] },
  …
}
```

### 6.2 Everything variable is a registry entry

| Change | Where | Typical size |
|---|---|---|
| New payment method | `payment-methods/<type>.ts` | 1 file |
| New next action | `next-action/resolvers/<type>.ts` + one view per platform | 2–3 files |
| New wallet | `WalletProvider` + `WalletRuntime` | 2 files |
| New form field kind / rule | `forms/field-kinds/*`, `forms/rules/*` | 1–2 files |
| New request field | one contributor (§4) | 1 file |
| New response field to expose | reader + domain type | 2 files |
| New header / auth change | one interceptor (§6.3) | 1 file |
| New poll policy | `next-action/poll-policy.ts` | 1 entry |

Registries are typed with `satisfies Record<…>`, so a missing entry is a compile error.

### 6.3 HTTP behaviour is a chain of interceptors

```ts
const http = createApiClient({
  baseUrl,
  interceptors: [requestId(), authorization(strategy), locale(), clientHeaders(), traceContext(),
                 timeout(policy), retry({ idempotentOnly: true }), versionProbe(), telemetry()],
});
```

An interceptor is `(call, next) => Promise<response>` over plain data, sent through `HttpPort` (doc 26 §9). Adding a header, changing retry rules or adding auth for a new endpoint is one interceptor or one line. Order matters: `retry` wraps `timeout` and `requestId`, so every attempt has its own timeout and its own `X-Request-Id`.

**Enforced by lint:** in `@hyperswitch/core`, only `src/api/**` may import `@hyperswitch/wire` (`no-restricted-imports`).

### 6.4 Remote flags for safe rollout

- Typed flags in `core/flags/registry.ts`: `{ key, schema, defaultValue, owner, removeBy }`, plus one line in the `FlagValues` interface for the value type. `readFlags()` reads them from the SDK config; an invalid value falls back to the default and is reported. M0 ships the registry empty.
- Values come from the Superposition `checkout_sdk.*` keys per profile ([19 §3](./19-versioning-release-deployment.md#3-configuration)). They are **read only from the backend**, never from merchant options.
- Use them to:
  - roll out a new flow variant gradually (e.g. `confirm.eligibilityPreflight`)
  - switch off a broken resolver or wallet without a release (kill switch)
- Flags only choose between code that is already shipped. Every flag has an owner and a removal date. `expiredFlags()` lists flags past `removeBy`; a CI check fails on them once the first flag ships (M1).

### 6.5 Internal contracts are free to change

- All frames load from the same version path ([19 §1](./19-versioning-release-deployment.md#1-versioning)), so the **iframe protocol needs no backward compatibility**. Messages can be renamed or reshaped in one PR.
- The **public API** ([07](./07-merchant-api.md)) is the only contract with merchants. It is a thin facade over the engine, so engine and flow refactors don't affect merchants.

## 7. Detecting backend changes early

| Check | When | What it does |
|---|---|---|
| **Wire sync bot** | nightly + on each backend release tag | Downloads the backend's v1/v2 OpenAPI specs, regenerates `@hyperswitch/wire`, and opens a PR "wire: sync to backend vX.Y.Z". The PR shows the type diff and an `oasdiff` changelog. **Typecheck failures in that PR list every SDK file that must change** |
| **Relevant-change filter** | same PR | `oasdiff` output is filtered to the **contract manifest**: the endpoints and fields the SDK actually uses. That separates "affects us" from noise |
| **Contract manifest** | generated at build | JSON Schema of every reader schema (Zod v4 `z.toJSONSchema`) + every contributor's output type + endpoint list. Source: `CONTRACT` in `core/api/contract.ts`. Committed as `packages/wire/contract-manifest.json` (`pnpm contract`); CI fails when it is stale (`pnpm contract:check`). Contributors are added with the request composer's first real contributors (M1) |
| **Live contract smoke test** | nightly | Runs the readers against the backend sandbox, including endpoints missing from the OpenAPI spec (SDK config, `calculate_tax`). Catches undocumented changes |
| **Compatibility matrix** | every release | Example flows against: latest backend release, backend `main` (non-blocking), oldest supported release (§5) |
| **Production signal** | always | `contract.unknown_value`, `contract.schema_mismatch` and `api_unexpected_response` rates per backend version |

**Backend side (asks):**
- **B10:** add the SDK's `contract-manifest.json` to the backend CI. The backend already runs `oasdiff breaking` on every PR (`.github/workflows/api-migrations-compatibility.yml`); filtering that output with our manifest would flag "this PR breaks the web SDK" before merge.
- **B11:** include the SDK config and `calculate_tax` endpoints in the OpenAPI spec, so they are generated and diffed like the rest.

## 8. Playbook: what to do for each kind of backend change

| Backend change | Breaking for us? | SDK work |
|---|---|---|
| New optional response field | No | Nothing. To use it: reader + domain type |
| New request field, optional | No | Nothing. To send it: one contributor |
| New request field, **required** | Yes | One contributor, gated by a capability if older backends reject it |
| Field renamed or removed (response) | Yes, if we read it | Reader change; variant + capability if both versions must work |
| Field renamed or removed (request) | Yes, if we send it | The contributor fails to compile; fix it; capability variant if needed |
| New enum value | No | Fallback applies. To support it: registry entry |
| New next action / wallet / payment method | No | Fallback applies. To support it: registry entry |
| New endpoint | No | Gateway method + reader + contributors |
| Endpoint moved | Yes | Gateway variant behind a capability |
| Auth or header change | Maybe | One interceptor |
| New Superposition attribute | No | Ignored; to use it: one row in the decode table ([24 §4.2](./24-form-builder.md#42-decode--fieldspec)) |
| New API version (v3) | – | A new `PaymentsGateway` implementation; the engine is unchanged |

## 9. Ownership

- `core/api`, `@hyperswitch/wire` and `contract-manifest.json` have CODEOWNERS from the SDK team, plus a named backend reviewer for contract PRs.
- Each wire-sync PR is triaged within one working day: merge (no impact), fix (impact), or open a backend issue (unintended break).
