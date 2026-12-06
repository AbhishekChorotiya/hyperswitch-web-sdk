# Hyperswitch Web SDK (TypeScript)

A new client-side payments SDK for [Hyperswitch](https://github.com/juspay/hyperswitch), written in TypeScript and designed from first principles.

> **Status:** design phase. No code yet. Start with the [design docs](./docs/README.md).

## What is here

| Path | Contents |
|---|---|
| [`docs/`](./docs/README.md) | Design docs: architecture, merchant API, iframe protocol, backend contracts, security, forms, headless, tech stack, toolchain |

Planned layout ([docs/29](./docs/29-repository-build-and-toolchain.md)):

```
apps/sdk          CDN artifact: loader (hyper.js), controller, elements, overlay
apps/playground   demo merchant + mock backend
packages/         @hyperswitch/hyper-js, @hyperswitch/react, vue, angular, svelte
examples/         Next.js, React Router, Vite, Nuxt, SvelteKit, Angular, Astro, plain HTML
tooling/          tsconfig, ESLint, Vite presets
```

## Related repositories

- [`hyperswitch-sdk-core`](https://github.com/AbhishekChorotiya/hyperswitch-sdk-core): platform-neutral packages shared with React Native (`@hyperswitch/core`, `core-react`, `assets`, `wire`).
- [`juspay/hyperswitch`](https://github.com/juspay/hyperswitch): the backend (fixed contract).
- [`juspay/hyperswitch-web`](https://github.com/juspay/hyperswitch-web): the existing ReScript SDK (capability reference only).

## License

[Apache-2.0](./LICENSE)
