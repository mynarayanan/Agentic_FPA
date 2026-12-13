# Changelog

## Unreleased

- Forecast: independent run-rate baseline for the months still to come (FCS-BSL-001): same month last year times this year's run-rate, with a range from the last three months, set against the submitted forecast month by month. Labelled as a cross-check built from revenue history only. The forecast assistant agent now reports it.
- Actions: one list instead of a summary table plus repeated detail panels. Each recommendation opens to show the steps from proposed amount to in-year profit, evidence, approval history and approval buttons. Source labels no longer show table names or doubled brackets.
- Variance: revenue tree now drills entity, business unit, then product (`sku_cells` in the bridge; products add to their cell exactly).
- Assistant and agent view: a supervisor routes each question by fixed keyword rules (no model) to up to two of five specialist agents (variance, forecast, scenario, corrective actions, audit). Each answer is built from an engine fact sheet and passes the same number guard; the screen shows which agent answered, its steps, and its evidence. Questions are no longer limited to predefined prompts. Percentages typed in a what-if question are used; otherwise the Forecast screen example is run and says so.
- Data screen: templates, current-data export, validated all-or-nothing upload (add or update, or replace), reconciliation warnings, `DATA_LOAD` log entries, new `load_data` capability.
- Cockpit: coloured icons, a list of favourable items; numbered recommendations; internal reference codes removed from people-facing text.
- Variance: P&L as an expandable tree with editable account actuals (engine recalculation, optional guarded explanation), entity then business unit table, cost accounts top five with show-all; duplicate explanation removed. Forecast: numeric box beside each what-if slider.

## [Unreleased]

### Sprint 7 - authentication and permissions

- `@fpa/auth`: scrypt password hashing, password policy, hashed session tokens with idle and absolute expiry, per-account lockout (attempts during a lock do not extend it), role capabilities, cookie, safe-redirect and same-origin (CSRF) helpers.
- Accounts, sessions and an append-only security log (migrations 0003, 0004). Sign-in gives one generic failure message and equalised timing for unknown, inactive, locked and wrong-password cases; attempted usernames are never logged.
- Approval endpoints take the actor from the session; a body naming an actor is refused. Roles gate generate, validate, authorise, reject, modify, AI wording and user management. Administrators hold no approval authority.
- Every screen and API except `/login` and `/api/health` requires sign-in; writes also require same-origin JSON.
- New screens: sign-in, change password (forced after a temporary password), Users administration with the security log. Safeguards: no self-demotion, never remove the last administrator.
- Removed the shared `API_WRITE_TOKEN` and the token field. `pnpm auth:create-user` creates accounts; `pnpm dev:db` seeds one demo account per role.
- Security headers on every response.

### UI restyle

- New application shell modelled on the Integration Centre reference: navy sidebar with icon navigation, white header with breadcrumb label and demo marker, card-based canvas.
- Cockpit: numbered "what to look at first" list beside a readiness card (approvals progress bar, data, forecast reconciliation, audit log, AI writer status).
- KPI cards gain icons; section headings gain small-caps labels; charts are drawn at their displayed size so their text is legible; bridge charts sit beside their tables.
- Tests for the shell, the new components and the readiness card (67 web tests).

### Sprint 6 - the five screens

- Screens: cockpit, variance investigation, forecast intelligence, corrective actions, finance assistant (`docs/ui.md`).
- Engine 0.5.0: `compareForecasts` (FCS-CMP-001) reconciles forecast drivers month by month; `runScenario` (SCN-WHI-001) powers the what-if.
- Narrative: questions are routed by topic; unanswerable ones point to the right screen; questions are treated as untrusted text and injection attempts cannot introduce numbers.
- API: `/api/forecast`, `/api/scenario`, `/api/assistant`. AI wording on `/api/narrative` and `/api/assistant` now requires the access token.
- `pnpm dev:db` runs the app locally on an in-memory Postgres with the fixtures. The app uses a normal Postgres connection for any non-Neon database.
- Accessibility: every table has a caption and every chart a text label (found and fixed by tests); verdicts are never colour-only.

### Sprint 5 - corrective actions, approvals, audit

- Engine 0.4.0: `assessActions` (ACT-IMP-001) nets overlaps, confidence, phasing and cost: the 14.3 Cr headline becomes 3.5 Cr in-year profit covering half the 7 Cr gap.
- `@fpa/audit`: pure approval state machine (three levels, segregation of duties, delegation limit, mandatory justification), SHA-256 hash-chained log, replay verification. 100% coverage, property-tested.
- `@fpa/db`: `recommendation` and `approval_event` tables; Postgres triggers make the log append-only; evidence queries; transactional event recording; audit verification; developer-only reset.
- API: `GET /api/recommendations`, `POST /api/recommendations/generate`, `GET /api/recommendations/:id`, `POST /api/recommendations/:id/events`, `GET /api/audit/verify`. Writes require `API_WRITE_TOKEN`.
- CLI: `pnpm db:verify` also checks the audit log.

### Sprint 4 - narrative layer

- `@fpa/narrative`: closed fact sheet, placeholder rendering, number-guard, one corrective retry, guarded template fallback, Anthropic client, `eval:live` script.
- Engine 0.3.0: `buildVarianceReport` (pure report assembly); the database layer now uses it.
- `GET /api/narrative?period=&entity=` returns a guarded narrative with facts and calc references; works without an API key (template).
- Property tests found and fixed two bugs: zero-variance template citation, and year-like amounts being ignored by the guard.

### Sprint 3 - database and loader

- `@fpa/db`: Drizzle schema for 19 tables with PK/FK constraints, generated SQL migration, all-or-nothing loader, 30+ post-load reconciliation checks, CLI (`db:migrate`, `db:load`, `db:verify`).
- `GET /api/variance?period=&entity=` serves engine results from the database.
- Engine 0.2.1: `bridgeForEntity` makes entity drill-downs slices of the group bridge so volume and mix add up (assumption A14).
- CI fails on schema changes without a migration.

### Sprint 2 - variance engine

- Engine 0.2.0: VAR-REV-002 revenue bridge, VAR-PNL-001 operating profit, VAR-OPX-001 variance by account, ALC-INT-001 allocation.
- Golden tests recompute the November 2026 scenario from the committed CSVs and match every planted entity x BU x driver row.
- `@fpa/semantic` gains a typed CSV parser; the generator shares the engine's allocation.
- Methodology v0.1 accepted as drafted for the POC.

### Added

- Sprint 0: monorepo (pnpm), CI, engine with VAR-REV-001 and VAR-FAV-001, semantic Zod schemas, web smoke page.
- Synthetic FP&A dataset v1.0.0 (19 tables, FY27) with golden values and integrity tests.
