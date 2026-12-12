import { generatePayload } from '@fpa/db';
import { getTxDb, noDb, now, readJson } from '../../../../lib/db';
import { authenticate, isResponse } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const s = await authenticate(req, { cap: 'generate', write: true });
  if (isResponse(s)) return s;
  const db = getTxDb();
  if (!db) return noDb();
  try {
    const { status, body } = await generatePayload(db, await readJson(req), s.user, now);
    return Response.json(body, { status });
  } catch (err) {
    console.error('generate failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
