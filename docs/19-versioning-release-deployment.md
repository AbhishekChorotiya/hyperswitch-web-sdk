# 19 · Versioning, Release, Deployment and Configuration

## 1. Versioning

- **Semantic Versioning 2.0.0.** The public contract is the set of `@hyperswitch/hyper-js` types plus the documented behaviour.
- CDN:
  - `/v1/hyper.js`: evergreen within major 1, with a short cache (5 min) + ETag. Fixes reach merchants automatically.
  - `/v1.4.2/hyper.js`: pinned and immutable, with a published SRI (`sha384`) hash. For merchants who need script integrity (PCI DSS 6.4.3).
- All runtimes load from the loader's **exact** version path, so they never skew.
- Protocol version (`protocol: 1` in the envelope): within one deploy everything matches. A major mismatch fails the handshake with `protocol_version_mismatch`.
- npm packages are versioned with Changesets and published with provenance.

## 2. Release process

1. Every PR adds a changeset.
2. An automated release PR bumps versions and writes changelogs (Keep a Changelog format).
3. On merge, CI builds **one artifact per environment from the same commit** (the SDK origin differs per environment, §3), each with a `manifest.json` (files + sha384).
4. The builds are promoted together through `integ` → `sandbox` → `production`. A manifest diff check proves they differ only in the injected build-time config.
5. The evergreen pointer moves in stages (1% → 10% → 50% → 100% over 48 h), split by a hash of the publishable key at the edge.
6. **Automatic rollback** if the rate of `exception` or `payment.confirm.failed{error.type=api_unexpected_response}` for the new version exceeds 2× baseline.

## 3. Configuration

**Build time (public values only):**

| Key | Purpose |
|---|---|
| `HS_SDK_ORIGIN` | origin that serves the frames |
| `HS_API_ORIGINS` | default API origin per key environment (`dev`, `integ`, `snd`, `prd`) |
| `HS_TELEMETRY_ENDPOINT` | OTLP/HTTP endpoint; empty = disabled |
| `HS_FONT_ORIGINS` | allowlisted font hosts |
| `HS_SENTRY_DSN` | optional |

The SDK origin differs per environment, so we build **once per origin from the same commit**. The builds are reproducible and verified by matching manifests.

**Runtime:** `Hyper()` options ([07 §4](./07-merchant-api.md#4-hyperpublishablekey-options)).

**Remote:** `checkout_sdk.*` keys in the Superposition SDK config can toggle features per profile. They only toggle behaviour that is already built; no remote code.

## 4. Self-hosting

- `pnpm build --sdk-origin https://pay.example.com --api-origin https://api.example.com` produces a static folder.
- Header examples (CSP, Permissions-Policy, caching) for nginx, CloudFront and Cloudflare are in `deploy/examples/`.
- No telemetry leaves the deployment unless an endpoint is configured.

## 5. Deprecation

- Deprecate in a minor release: `@deprecated` TSDoc, a one-time console warning and `integration.deprecated_used` telemetry.
- Remove only in the next major, at least 6 months later.
