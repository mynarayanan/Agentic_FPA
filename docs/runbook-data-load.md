# Runbook: loading and updating data

Screen: **Data** (sidebar). Available to finance managers, the controller, the CFO and administrators (`load_data`).

## What you can load

Any of the 19 tables. The Data screen lists each with a purpose, a column guide, an **Empty** template and a **Current data** export.
Tables marked _needed_ (entities, business units, accounts, periods, versions, general ledger) must never end up empty.

## Steps

1. Download **Current data** for the table (best way to see the exact format) or the **Empty** template.
2. Edit in Excel or any editor and save as CSV (UTF-8). Amounts are whole rupees, no commas or currency signs. Empty cell = no value (only where the column guide says "may be empty").
3. Choose the file, pick a mode, press **Check files**:
   - **Add or update**: rows with a matching key are changed, new keys are added, nothing else is touched.
   - **Replace table**: the table becomes exactly your file.
4. Fix any problems listed by line, then press **Load**.

## Guarantees

- The check is a full dry run inside a transaction that is rolled back. Load repeats it and commits only if everything passes.
- All-or-nothing. A failure (bad format, duplicate key, a row that other tables still refer to) changes nothing.
- Each committed load is written to the append-only security log (type `DATA_LOAD`, user, tables, row counts before and after).
- Reconciliation differences (sales lines, expense transactions, headcount, supplier spend and the forecast bridge against the ledger) are shown as warnings and do not block the load.
- A file larger than 3 MB is refused: split it, or use `pnpm db:load` for a full reload from the repository fixtures.

## Limits (be aware)

- Version ids must be the five the engine knows (`BUD_FY27`, `ACT_FY27`, `FC_FY27_OCT`, `FC_FY27_NOV`, `ACT_FY26`) and the reconciliation checks look at November 2026. Other fiscal years need engine changes first.
- Approvals already filed keep their figures as recorded at the time; regenerate recommendations after changing data.
- Never load real company data into a shared POC database without the owner's approval.
