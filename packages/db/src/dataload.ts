import { can } from '@fpa/auth';
import type { UserRole } from '@fpa/auth';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { TABLE_NAMES, parseUpload, toCsv } from '@fpa/semantic';
import type { RowIssue, TableName } from '@fpa/semantic';
import type { Db } from './client';
import { replaceAll } from './loader';
import type { Row, TableData } from './loader';
import { LOAD_ORDER, TABLES, authEvent } from './schema';
import { reconciliationChecks } from './verify';
import type { Check } from './verify';

export type LoadMode = 'replace' | 'upsert';
export interface Upload {
  table: string;
  mode: string;
  csv: string;
}
export const MAX_CSV_BYTES = 3_000_000;
/** Without these the report screens have nothing to show. */
const MUST_HAVE: TableName[] = [
  'dim_entity',
  'dim_bu',
  'dim_account',
  'dim_period',
  'dim_version',
  'fact_gl',
];

export interface FileReport {
  table: string;
  mode: LoadMode;
  uploaded: number;
  before: number;
  after: number;
  issues: RowIssue[];
  truncated: boolean;
}
export interface ImportReport {
  ok: boolean;
  committed: boolean;
  dryRun: boolean;
  files: FileReport[];
  /** Problems that stop the load. */
  errors: string[];
  /** Reconciliation differences. They do not stop the load but need a look. */
  warnings: Check[];
}

const isTable = (t: string): t is TableName => (TABLE_NAMES as string[]).includes(t);

export async function readAll(db: Db): Promise<TableData> {
  const out = {} as TableData;
  for (const name of LOAD_ORDER) out[name] = (await db.select().from(TABLES[name])) as Row[];
  return out;
}
export async function exportCsv(db: Db, table: TableName): Promise<string> {
  const rows = (await db.select().from(TABLES[table])) as Row[];
  return toCsv(table, rows);
}

function keyColumns(table: TableName): string[] {
  const cfg = getTableConfig(TABLES[table]);
  const composite = cfg.primaryKeys[0]?.columns.map((c) => c.name);
  return composite ?? cfg.columns.filter((c) => c.primary).map((c) => c.name);
}
const keyOf = (r: Row, cols: string[]): string => cols.map((c) => String(r[c])).join(' | ');

/** Database errors, reduced to the sentence that helps (never the SQL or bound values). */
export function dbMessage(err: unknown): string {
  const e = ((err as { cause?: unknown })?.cause ?? err) as {
    detail?: string;
    message?: string;
    code?: string;
  };
  const text = e.detail ?? e.message ?? 'database error';
  return text.split('\n')[0]!.slice(0, 300);
}

class Rollback extends Error {
  constructor(readonly report: ImportReport) {
    super('rollback');
  }
}

export async function importData(
  db: Db,
  uploads: Upload[],
  opts: { dryRun: boolean; actorId: string; at: string },
): Promise<ImportReport> {
  const report: ImportReport = {
    ok: false,
    committed: false,
    dryRun: opts.dryRun,
    files: [],
    errors: [],
    warnings: [],
  };
  if (uploads.length === 0) {
    report.errors.push('Choose at least one file.');
    return report;
  }
  const seen = new Set<string>();
  const parsed = new Map<TableName, { mode: LoadMode; rows: Row[] }>();
  for (const u of uploads) {
    if (!isTable(u.table)) {
      report.errors.push(`"${u.table}" is not one of the 19 tables.`);
      continue;
    }
    if (seen.has(u.table)) {
      report.errors.push(`${u.table} was chosen twice.`);
      continue;
    }
    seen.add(u.table);
    const mode: LoadMode = u.mode === 'upsert' ? 'upsert' : 'replace';
    if (u.mode !== 'upsert' && u.mode !== 'replace') {
      report.errors.push(`${u.table}: mode must be replace or upsert.`);
      continue;
    }
    if (typeof u.csv !== 'string' || Buffer.byteLength(u.csv) > MAX_CSV_BYTES) {
      report.errors.push(
        `${u.table}: the file is larger than ${MAX_CSV_BYTES / 1_000_000} MB. Split it, or load it with the command line.`,
      );
      continue;
    }
    const p = parseUpload(u.table, u.csv);
    const file: FileReport = {
      table: u.table,
      mode,
      uploaded: p.rows.length,
      before: 0,
      after: 0,
      issues: [...p.issues],
      truncated: p.truncated,
    };
    const cols = keyColumns(u.table);
    const firstSeen = new Map<string, number>();
    p.rows.forEach((r, i) => {
      const k = keyOf(r, cols);
      const prev = firstSeen.get(k);
      if (prev !== undefined)
        file.issues.push({
          line: 0,
          message: `Duplicate key (${cols.join(', ')}) = (${k}) in data rows ${prev + 1} and ${i + 1}.`,
        });
      else firstSeen.set(k, i);
    });
    report.files.push(file);
    if (file.issues.length === 0) parsed.set(u.table, { mode, rows: p.rows as Row[] });
  }
  if (report.errors.length > 0 || report.files.some((f) => f.issues.length > 0)) {
    if (report.files.some((f) => f.issues.length > 0))
      report.errors.push('Fix the problems listed under each file. Nothing was changed.');
    return report;
  }

  try {
    await db.transaction(async (tx) => {
      const current = await readAll(tx as unknown as Db);
      const merged = { ...current } as TableData;
      for (const [table, { mode, rows }] of parsed) {
        const f = report.files.find((x) => x.table === table)!;
        f.before = current[table].length;
        if (mode === 'replace') merged[table] = rows;
        else {
          const cols = keyColumns(table);
          const map = new Map(current[table].map((r) => [keyOf(r, cols), r] as const));
          for (const r of rows) map.set(keyOf(r, cols), r);
          merged[table] = [...map.values()];
        }
        f.after = merged[table].length;
      }
      try {
        await replaceAll(tx, merged);
      } catch (err) {
        report.errors.push(
          `The data is not consistent with the rest of the tables: ${dbMessage(err)}`,
        );
        throw new Rollback(report);
      }
      for (const t of MUST_HAVE)
        if (merged[t].length === 0)
          report.errors.push(`${t} would be empty. The report screens need it.`);
      if (report.errors.length > 0) throw new Rollback(report);
      report.warnings = (await reconciliationChecks(tx as unknown as Db)).filter((c) => !c.ok);
      report.ok = true;
      if (opts.dryRun) throw new Rollback(report);
      const summary = report.files
        .map((f) => `${f.table} ${f.mode} ${f.uploaded} rows (${f.before} to ${f.after})`)
        .join('; ');
      await tx.insert(authEvent).values({
        at: opts.at,
        type: 'DATA_LOAD',
        user_id: null,
        actor_id: opts.actorId,
        detail: summary.slice(0, 1000),
      });
      report.committed = true;
    });
  } catch (err) {
    if (!(err instanceof Rollback)) {
      report.ok = false;
      report.errors.push(`The load failed and was rolled back: ${dbMessage(err)}`);
    }
  }
  return report;
}

export async function tableCounts(db: Db): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of LOAD_ORDER) {
    const [r] = (await db.select({ n: sql<number>`count(*)::int` }).from(TABLES[t])) as Array<{
      n: number;
    }>;
    out[t] = Number(r?.n ?? 0);
  }
  return out;
}

/** POST /api/data/import  body: { dryRun: boolean, files: [{ table, mode, csv }] } */
export async function dataImportPayload(
  db: Db,
  body: unknown,
  actor: { id: string; role: UserRole },
  now: () => string,
): Promise<{ status: number; body: unknown }> {
  if (!can(actor.role, 'load_data'))
    return {
      status: 403,
      body: { error: 'your role cannot load data', code: 'ROLE_NOT_PERMITTED' },
    };
  const b = body as { dryRun?: unknown; files?: unknown } | null;
  if (
    !b ||
    typeof b.dryRun !== 'boolean' ||
    !Array.isArray(b.files) ||
    b.files.length > TABLE_NAMES.length
  )
    return {
      status: 400,
      body: { error: 'send { dryRun: boolean, files: [{ table, mode, csv }] }' },
    };
  const files = b.files.map((f) => {
    const x = (f ?? {}) as Record<string, unknown>;
    return {
      table: String(x.table ?? ''),
      mode: String(x.mode ?? ''),
      csv: typeof x.csv === 'string' ? x.csv : '',
    };
  });
  const report = await importData(db, files, { dryRun: b.dryRun, actorId: actor.id, at: now() });
  return { status: 200, body: report };
}
