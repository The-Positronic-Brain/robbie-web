# robbie-web

The web workspace and the desktop app for [Robbie](https://github.com/The-Positronic-Brain/robbie),
a self-hostable second brain. Both are clients of your own **Brain Server**; neither holds data
the server does not.

| Path           | What                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------- |
| `apps/web`     | The browser workspace: missions, review queue, search, graph, audit, voice and text notes |
| `apps/desktop` | A [Tauri](https://tauri.app) app: the same workspace plus a bridge to this computer       |
| `packages/ui`  | `@robbie-brain/ui`, the shared surface: standing, the rail, the views (not published)     |

## How it relates to the core

This repository talks to the Brain Server only through its published API contract. It depends on
[`@robbie-brain/contracts`](https://www.npmjs.com/package/@robbie-brain/contracts) and
[`@robbie-brain/sdk`](https://www.npmjs.com/package/@robbie-brain/sdk) from npm, pinned by
version; architecture decisions, the threat model and the server live in
[the core repository](https://github.com/The-Positronic-Brain/robbie).

## Develop

Node 24 (`.nvmrc`) and pnpm 11.15.0 (`packageManager`). Start a Brain Server first, as described
in the core repository, then:

```bash
pnpm install
pnpm dev:web            # the browser workspace on :5173
pnpm dev:desktop        # a Tauri window (needs the Rust toolchain; see apps/desktop/BUILDING.md)
```

## Check

```bash
pnpm format:check && pnpm lint && pnpm typecheck
pnpm build
pnpm --filter @robbie-brain/desktop test:e2e     # 21 interface tests against the production bundle
pnpm test:desktop                                # the Rust bridge tests plus the interface tests
```

The web end-to-end suite skips itself without a live Brain Server; CI runs the build and the
desktop suite.

## Security

Report vulnerabilities as described in the core repository's
[SECURITY.md](https://github.com/The-Positronic-Brain/robbie/blob/main/SECURITY.md). The desktop
bridge is the security boundary of this repository (path containment, per-folder grants, no
credentialed requests to other hosts): see
[ADR 0016](https://github.com/The-Positronic-Brain/robbie/blob/main/adr/0016-desktop-local-bridge.md).

## Licence

AGPL-3.0-or-later. See `LICENSE`.
