import { describe, expect, it } from 'vitest';
import { ROLES as AUDIT_ROLES } from '@fpa/audit';
import {
  ROLE_LABEL,
  SESSION_COOKIE,
  USER_ROLES,
  can,
  capabilitiesOf,
  clearedCookie,
  isSameOrigin,
  isUserRole,
  parseCookies,
  safeNext,
  sessionCookie,
  toApprovalRole,
} from '../src';
import type { Capability } from '../src';

describe('role capabilities', () => {
  it('only controllers and the CFO can authorise; only finance partners and managers can validate', () => {
    const who = (cap: Capability) => USER_ROLES.filter((r) => can(r, cap));
    expect(who('authorise')).toEqual(['CONTROLLER', 'CFO']);
    expect(who('validate')).toEqual(['FINANCE_BUSINESS_PARTNER', 'FINANCE_MANAGER']);
    expect(who('manage_users')).toEqual(['ADMIN']);
    expect(who('load_data')).toEqual(['FINANCE_MANAGER', 'CONTROLLER', 'CFO', 'ADMIN']);
  });
  it('administrators hold no approval authority at all, and viewers can only look', () => {
    for (const cap of ['generate', 'validate', 'authorise', 'reject', 'modify', 'use_ai'] as const)
      expect(can('ADMIN', cap)).toBe(false);
    expect(capabilitiesOf('VIEWER')).toEqual(['view']);
    expect(can('VIEWER', 'reject')).toBe(false);
  });
  it('everyone can view', () => {
    for (const r of USER_ROLES) expect(can(r, 'view')).toBe(true);
  });
  it('no role can both validate and authorise, so the two levels need two kinds of person', () => {
    for (const r of USER_ROLES) expect(can(r, 'validate') && can(r, 'authorise')).toBe(false);
  });
  it('maps onto the approval machine: every mapped role exists there, and ADMIN becomes a powerless viewer', () => {
    for (const r of USER_ROLES) expect(AUDIT_ROLES).toContain(toApprovalRole(r));
    expect(toApprovalRole('ADMIN')).toBe('VIEWER');
    expect(toApprovalRole('CFO')).toBe('CFO');
  });
  it('validates role input and labels every role', () => {
    expect(isUserRole('CFO')).toBe(true);
    expect(isUserRole('cfo')).toBe(false);
    expect(isUserRole(5)).toBe(false);
    for (const r of USER_ROLES) expect(ROLE_LABEL[r].length).toBeGreaterThan(0);
    expect(can('NOPE' as never, 'view')).toBe(false);
    expect(capabilitiesOf('NOPE' as never)).toEqual([]);
  });
});

describe('cookies', () => {
  it('the session cookie is HttpOnly, SameSite=Lax, scoped to the site, and Secure when asked', () => {
    const c = sessionCookie('tok', { secure: true, maxAgeSec: 100 });
    for (const part of [
      `${SESSION_COOKIE}=tok`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=100',
      'Secure',
    ])
      expect(c).toContain(part);
    expect(sessionCookie('tok', { secure: false, maxAgeSec: 1 })).not.toContain('Secure');
  });
  it('clearing expires the cookie immediately', () => {
    expect(clearedCookie(true)).toContain('Max-Age=0');
    expect(clearedCookie(true)).toContain(`${SESSION_COOKIE}=;`);
    expect(clearedCookie(false)).not.toContain('Secure');
  });
  it('parses a cookie header, ignoring junk and keeping the first of duplicates', () => {
    expect(parseCookies('a=1; fpa_session=abc; b=2')).toEqual({
      a: '1',
      fpa_session: 'abc',
      b: '2',
    });
    expect(parseCookies('=x; novalue; a=1; a=2')).toEqual({ a: '1' });
    expect(parseCookies(null)).toEqual({});
    expect(parseCookies('')).toEqual({});
  });
});

describe('safeNext (no open redirects)', () => {
  it('keeps same-site relative paths, with query strings', () => {
    expect(safeNext('/variance?period=2026-10')).toBe('/variance?period=2026-10');
    expect(safeNext('/actions#top')).toBe('/actions#top');
  });
  it('replaces anything that could leave the site or loop', () => {
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      'javascript:alert(1)',
      'evil',
      '',
      null,
      undefined,
      '/login',
      '/login?next=/',
      '/ok\nSet-Cookie: x=1',
    ])
      expect(safeNext(bad), String(bad)).toBe('/');
    expect(safeNext('//evil.example', '/home')).toBe('/home');
  });
});

describe('isSameOrigin (CSRF)', () => {
  it('accepts a matching Origin and refuses a different one', () => {
    expect(isSameOrigin({ origin: 'https://app.example.com', host: 'app.example.com' })).toBe(true);
    expect(isSameOrigin({ origin: 'https://evil.example', host: 'app.example.com' })).toBe(false);
    expect(
      isSameOrigin({ origin: 'https://app.example.com.evil.example', host: 'app.example.com' }),
    ).toBe(false);
    expect(isSameOrigin({ origin: 'null', host: 'app.example.com' })).toBe(false);
    expect(isSameOrigin({ origin: 'https://app.example.com', host: '' })).toBe(false);
  });
  it('prefers the forwarded host behind a proxy, and is case-insensitive', () => {
    expect(
      isSameOrigin({
        origin: 'https://App.Example.com',
        host: 'internal:3000',
        forwardedHost: 'app.example.com',
      }),
    ).toBe(true);
    expect(
      isSameOrigin({ origin: 'https://app.example.com', host: 'x', forwardedHost: 'a.com, b.com' }),
    ).toBe(false);
  });
  it('falls back to Sec-Fetch-Site, and allows clients that send neither (non-browsers)', () => {
    expect(isSameOrigin({ secFetchSite: 'same-origin' })).toBe(true);
    expect(isSameOrigin({ secFetchSite: 'none' })).toBe(true);
    expect(isSameOrigin({ secFetchSite: 'cross-site' })).toBe(false);
    expect(isSameOrigin({ secFetchSite: 'same-site' })).toBe(false);
    expect(isSameOrigin({})).toBe(true);
  });
});

describe('hasControlChars', () => {
  it('detects control characters and ignores ordinary text', async () => {
    const { hasControlChars } = await import('../src');
    expect(hasControlChars('plain text with spaces')).toBe(false);
    expect(hasControlChars('tab\there')).toBe(true);
    expect(hasControlChars('bell\u0007')).toBe(true);
    expect(hasControlChars('del\u007f')).toBe(true);
    expect(hasControlChars('')).toBe(false);
    expect(hasControlChars('caf\u00e9 \u{1F511}')).toBe(false);
  });
});
