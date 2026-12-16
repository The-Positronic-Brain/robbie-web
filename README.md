# robbie-web

Robbie web and desktop clients. Part of [Robbie](https://github.com/The-Positronic-Brain/robbie), an open, self-hostable second brain.

The browser app (`apps/web`), the Tauri desktop app (`apps/desktop`) and the shared UI kit (`packages/ui`).

- **Stack:** TypeScript, pnpm, Tauri (Rust).
- **Contract with the core:** Consumes `@robbie/contracts` and `@robbie/sdk` as published packages, pinned by version.
- **Core, architecture and decisions:** [https://github.com/The-Positronic-Brain/robbie](https://github.com/The-Positronic-Brain/robbie) (ADRs, threat model, API docs).

Status: scaffold. The code moves here from `apps/` in the core repository; until then the core
repository is authoritative.

## Security

Report vulnerabilities as described in the core repository's
[SECURITY.md](https://github.com/The-Positronic-Brain/robbie/blob/main/SECURITY.md). Never commit secrets, signing keys or `.env` files.

## Licence

AGPL-3.0, as the core repository. See `LICENSE`.
