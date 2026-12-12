import { adminCreateUserPayload, adminUsersPayload } from '@fpa/db';
import { getDb, getTxDb, noDb, now, readJson } from '../../../../lib/db';
import { authenticate, isResponse } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const s = await authenticate(req, { cap: 'manage_users' });
  if (isResponse(s)) return s;
  const db = getDb();
  if (!db) return noDb();
  const { status, body } = await adminUsersPayload(db, s.user);
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

export async function POST(req: Request) {
  const s = await authenticate(req, { cap: 'manage_users', write: true });
  if (isResponse(s)) return s;
  const db = getTxDb();
  if (!db) return noDb();
  try {
    const { status, body } = await adminCreateUserPayload(db, s.user, await readJson(req), now());
    return Response.json(body, { status });
  } catch (err) {
    console.error('create user failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
