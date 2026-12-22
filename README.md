# robbie-web

The web workspace and the desktop app for [Robbie](https://github.com/The-Positronic-Brain/robbie),
a self-hostable second brain. Both are clients of your own **Brain Server**; neither holds data
the server does not.

| Path           | What                                                                                                |
| -------------- | --------------------------------------------------------------------------------------------------- |
| `apps/web`     | The browser workspace: missions, review queue, search, graph, entities, audit, voice and text notes |
| `apps/desktop` | A [Tauri](https://tauri.app) app: the same workspace plus a bridge to this computer                 |
| `packages/ui`  | `@robbie-brain/ui`, the shared surface: standing, the rail, the views (not published)               |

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
pnpm --filter @robbie-brain/desktop test:e2e     # 55 interface tests against the production bundle
pnpm test:desktop                                # the Rust bridge tests plus the interface tests
```

## Graph

**Graph** (`/graph`) draws what is believed now: accepted claims, the notes they rest on, their
missions and the people, places and projects they name. It opens on a small map (the busiest
missions and entities with their best-connected neighbours, or the whole graph when it is
small) and opens up point by point: a `+N` badge on a point counts the neighbours it is keeping
back, a click on it opens them, a double-click focuses on a point and its neighbourhood, and the
breadcrumb goes back. Points differ by shape and lucide icon as well as colour (claim, note or
file, mission, and person, organisation, project or place); a claim's standing is an outline
(solid held, warning ring in doubt, double red ring contested, dashed proposed, faded
withdrawn); each kind of line has its own dash pattern and arrowhead, and contradictions are
thick, red and carry crossed swords. Search, filter chips, a legend, a side panel with the
evidence and the review actions, zoom controls, keyboard navigation and a text list of every
point are all there so the picture is never the only way in. It is one canvas renderer in
`packages/ui/src/graph`, shared by the web and desktop apps; its pure logic (encoding,
filters, expansion, search, layout) is covered by `pnpm test`.

## Entities

**Entities** (`/entities`, next to Graph) lists the people, places, projects, companies and groups
that your claims name, with their kind, how many claims mention them and their other names,
and a filter over all of those names. Each can be renamed, given another name, merged into
another entity of the same organization (after a confirmation that says which name stays), or have one
of its other names separated again. When a rename or a new name collides with an existing
entity, the server's 409 turns into an offer to merge the two instead of a dead end. Selecting
an entity in the Graph links straight to it. Every change is reversible and is sent with one
command id per action, reused if the same action is retried. The interface tests run it against
a stateful stub of these endpoints.

"Find names in older claims" asks the server to look for names in claims that have none yet,
including names added since as another name. It runs in the background, creates and changes no
claim, and says how many claims it queued (or that there was nothing to queue); "Refresh list"
shows the result once a worker has finished. It only sends organizations the session can write to.

The web end-to-end suite skips itself without a live Brain Server; CI runs the build and the
desktop suite.

## Deleting a note

"Delete note", at the end of an open note, erases its recording and text for good after saying
what goes with it. There is no undo. Backups of the server keep the note until they expire.

## Security

Report vulnerabilities as described in the core repository's
[SECURITY.md](https://github.com/The-Positronic-Brain/robbie/blob/main/SECURITY.md). The desktop
bridge is the security boundary of this repository (path containment, per-folder grants, no
credentialed requests to other hosts): see
[ADR 0016](https://github.com/The-Positronic-Brain/robbie/blob/main/adr/0016-desktop-local-bridge.md).

## Licence

AGPL-3.0-or-later. See `LICENSE`.
