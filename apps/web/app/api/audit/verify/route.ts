import { auditPayload } from '@fpa/db';
import { getDb, noDb } from '../../../../lib/db';
import { authenticate, isResponse } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const s = await authenticate(req, { cap: 'view' });
  if (isResponse(s)) return s;
  const db = getDb();
  if (!db) return noDb();
  try {
    const { status, body } = await auditPayload(db);
    return Response.json(body, { status });
  } catch (err) {
    console.error('audit verify failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
