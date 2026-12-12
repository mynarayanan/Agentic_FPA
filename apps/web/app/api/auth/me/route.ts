import { mePayload } from '@fpa/db';
import { authenticate, isResponse } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const s = await authenticate(req, { allowPasswordChange: true });
  if (isResponse(s)) return s;
  const { status, body } = mePayload(s.user);
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
