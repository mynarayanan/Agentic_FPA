import { dataImportPayload } from '@fpa/db';
import { getTxDb, noDb, now, readJson } from '../../../../lib/db';
import { authenticate, isResponse } from '../../../../lib/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  const s = await authenticate(req, { cap: 'load_data', write: true });
  if (isResponse(s)) return s;
  const db = getTxDb();
  if (!db) return noDb();
  try {
    const { status, body } = await dataImportPayload(db, await readJson(req), s.user, now);
    return Response.json(body, { status });
  } catch (err) {
    console.error('data import failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
