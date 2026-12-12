import { eventPayload } from '@fpa/db';
import { getTxDb, noDb, now, readJson } from '../../../../../lib/db';
import { authenticate, isResponse } from '../../../../../lib/session';

export const dynamic = 'force-dynamic';

/** Approval actions. The acting person and role come from the session; the body carries only what is being done. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await authenticate(req, { write: true });
  if (isResponse(s)) return s;
  const db = getTxDb();
  if (!db) return noDb();
  try {
    const { id } = await ctx.params;
    const { status, body } = await eventPayload(db, id, await readJson(req), s.user, now);
    return Response.json(body, { status });
  } catch (err) {
    console.error('approval event failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
