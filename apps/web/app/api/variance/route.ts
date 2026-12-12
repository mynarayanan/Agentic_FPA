import { variancePayload } from '@fpa/db';
import { getDb, noDb } from '../../../lib/db';
import { authenticate, isResponse } from '../../../lib/session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const s = await authenticate(req, { cap: 'view' });
  if (isResponse(s)) return s;
  const db = getDb();
  if (!db) return noDb();
  const q = new URL(req.url).searchParams;
  try {
    const { status, body } = await variancePayload(db, {
      period: q.get('period'),
      entity: q.get('entity'),
    });
    return Response.json(body, { status });
  } catch (err) {
    console.error('variance route failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
