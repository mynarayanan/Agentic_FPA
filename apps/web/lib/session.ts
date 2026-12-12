import { SESSION_COOKIE, can, clearedCookie, isSameOrigin, parseCookies } from '@fpa/auth';
import type { Capability } from '@fpa/auth';
import { getSessionUser } from '@fpa/db';
import type { PublicUser } from '@fpa/db';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb, noDb, now } from './db';

export interface Session {
  user: PublicUser;
  sessionId: string;
}
export const isSecure = (): boolean => process.env.NODE_ENV === 'production';
const deny = (status: number, error: string, code: string, headers?: HeadersInit): Response =>
  Response.json({ error, code }, { status, headers });

/** For server-rendered pages: the signed-in user, or null (also null when there is no database). */
export async function currentSession(): Promise<Session | null> {
  const db = getDb();
  if (!db) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return getSessionUser(db, token, now());
}

/** Rebuild "/path?query" so a deep link (with its filters) survives the trip through the sign-in page. */
export function pathWithQuery(
  path: string,
  query?: Record<string, string | string[] | undefined>,
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {}))
    for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v]) qs.append(k, x);
  const text = qs.toString();
  return text ? `${path}?${text}` : path;
}

/** Pages call this after confirming the database exists: send anonymous visitors to sign in, and people with a temporary password to change it. */
export async function requirePage(
  path: string,
  query?: Record<string, string | string[] | undefined>,
): Promise<Session> {
  const s = await currentSession();
  if (!s) redirect(`/login?next=${encodeURIComponent(pathWithQuery(path, query))}`);
  if (s.user.must_change_password && path !== '/account/password') redirect('/account/password');
  return s;
}

export interface AuthOptions {
  cap?: Capability;
  /** State-changing request: also checks the request came from this site and carries JSON. */
  write?: boolean;
  /** Allow a user who must still change a temporary password (only the password endpoints). */
  allowPasswordChange?: boolean;
}

/**
 * For API routes. Returns the session, or the Response to send back. Order matters: refuse cross-site writes
 * first, then anonymous callers, then people who must change their password, then missing permissions.
 */
export async function authenticate(
  req: Request,
  opts: AuthOptions = {},
): Promise<Session | Response> {
  if (opts.write) {
    const h = req.headers;
    if (
      !isSameOrigin({
        origin: h.get('origin'),
        host: h.get('host'),
        forwardedHost: h.get('x-forwarded-host'),
        secFetchSite: h.get('sec-fetch-site'),
      })
    )
      return deny(403, 'cross-site request refused', 'CSRF');
    if (!(h.get('content-type') ?? '').toLowerCase().startsWith('application/json'))
      return deny(415, 'send application/json', 'UNSUPPORTED_MEDIA_TYPE');
  }
  const token = parseCookies(req.headers.get('cookie'))[SESSION_COOKIE];
  if (!token) return deny(401, 'sign in required', 'UNAUTHENTICATED');
  const db = getDb();
  if (!db) return noDb();
  const s = await getSessionUser(db, token, now());
  if (!s)
    return deny(401, 'your session has ended; sign in again', 'UNAUTHENTICATED', {
      'set-cookie': clearedCookie(isSecure()),
    });
  if (s.user.must_change_password && !opts.allowPasswordChange)
    return deny(403, 'you must change your temporary password first', 'PASSWORD_CHANGE_REQUIRED');
  if (opts.cap && !can(s.user.role, opts.cap))
    return deny(403, 'your role cannot do that', 'ROLE_NOT_PERMITTED');
  return s;
}

export const isResponse = (x: Session | Response): x is Response => x instanceof Response;
