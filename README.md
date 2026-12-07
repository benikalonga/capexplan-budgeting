# Capexplan

**Offline-first capital expenditure and headcount budgeting.** Cost-centre planners raise capex
requests and plan positions on a laptop or tablet, even with no connection. Reviewers score each request
against weighted criteria, the CFO approves within the cost-centre **envelope**, and the server turns
every approved project into a **depreciation schedule** and every position into a **loaded payroll
cost** for the fiscal year. Months can be **locked** once the plan is final.

![stack](https://img.shields.io/badge/stack-TypeScript%20·%20React%20·%20Node.js%20·%20MariaDB-0f766e)
![offline](https://img.shields.io/badge/offline--first-PWA-14b8a6)
![license](https://img.shields.io/badge/license-MIT-blue)

## Features

### Capex pipeline
* Requests carry a code, category, cost, salvage value, useful life, in-service month and expected
  monthly benefit; the app shows the **payback period** as you type.
* **Weighted scorecards**: each `REVIEWER` rates *strategic fit*, *financial return*, *risk reduction*
  and *urgency* from 1 to 5. Ratings are averaged across reviewers and weighted 35/30/20/15 into a
  0–100 score. Nobody can score their own request.
* The pipeline is **ranked by score**. The `CFO` approves, rejects (a reason is required) or defers.
* Approval is refused when the request would push approved capex past the cost-centre envelope.

### Headcount plan
* Plan positions by role code, grade, monthly salary, start month and optional end month.
* The month grid shows the **loaded cost** (salary + employer on-costs in basis points) and the FTE
  count for each month of the fiscal year.
* A new position is refused when it would exceed the cost-centre **payroll envelope**.

### Depreciation (online)
* Straight-line monthly charges from the in-service month to the salvage value; rounding cents are
  spread so the charges always add up exactly.
* Year view per project, with the approved total and the open pipeline shown separately. Printable.

### Period locks
* The `CFO` locks months in order. A locked month accepts no new request or position starting in it,
  and positions starting in it can no longer be cancelled.

## Roles and scope

| Role | Can |
| --- | --- |
| `PLANNER` | propose capex requests and plan / cancel positions for the cost centres in the device scope |
| `REVIEWER` | submit or revise a scorecard on open requests |
| `CFO` | approve, reject or defer requests, lock periods; sees every cost centre |

The device **sync scope** is a list of cost-centre codes (`CC_100,CC_200`).

## Domain commands

| Command | Rules enforced server-side |
| --- | --- |
| `project.propose` | scoped cost centre, in-service month inside the fiscal year and not locked, salvage ≤ cost |
| `project.score` | `REVIEWER`, open request, not your own, one scorecard per reviewer (revisable) |
| `project.decide` | `CFO`, open request, scored before approval, fits the capex envelope, reason on rejection |
| `position.plan` | scoped cost centre, start month not locked, falls in the fiscal year, fits the payroll envelope |
| `position.cancel` | scoped cost centre, still planned, start month not locked |
| `period.lock` | `CFO`, months locked strictly in order |

## Data model (MariaDB)

| Table | Purpose |
| --- | --- |
| `cost_centres` | code, placeholder label, fiscal year, capex and payroll envelopes, on-cost rate |
| `capex_projects` | requests with cost, salvage, life, in-service month, status and weighted score |
| `capex_reviews` | one JSON scorecard per reviewer and project |
| `positions` | planned positions with grade, salary and start / end month |
| `period_locks` | locked months with who locked them |
| `sync_mutations`, `sync_change_log` | exactly-once command log and the change feed devices pull |

## Architecture

```
apps/
  web/      React 18 + Vite PWA (TypeScript). Dexie (IndexedDB) holds every synced row and the outbox.
  server/   Node.js 20 + Express API (TypeScript). MariaDB through the official `mariadb` driver.
packages/
  shared/   Domain rules, validation schemas (zod) and money helpers used by both sides, with unit tests.
```

### Offline-first sync

1. **Every write is a command.** The app never edits server rows directly. It writes an optimistic
   local row (flagged *pending sync*) and appends a command with a client-generated `mutationId` to an
   IndexedDB **outbox**, in the same local transaction.
2. **Push.** When the device is online the outbox is sent in order to `POST /api/sync/push`. Each
   command runs in its own MariaDB transaction and is recorded in `sync_mutations`, so a replayed
   command returns its first result: commands are applied **exactly once**.
3. **Validate on the server.** Business rules are enforced against authoritative data. A broken rule
   rejects the command; the device shows it under *Sync issues* where it can be retried or discarded
   (discarding also removes the optimistic row).
4. **Pull.** Applied commands append row snapshots to `sync_change_log`. Devices pull them incrementally
   by sequence number (`GET /api/sync/pull?since=`), filtered by the device's **sync scope**.
5. **Background loop.** Sync runs on start, when the network returns, when the app becomes visible and
   every 15 seconds, with exponential back-off on failure. The service worker caches the app shell only;
   API data never goes through the HTTP cache.

Reports marked *online* in the app are computed by the server and need a connection; every other
screen reads IndexedDB and works offline.

## Getting started

Requirements: **Node.js 20.11+** and **MariaDB 10.6+** running locally or on your network. No Docker needed.

```bash
npm install
cp apps/server/.env.example apps/server/.env   # then replace every CAPITALISED placeholder
npm run db:migrate                              # creates the database and applies migrations/
npm run db:seed                                 # optional demo reference data (codes only)
npm run dev                                     # API on :4000, PWA on :5173 (proxied /api)
```

Open `http://localhost:5173`, then use **Settings** to choose the operator code, roles and sync scope
of this device. Install the app from the browser menu to use it as a standalone PWA.

| Script | What it does |
| --- | --- |
| `npm run dev` | API (tsx watch) and web (Vite) together |
| `npm run build` | Production build of the API (`apps/server/dist`) and the PWA (`apps/web/dist`) |
| `npm run typecheck` | Strict TypeScript check of every workspace |
| `npm test` | Unit tests of the shared domain rules (Vitest) |
| `npm run db:migrate` / `db:seed` | Apply SQL migrations / load demo reference data |

## Configuration

All configuration lives in `apps/server/.env` (see `.env.example`). Every value in the example is a
`CAPITALISED_PLACEHOLDER`; nothing real is committed.

| Variable | Meaning |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MariaDB connection |
| `CORS_ORIGIN` | Comma separated list of allowed browser origins |
| `ORG_NAME`, `ORG_CONTACT` | Placeholders printed on documents |

## Security and privacy

* **No personal data.** People, sites and counterparties are identified by opaque codes
  (`USER_001`, `SITE_001`…). Names, addresses, phone numbers and e-mails are deliberately not modelled;
  labels in the seed are `CAPITALISED_PLACEHOLDERS`.
* **No passwords or API keys.** The API expects an identity-aware proxy (OIDC, mTLS…) in front of it
  that injects verified `X-Actor-Id`, `X-Actor-Roles` and `X-Sync-Scope` headers. The headers set by the
  Settings screen are for local development only. Never expose the API directly.
* Every command is validated with zod and by server-side rules, runs in a transaction, and is
  audit-logged with actor, device and result in `sync_mutations`.

## License

[MIT](LICENSE): free to use, modify and distribute.
