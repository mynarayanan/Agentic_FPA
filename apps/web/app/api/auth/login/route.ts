import { DEFAULT_SESSION_POLICY, isSameOrigin, sessionCookie } from '@fpa/auth';
import { loginPayload } from '@fpa/db';
import { getTxDb, noDb, now, readJson } from '../../../../lib/db';
import { isSecure } from '../../../../lib/session';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const h = req.headers;
  if (
    !isSameOrigin({
      origin: h.get('origin'),
      host: h.get('host'),
      forwardedHost: h.get('x-forwarded-host'),
      secFetchSite: h.get('sec-fetch-site'),
    })
  )
    return Response.json({ error: 'cross-site request refused', code: 'CSRF' }, { status: 403 });
  if (!(h.get('content-type') ?? '').toLowerCase().startsWith('application/json'))
    return Response.json(
      { error: 'send application/json', code: 'UNSUPPORTED_MEDIA_TYPE' },
      { status: 415 },
    );
  const db = getTxDb();
  if (!db) return noDb();
  try {
    const r = await loginPayload(db, await readJson(req), h.get('user-agent'), now());
    const headers: HeadersInit = r.token
      ? {
          'set-cookie': sessionCookie(r.token, {
            secure: isSecure(),
            maxAgeSec: Math.floor(DEFAULT_SESSION_POLICY.absoluteMs / 1000),
          }),
          'cache-control': 'no-store',
        }
      : { 'cache-control': 'no-store' };
    return Response.json(r.body, { status: r.status, headers });
  } catch (err) {
    console.error('login failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
