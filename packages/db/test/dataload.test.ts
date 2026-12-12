import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { toCsv } from '@fpa/semantic';
import {
  dataImportPayload,
  exportCsv,
  importData,
  listAuthEvents,
  loadTables,
  rowsOf,
} from '../src';
import type { Db } from '../src';
import { readFixtures } from '../src/node';
import { createTestDb } from '../src/testing';
import { join } from 'node:path';

const data = readFixtures(join(__dirname, '..', '..', '..', 'data'));
let db: Db;
let close: () => Promise<void>;
const opts = { actorId: 'tester', at: '2026-12-12T10:00:00.000Z' };
const n = async (t: string) =>
  Number(
    rowsOf<{ n: string }>(await db.execute(sql`select count(*)::text as n from ${sql.raw(t)}`))[0]
      ?.n,
  );

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  await loadTables(db, data);
});
afterAll(async () => close());

describe('data import', () => {
  it('re-loading an export of the current data changes nothing and reconciles', async () => {
    const csv = await exportCsv(db, 'fact_gl');
    const r = await importData(db, [{ table: 'fact_gl', mode: 'replace', csv }], {
      ...opts,
      dryRun: false,
    });
    expect(r.errors).toEqual([]);
    expect(r.ok && r.committed).toBe(true);
    expect(r.warnings).toEqual([]);
    expect(r.files[0]).toMatchObject({ before: data.fact_gl.length, after: data.fact_gl.length });
    expect(await n('fact_gl')).toBe(data.fact_gl.length);
    expect(await n('dim_entity')).toBe(data.dim_entity.length);
    const ev = await listAuthEvents(db, 5);
    expect(ev[0]).toMatchObject({ type: 'DATA_LOAD', actor_id: 'tester' });
  });

  it('a dry run reports the outcome and leaves the data untouched', async () => {
    const rows = data.fact_gl.slice(0, 10);
    const r = await importData(
      db,
      [{ table: 'fact_gl', mode: 'replace', csv: toCsv('fact_gl', rows) }],
      { ...opts, dryRun: true },
    );
    expect(r.ok).toBe(true);
    expect(r.committed).toBe(false);
    expect(r.files[0]).toMatchObject({ uploaded: 10, after: 10 });
    expect(r.warnings.length).toBeGreaterThan(0); // 10 ledger rows cannot reconcile with the sales lines
    expect(await n('fact_gl')).toBe(data.fact_gl.length);
  });

  it('add-or-update changes matching rows and adds new ones', async () => {
    const e = {
      entity_id: 'E-IN',
      name: 'India Manufacturing Ltd',
      country: 'IN',
      functional_currency: 'INR',
    };
    const x = {
      entity_id: 'E-AP',
      name: 'Asia Pacific',
      country: 'SG',
      functional_currency: 'USD',
    };
    const r = await importData(
      db,
      [{ table: 'dim_entity', mode: 'upsert', csv: toCsv('dim_entity', [e, x]) }],
      { ...opts, dryRun: false },
    );
    expect(r.committed).toBe(true);
    expect(r.files[0]).toMatchObject({ before: 3, after: 4 });
    const names = rowsOf<{ name: string }>(
      await db.execute(sql`select name from dim_entity where entity_id = 'E-IN'`),
    );
    expect(names[0]?.name).toBe('India Manufacturing Ltd');
  });

  it('refuses a replace that would orphan other tables, and rolls back', async () => {
    const before = await n('dim_bu');
    const r = await importData(
      db,
      [{ table: 'dim_bu', mode: 'replace', csv: 'bu_id,name\nBU-ZZ,Only one\n' }],
      { ...opts, dryRun: false },
    );
    expect(r.committed).toBe(false);
    expect(r.errors.join(' ')).toMatch(/not consistent/);
    expect(await n('dim_bu')).toBe(before);
    expect(await n('fact_gl')).toBe(data.fact_gl.length);
  });

  it('reports file problems and duplicate keys without touching the database', async () => {
    const r = await importData(
      db,
      [{ table: 'dim_bu', mode: 'upsert', csv: 'bu_id,name\nBU-A,A\nBU-A,B\nXX,C\n' }],
      { ...opts, dryRun: false },
    );
    expect(r.committed).toBe(false);
    const msgs = r.files[0]!.issues.map((i) => i.message).join(' | ');
    expect(msgs).toContain('Duplicate key');
    expect(r.files[0]!.issues.some((i) => i.line === 4)).toBe(true);
  });

  it('rejects unknown tables, modes and oversized files', async () => {
    const r1 = await importData(db, [{ table: 'users', mode: 'replace', csv: '' }], {
      ...opts,
      dryRun: true,
    });
    expect(r1.errors[0]).toContain('not one of the 19');
    const r2 = await importData(db, [{ table: 'dim_bu', mode: 'merge', csv: '' }], {
      ...opts,
      dryRun: true,
    });
    expect(r2.errors[0]).toContain('mode must be');
    const r3 = await importData(
      db,
      [{ table: 'dim_bu', mode: 'replace', csv: 'x'.repeat(3_000_001) }],
      { ...opts, dryRun: true },
    );
    expect(r3.errors[0]).toContain('larger than');
  });

  it('the endpoint handler checks the role and the body shape', async () => {
    const now = () => opts.at;
    expect(
      (await dataImportPayload(db, { dryRun: true, files: [] }, { id: 'v', role: 'VIEWER' }, now))
        .status,
    ).toBe(403);
    expect(
      (await dataImportPayload(db, { dryRun: 'yes' }, { id: 'a', role: 'ADMIN' }, now)).status,
    ).toBe(400);
    expect(
      (await dataImportPayload(db, { dryRun: true, files: [] }, { id: 'a', role: 'ADMIN' }, now))
        .status,
    ).toBe(200);
  });
});

describe('P&L what-if payload', () => {
  it('recomputes lines and profit from an edited account without storing anything', async () => {
    const { pnlWhatIfPayload } = await import('../src');
    const gl = await pnlWhatIfPayload(db, { period: '2026-11', overrides: { '5000': 0 } });
    expect(gl.status).toBe(200);
    const r = gl.body as {
      before: { pnl: { operatingProfit: { actual: number } } };
      after: { pnl: { operatingProfit: { actual: number } } };
      changed: Array<{ before: number; after: number }>;
    };
    const c = r.changed[0]!;
    expect(r.after.pnl.operatingProfit.actual - r.before.pnl.operatingProfit.actual).toBe(
      c.before - c.after,
    );
    const again = await pnlWhatIfPayload(db, { period: '2026-11', overrides: {} });
    expect((again.body as typeof r).after.pnl.operatingProfit.actual).toBe(
      r.before.pnl.operatingProfit.actual,
    );
  });
  it('rejects bad input', async () => {
    const { pnlWhatIfPayload } = await import('../src');
    expect((await pnlWhatIfPayload(db, { period: 'x', overrides: {} })).status).toBe(400);
    expect(
      (await pnlWhatIfPayload(db, { period: '2026-11', overrides: { '5000': 1.5 } })).status,
    ).toBe(400);
    expect(
      (await pnlWhatIfPayload(db, { period: '2026-11', overrides: { '9999': 5 } })).status,
    ).toBe(400);
    expect((await pnlWhatIfPayload(db, { period: '2030-01', overrides: {} })).status).toBe(404);
  });
});
