import { adminResetPasswordPayload } from '@fpa/db';
import { getTxDb, noDb, now, readJson } from '../../../../../../lib/db';
import { authenticate, isResponse } from '../../../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await authenticate(req, { cap: 'manage_users', write: true });
  if (isResponse(s)) return s;
  const db = getTxDb();
  if (!db) return noDb();
  try {
    const { id } = await ctx.params;
    const { status, body } = await adminResetPasswordPayload(
      db,
      s.user,
      id,
      await readJson(req),
      now(),
    );
    return Response.json(body, { status });
  } catch (err) {
    console.error('password reset failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
