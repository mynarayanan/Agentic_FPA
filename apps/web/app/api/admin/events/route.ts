import { authEventsPayload } from '@fpa/db';
import { getDb, noDb } from '../../../../lib/db';
import { authenticate, isResponse } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const s = await authenticate(req, { cap: 'manage_users' });
  if (isResponse(s)) return s;
  const db = getDb();
  if (!db) return noDb();
  const { status, body } = await authEventsPayload(db, s.user);
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
