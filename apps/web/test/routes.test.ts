import { afterEach, describe, expect, it } from 'vitest';
import { POST as login } from '../app/api/auth/login/route';
import { POST as logout } from '../app/api/auth/logout/route';
import { GET as me } from '../app/api/auth/me/route';
import { POST as password } from '../app/api/auth/password/route';
import { GET as adminEvents } from '../app/api/admin/events/route';
import { GET as adminUsers, POST as adminCreate } from '../app/api/admin/users/route';
import { PATCH as adminPatch } from '../app/api/admin/users/[id]/route';
import { POST as adminReset } from '../app/api/admin/users/[id]/password/route';
import { POST as assistant } from '../app/api/assistant/route';
import { GET as audit } from '../app/api/audit/verify/route';
import { GET as forecast } from '../app/api/forecast/route';
import { GET as health } from '../app/api/health/route';
import { GET as narrative } from '../app/api/narrative/route';
import { GET as recommendations } from '../app/api/recommendations/route';
import { GET as recommendation } from '../app/api/recommendations/[id]/route';
import { POST as approve } from '../app/api/recommendations/[id]/events/route';
import { POST as generate } from '../app/api/recommendations/generate/route';
import { GET as scenario } from '../app/api/scenario/route';
import { GET as variance } from '../app/api/variance/route';
import { POST as dataImport } from '../app/api/data/import/route';
import { GET as dataTemplate } from '../app/api/data/template/[table]/route';

const saved = process.env.DATABASE_URL;
afterEach(() => {
  if (saved === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = saved;
});

const URL_ = 'http://app.example.com/api/x';
const get = (headers: Record<string, string> = {}) => new Request(URL_, { headers });
const post = (headers: Record<string, string> = {}, body: unknown = {}) =>
  new Request(URL_, { method: 'POST', headers, body: JSON.stringify(body) });
const JSON_HEADERS = { 'content-type': 'application/json', host: 'app.example.com' };
const ctx = { params: Promise.resolve({ id: 'AI-INS-00001' }) };
const code = async (r: Response) => ((await r.json()) as { code?: string }).code;

describe('every data route refuses anonymous callers (no cookie), before touching the database', () => {
  const reads: Array<[string, () => Promise<Response>]> = [
    ['variance', () => variance(get())],
    ['forecast', () => forecast(get())],
    ['scenario', () => scenario(get())],
    ['narrative', () => narrative(get())],
    ['recommendations', () => recommendations(get())],
    ['recommendation detail', () => recommendation(get(), ctx)],
    ['audit verify', () => audit(get())],
    ['me', () => me(get())],
    ['admin users', () => adminUsers(get())],
    ['admin events', () => adminEvents(get())],
    ['data template', () => dataTemplate(get(), { params: Promise.resolve({ table: 'dim_bu' }) })],
  ];
  for (const [name, call] of reads) {
    it(name, async () => {
      delete process.env.DATABASE_URL;
      const r = await call();
      expect(r.status).toBe(401);
      expect(await code(r)).toBe('UNAUTHENTICATED');
    });
  }
  const writes: Array<[string, () => Promise<Response>]> = [
    ['generate', () => generate(post(JSON_HEADERS))],
    ['data import', () => dataImport(post(JSON_HEADERS, { dryRun: true, files: [] }))],
    ['approve', () => approve(post(JSON_HEADERS, { type: 'VALIDATE' }), ctx)],
    ['assistant', () => assistant(post(JSON_HEADERS, { question: 'why?' }))],
    ['change password', () => password(post(JSON_HEADERS))],
    ['admin create user', () => adminCreate(post(JSON_HEADERS))],
    ['admin update user', () => adminPatch(post(JSON_HEADERS), ctx)],
    ['admin reset password', () => adminReset(post(JSON_HEADERS), ctx)],
  ];
  for (const [name, call] of writes) {
    it(name, async () => {
      delete process.env.DATABASE_URL;
      expect((await call()).status).toBe(401);
    });
  }
});

describe('a session cookie without a database is a 503, not a crash', () => {
  it('says what is missing', async () => {
    delete process.env.DATABASE_URL;
    const r = await variance(get({ cookie: 'fpa_session=abc' }));
    expect(r.status).toBe(503);
    expect(((await r.json()) as { error: string }).error).toContain('DATABASE_URL');
  });
});

describe('write requests are checked for origin and content type first', () => {
  it('refuses a cross-site request, even with a cookie', async () => {
    const r = await generate(
      post({ ...JSON_HEADERS, origin: 'https://evil.example', cookie: 'fpa_session=abc' }),
    );
    expect(r.status).toBe(403);
    expect(await code(r)).toBe('CSRF');
  });
  it('refuses a cross-site fetch flagged by the browser', async () => {
    const r = await approve(post({ ...JSON_HEADERS, 'sec-fetch-site': 'cross-site' }), ctx);
    expect(r.status).toBe(403);
  });
  it('refuses a request that is not JSON, so plain HTML forms cannot post to the API', async () => {
    const r = await generate(
      post({ 'content-type': 'text/plain', host: 'app.example.com', cookie: 'fpa_session=abc' }),
    );
    expect(r.status).toBe(415);
    expect(await code(r)).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(
      (
        await generate(
          post({ 'content-type': 'application/x-www-form-urlencoded', host: 'app.example.com' }),
        )
      ).status,
    ).toBe(415);
  });
  it('accepts a same-site origin, then asks for sign-in', async () => {
    const r = await generate(post({ ...JSON_HEADERS, origin: 'http://app.example.com' }));
    expect(r.status).toBe(401);
  });
});

describe('sign-in and sign-out routes', () => {
  it('sign-in refuses cross-site and non-JSON requests, and reports a missing database', async () => {
    delete process.env.DATABASE_URL;
    expect((await login(post({ ...JSON_HEADERS, origin: 'https://evil.example' }))).status).toBe(
      403,
    );
    expect(
      (await login(post({ 'content-type': 'text/plain', host: 'app.example.com' }))).status,
    ).toBe(415);
    const r = await login(post(JSON_HEADERS, { username: 'a', password: 'b' }));
    expect(r.status).toBe(503);
    expect(r.headers.get('set-cookie')).toBeNull();
  });
  it('sign-out always clears the cookie, even with no session or no database, but refuses cross-site requests', async () => {
    delete process.env.DATABASE_URL;
    const r = await logout(post({ ...JSON_HEADERS, cookie: 'fpa_session=whatever' }));
    expect(r.status).toBe(200);
    const cookie = r.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('fpa_session=;');
    expect(cookie).toContain('Max-Age=0');
    expect(cookie).toContain('HttpOnly');
    expect((await logout(post({ ...JSON_HEADERS, origin: 'https://evil.example' }))).status).toBe(
      403,
    );
  });
});

describe('the health check stays public', () => {
  it('needs no sign-in', async () => {
    expect((await health()).status).toBe(200);
  });
});
