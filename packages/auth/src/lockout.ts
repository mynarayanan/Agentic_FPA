export interface LockoutPolicy {
  maxFailures: number;
  lockMs: number;
}
export const DEFAULT_LOCKOUT: LockoutPolicy = { maxFailures: 5, lockMs: 15 * 60_000 };

export interface LockoutState {
  failed: number;
  lockedUntil: string | null;
}
export const CLEAN: LockoutState = { failed: 0, lockedUntil: null };

export function isLocked(s: LockoutState, now: string): boolean {
  return s.lockedUntil !== null && Date.parse(s.lockedUntil) > Date.parse(now);
}

/**
 * State after a failed attempt. Attempts while locked are ignored (they neither count nor extend the lock,
 * so hammering an account cannot keep its owner locked out). An expired lock starts a fresh count.
 */
export function afterFailure(
  s: LockoutState,
  now: string,
  policy: LockoutPolicy = DEFAULT_LOCKOUT,
): LockoutState {
  if (isLocked(s, now)) return s;
  const base = s.lockedUntil !== null ? CLEAN : s;
  const failed = base.failed + 1;
  return failed >= policy.maxFailures
    ? { failed, lockedUntil: new Date(Date.parse(now) + policy.lockMs).toISOString() }
    : { failed, lockedUntil: null };
}
export const afterSuccess = (): LockoutState => ({ ...CLEAN });
