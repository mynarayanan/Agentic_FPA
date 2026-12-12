import { can, capabilitiesOf, isUserRole } from '@fpa/auth';
import { z } from 'zod';
import {
  GENERIC_LOGIN_FAILURE,
  adminListUsers,
  adminResetPassword,
  adminUpdateUser,
  changePassword,
  createUser,
  listAuthEvents,
  login,
} from './accounts';
import type { PublicUser } from './accounts';
import type { ApiResult } from './api';
import type { Db } from './client';

const bad = (message: string, extra: object = {}): ApiResult => ({
  status: 400,
  body: { error: message, ...extra },
});
const forbidden = (): ApiResult => ({
  status: 403,
  body: { error: 'only an administrator can do that', code: 'ROLE_NOT_PERMITTED' },
});
const requireAdmin = (u: PublicUser): ApiResult | null =>
  can(u.role, 'manage_users') ? null : forbidden();

export type LoginPayload = ApiResult & { token?: string };

/** POST /api/auth/login  { username, password } */
export async function loginPayload(
  db: Db,
  body: unknown,
  userAgent: string | null,
  now: string,
): Promise<LoginPayload> {
  const p = z
    .object({ username: z.string().min(1).max(64), password: z.string().min(1).max(200) })
    .strict()
    .safeParse(body);
  if (!p.success) return bad('body must be { username, password }');
  const r = await login(db, { ...p.data, userAgent }, now);
  if (!r.ok) return { status: 401, body: { error: GENERIC_LOGIN_FAILURE } };
  return {
    status: 200,
    token: r.token,
    body: { user: r.user, must_change_password: r.user.must_change_password },
  };
}

/** GET /api/auth/me */
export function mePayload(user: PublicUser): ApiResult {
  return { status: 200, body: { user, capabilities: capabilitiesOf(user.role) } };
}

/** POST /api/auth/password  { current_password, new_password } */
export async function changePasswordPayload(
  db: Db,
  user: PublicUser,
  sessionId: string,
  body: unknown,
  now: string,
): Promise<ApiResult> {
  const p = z
    .object({
      current_password: z.string().min(1).max(200),
      new_password: z.string().min(1).max(200),
    })
    .strict()
    .safeParse(body);
  if (!p.success) return bad('body must be { current_password, new_password }');
  const r = await changePassword(
    db,
    user.id,
    sessionId,
    p.data.current_password,
    p.data.new_password,
    now,
  );
  if (r.ok) return { status: 200, body: { ok: true } };
  return r.code === 'WRONG_PASSWORD'
    ? { status: 401, body: { error: r.message, code: r.code } }
    : bad(r.message, { code: r.code, problems: r.problems });
}

/** GET /api/admin/users */
export async function adminUsersPayload(db: Db, actor: PublicUser): Promise<ApiResult> {
  return requireAdmin(actor) ?? { status: 200, body: { users: await adminListUsers(db) } };
}

/** POST /api/admin/users  { id, display_name, role, password } */
export async function adminCreateUserPayload(
  db: Db,
  actor: PublicUser,
  body: unknown,
  now: string,
): Promise<ApiResult> {
  const denied = requireAdmin(actor);
  if (denied) return denied;
  const p = z
    .object({
      id: z.string().max(64),
      display_name: z.string().max(200),
      role: z.string().max(40),
      password: z.string().max(200),
    })
    .strict()
    .safeParse(body);
  if (!p.success) return bad('body must be { id, display_name, role, password }');
  const r = await createUser(
    db,
    { ...p.data, must_change_password: true, created_by: actor.id },
    now,
  );
  if (r.ok) return { status: 201, body: { user: r.user } };
  return {
    status: r.code === 'EXISTS' ? 409 : 400,
    body: { error: r.message, code: r.code, problems: r.problems },
  };
}

/** PATCH /api/admin/users/:id  { role?, active?, unlock? } */
export async function adminUpdateUserPayload(
  db: Db,
  actor: PublicUser,
  id: string,
  body: unknown,
  now: string,
): Promise<ApiResult> {
  const denied = requireAdmin(actor);
  if (denied) return denied;
  const p = z
    .object({
      role: z.string().max(40).optional(),
      active: z.boolean().optional(),
      unlock: z.boolean().optional(),
    })
    .strict()
    .safeParse(body);
  if (!p.success || (p.data.role !== undefined && !isUserRole(p.data.role)))
    return bad('body must be { role?, active?, unlock? } with a known role');
  const r = await adminUpdateUser(db, actor.id, id.toLowerCase(), p.data, now);
  if (r.ok) return { status: 200, body: { ok: true } };
  return {
    status: r.code === 'NOT_FOUND' ? 404 : r.code === 'INVALID' ? 400 : 409,
    body: { error: r.message, code: r.code },
  };
}

/** POST /api/admin/users/:id/password  { password }  (sets a temporary password; the user must change it) */
export async function adminResetPasswordPayload(
  db: Db,
  actor: PublicUser,
  id: string,
  body: unknown,
  now: string,
): Promise<ApiResult> {
  const denied = requireAdmin(actor);
  if (denied) return denied;
  const p = z
    .object({ password: z.string().max(200) })
    .strict()
    .safeParse(body);
  if (!p.success) return bad('body must be { password }');
  const r = await adminResetPassword(db, actor.id, id.toLowerCase(), p.data.password, now);
  if (r.ok) return { status: 200, body: { ok: true } };
  return {
    status: r.code === 'NOT_FOUND' ? 404 : 400,
    body: { error: r.message, code: r.code, problems: r.problems },
  };
}

/** GET /api/admin/events */
export async function authEventsPayload(db: Db, actor: PublicUser): Promise<ApiResult> {
  return requireAdmin(actor) ?? { status: 200, body: { events: await listAuthEvents(db, 100) } };
}
