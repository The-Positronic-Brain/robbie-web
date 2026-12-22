# Robbie Web

The browser workspace (spec §2.4, Epic K01–K03). React + TypeScript, built with Vite.

## Running it

```bash
# Against the compose stack
# start your Brain Server first (see the core repository), then:
open http://localhost:8081

# Or with hot reload, proxying /v1 to the Brain Server
pnpm dev
```

Sign in with a username and password, or choose a password with the setup code an administrator
gave you (core ADR 0026). The server address is the one the page is served from. Pasting a token
from `pnpm dev:token alice` remains as a developer option.

Owners and admins of the installation manage accounts under **People**; that gives no access to
anybody's Personal notes. **Organizations** holds what is Personal and the shared organizations (a
household, a company, a club; a _space_ in the API), where you invite people by username.

**Pair a device**, under My account, shows a QR code and the same code as text for five minutes.
The QR carries the address this client talks to, so there is none for `localhost`.

## The standing rail

The one thing to understand before reading the code. A claim in this system has two
independent axes: whether it is **believed**, and whether it has been **examined** since the
premises beneath it last moved (ADR 0012). A claim can be believed and unexamined at once, so
a binary badge would misrepresent the model.

Standing is therefore carried by a rail down the left edge of every statement, defined once in
`styles.css` and derived once in `lib/standing.ts`:

| Standing       | Rail               | Means                                               |
| -------------- | ------------------ | --------------------------------------------------- |
| Held           | solid cyan         | Accepted, nothing outstanding                       |
| Held, in doubt | cyan + gold dashes | Still the best answer; a premise beneath it changed |
| Proposed       | hollow outline     | Suggested, nothing relies on it                     |
| Contradicted   | split rail         | Conflicts with another held claim                   |
| Withdrawn      | muted, struck      | Kept for the record, not used                       |

Nothing else in the app decides standing independently. If you are adding a surface that shows
claims, use `<Claim>` and it will be consistent for free.

## Tests

```bash
pnpm exec playwright install chromium
# Accounts, organizations, graph and pairing, against stubbed responses. No Brain Server needed.
pnpm test:e2e:accounts
# Smoke tests against a real Brain Server. ROBBIE_TOKEN comes from `pnpm -s dev:token alice`,
# run in your checkout of the core repository; without it they are skipped.
ROBBIE_TOKEN=<token> ROBBIE_ORGANIZATION_ID=<org-uuid> pnpm test:e2e
```

## Not built yet

Team administration (§2.4).
