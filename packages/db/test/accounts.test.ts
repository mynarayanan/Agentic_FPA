import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { hashToken } from '@fpa/auth';
import {
  GENERIC_LOGIN_FAILURE,
  adminCreateUserPayload,
  adminListUsers,
  adminResetPassword,
  adminResetPasswordPayload,
  adminUpdateUser,
  adminUpdateUserPayload,
  adminUsersPayload,
  appSession,
  appUser,
  authEvent,
  authEventsPayload,
  changePassword,
  changePasswordPayload,
  createUser,
  getSessionUser,
  listAuthEvents,
  login,
  loginPayload,
  logout,
  mePayload,
  resetAccounts,
} from '../src';
import type { Db, PublicUser } from '../src';
import { createTestDb } from '../src/testing';

let db: Db;
let close: () => Promise<void>;
const PW = 'river-lantern-copper-2026';
const T0 = '2026-11-20T10:00:00.000Z';
const at = (minutes: number): string => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

beforeAll(async () => {
  ({ db, close } = await createTestDb());
});
afterAll(async () => close());
beforeEach(async () => {
  await resetAccounts(db);
  for (const [id, name, role] of [
    ['vera', 'Vera Shah', 'FINANCE_BUSINESS_PARTNER'],
    ['carl', 'Carl Dsouza', 'CONTROLLER'],
    ['ada', 'Ada Admin', 'ADMIN'],
  ] as const) {
    const r = await createUser(
      db,
      {
        id,
        display_name: name,
        role,
        password: PW,
        must_change_password: false,
        created_by: 'setup',
      },
      T0,
    );
    if (!r.ok) throw new Error(JSON.stringify(r));
  }
});

const signIn = async (id = 'vera', now = T0) => {
  const r = await login(db, { username: id, password: PW }, now);
  if (!r.ok) throw new Error('login failed');
  return r;
};
const eventTypes = async (): Promise<string[]> =>
  (await listAuthEvents(db, 500)).reverse().map((e) => e.type);
const WRONG = 'wrong-wrong-wrong';

describe('createUser', () => {
  it('stores a salted hash, never the password, and logs who created the account', async () => {
    const [row] = await db.select().from(appUser).where(eq(appUser.id, 'vera'));
    expect(row?.password_hash.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(row?.password_hash).not.toContain(PW);
    const all = await db.select().from(appUser);
    expect(new Set(all.map((u) => u.password_hash)).size).toBe(3); // same password, three different hashes
    expect((await listAuthEvents(db)).at(-1)).toMatchObject({
      type: 'USER_CREATED',
      user_id: 'vera',
      actor_id: 'setup',
      detail: 'role FINANCE_BUSINESS_PARTNER',
    });
  });
  it('lower-cases the login name and refuses duplicates in any case', async () => {
    const r = await createUser(
      db,
      { id: '  RITA.M ', display_name: 'Rita M', role: 'FINANCE_MANAGER', password: PW },
      T0,
    );
    expect(r).toMatchObject({
      ok: true,
      user: { id: 'rita.m', role: 'FINANCE_MANAGER', must_change_password: true },
    });
    expect(
      await createUser(db, { id: 'VERA', display_name: 'Other', role: 'VIEWER', password: PW }, T0),
    ).toMatchObject({ ok: false, code: 'EXISTS' });
  });
  it('rejects bad names, roles and weak passwords with every problem listed', async () => {
    const r = await createUser(
      db,
      { id: '1x', display_name: '', role: 'SUPERUSER', password: 'short' },
      T0,
    );
    expect(r).toMatchObject({ ok: false, code: 'INVALID' });
    if (!r.ok) expect(r.problems?.length).toBeGreaterThanOrEqual(4);
    const personal = await createUser(
      db,
      { id: 'newbie', display_name: 'New', role: 'VIEWER', password: 'newbie-newbie-2026' },
      T0,
    );
    expect(personal).toMatchObject({
      ok: false,
      problems: ['Do not include your name or username in the password.'],
    });
  });
});

describe('login', () => {
  it('returns a random session token, stores only its hash, and records the sign-in', async () => {
    const r = await signIn();
    expect(r.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(r.user).toEqual({
      id: 'vera',
      display_name: 'Vera Shah',
      role: 'FINANCE_BUSINESS_PARTNER',
      must_change_password: false,
    });
    const sessions = await db.select().from(appSession);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.id).toBe(hashToken(r.token));
    expect(JSON.stringify(sessions)).not.toContain(r.token);
    expect((await db.select().from(appUser).where(eq(appUser.id, 'vera')))[0]?.last_login_at).toBe(
      T0,
    );
  });
  it('treats the login name case-insensitively and each sign-in as its own session', async () => {
    const a = await login(db, { username: 'VERA', password: PW }, T0);
    const b = await login(db, { username: ' vera ', password: PW }, T0);
    expect(a.ok && b.ok && a.token !== b.token).toBe(true);
  });
  it('gives the same answer for unknown user, wrong password, inactive account and locked account', async () => {
    await adminUpdateUser(db, 'ada', 'carl', { active: false }, T0);
    for (let i = 0; i < 5; i++) await login(db, { username: 'vera', password: WRONG }, T0);
    const answers = [
      await login(db, { username: 'nobody', password: PW }, T0),
      await login(db, { username: 'ada', password: 'not-her-password' }, T0), // wrong password, account not locked
      await login(db, { username: 'carl', password: PW }, T0), // inactive
      await login(db, { username: 'vera', password: PW }, T0), // locked: even the right password is refused
      await login(db, { username: 'Not A Valid Name!', password: PW }, T0),
    ];
    for (const a of answers)
      expect(a).toEqual({ ok: false, code: 'INVALID_CREDENTIALS', message: GENERIC_LOGIN_FAILURE });
  });
  it('locks after five wrong passwords and then refuses even the right one', async () => {
    for (let i = 0; i < 4; i++) await login(db, { username: 'vera', password: WRONG }, at(i));
    expect((await login(db, { username: 'vera', password: PW }, at(4))).ok).toBe(true); // success before the limit resets the count
    for (let i = 0; i < 5; i++) await login(db, { username: 'vera', password: WRONG }, at(10));
    expect((await login(db, { username: 'vera', password: PW }, at(11))).ok).toBe(false);
    const [u] = await db.select().from(appUser).where(eq(appUser.id, 'vera'));
    expect(u?.failed_attempts).toBe(5);
    expect(u?.locked_until).toBe(at(25));
  });
  it('attempts during a lock do not extend it, so hammering cannot lock the owner out for good', async () => {
    for (let i = 0; i < 5; i++) await login(db, { username: 'vera', password: WRONG }, at(0));
    for (let m = 1; m < 14; m++) await login(db, { username: 'vera', password: WRONG }, at(m));
    expect((await db.select().from(appUser).where(eq(appUser.id, 'vera')))[0]?.locked_until).toBe(
      at(15),
    );
    expect((await login(db, { username: 'vera', password: PW }, at(16))).ok).toBe(true);
  });
  it('a failure after the lock expired starts a fresh count rather than re-locking at once', async () => {
    for (let i = 0; i < 5; i++) await login(db, { username: 'vera', password: WRONG }, at(0));
    await login(db, { username: 'vera', password: WRONG }, at(20));
    const [u] = await db.select().from(appUser).where(eq(appUser.id, 'vera'));
    expect(u).toMatchObject({ failed_attempts: 1, locked_until: null });
  });
  it('records every outcome in the security log without ever storing what was typed', async () => {
    await login(db, { username: 'vera', password: PW }, T0);
    await login(db, { username: 'vera', password: 'hunter2-hunter2-hunter2' }, T0);
    await login(db, { username: 'secret-typed-in-username-field-123', password: 'x' }, T0);
    await login(db, { username: 'ghost', password: 'hunter3-hunter3-hunter3' }, T0);
    const events = await listAuthEvents(db, 100);
    const dump = JSON.stringify(events);
    for (const secret of ['hunter2', 'hunter3', 'secret-typed', PW, 'scrypt$'])
      expect(dump).not.toContain(secret);
    expect(await eventTypes()).toEqual([
      'USER_CREATED',
      'USER_CREATED',
      'USER_CREATED',
      'LOGIN_OK',
      'LOGIN_FAIL',
      'LOGIN_FAIL',
    ]);
    expect(events.find((e) => e.detail === 'unknown user')?.user_id).toBeNull();
  });
  it('logs a lockout, and blocked attempts on a locked or inactive account', async () => {
    for (let i = 0; i < 5; i++) await login(db, { username: 'vera', password: WRONG }, T0);
    await login(db, { username: 'vera', password: PW }, T0);
    await adminUpdateUser(db, 'ada', 'carl', { active: false }, T0);
    await login(db, { username: 'carl', password: PW }, T0);
    expect((await eventTypes()).filter((t) => t === 'LOCKOUT')).toHaveLength(1);
    expect(
      (await listAuthEvents(db, 100))
        .filter((e) => e.type === 'LOGIN_BLOCKED')
        .map((e) => e.detail)
        .sort(),
    ).toEqual(['inactive', 'locked']);
  });
});

describe('sessions', () => {
  it('identify the signed-in user and reject anything else', async () => {
    const { token } = await signIn();
    expect((await getSessionUser(db, token, at(1)))?.user).toMatchObject({
      id: 'vera',
      role: 'FINANCE_BUSINESS_PARTNER',
    });
    for (const bad of [undefined, '', 'garbage', token + 'x', token.slice(1), 'a'.repeat(500)])
      expect(await getSessionUser(db, bad, at(1)), String(bad)).toBeNull();
  });
  it('end after 8 hours idle or 12 hours absolute, and the dead session is removed', async () => {
    const idle = await signIn('vera', T0);
    expect(await getSessionUser(db, idle.token, at(8 * 60 + 1))).toBeNull();
    expect(
      await db
        .select()
        .from(appSession)
        .where(eq(appSession.id, hashToken(idle.token))),
    ).toHaveLength(0);
    const active = await signIn('carl', T0);
    for (let h = 1; h <= 11; h++)
      expect(await getSessionUser(db, active.token, at(h * 60)), `hour ${h}`).not.toBeNull();
    expect(await getSessionUser(db, active.token, at(12 * 60 + 5))).toBeNull();
  });
  it('write "last seen" only when it is stale', async () => {
    const { token } = await signIn();
    await getSessionUser(db, token, at(1));
    expect((await db.select().from(appSession))[0]?.last_seen).toBe(T0);
    await getSessionUser(db, token, at(10));
    expect((await db.select().from(appSession))[0]?.last_seen).toBe(at(10));
  });
  it('read the role live, so a change takes effect immediately', async () => {
    const { token } = await signIn();
    await adminUpdateUser(db, 'ada', 'vera', { role: 'VIEWER' }, at(1));
    expect((await getSessionUser(db, token, at(2)))?.user.role).toBe('VIEWER');
  });
  it('die when the account is deactivated', async () => {
    const { token } = await signIn();
    await adminUpdateUser(db, 'ada', 'vera', { active: false }, at(1));
    expect(await getSessionUser(db, token, at(2))).toBeNull();
    expect(await db.select().from(appSession)).toHaveLength(0);
  });
  it('are removed by logout, which is safe to repeat, and logged', async () => {
    const { token } = await signIn();
    await logout(db, token, at(1));
    expect(await getSessionUser(db, token, at(2))).toBeNull();
    await logout(db, token, at(3));
    await logout(db, undefined, at(3));
    await logout(db, 'unknown-token', at(3));
    expect((await eventTypes()).filter((t) => t === 'LOGOUT')).toHaveLength(1);
  });
  it('old idle sessions of the same user are cleaned up at the next sign-in', async () => {
    await signIn('vera', T0);
    await signIn('vera', at(9 * 60));
    expect(await db.select().from(appSession)).toHaveLength(1);
  });
});

describe('changing your own password', () => {
  it('needs the current password, enforces the policy, and refuses reuse', async () => {
    const { token } = await signIn();
    const sid = hashToken(token);
    expect(
      await changePassword(db, 'vera', sid, 'wrong-current-password', 'a-new-password-2027', at(1)),
    ).toMatchObject({ ok: false, code: 'WRONG_PASSWORD' });
    expect(await changePassword(db, 'vera', sid, PW, 'short', at(1))).toMatchObject({
      ok: false,
      code: 'INVALID',
    });
    expect(await changePassword(db, 'vera', sid, PW, PW, at(1))).toMatchObject({
      ok: false,
      code: 'INVALID',
      problems: ['Choose a password different from the current one.'],
    });
    expect(await eventTypes()).toContain('PASSWORD_CHANGE_FAIL');
  });
  it('replaces the password, clears the must-change flag and signs out every other session', async () => {
    await adminResetPassword(db, 'ada', 'vera', 'temporary-pass-phrase-1', at(0));
    const a = await login(db, { username: 'vera', password: 'temporary-pass-phrase-1' }, at(1));
    const b = await login(db, { username: 'vera', password: 'temporary-pass-phrase-1' }, at(1));
    if (!a.ok || !b.ok) throw new Error('login');
    expect(a.user.must_change_password).toBe(true);
    expect(
      await changePassword(
        db,
        'vera',
        hashToken(a.token),
        'temporary-pass-phrase-1',
        'a-brand-new-passphrase-9',
        at(2),
      ),
    ).toEqual({ ok: true });
    expect(await getSessionUser(db, a.token, at(3))).toMatchObject({
      user: { must_change_password: false },
    });
    expect(await getSessionUser(db, b.token, at(3))).toBeNull();
    expect(
      (await login(db, { username: 'vera', password: 'temporary-pass-phrase-1' }, at(4))).ok,
    ).toBe(false);
    expect(
      (await login(db, { username: 'vera', password: 'a-brand-new-passphrase-9' }, at(4))).ok,
    ).toBe(true);
    expect(await eventTypes()).toContain('PASSWORD_CHANGED');
  });
});

describe('administration safeguards', () => {
  it('lists accounts without any password hash', async () => {
    const users = await adminListUsers(db);
    expect(users.map((u) => u.id)).toEqual(['ada', 'carl', 'vera']);
    expect(JSON.stringify(users)).not.toContain('scrypt');
    expect(Object.keys(users[0] ?? {})).not.toContain('password_hash');
  });
  it('records role changes, and refuses unknown roles and unknown users', async () => {
    expect(await adminUpdateUser(db, 'ada', 'vera', { role: 'FINANCE_MANAGER' }, T0)).toEqual({
      ok: true,
    });
    expect((await listAuthEvents(db)).find((e) => e.type === 'ROLE_CHANGED')).toMatchObject({
      user_id: 'vera',
      actor_id: 'ada',
      detail: 'FINANCE_BUSINESS_PARTNER -> FINANCE_MANAGER',
    });
    expect(await adminUpdateUser(db, 'ada', 'vera', { role: 'GOD' }, T0)).toMatchObject({
      ok: false,
      code: 'INVALID',
    });
    expect(await adminUpdateUser(db, 'ada', 'ghost', { role: 'VIEWER' }, T0)).toMatchObject({
      ok: false,
      code: 'NOT_FOUND',
    });
  });
  it('stops you changing or deactivating your own account', async () => {
    await createUser(
      db,
      {
        id: 'ben',
        display_name: 'Ben Admin',
        role: 'ADMIN',
        password: PW,
        must_change_password: false,
      },
      T0,
    );
    expect(await adminUpdateUser(db, 'ada', 'ada', { role: 'VIEWER' }, T0)).toMatchObject({
      ok: false,
      code: 'SELF_CHANGE',
    });
    expect(await adminUpdateUser(db, 'ada', 'ada', { active: false }, T0)).toMatchObject({
      ok: false,
      code: 'SELF_CHANGE',
    });
  });
  it('never lets the last active administrator be demoted or deactivated', async () => {
    expect(await adminUpdateUser(db, 'carl', 'ada', { role: 'VIEWER' }, T0)).toMatchObject({
      ok: false,
      code: 'LAST_ADMIN',
    });
    expect(await adminUpdateUser(db, 'carl', 'ada', { active: false }, T0)).toMatchObject({
      ok: false,
      code: 'LAST_ADMIN',
    });
    await createUser(
      db,
      {
        id: 'ben',
        display_name: 'Ben Admin',
        role: 'ADMIN',
        password: PW,
        must_change_password: false,
      },
      T0,
    );
    expect(await adminUpdateUser(db, 'ben', 'ada', { active: false }, T0)).toEqual({ ok: true });
    expect(await adminUpdateUser(db, 'carl', 'ben', { role: 'VIEWER' }, T0)).toMatchObject({
      ok: false,
      code: 'LAST_ADMIN',
    });
  });
  it('deactivating blocks sign-in and signs the person out everywhere; reactivating restores access', async () => {
    const { token } = await signIn();
    await adminUpdateUser(db, 'ada', 'vera', { active: false }, T0);
    expect(await getSessionUser(db, token, at(1))).toBeNull();
    expect((await login(db, { username: 'vera', password: PW }, at(1))).ok).toBe(false);
    await adminUpdateUser(db, 'ada', 'vera', { active: true }, at(2));
    expect((await login(db, { username: 'vera', password: PW }, at(3))).ok).toBe(true);
    expect(await eventTypes()).toEqual(
      expect.arrayContaining(['USER_DEACTIVATED', 'USER_ACTIVATED']),
    );
  });
  it('can unlock a locked account', async () => {
    for (let i = 0; i < 5; i++) await login(db, { username: 'vera', password: WRONG }, T0);
    await adminUpdateUser(db, 'ada', 'vera', { unlock: true }, at(1));
    expect((await login(db, { username: 'vera', password: PW }, at(2))).ok).toBe(true);
    expect(await eventTypes()).toContain('USER_UNLOCKED');
  });
  it('a password reset forces a change at next sign-in, ends every session, and clears a lock', async () => {
    const { token } = await signIn();
    for (let i = 0; i < 5; i++) await login(db, { username: 'carl', password: WRONG }, T0);
    expect(await adminResetPassword(db, 'ada', 'vera', 'weak', T0)).toMatchObject({
      ok: false,
      code: 'INVALID',
    });
    expect(
      await adminResetPassword(db, 'ada', 'ghost', 'temporary-pass-phrase-1', T0),
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await adminResetPassword(db, 'ada', 'vera', 'temporary-pass-phrase-1', at(1))).toEqual({
      ok: true,
    });
    expect(await adminResetPassword(db, 'ada', 'carl', 'temporary-pass-phrase-2', at(1))).toEqual({
      ok: true,
    });
    expect(await getSessionUser(db, token, at(2))).toBeNull();
    expect(
      await login(db, { username: 'vera', password: 'temporary-pass-phrase-1' }, at(2)),
    ).toMatchObject({ ok: true, user: { must_change_password: true } });
    expect(
      (await login(db, { username: 'carl', password: 'temporary-pass-phrase-2' }, at(2))).ok,
    ).toBe(true);
    expect(
      (await listAuthEvents(db))
        .filter((e) => e.type === 'PASSWORD_RESET')
        .every((e) => e.actor_id === 'ada'),
    ).toBe(true);
  });
});

describe('the security log is append-only', () => {
  it('the database refuses UPDATE, DELETE and TRUNCATE', async () => {
    await expect(db.execute(sql`update auth_event set type = 'X'`)).rejects.toThrow(/append-only/);
    await expect(db.execute(sql`delete from auth_event`)).rejects.toThrow(/append-only/);
    await expect(db.execute(sql`truncate table auth_event`)).rejects.toThrow(/append-only/);
    expect((await db.select().from(authEvent)).length).toBeGreaterThan(0);
  });
  it('lists newest first and clamps the limit', async () => {
    await signIn();
    const events = await listAuthEvents(db, 2);
    expect(events).toHaveLength(2);
    expect(events[0]?.type).toBe('LOGIN_OK');
    expect(await listAuthEvents(db, 0)).toHaveLength(1);
    expect((await listAuthEvents(db, 10_000)).length).toBeLessThanOrEqual(500);
  });
});

describe('auth API handlers', () => {
  const user = (id: string, role: PublicUser['role']): PublicUser => ({
    id,
    display_name: id,
    role,
    must_change_password: false,
  });
  it('login: 200 with a token for valid credentials, 401 with one generic message otherwise, 400 for a bad body', async () => {
    const ok = await loginPayload(db, { username: 'vera', password: PW }, 'jest', T0);
    expect(ok).toMatchObject({
      status: 200,
      body: { user: { id: 'vera' }, must_change_password: false },
    });
    expect(ok.token).toBeTruthy();
    expect(JSON.stringify(ok.body)).not.toContain(ok.token as string);
    expect(
      await loginPayload(db, { username: 'vera', password: 'nope-nope-nope' }, null, T0),
    ).toEqual({ status: 401, body: { error: GENERIC_LOGIN_FAILURE } });
    for (const bad of [
      {},
      { username: 'vera' },
      { username: '', password: 'x' },
      { username: 'vera', password: PW, extra: 1 },
      'string',
      null,
    ])
      expect((await loginPayload(db, bad, null, T0)).status).toBe(400);
  });
  it('me: reports the capabilities of the role', () => {
    expect(mePayload(user('carl', 'CONTROLLER')).body).toMatchObject({
      capabilities: expect.arrayContaining(['authorise']),
    });
    expect(
      (mePayload(user('v', 'VIEWER')).body as { capabilities: string[] }).capabilities,
    ).toEqual(['view']);
  });
  it('password change: 200, 401 for a wrong current password, 400 for a weak one', async () => {
    const { token } = await signIn();
    const sid = hashToken(token);
    const u = user('vera', 'FINANCE_BUSINESS_PARTNER');
    expect(
      (await changePasswordPayload(db, u, sid, { current_password: 'x', new_password: 'y' }, T0))
        .status,
    ).toBe(401);
    expect(
      await changePasswordPayload(db, u, sid, { current_password: PW, new_password: 'weak' }, T0),
    ).toMatchObject({ status: 400, body: { code: 'INVALID', problems: expect.any(Array) } });
    expect((await changePasswordPayload(db, u, sid, { current_password: PW }, T0)).status).toBe(
      400,
    );
    expect(
      (
        await changePasswordPayload(
          db,
          u,
          sid,
          { current_password: PW, new_password: 'another-long-passphrase-5' },
          T0,
        )
      ).status,
    ).toBe(200);
  });
  it('every admin handler refuses non-administrators, including finance roles', async () => {
    for (const role of ['VIEWER', 'CFO', 'CONTROLLER', 'FINANCE_MANAGER'] as const) {
      const u = user('x', role);
      const results = await Promise.all([
        adminUsersPayload(db, u),
        adminCreateUserPayload(db, u, {}, T0),
        adminUpdateUserPayload(db, u, 'vera', {}, T0),
        adminResetPasswordPayload(db, u, 'vera', {}, T0),
        authEventsPayload(db, u),
      ]);
      for (const r of results)
        expect(r, role).toMatchObject({ status: 403, body: { code: 'ROLE_NOT_PERMITTED' } });
    }
  });
  it('administrators can list, create, update, reset and read events, with precise status codes', async () => {
    const ada = user('ada', 'ADMIN');
    expect(((await adminUsersPayload(db, ada)).body as { users: unknown[] }).users).toHaveLength(3);
    expect(
      await adminCreateUserPayload(
        db,
        ada,
        { id: 'rita', display_name: 'Rita', role: 'FINANCE_MANAGER', password: PW },
        T0,
      ),
    ).toMatchObject({ status: 201, body: { user: { id: 'rita', must_change_password: true } } });
    expect(
      (
        await adminCreateUserPayload(
          db,
          ada,
          { id: 'rita', display_name: 'R', role: 'VIEWER', password: PW },
          T0,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await adminCreateUserPayload(
          db,
          ada,
          { id: 'bo', display_name: 'B', role: 'VIEWER', password: 'x' },
          T0,
        )
      ).status,
    ).toBe(400);
    expect((await adminCreateUserPayload(db, ada, { id: 'bob' }, T0)).status).toBe(400);
    expect((await adminUpdateUserPayload(db, ada, 'RITA', { role: 'CFO' }, T0)).status).toBe(200);
    expect((await adminUpdateUserPayload(db, ada, 'rita', { role: 'GOD' }, T0)).status).toBe(400);
    expect((await adminUpdateUserPayload(db, ada, 'rita', { bogus: 1 }, T0)).status).toBe(400);
    expect((await adminUpdateUserPayload(db, ada, 'ghost', { active: false }, T0)).status).toBe(
      404,
    );
    expect((await adminUpdateUserPayload(db, ada, 'ada', { active: false }, T0)).status).toBe(409);
    expect(
      (
        await adminResetPasswordPayload(
          db,
          ada,
          'rita',
          { password: 'temporary-pass-phrase-1' },
          T0,
        )
      ).status,
    ).toBe(200);
    expect((await adminResetPasswordPayload(db, ada, 'rita', { password: 'x' }, T0)).status).toBe(
      400,
    );
    expect(
      (
        await adminResetPasswordPayload(
          db,
          ada,
          'ghost',
          { password: 'temporary-pass-phrase-1' },
          T0,
        )
      ).status,
    ).toBe(404);
    expect((await adminResetPasswordPayload(db, ada, 'rita', {}, T0)).status).toBe(400);
    const events = ((await authEventsPayload(db, ada)).body as { events: Array<{ type: string }> })
      .events;
    expect(events[0]?.type).toBe('PASSWORD_RESET');
  });
});
