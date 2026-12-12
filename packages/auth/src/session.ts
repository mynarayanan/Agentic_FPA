import { createHash, randomBytes } from 'node:crypto';

export interface SessionPolicy {
  /** Sign out after this long without activity. */
  idleMs: number;
  /** Sign out this long after signing in, regardless of activity. */
  absoluteMs: number;
  /** Only write "last seen" when it is older than this, to avoid a write on every request. */
  renewAfterMs: number;
}
export const DEFAULT_SESSION_POLICY: SessionPolicy = {
  idleMs: 8 * 3_600_000,
  absoluteMs: 12 * 3_600_000,
  renewAfterMs: 5 * 60_000,
};

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

/** The token goes to the browser; only its hash is stored, so a database leak does not yield usable sessions. */
export function newSessionToken(): { token: string; id: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, id: hashToken(token) };
}

export type SessionVerdict =
  { valid: true; renew: boolean } | { valid: false; reason: 'IDLE' | 'ABSOLUTE' | 'INVALID' };

export function evaluateSession(
  s: { created_at: string; last_seen: string },
  now: string,
  policy: SessionPolicy = DEFAULT_SESSION_POLICY,
): SessionVerdict {
  const [created, seen, at] = [Date.parse(s.created_at), Date.parse(s.last_seen), Date.parse(now)];
  if ([created, seen, at].some(Number.isNaN)) return { valid: false, reason: 'INVALID' };
  if (at - created > policy.absoluteMs) return { valid: false, reason: 'ABSOLUTE' };
  if (at - seen > policy.idleMs) return { valid: false, reason: 'IDLE' };
  return { valid: true, renew: at - seen > policy.renewAfterMs };
}
