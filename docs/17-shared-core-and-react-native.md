# 17 · Shared Core and React Native

## 1. What is shared

| Concern | `@hyperswitch/core` (shared) | Web | React Native |
|---|---|---|---|
| Domain (money, status, payment methods, card brands) | ✓ | | |
| Validation and masking | ✓ | | |
| API client, interceptors, auth strategies, capabilities, gateways, request contributors, readers, errors, remote flags | ✓ | | |
| Session engine (machine, snapshots, events) | ✓ | | |
| Form compiler (CAC evaluator, field kinds, rules, request paths) + TanStack form controller | ✓ | React renderer | RN renderer |
| Confirm / tokenize pipelines | ✓ | | |
| Next-action resolvers + poll policies | ✓ | Overlay / merchant presenters | Native presenter (+ 3DS SDK) |
| Wallet token parsing, sheet requests, `sdk_next_action` routing | ✓ | Apple Pay JS / Google Pay JS runtimes | PassKit / Google Pay native runtimes |
| Telemetry (catalog, redaction, batching) | ✓ | fetch/beacon transport | native HTTP transport |
| Locales, design tokens, subdivisions, icons | `@hyperswitch/assets` | | |
| React hooks over core | `@hyperswitch/core-react` | used by frames | used by RN screens |
| UI components | ✗ | React DOM + React Aria + Tailwind | RN components |
| Iframe protocol | ✗ | ✓ | – |

## 2. What a platform implements

```ts
interface PlatformPorts {
  http: HttpPort;
  clock: ClockPort;                    // also implements XState's Clock (setTimeout / clearTimeout)
  random: RandomPort;
  storage?: StoragePort;               // never used for secrets
  telemetryTransport: TelemetryTransportPort;
  device: DevicePort;                  // browser_info (web) / device data (RN)
  visibility: VisibilityPort;          // page visibility / AppState
}
interface PlatformProviders {
  secureInput: SecureInputProvider;
  presenter: NextActionPresenter;
  wallets: Partial<Record<WalletType, WalletRuntime>>;
}
// M0 (core/session/create-session-engine.ts):
const result = await createSessionEngine(
  { publishableKey, credential, apiBaseUrl, locale, client, ports: { http, clock, device }, nextId, logger },
  { signal },
);
if (!result.ok) throw result.error;            // HyperError: network or server failure
const engine = result.value;                   // { snapshot: ReadableStore<SessionSnapshot>, destroy() }
```

- Port interfaces are exported from `@hyperswitch/core/ports`, provider interfaces from `@hyperswitch/core/providers`.
- `createSessionEngine` resolves with `Result<SessionEngine>`. It rejects with `IntegrationError` for a bad credential.
- In M0 the config takes the ports `http`, `clock` and `device`. The caller creates the telemetry logger and owns it. The other ports and the providers are added in M1, when confirm uses them.

On RN the public `PaymentSession` binds directly to the engine. On web the loader proxies it over the iframe protocol. The API is the same ([25 §3](./25-headless-architecture.md#3-where-the-engine-runs-web)).

## 3. Rules for core compatibility

- `tsconfig` `lib: ["ES2022"]`, with no DOM types. DOM usage is a compile error. (RN's Babel preset handles syntax Hermes lacks.)
- Lint (the `platformNeutral` preset) bans `window`, `document`, `navigator`, `location`, `fetch`, `localStorage`, `sessionStorage`, timers, `crypto`, `performance`, `console`, `Date.now`, `new Date()` and `Math.random` in core. Use the ports.
- No Node built-ins.
- Avoid APIs that Hermes lacks or only partly supports. They are listed in the lint config.
- Output both ESM and CJS. `exports` subpaths. `sideEffects: false`.

## 4. Release coordination

- Semver. Breaking core changes are planned with both platform teams.
- Shared packages live in `hyperswitch-sdk-core` ([29 §3](./29-repository-build-and-toolchain.md#3-repository-layout)). From M1, every core PR gets preview packages and every merge publishes a canary; web and RN CI run against it nightly ([29 §3.2](./29-repository-build-and-toolchain.md#32-making-cross-repo-changes-easy)).
- Shared packages ship ESM + CJS and work with Metro (package `exports` enabled).
- Shared fixtures in core: anonymized backend responses, CAC conformance cases, golden form schemas.

## 5. Adoption path for the RN team

They can adopt core module by module:
1. validation and masking
2. API client and builders
3. form compiler
4. session engine with native providers
