import { and, asc, desc, eq, lt, ne, sql } from 'drizzle-orm';
import {
  DEFAULT_SESSION_POLICY,
  afterFailure,
  afterSuccess,
  burnVerification,
  hasControlChars,
  evaluateSession,
  hashPassword,
  hashToken,
  isLocked,
  isUserRole,
  needsRehash,
  newSessionToken,
  validatePassword,
  verifyPassword,
} from '@fpa/auth';
import type { UserRole } from '@fpa/auth';
import type { Db } from './client';
import { appSession, appUser, authEvent } from './schema';

export interface PublicUser {
  id: string;
  display_name: string;
  role: UserRole;
  must_change_password: boolean;
}
/** What the approval and recommendation APIs need to know about the person acting. */
export type Actor = Pick<PublicUser, 'id' | 'role'>;

export type Fail<C extends string> = { ok: false; code: C; message: string; problems?: string[] };

export const USER_ID = /^[a-z][a-z0-9._-]{2,31}$/;
export const GENERIC_LOGIN_FAILURE =
  'Invalid username or password, or the account is temporarily locked.';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
const log = async (
  d: Db | Tx,
  at: string,
  type: string,
  userId: string | null,
  actorId: string | null,
  detail: string | null,
): Promise<void> => {
  await d.insert(authEvent).values({ at, type, user_id: userId, actor_id: actorId, detail });
};
const pub = (u: typeof appUser.$inferSelect): PublicUser => ({
  id: u.id,
  display_name: u.display_name,
  role: u.role as UserRole,
  must_change_password: u.must_change_password,
});

export interface NewUser {
  id: string;
  display_name: string;
  role: string;
  password: string;
  must_change_password?: boolean;
  created_by?: string | null;
}

export async function createUser(
  db: Db,
  input: NewUser,
  now: string,
): Promise<{ ok: true; user: PublicUser } | Fail<'INVALID' | 'EXISTS'>> {
  const id = input.id.trim().toLowerCase();
  const name = input.display_name.trim();
  const problems: string[] = [];
  if (!USER_ID.test(id))
    problems.push(
      'The login name must be 3 to 32 characters: lower-case letters, digits, dot, dash or underscore, starting with a letter.',
    );
  if (name.length < 1 || name.length > 80 || hasControlChars(name))
    problems.push('The display name must be 1 to 80 characters.');
  if (!isUserRole(input.role)) problems.push('Unknown role.');
  problems.push(...validatePassword(input.password, { username: id, displayName: name }));
  if (problems.length > 0)
    return { ok: false, code: 'INVALID', message: 'The account details are not valid.', problems };

  const hash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(appUser)
      .values({
        id,
        display_name: name,
        role: input.role,
        password_hash: hash,
        active: true,
        must_change_password: input.must_change_password ?? true,
        failed_attempts: 0,
        locked_until: null,
        created_at: now,
        created_by: input.created_by ?? null,
        password_changed_at: now,
        last_login_at: null,
      })
      .onConflictDoNothing()
      .returning();
    const row = inserted[0];
    if (!row)
      return {
        ok: false as const,
        code: 'EXISTS' as const,
        message: `The login name "${id}" is already taken.`,
      };
    await log(tx, now, 'USER_CREATED', id, input.created_by ?? null, `role ${input.role}`);
    return { ok: true as const, user: pub(row) };
  });
}

export type LoginResult =
  { ok: true; token: string; user: PublicUser } | Fail<'INVALID_CREDENTIALS'>;
const FAILED: LoginResult = {
  ok: false,
  code: 'INVALID_CREDENTIALS',
  message: GENERIC_LOGIN_FAILURE,
};

/**
 * Sign in. Every failure returns the same message, and unknown, locked and inactive accounts cost the same
 * time as a real check, so neither the response nor its timing reveals which usernames exist. Attempts on a
 * locked account are ignored (they do not extend the lock). Raw attempted usernames are never logged.
 */
export async function login(
  db: Db,
  input: { username: string; password: string; userAgent?: string | null },
  now: string,
): Promise<LoginResult> {
  const id = input.username.trim().toLowerCase();
  if (!USER_ID.test(id)) {
    await burnVerification(input.password);
    return FAILED;
  }
  return db.transaction(async (tx): Promise<LoginResult> => {
    const [u] = await tx.select().from(appUser).where(eq(appUser.id, id)).for('update');
    if (!u) {
      await burnVerification(input.password);
      await log(tx, now, 'LOGIN_FAIL', null, null, 'unknown user');
      return FAILED;
    }
    const state = { failed: u.failed_attempts, lockedUntil: u.locked_until };
    if (!u.active || isLocked(state, now)) {
      await burnVerification(input.password);
      await log(tx, now, 'LOGIN_BLOCKED', id, null, u.active ? 'locked' : 'inactive');
      return FAILED;
    }
    if (!(await verifyPassword(input.password, u.password_hash))) {
      const next = afterFailure(state, now);
      await tx
        .update(appUser)
        .set({ failed_attempts: next.failed, locked_until: next.lockedUntil })
        .where(eq(appUser.id, id));
      await log(tx, now, 'LOGIN_FAIL', id, null, `attempt ${next.failed}`);
      if (next.lockedUntil) await log(tx, now, 'LOCKOUT', id, null, `until ${next.lockedUntil}`);
      return FAILED;
    }
    const reset = afterSuccess();
    await tx
      .update(appUser)
      .set({
        failed_attempts: reset.failed,
        locked_until: reset.lockedUntil,
        last_login_at: now,
        ...(needsRehash(u.password_hash)
          ? { password_hash: await hashPassword(input.password) }
          : {}),
      })
      .where(eq(appUser.id, id));
    await tx
      .delete(appSession)
      .where(
        and(
          eq(appSession.user_id, id),
          lt(
            appSession.last_seen,
            new Date(Date.parse(now) - DEFAULT_SESSION_POLICY.idleMs).toISOString(),
          ),
        ),
      );
    const { token, id: sessionId } = newSessionToken();
    await tx.insert(appSession).values({
      id: sessionId,
      user_id: id,
      created_at: now,
      last_seen: now,
      user_agent: (input.userAgent ?? '').slice(0, 200) || null,
    });
    await log(tx, now, 'LOGIN_OK', id, null, null);
    return { ok: true, token, user: pub(u) };
  });
}

/** The signed-in user for a session cookie, or null. Role and active state are read live, so changes take effect at once. */
export async function getSessionUser(
  db: Db,
  token: string | undefined,
  now: string,
): Promise<{ user: PublicUser; sessionId: string } | null> {
  if (!token || token.length > 200) return null;
  const sessionId = hashToken(token);
  const [row] = await db
    .select({ s: appSession, u: appUser })
    .from(appSession)
    .innerJoin(appUser, eq(appSession.user_id, appUser.id))
    .where(eq(appSession.id, sessionId));
  if (!row) return null;
  const verdict = evaluateSession(row.s, now);
  if (!row.u.active || !verdict.valid) {
    await db.delete(appSession).where(eq(appSession.id, sessionId));
    return null;
  }
  if (verdict.renew)
    await db.update(appSession).set({ last_seen: now }).where(eq(appSession.id, sessionId));
  return { user: pub(row.u), sessionId };
}

export async function logout(db: Db, token: string | undefined, now: string): Promise<void> {
  if (!token) return;
  const sessionId = hashToken(token);
  await db.transaction(async (tx) => {
    const [s] = await tx.select().from(appSession).where(eq(appSession.id, sessionId));
    if (!s) return;
    await tx.delete(appSession).where(eq(appSession.id, sessionId));
    await log(tx, now, 'LOGOUT', s.user_id, null, null);
  });
}

async function revoke(d: Db | Tx, userId: string, exceptSessionId?: string): Promise<void> {
  await d
    .delete(appSession)
    .where(
      exceptSessionId
        ? and(eq(appSession.user_id, userId), ne(appSession.id, exceptSessionId))
        : eq(appSession.user_id, userId),
    );
}

export async function changePassword(
  db: Db,
  userId: string,
  sessionId: string,
  current: string,
  next: string,
  now: string,
): Promise<{ ok: true } | Fail<'WRONG_PASSWORD' | 'INVALID'>> {
  return db.transaction(async (tx) => {
    const [u] = await tx.select().from(appUser).where(eq(appUser.id, userId)).for('update');
    if (!u || !(await verifyPassword(current, u.password_hash))) {
      await log(tx, now, 'PASSWORD_CHANGE_FAIL', userId, null, null);
      return {
        ok: false as const,
        code: 'WRONG_PASSWORD' as const,
        message: 'The current password is not correct.',
      };
    }
    const problems = validatePassword(next, { username: u.id, displayName: u.display_name });
    if (next === current) problems.push('Choose a password different from the current one.');
    if (problems.length > 0)
      return {
        ok: false as const,
        code: 'INVALID' as const,
        message: 'The new password is not acceptable.',
        problems,
      };
    await tx
      .update(appUser)
      .set({
        password_hash: await hashPassword(next),
        must_change_password: false,
        password_changed_at: now,
      })
      .where(eq(appUser.id, userId));
    await revoke(tx, userId, sessionId);
    await log(tx, now, 'PASSWORD_CHANGED', userId, userId, null);
    return { ok: true as const };
  });
}

export interface AdminUserRow {
  id: string;
  display_name: string;
  role: string;
  active: boolean;
  must_change_password: boolean;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
}
export async function adminListUsers(db: Db): Promise<AdminUserRow[]> {
  return db
    .select({
      id: appUser.id,
      display_name: appUser.display_name,
      role: appUser.role,
      active: appUser.active,
      must_change_password: appUser.must_change_password,
      locked_until: appUser.locked_until,
      last_login_at: appUser.last_login_at,
      created_at: appUser.created_at,
    })
    .from(appUser)
    .orderBy(asc(appUser.id));
}

type AdminFail = Fail<'NOT_FOUND' | 'SELF_CHANGE' | 'LAST_ADMIN' | 'INVALID'>;

export async function adminUpdateUser(
  db: Db,
  actorId: string,
  targetId: string,
  patch: { role?: string; active?: boolean; unlock?: boolean },
  now: string,
): Promise<{ ok: true } | AdminFail> {
  if (patch.role !== undefined && !isUserRole(patch.role))
    return { ok: false, code: 'INVALID', message: 'Unknown role.' };
  return db.transaction(async (tx) => {
    const [u] = await tx.select().from(appUser).where(eq(appUser.id, targetId)).for('update');
    if (!u)
      return {
        ok: false as const,
        code: 'NOT_FOUND' as const,
        message: `${targetId} does not exist.`,
      };
    const changesRole = patch.role !== undefined && patch.role !== u.role;
    const changesActive = patch.active !== undefined && patch.active !== u.active;
    if (u.id === actorId && (changesRole || changesActive))
      return {
        ok: false as const,
        code: 'SELF_CHANGE' as const,
        message:
          'You cannot change your own role or deactivate yourself. Ask another administrator.',
      };
    const removesAdmin =
      u.role === 'ADMIN' &&
      u.active &&
      ((changesRole && patch.role !== 'ADMIN') || (changesActive && patch.active === false));
    if (removesAdmin) {
      const [{ n }] = (await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(appUser)
        .where(and(eq(appUser.role, 'ADMIN'), eq(appUser.active, true), ne(appUser.id, u.id)))) as [
        { n: number },
      ];
      if (n === 0)
        return {
          ok: false as const,
          code: 'LAST_ADMIN' as const,
          message: 'There must always be at least one active administrator.',
        };
    }
    await tx
      .update(appUser)
      .set({
        ...(changesRole ? { role: patch.role as string } : {}),
        ...(changesActive ? { active: patch.active as boolean } : {}),
        ...(patch.unlock ? { failed_attempts: 0, locked_until: null } : {}),
      })
      .where(eq(appUser.id, u.id));
    if (changesRole)
      await log(tx, now, 'ROLE_CHANGED', u.id, actorId, `${u.role} -> ${patch.role}`);
    if (changesActive) {
      await log(tx, now, patch.active ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', u.id, actorId, null);
      if (!patch.active) await revoke(tx, u.id);
    }
    if (patch.unlock) await log(tx, now, 'USER_UNLOCKED', u.id, actorId, null);
    return { ok: true as const };
  });
}

export async function adminResetPassword(
  db: Db,
  actorId: string,
  targetId: string,
  temporary: string,
  now: string,
): Promise<{ ok: true } | Fail<'NOT_FOUND' | 'INVALID'>> {
  return db.transaction(async (tx) => {
    const [u] = await tx.select().from(appUser).where(eq(appUser.id, targetId)).for('update');
    if (!u)
      return {
        ok: false as const,
        code: 'NOT_FOUND' as const,
        message: `${targetId} does not exist.`,
      };
    const problems = validatePassword(temporary, { username: u.id, displayName: u.display_name });
    if (problems.length > 0)
      return {
        ok: false as const,
        code: 'INVALID' as const,
        message: 'The temporary password is not acceptable.',
        problems,
      };
    await tx
      .update(appUser)
      .set({
        password_hash: await hashPassword(temporary),
        must_change_password: true,
        password_changed_at: now,
        failed_attempts: 0,
        locked_until: null,
      })
      .where(eq(appUser.id, u.id));
    await revoke(tx, u.id);
    await log(tx, now, 'PASSWORD_RESET', u.id, actorId, null);
    return { ok: true as const };
  });
}

export async function listAuthEvents(
  db: Db,
  limit = 50,
): Promise<Array<typeof authEvent.$inferSelect>> {
  return db
    .select()
    .from(authEvent)
    .orderBy(desc(authEvent.id))
    .limit(Math.min(Math.max(limit, 1), 500));
}

/** DEV AND TEST ONLY. Removes all accounts, sessions and security events, bypassing the append-only triggers. */
export async function resetAccounts(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`alter table auth_event disable trigger user`);
    await tx.execute(sql`truncate table app_session, auth_event, app_user cascade`);
    await tx.execute(sql`alter table auth_event enable trigger user`);
  });
}
