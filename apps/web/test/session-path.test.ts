import { describe, expect, it, vi } from 'vitest';

// session.ts imports Next-only modules and the database; stub them so the pure helper can be tested.
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

import { pathWithQuery, requirePage } from '../lib/session';

describe('pathWithQuery keeps a deep link intact through sign-in', () => {
  it('appends filters in order, encoding them', () => {
    expect(pathWithQuery('/variance', { period: '2026-10', entity: 'E-IN' })).toBe(
      '/variance?period=2026-10&entity=E-IN',
    );
    expect(pathWithQuery('/variance', { period: 'a b&c' })).toBe('/variance?period=a+b%26c');
  });
  it('handles no query, empty values and repeated keys', () => {
    expect(pathWithQuery('/actions')).toBe('/actions');
    expect(pathWithQuery('/actions', {})).toBe('/actions');
    expect(pathWithQuery('/actions', { period: undefined })).toBe('/actions');
    expect(pathWithQuery('/x', { k: ['1', '2'] })).toBe('/x?k=1&k=2');
  });
});

describe('requirePage', () => {
  it('with no database or no session, sends the visitor to sign in carrying the full path', async () => {
    delete process.env.DATABASE_URL;
    await expect(requirePage('/variance', { period: '2026-10' })).rejects.toThrow(
      'REDIRECT /login?next=%2Fvariance%3Fperiod%3D2026-10',
    );
  });
});
