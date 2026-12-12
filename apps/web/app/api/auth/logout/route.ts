import { SESSION_COOKIE, clearedCookie, isSameOrigin, parseCookies } from '@fpa/auth';
import { logout } from '@fpa/db';
import { getTxDb, now } from '../../../../lib/db';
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
  const db = getTxDb();
  try {
    if (db) await logout(db, parseCookies(h.get('cookie'))[SESSION_COOKIE], now());
  } catch (err) {
    console.error('logout failed', err);
  }
  // Always clear the cookie, even if the session was already gone.
  return Response.json(
    { ok: true },
    { headers: { 'set-cookie': clearedCookie(isSecure()), 'cache-control': 'no-store' } },
  );
}
