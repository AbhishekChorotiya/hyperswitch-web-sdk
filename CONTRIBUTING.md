# Contributing

1. Install Node 26 and pnpm 12 (or let pnpm download them: both are pinned in `package.json`).
2. Clone [`hyperswitch-sdk-core`](https://github.com/AbhishekChorotiya/hyperswitch-sdk-core) next to this repo and run `pnpm install && pnpm build` there.
3. Here: `pnpm install`, then `pnpm build` and `pnpm check`. The workspace already links the sibling core checkout (`pnpm link:core`).
4. `pnpm dev` starts the SDK origin and the playground.
5. Follow [AGENTS.md](./AGENTS.md) and the [design docs](./docs/README.md).
6. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) (checked by a git hook).
7. If your change affects a published package, run `pnpm changeset` and commit the generated file.
