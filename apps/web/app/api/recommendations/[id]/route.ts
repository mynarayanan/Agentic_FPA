import { detailPayload } from '@fpa/db';
import { getDb, noDb } from '../../../../lib/db';
import { authenticate, isResponse } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await authenticate(req, { cap: 'view' });
  if (isResponse(s)) return s;
  const db = getDb();
  if (!db) return noDb();
  try {
    const { id } = await ctx.params;
    const { status, body } = await detailPayload(db, id);
    return Response.json(body, { status });
  } catch (err) {
    console.error('recommendation detail failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
