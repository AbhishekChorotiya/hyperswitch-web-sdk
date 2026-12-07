# 29 · Repository, Build and Toolchain

This doc decides how the code is organized into repositories and packages, and which tools install, build, check and release it. The library choices inside the code are in [26](./26-tech-stack.md). The folder structure inside each package is in [03](./03-repository-and-folder-structure.md).

## 1. Requirements

| # | Requirement | Comes from |
|---|---|---|
| R1 | A change that spans core and the web SDK (for example a backend contract change) is quick: both sides can be developed, tested and released together without manual publishing | [28](./28-contract-evolution-and-changeability.md) |
| R2 | React Native reuses core without copying code | [17](./17-shared-core-and-react-native.md) |
| R3 | Several npm packages (core, bindings) **and** a CDN artifact, each with its own release rules | [19](./19-versioning-release-deployment.md), [27](./27-frameworks-ssr-ssg.md) |
| R4 | Supply-chain safety: pinned, reviewed, delayed dependency updates; provenance | [09](./09-security-and-privacy.md) |
| R5 | Fast feedback: only affected packages are rebuilt and tested; one command runs every check | [20](./20-developer-experience.md) |
| R6 | Mainstream, maintained tools that contributors and AI assistants know | [26 §1](./26-tech-stack.md#1-how-we-choose) |
| R7 | Reproducible builds per environment from the same commit | [19 §2](./19-versioning-release-deployment.md#2-release-process) |

## 2. Decisions at a glance

| Concern | Choice | Main reason |
|---|---|---|
| Repository layout | **Two repos.** `hyperswitch-sdk-core`: the platform-neutral packages shared by web and React Native. `hyperswitch-web-sdk`: the web SDK, merchant bindings and examples. React Native stays in its own repo. All three consume core as versioned npm packages | Core is owned and versioned as a product of its own, used equally by web and RN (R2); each repo stays small and focused |
| Package manager | **pnpm** (v12), pinned | Strict dependency isolation, workspaces + catalogs, the strongest supply-chain defaults |
| Runtime | **Node.js 26 LTS** for development and CI; published packages support Node ≥ 22.12 | Current Active LTS; 22.12 is the first 22.x with stable `require()` of ES modules |
| Task orchestration | **Turborepo** | Simple config, task graph, local + remote caching, `--affected` |
| Bundler (SDK runtimes and libraries) | **Vite 8** (Rolldown) everywhere | One build tool, one plugin system, one mental model |
| Type checking and declarations | **TypeScript 6.0** (`tsc -b`, project references, `isolatedDeclarations`) + **API Extractor** for the public API report (§8) | The compiler API that typescript-eslint and API Extractor need; TS 7-ready configs |
| Tests | **Vitest** (shares the Vite config) + **Playwright** | Same transforms in tests and builds |
| Lint / format | **ESLint** (flat) + **typescript-eslint** + **Prettier** | Type-aware rules and our custom security plugin |
| Versioning and publishing | **Changesets** + npm **trusted publishing** (OIDC, provenance) | Standard for multi-package repos; no long-lived npm tokens |
| Git hooks | **Lefthook** | Single binary, parallel hooks; already used by the RN repo |
| Dependency updates | **Renovate** (understands pnpm catalogs) | Grouped, delayed, auto-merged patches |
| CI | **GitHub Actions** | Same as the backend; free for open source |

## 3. Repository layout

### 3.1 Decision: two repositories

| Repo | Contents | Published as |
|---|---|---|
| **`hyperswitch-sdk-core`** | Platform-neutral TypeScript: session engine, domain, API contract layer, forms, next-action resolvers, telemetry, React hooks over core, design tokens, locales; the backend spec check (`@hyperswitch/wire`, private) | npm: `@hyperswitch/core`, `@hyperswitch/core-react`, `@hyperswitch/assets` |
| **`hyperswitch-web-sdk`** | Web runtimes (loader, controller, elements, overlay), merchant packages and bindings, playground, examples, **and the design docs** | CDN artifact `hyper.js` + npm: `@hyperswitch/hyper-js`, `@hyperswitch/react`, `@hyperswitch/vue`, … |
| `hyperswitch-client-core` (existing) | React Native SDK | – |

```
hyperswitch-sdk-core/                       hyperswitch-web-sdk/
├─ packages/                                ├─ apps/
│  ├─ core/        @hyperswitch/core         │  ├─ sdk/          CDN artifact: loader, controller, elements, overlay (+ Storybook, M1)
│  ├─ core-react/  @hyperswitch/core-react   │  └─ playground/   demo merchant + mock backend
│  ├─ assets/      @hyperswitch/assets       ├─ packages/
│  └─ wire/        @hyperswitch/wire (private)│  ├─ hyper-js/     @hyperswitch/hyper-js
├─ tooling/        tsconfig, eslint presets  │  ├─ react/        @hyperswitch/react
├─ scripts/        contract manifest         │  └─ vue/ · angular/ · svelte/
├─ fixtures/       shared backend fixtures,  ├─ examples/       next-app-router, react-router, vite-spa, nuxt, …
│                  CAC conformance cases     ├─ tooling/        tsconfig, eslint config + plugin, vite presets
├─ AGENTS.md · CONTRIBUTING.md · SECURITY.md ├─ docs/           design docs (this folder)
└─ pnpm-workspace.yaml · turbo.json · …      ├─ AGENTS.md · CONTRIBUTING.md · SECURITY.md
                                             └─ pnpm-workspace.yaml · turbo.json · …
```

**Why two repos:**
- `@hyperswitch/core` is a product of its own with **two equal consumers** (web and React Native). A separate repo makes its public surface, versioning and changelog explicit, and neither platform's tooling leaks into it.
- The web repo can move fast on UI, frames and bindings without core reviewers on every PR; the core repo gets focused review from both platform teams.
- React Native consumes core the same way the web SDK does, so neither platform is "first class".

**Both repos use the same toolchain** (§4–§9): pnpm, Turborepo, Vite, TypeScript, Vitest, Changesets, Lefthook, Renovate and GitHub Actions. Shared presets (tsconfig, ESLint, Vite) are copied from the core repo's `tooling/` and kept in sync by Renovate-style PRs; they are small and change rarely.

**Why not git submodules:** submodules hide which version is used, make changes hard to review, and caused drift in the old `shared-code` setup. Core is consumed only as versioned npm packages.

### 3.2 Making cross-repo changes easy

Most backend contract changes touch core (a reader or contributor) and sometimes the web SDK. This flow keeps that fast (R1):

| Step | How |
|---|---|
| **Develop together** | Clone both repos side by side. `pnpm link:core` in the web repo points `@hyperswitch/*` to `../hyperswitch-sdk-core/packages/*` (pnpm `overrides` with `link:`), and Vite watches the linked sources, so changes in core hot-reload in the playground. `pnpm unlink:core` restores the published versions |
| **Test a core PR in web CI** (M1) | Every core PR publishes **preview packages** (pkg.pr.new: installable URLs per commit, nothing written to the npm registry). A bot comments the URLs; a web PR can pin them in its catalog to run its full CI against the unreleased core |
| **Release** (M1) | Merging core publishes a **canary** (`x.y.z-canary.<sha>`, `canary` dist-tag) and, through Changesets, the next stable version. Renovate in the web and RN repos opens the upgrade PR automatically |
| **Breaking core change** | Marked `major` in the changeset; the PR description links the matching web and RN PRs. Core keeps the previous major's deprecated API for one minor release where practical |

**Until core is first published** (M0–M1), the web repo always runs linked: `pnpm-workspace.yaml` holds the `link:core` overrides, and web CI checks out and builds `hyperswitch-sdk-core` `main` next to it. The overrides are removed (`pnpm unlink:core`) with the first core release.

**Revisit trigger:** if most changes need coordinated PRs in both repos every week, merge them into one monorepo (core packages move into `hyperswitch-web-sdk/packages/`). The package names stay the same, so consumers are not affected.

### 3.3 Package rules

| Rule | How it is enforced |
|---|---|
| Dependencies between workspace packages use `workspace:*` | pnpm |
| Every third-party version is defined once per repo, in the **catalog**; `@hyperswitch/core*` versions in the web repo are also catalog entries | `catalog:` in each `package.json`; `catalogMode: strict` makes pnpm refuse a raw version |
| Packages depend on each other only in the allowed direction (`core` ← `core-react`; core packages ← `apps/sdk`; `hyper-js` ← bindings) | `eslint-plugin-boundaries` + TS project references |
| Published packages: ESM + CJS, `exports` map, `sideEffects: false`, `types` first in each condition | publint + Are The Types Wrong in CI |
| Private packages have `"private": true` | Changesets ignores them |

### 3.4 Release streams

| Repo | Packages | Consumers | Cadence |
|---|---|---|---|
| `hyperswitch-sdk-core` | `core`, `core-react`, `assets` (one `fixed` group, same version); `wire` is private and never published | web SDK, React Native | When shared code changes; from M1, canary on every merge and preview per PR |
| `hyperswitch-web-sdk` | `hyper-js`, `react`, `vue`, `angular`, `svelte` + the CDN artifact `apps/sdk` (one `fixed` group) | Merchants | Per release ([19](./19-versioning-release-deployment.md)) |

- Merchants see one version for the script and the npm packages (`hyper.js` 1.4.2 ↔ `@hyperswitch/react` 1.4.2).
- The web SDK and RN each pin a core version and upgrade through Renovate PRs. The core version used by a web build is recorded in its `manifest.json` and in telemetry resource attributes.

## 4. Package manager: pnpm

**Why pnpm:**
- **Strict `node_modules`:** a package can only import what it declares. This stops "phantom dependencies" that work locally and break for consumers, which matters for published packages.
- **Workspaces + catalogs:** one version of each dependency for the whole repo, updated in one place (Renovate supports catalogs).
- **Supply-chain defaults** (pnpm 11+): new versions are not installed until they are a minimum age; exotic (git/tarball) sub-dependencies are blocked; dependency install scripts run only when allowed by name.
- Fast installs with a shared content-addressed store; `pnpm sbom` produces a CycloneDX/SPDX SBOM for audits.
- The most used package manager for open-source TypeScript monorepos (Vite, Vue, Nuxt, Astro and others), so contributors know it.

**Configuration** (`pnpm-workspace.yaml`, abridged):

```yaml
packages: ['packages/*', 'apps/*', 'examples/*', 'tooling/*']

catalog:
  react: ^19.3.0
  react-dom: ^19.3.0
  zod: ^4.6.0
  xstate: ^5.33.0
  typescript: ~6.0.3
  vite: ^8.4.0
  # … every third-party dependency, once
catalogMode: strict                # a raw version in a package.json is an error

# Supply chain (doc 09)
minimumReleaseAge: 4320            # 3 days, same as Renovate's delay
blockExoticSubdeps: true
strictDepBuilds: true
trustPolicy: no-downgrade          # refuse a version published with weaker provenance than earlier ones
allowBuilds:                       # the only packages allowed to run install scripts
  lefthook: true
```

- Version pinned through `devEngines.packageManager` in the root `package.json`, so everyone and CI use the same pnpm.
- Security fixes can skip the release-age wait through `minimumReleaseAgeExclude` (added automatically by `pnpm audit --fix`).

**Considered:**

| Option | Verdict |
|---|---|
| npm workspaces | No catalogs, hoisted `node_modules` (phantom dependencies), weaker supply-chain controls |
| Yarn 4 | Capable (constraints, PnP), but PnP breaks some tools and its use in new open-source projects is falling. The RN repo's Yarn 1 is end-of-life anyway |
| Bun | Very fast, but couples the package manager to a runtime we do not ship on; its publishing and provenance flow is less established |

## 5. Runtime: Node.js

- Development and CI: **Node.js 26** (Active LTS in December 2026), pinned with `devEngines.runtime` and `.node-version`. pnpm can install it for contributors.
- Published packages declare `engines.node: ">=22.12"` (SSR servers and build tools of merchants). CI imports every package on Node 26 and on Node 22.12 ([27 §9](./27-frameworks-ssr-ssg.md#9-verification-in-ci)).
- Why 22.12 and not 22.0: some dependencies (for example `uuid` 14) ship only ES modules. Our CJS builds `require()` them, which is stable from Node 22.12.

## 6. Task orchestration: Turborepo

**Why Turborepo:**
- One small `turbo.json` describes the task graph. It is easy to read for humans and assistants.
- Caches task outputs by input hash, locally and remotely, so unchanged packages are not rebuilt or retested.
- `turbo run … --affected` runs tasks only for packages changed in the PR and their dependents (R5).
- Single binary, no runtime dependencies, widely used.

```jsonc
// turbo.json (target, abridged; `gen` and `e2e` are added with the first generator and E2E tests in M1)
{
  "tasks": {
    "gen":        { "outputs": ["src/generated/**"] },                    // tokens, i18n catalogs
    "build":      { "dependsOn": ["^build", "gen"], "outputs": ["dist/**"] },
    "typecheck":  { "dependsOn": ["^build", "gen"] },
    "lint":       { "dependsOn": ["^build", "gen"] },
    "test":       { "dependsOn": ["^build", "gen"] },
    "check:package": { "dependsOn": ["build"] },                         // publint + attw + API report
    "size":       { "dependsOn": ["build"] },                            // web repo only
    "e2e":        { "dependsOn": ["build"], "cache": false }
  }
}
```

- `pnpm check` = `turbo run typecheck lint test check:package size` in the web repo, and the same without `size` in the core repo.
- **Remote cache** (M1): self-hosted (an S3-backed cache server through `TURBO_API`), read-write for `main` and maintainers, read-only for forks. No dependency on a vendor account, which suits an open-source project.

**Considered:** Nx. It is more powerful (generators, project graph rules, distributed execution), but has more configuration and plugin behaviour to learn. We get boundary rules from `eslint-plugin-boundaries` and do not need generators. **Revisit trigger:** CI time above ~15 minutes with caching, which is when distributed task execution would pay off.

## 7. Build

### 7.1 One bundler: Vite 8

Vite (with its Rolldown bundler and Oxc transforms) builds every JavaScript artifact. Vitest and Storybook use the same config, so a file is transformed the same way in dev, tests, Storybook and production.

| Artifact | Vite mode | Output |
|---|---|---|
| `hyper.js` loader | library mode, `formats: ['iife']`, single file, no framework | `dist/v{version}/hyper.js` |
| Controller, element, overlay runtimes | multi-page app (`controller.html`, `element.html`, `overlay.html`) with code splitting | hashed chunks + HTML with `modulepreload` |
| Published packages | library mode, `preserveModules`, ESM + CJS | `dist/` per package; `'use client'` directives kept for `react` |

- The loader and the frames are **separate Vite builds** (`apps/sdk/vite.loader.config.js`, `vite.frames.config.js`), so frame chunking never changes the loader.
- **Per-environment config** (`HS_SDK_ORIGIN`, `HS_API_ORIGINS`, …) is validated and injected at build time ([19 §3](./19-versioning-release-deployment.md#3-configuration)).
- **Small in-repo Vite plugins** (planned, in `tooling/vite-config` next to the library preset): prerender frame skeletons ([27 §5](./27-frameworks-ssr-ssg.md#5-inside-the-sdk-frames)), write `manifest.json` with sha384 hashes, check that no `style` attribute or HTML sink reaches the output.
- CSS: Tailwind v4 through `@tailwindcss/vite`; Vite uses Lightning CSS for transforms and minification.

**Considered:** tsdown for libraries (fast, Rolldown-based, but still 0.x; revisit at 1.0), tsup (the project now recommends tsdown), Rslib / Rspack (good, but a second bundler next to Vite), webpack (what the ReScript SDK uses; slower and more configuration).

### 7.2 Generated code (`gen` task)

| Generator | Repo | Input | Output |
|---|---|---|---|
| Style Dictionary | core | `packages/assets/tokens/*.tokens.json` | CSS variables, Tailwind `@theme`, RN token objects, token-name types (published in `@hyperswitch/assets`) |
| `@formatjs/cli` | core | `packages/assets/locales/*.json` | precompiled catalogs + `MessageKey` type (published in `@hyperswitch/assets`) |
| openapi-typescript | core | backend OpenAPI spec (pinned backend version) | `packages/wire/src/generated` (used only by the spec check) |
| contract manifest | core | reader schemas + contributor types | `packages/wire/contract-manifest.json` ([28 §7](./28-contract-evolution-and-changeability.md#7-detecting-backend-changes-early)) |

Generated files are committed when they are reviewed as part of a change (spec types, contract manifest), and git-ignored when they are pure build outputs (CSS, compiled catalogs). The committed ones are not part of `gen`: they have their own commands (`pnpm --filter @hyperswitch/wire generate`, `pnpm contract`).

**The spec check in practice** (doc 28 §3.1):
- Wire types are hand-written in `packages/core/src/api/wire`. `@hyperswitch/wire` is a private package with no build output; its `typecheck` task is the check.
- `packages/wire/backend.json` pins the backend tag and the SHA-256 of the spec. `pnpm --filter @hyperswitch/wire generate [tag]` downloads the spec for that tag from GitHub and regenerates `src/generated/v1.ts`. `HS_BACKEND_DIR=../hyperswitch` uses a local checkout instead (for example a backend PR branch), without changing the pin.
- `src/checks/*.ts` has one line per SDK wire type and one for `ENDPOINTS`. Errors name the field: `differs: intent_data.amount`, `not in spec, add it to the NotInSpec list: …`, `in spec now, remove it from the NotInSpec list: …`.
- The generated file is excluded from Prettier and ESLint and marked `linguist-generated` (collapsed in PR diffs). openapi-typescript 7 declares a `typescript ^5` peer; it works with TS 6, allowed by `peerDependencyRules`.
- `wire-sync` (§10) runs this nightly against the latest backend release and opens a PR with the check result.

### 7.3 Reproducible builds

- Frozen lockfile (`pnpm install --frozen-lockfile`), pinned Node and pnpm, `SOURCE_DATE_EPOCH` from the commit time.
- CI builds the same commit twice and compares manifests; a difference fails the release ([19 §2](./19-versioning-release-deployment.md#2-release-process)).

## 8. TypeScript

- **TypeScript 6.0** is the compiler for now: typescript-eslint (peer range `<6.1.0`) and API Extractor (bundles 6.0.3) both need the compiler API that TypeScript 7.0 does not ship yet.
- `tsc -b` with **project references** checks the whole repo incrementally and emits declarations. `isolatedDeclarations: true` in packages keeps declarations fast to produce and readable.
- **API Extractor** writes the committed API report of each public package (`hyper-js`, `react`, …) to `etc/<name>.api.md` ([07 §11](./07-merchant-api.md#11-governance)):
  - `hyper-js` reads the built `dist/index.d.ts` with `bundledPackages: ["@hyperswitch/core"]`, so the report shows the real shapes of the core types, not re-export lines.
  - After changing a public type, run `pnpm --filter @hyperswitch/hyper-js api:update` and commit the report. `api:check` (part of `check:package`) fails when the report differs, so CI fails on drift.
  - `ae-forgotten-export` is an error: every type merchants see must be exported (fix it in `@hyperswitch/core/public`). Release tags (`@public`, `@beta`) are not used yet.
  - Every public symbol has TSDoc; `(undocumented)` in the report is a review finding.
  - No `.d.ts` roll-up yet: `exports` points at the per-file `dist/index.d.ts` and `index.d.cts`.
- Shared presets live in `tooling/tsconfig` (`base`, `library`, `dom`, `core` with `lib: ["ES2022"]` and no DOM, [17 §3](./17-shared-core-and-react-native.md#3-rules-for-core-compatibility)).
- **Moving to TypeScript 7** (native, ~10× faster type checking): our configs avoid options that TS 7 removed, so the move is a catalog change once typescript-eslint and API Extractor support 7.x. Until then, contributors may use the native preview in their editor.

## 9. Quality tooling

| Area | Tool | Notes |
|---|---|---|
| Lint | ESLint flat config + typescript-eslint `strict-type-checked` + react-hooks + boundaries + our plugin (`tooling/eslint-plugin`) | Shared config in `tooling/eslint-config` |
| Format | Prettier (+ Tailwind class sorting) | Runs in the pre-commit hook on staged files |
| Unit / component tests | Vitest + Testing Library + axe | Workspace mode: one run across packages |
| E2E | Playwright | Against the playground and examples |
| Package checks | publint, Are The Types Wrong, API Extractor | `check:package` task |
| SSR import smoke test | `scripts/ssr-smoke.js` (`pnpm ssr:smoke`) | Imports each published package's built ESM and CJS entry in plain Node with throwing `window` / `document` / `navigator` / `location` getters; `loadHyper()` must resolve to `null` ([27 §9](./27-frameworks-ssr-ssg.md#9-verification-in-ci)) |
| Size | size-limit | [15 §3](./15-performance-and-bundle.md#3-size-tracking-guardrails) |
| Dead code / unused dependencies | knip | Workspace-aware |
| Git hooks | Lefthook | pre-commit: Prettier + ESLint on staged files; commit-msg: commitlint |
| Secrets / supply chain | gitleaks, `pnpm audit`, Socket, `pnpm sbom` | CI and release |

## 10. CI (GitHub Actions)

| Workflow | Repo | Trigger | Runs |
|---|---|---|---|
| `ci` | both | every PR | `pnpm install --frozen-lockfile` → Prettier, ESLint, typecheck, tests, package checks and knip. Core: `turbo … --affected` + `pnpm contract:check`. Web: builds core from source first (until it is published), then `pnpm check`, the size table (`scripts/size-report.js`) and the SSR import smoke test on Node 26 and 22.12. Later: Playwright for affected apps (web) |
| `preview` (M1) | core | every PR | Publish preview packages (pkg.pr.new) and comment the install URLs |
| `canary` (M1) | core | every merge to `main` | Publish `canary` packages for web and RN |
| `wire-sync` | core | nightly + backend release tags | Pin the latest backend release, regenerate the spec types, open a PR with the check result ([28 §7](./28-contract-evolution-and-changeability.md#7-detecting-backend-changes-early)) |
| `release` | both | merge of the Changesets release PR (publishing is off until `NPM_PUBLISH_ENABLED`, M1) | Core: publish npm packages. Web: build per environment, verify reproducibility, publish npm packages, upload the CDN artifact, start the staged rollout. Both use OIDC trusted publishing with provenance |
| `examples` | web | PR touching `packages/**` or `apps/sdk/**`; nightly | Build and test every example app ([27 §9](./27-frameworks-ssr-ssg.md#9-verification-in-ci)) |
| `compat` | web | nightly | Compatibility matrix against supported backend versions, with the latest core canary |

All third-party GitHub Actions are pinned by commit SHA (Renovate updates them).

## 11. Moving from today's setup

| Today (ReScript repos) | New |
|---|---|
| npm (`package-lock.json`) in the web repo, Yarn 1 in the RN repo | pnpm in both new repos; RN keeps its own manager and consumes npm packages |
| Shared code through a git submodule (`hyperswitch-sdk-utils`) | Versioned npm packages (`@hyperswitch/core`, `core-react`, `assets`) |
| webpack, one config with many `build:*` env scripts | Vite; environments come from one validated config input |
| Separate v1 / v2 bundles | One build; the gateway is chosen at runtime |
| Husky (web) / Lefthook (RN) | Lefthook |

## 12. Revisit triggers

| If… | Then consider |
|---|---|
| typescript-eslint and API Extractor support TypeScript 7.x | Move the catalog to TS 7 |
| tsdown reaches 1.0 and library builds become slow | tsdown for `packages/*` |
| CI time > ~15 min with remote caching | Nx with distributed task execution |
| Most changes need coordinated PRs in core and web every week | Merge core into the web repo (§3.2) |
