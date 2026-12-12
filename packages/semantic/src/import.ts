import { z } from 'zod';
import { TABLE_SCHEMAS } from './tables';
import type { TableName } from './tables';
import { splitCsv } from './csv';

export interface ColumnInfo {
  name: string;
  type: string;
  required: boolean;
  allowed?: string[];
  description?: string;
}
export interface RowIssue {
  /** 1-based line number in the file (the header is line 1); 0 for file-level problems. */
  line: number;
  column?: string;
  message: string;
}
export interface ParsedUpload {
  rows: Array<Record<string, unknown>>;
  issues: RowIssue[];
  /** True when more problems exist than were listed. */
  truncated: boolean;
}

export const MAX_ISSUES = 50;

type Field = z.ZodTypeAny;
function unwrap(f: Field): { inner: Field; nullable: boolean; description?: string } {
  let cur = f;
  let nullable = false;
  let description = f.description;
  while (cur instanceof z.ZodNullable || cur instanceof z.ZodOptional) {
    nullable = true;
    cur = cur._def.innerType;
    description ??= cur.description;
  }
  description ??= cur.description;
  return { inner: cur, nullable, description };
}

const fieldsOf = (table: TableName): Array<[string, Field]> =>
  Object.entries(TABLE_SCHEMAS[table].shape) as Array<[string, Field]>;

/** Column guide for a table, for the template page. */
export function describeTable(table: TableName): ColumnInfo[] {
  return fieldsOf(table).map(([name, f]) => {
    const { inner, nullable, description } = unwrap(f);
    let type = 'text';
    let allowed: string[] | undefined;
    if (inner instanceof z.ZodNumber) type = inner.isInt ? 'whole number' : 'number';
    else if (inner instanceof z.ZodBoolean) type = 'true or false';
    else if (inner instanceof z.ZodEnum) {
      allowed = [...(inner.options as string[])];
      type = 'one of the allowed values';
    }
    return { name, type, required: !nullable, allowed, description };
  });
}

/** The header row people fill in. */
export const templateCsv = (table: TableName): string =>
  Object.keys(TABLE_SCHEMAS[table].shape).join(',') + '\n';

const quote = (s: string): string => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** Serialise rows exactly the way parseUpload reads them back (null is an empty cell). */
export function toCsv(table: TableName, rows: Array<Record<string, unknown>>): string {
  const cols = Object.keys(TABLE_SCHEMAS[table].shape);
  const lines = [cols.join(',')];
  for (const r of rows)
    lines.push(cols.map((c) => quote(r[c] == null ? '' : String(r[c]))).join(','));
  return lines.join('\n') + '\n';
}

function plainMessage(issue: z.ZodIssue): string {
  switch (issue.code) {
    case 'invalid_type':
      return issue.received === 'nan' || issue.expected === 'number'
        ? 'must be a number (no thousands separators, currency signs or units)'
        : `must be ${issue.expected}`;
    case 'invalid_string':
      return issue.validation === 'regex' && issue.message === 'Invalid'
        ? 'is not in the expected format (check the column guide: a key often starts with a fixed prefix such as BU-, E- or is a YYYY-MM period)'
        : issue.message.toLowerCase();
    case 'too_small':
    case 'too_big':
      return issue.message.toLowerCase();
    case 'invalid_enum_value':
      return `must be one of: ${issue.options.join(', ')}`;
    default:
      return issue.message;
  }
}

/**
 * Read an uploaded CSV without stopping at the first problem: every row is checked and up to MAX_ISSUES
 * problems are reported with line numbers. Rows with problems are not returned.
 */
export function parseUpload(table: TableName, text: string): ParsedUpload {
  const schema = TABLE_SCHEMAS[table];
  const issues: RowIssue[] = [];
  let truncated = false;
  const add = (i: RowIssue): void => {
    if (issues.length < MAX_ISSUES) issues.push(i);
    else truncated = true;
  };
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const [header, ...body] = splitCsv(clean);
  if (!header || header.every((h) => h.trim() === '')) {
    return { rows: [], issues: [{ line: 0, message: 'The file is empty.' }], truncated: false };
  }
  const head = header.map((h) => h.trim());
  const expected = Object.keys(schema.shape);
  if (head.join(',') !== expected.join(',')) {
    const missing = expected.filter((c) => !head.includes(c));
    const extra = head.filter((c) => !expected.includes(c));
    const parts = [
      missing.length ? `missing column(s): ${missing.join(', ')}` : '',
      extra.length ? `unexpected column(s): ${extra.join(', ')}` : '',
      !missing.length && !extra.length ? `columns are in a different order` : '',
    ].filter(Boolean);
    return {
      rows: [],
      issues: [
        {
          line: 1,
          message: `The header row does not match the template (${parts.join('; ')}). Expected: ${expected.join(', ')}`,
        },
      ],
      truncated: false,
    };
  }
  const fields = fieldsOf(table).map(([, f]) => unwrap(f));
  const rows: Array<Record<string, unknown>> = [];
  body.forEach((cells, i) => {
    const line = i + 2;
    if (cells.length === 1 && cells[0] === '') return; // blank line
    if (cells.length !== head.length) {
      add({ line, message: `has ${cells.length} cells but the template has ${head.length}` });
      return;
    }
    const obj: Record<string, unknown> = {};
    head.forEach((col, ci) => {
      const raw = (cells[ci] as string).trim();
      const { inner, nullable } = fields[ci] as ReturnType<typeof unwrap>;
      if (raw === '' && nullable) obj[col] = null;
      else if (inner instanceof z.ZodNumber) obj[col] = raw === '' ? NaN : Number(raw);
      else if (inner instanceof z.ZodBoolean)
        obj[col] = /^(true|false)$/i.test(raw) ? raw.toLowerCase() === 'true' : raw;
      else obj[col] = raw;
    });
    const r = schema.strict().safeParse(obj);
    if (r.success) rows.push(r.data as Record<string, unknown>);
    else
      for (const is of r.error.issues.slice(0, 3))
        add({ line, column: String(is.path[0] ?? ''), message: plainMessage(is) });
  });
  return { rows, issues, truncated };
}

export interface TableInfo {
  label: string;
  purpose: string;
  /** The report screens cannot work without this table. */
  required: boolean;
}
export const TABLE_INFO: Record<TableName, TableInfo> = {
  dim_entity: {
    label: 'Legal entities',
    purpose: 'Companies in the group (E-IN, E-EU, E-NA).',
    required: true,
  },
  dim_bu: { label: 'Business units', purpose: 'The five business units.', required: true },
  dim_product: {
    label: 'Products',
    purpose: 'Products (SKUs), their business unit, list price and standard margin.',
    required: false,
  },
  dim_customer: {
    label: 'Customers',
    purpose: 'Customers with entity, region and segment.',
    required: false,
  },
  dim_account: {
    label: 'Chart of accounts',
    purpose: 'Accounts with type (revenue, cost of sales, operating expense).',
    required: true,
  },
  dim_period: {
    label: 'Periods',
    purpose: 'Months of each fiscal year and which are closed actuals.',
    required: true,
  },
  dim_version: {
    label: 'Versions',
    purpose: 'Budget, actual and forecast versions.',
    required: true,
  },
  dim_supplier: {
    label: 'Suppliers',
    purpose: 'Suppliers with price escalation and alternatives.',
    required: false,
  },
  dim_action: {
    label: 'Action library',
    purpose: 'The catalogue of corrective actions the engine can assess.',
    required: false,
  },
  fx_rate: {
    label: 'Exchange rates',
    purpose: 'Rates by period and version for converting to INR.',
    required: false,
  },
  fact_gl: {
    label: 'General ledger',
    purpose:
      'Amounts by version, period, entity, business unit and account. The core of every report.',
    required: true,
  },
  fact_sales_line: {
    label: 'Sales lines',
    purpose: 'Quantities and prices behind revenue (drives price, volume and mix).',
    required: false,
  },
  fact_order_book: {
    label: 'Order book',
    purpose: 'Confirmed orders, including those delayed (drives timing effects).',
    required: false,
  },
  fact_opex_txn: {
    label: 'Operating expense transactions',
    purpose: 'Transactions behind operating expenses.',
    required: false,
  },
  fact_headcount: {
    label: 'Headcount',
    purpose: 'Headcount and cost by period and entity.',
    required: false,
  },
  fact_supplier_spend: { label: 'Supplier spend', purpose: 'Spend by supplier.', required: false },
  fact_demand_assumption: {
    label: 'Demand assumptions',
    purpose: 'Growth assumptions by forecast version.',
    required: false,
  },
  fact_forecast_bridge: {
    label: 'Forecast bridge',
    purpose: 'Why one forecast differs from the previous one, by driver.',
    required: false,
  },
  fact_planner_override: {
    label: 'Planner overrides',
    purpose: 'Manual overrides made by planners.',
    required: false,
  },
};
