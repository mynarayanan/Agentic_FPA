# The five screens

| Screen                 | Path         | What it answers                                                 | Where the numbers come from                                                                                                                                             |
| ---------------------- | ------------ | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finance cockpit        | `/`          | How are we doing, and what needs attention?                     | Variance report, forecast comparison, recommendations, audit check                                                                                                      |
| Variance investigation | `/variance`  | Why is a line off budget, and is it recurring?                  | P&L variance, revenue bridge (timing, price, volume, mix), account variances, monthly overrun trend                                                                     |
| Forecast intelligence  | `/forecast`  | What changed in the forecast, and what if conditions get worse? | Forecast comparison (FCS-CMP-001), what-if model (SCN-WHI-001)                                                                                                          |
| Corrective actions     | `/actions`   | What should we do, what is it worth, who has approved it?       | Impact assessment (ACT-IMP-001), approval log                                                                                                                           |
| Finance assistant      | `/assistant` | Plain-language questions about the period                       | A supervisor routes the question to up to two specialist agents (variance, forecast, scenario, actions, audit); each answers from engine figures through the same guard |

Period and entity selections are plain form fields, so they work without JavaScript and appear in the URL.

## Look and feel

The shell follows the Integration Centre reference design: a deep-navy sidebar (brand block, "Workspace" label, icon navigation with a blue accent on the active item, release note at the foot), a white header with a small-caps platform label, the current screen name and a "Demo environment" marker, and a light canvas of white cards with 14px corners. Section labels are small-caps blue, KPI cards carry a top-right outline icon, and lists use numbered circles with a status on the right. Icons are inline SVG (no icon library). Below 980px the sidebar becomes a top strip. Colours switch to a dark scheme with the operating system setting; the sidebar stays navy.

Screenshots of every screen are in `docs/screenshots/`.

## Design rules

1. **The UI never calculates.** Every figure is formatted from an engine result. The only arithmetic in the web app is summing stored per-action assessments and formatting.
2. **Meaning is never colour alone.** Every verdict is also a word (Adverse, Favourable, Reduced), and every chart has a data table beside it.
3. **Charts say when the axis is cut.** Waterfalls and lines that do not start at zero state it under the chart.
4. **AI is optional and visible.** Narratives are rule-based by default; an AI rewrite is limited to finance roles, is validated by the guard, and its status is shown.
5. **Provenance on every screen:** the calculation ids and versions behind the numbers.

## Running locally without Neon

```bash
pnpm install
pnpm dev:db                                   # terminal 1: in-memory Postgres with the fixtures loaded
# terminal 2 (PowerShell: set the variables with $env:NAME = "value")
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres PG_POOL_MAX=1 pnpm --filter @fpa/web dev
```

The dev database is rebuilt on every start. `PG_POOL_MAX=1` is needed because the dev server accepts one connection at a time.

## Signing in

Every screen and API (except `/api/health` and `/login`) requires an account. `pnpm dev:db` creates demo accounts with the public password `demo-password-2026`: `rita` (finance manager), `vera` (finance business partner), `carl` (controller), `cleo` (CFO), `viv` (viewer) and `ada` (administrator). On a deployed database, create the first administrator with `pnpm auth:create-user`, then add people from the Users screen. See `docs/runbook-auth.md`.

What each role sees follows the permission table in `docs/runbook-auth.md`. The screens only _offer_ what a role may do; the server checks every action again.

## Variance screen: hierarchy and editing

- **Profit and loss** is a tree: each line opens into its accounts (Expand all / Collapse all). Parents are the engine's totals; the accounts under them add up to the line.
- **Edit actuals to test an idea** turns each account's actual into a box (in crore). Changes are sent to `POST /api/pnl-whatif`, the engine recomputes the lines and operating profit, and a table shows exactly what changed. _Explain this in words_ produces the usual guarded narrative for the edited P&L (AI-written for roles allowed to use AI, rule-based otherwise). Nothing is saved.
- **Where it happened** is entity, then business unit, then product (units versus budget, timing, price, volume, mix, total) with a group total underneath.
- **Cost accounts** show the five largest variances and a button for the rest.

## Actions screen

One list. Each recommendation is a row (title, owner, proposed amount, net in-year profit, status and who it waits for). Opening a row shows the six steps from proposed amount to in-year profit, things to know, evidence, approval history and the approval buttons. Nothing is shown twice.

## Forecast screen: months still to come

Below the version chart, an _Independent check_ shows a run-rate baseline for each remaining month beside the submitted forecast, with a low-to-high range and a within / below / above flag. The text on the screen says what it is and what it ignores. The forecast assistant agent quotes the same figures.
