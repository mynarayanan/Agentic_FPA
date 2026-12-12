import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  DEFAULT_LOCKOUT,
  DEFAULT_SESSION_POLICY,
  afterFailure,
  afterSuccess,
  evaluateSession,
  hashToken,
  isLocked,
  newSessionToken,
} from '../src';
import type { LockoutState } from '../src';

const T0 = '2026-11-20T10:00:00.000Z';
const plus = (iso: string, ms: number): string => new Date(Date.parse(iso) + ms).toISOString();
const H = 3_600_000;

describe('session tokens', () => {
  it('are long, random, url-safe, and stored only as a hash', () => {
    const a = newSessionToken();
    const b = newSessionToken();
    expect(a.token).not.toBe(b.token);
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.id).toMatch(/^[0-9a-f]{64}$/);
    expect(a.id).toBe(hashToken(a.token));
    expect(a.id).not.toContain(a.token);
  });
  it('hash is deterministic and sensitive to every character', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).not.toBe(hashToken('abd'));
  });
});

describe('session expiry', () => {
  const s = { created_at: T0, last_seen: T0 };
  it('is valid while active, and asks to refresh "last seen" only when it is stale', () => {
    expect(evaluateSession(s, plus(T0, 60_000))).toEqual({ valid: true, renew: false });
    expect(evaluateSession(s, plus(T0, 10 * 60_000))).toEqual({ valid: true, renew: true });
  });
  it('ends after the idle timeout', () => {
    expect(evaluateSession(s, plus(T0, 8 * H))).toMatchObject({ valid: true });
    expect(evaluateSession(s, plus(T0, 8 * H + 1))).toEqual({ valid: false, reason: 'IDLE' });
  });
  it('ends at the absolute limit even for an active user', () => {
    const active = { created_at: T0, last_seen: plus(T0, 11.9 * H) };
    expect(evaluateSession(active, plus(T0, 12 * H))).toMatchObject({ valid: true });
    expect(evaluateSession(active, plus(T0, 12 * H + 1))).toEqual({
      valid: false,
      reason: 'ABSOLUTE',
    });
  });
  it('rejects unreadable timestamps', () => {
    expect(evaluateSession({ created_at: 'x', last_seen: T0 }, T0)).toEqual({
      valid: false,
      reason: 'INVALID',
    });
    expect(evaluateSession(s, 'nope')).toEqual({ valid: false, reason: 'INVALID' });
  });
  it('honours a custom policy', () => {
    const p = { idleMs: 1000, absoluteMs: 5000, renewAfterMs: 10 };
    expect(evaluateSession(s, plus(T0, 2000), p)).toEqual({ valid: false, reason: 'IDLE' });
    expect(DEFAULT_SESSION_POLICY.idleMs).toBeLessThan(DEFAULT_SESSION_POLICY.absoluteMs);
  });
});

describe('lockout', () => {
  const run = (
    n: number,
    from: LockoutState = { failed: 0, lockedUntil: null },
    now = T0,
  ): LockoutState => {
    let st = from;
    for (let i = 0; i < n; i++) st = afterFailure(st, now);
    return st;
  };
  it('locks on the fifth consecutive failure, for fifteen minutes', () => {
    expect(isLocked(run(4), T0)).toBe(false);
    const locked = run(5);
    expect(isLocked(locked, T0)).toBe(true);
    expect(locked.lockedUntil).toBe(plus(T0, DEFAULT_LOCKOUT.lockMs));
    expect(isLocked(locked, plus(T0, 14 * 60_000))).toBe(true);
    expect(isLocked(locked, plus(T0, 15 * 60_000 + 1))).toBe(false);
  });
  it('a failure after the lock has expired starts a fresh count', () => {
    const locked = run(5);
    expect(afterFailure(locked, plus(T0, 20 * 60_000))).toEqual({ failed: 1, lockedUntil: null });
  });
  it('a failure while still locked does not extend the lock or the count', () => {
    const locked = run(5);
    expect(afterFailure(locked, plus(T0, 60_000))).toEqual(locked);
  });
  it('success clears everything', () =>
    expect(afterSuccess()).toEqual({ failed: 0, lockedUntil: null }));
  it('property: nobody is locked before the limit, and always locked at it', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), (n) => {
        expect(isLocked(run(n), T0)).toBe(n >= DEFAULT_LOCKOUT.maxFailures);
      }),
    );
  });
});
