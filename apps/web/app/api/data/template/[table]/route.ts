import { exportCsv } from '@fpa/db';
import { TABLE_NAMES, templateCsv } from '@fpa/semantic';
import type { TableName } from '@fpa/semantic';
import { getTxDb, noDb } from '../../../../../lib/db';
import { authenticate, isResponse } from '../../../../../lib/session';

export const dynamic = 'force-dynamic';

/** GET /api/data/template/dim_bu            the empty template (header row only)
 *  GET /api/data/template/dim_bu?current=1  the data as it is now, ready to edit and load back */
export async function GET(req: Request, ctx: { params: Promise<{ table: string }> }) {
  const s = await authenticate(req, { cap: 'load_data' });
  if (isResponse(s)) return s;
  const { table } = await ctx.params;
  if (!(TABLE_NAMES as string[]).includes(table))
    return Response.json({ error: 'unknown table' }, { status: 404 });
  const current = new URL(req.url).searchParams.get('current') === '1';
  let csv = templateCsv(table as TableName);
  if (current) {
    const db = getTxDb();
    if (!db) return noDb();
    csv = await exportCsv(db, table as TableName);
  }
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${table}${current ? '-current' : '-template'}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
