import { describe, expect, it } from 'vitest';
import {
  CURRENT_PARAMS,
  burnVerification,
  hashPassword,
  needsRehash,
  validatePassword,
  verifyPassword,
} from '../src';

// Cheap parameters keep tests fast; production uses CURRENT_PARAMS.
const FAST = { N: 1024, r: 8, p: 1, keylen: 32 };

describe('password hashing', () => {
  it('verifies the right password and rejects any other', async () => {
    const h = await hashPassword('correct horse battery', FAST);
    expect(await verifyPassword('correct horse battery', h)).toBe(true);
    for (const wrong of ['correct horse batterY', 'correct horse battery ', '', 'x'])
      expect(await verifyPassword(wrong, h)).toBe(false);
  });
  it('uses a fresh random salt each time, so equal passwords never share a hash', async () => {
    const [a, b] = await Promise.all([
      hashPassword('same password here', FAST),
      hashPassword('same password here', FAST),
    ]);
    expect(a).not.toBe(b);
    expect(await verifyPassword('same password here', a)).toBe(true);
    expect(await verifyPassword('same password here', b)).toBe(true);
  });
  it('stores parameters in the hash and never the password', async () => {
    const h = await hashPassword('super secret passphrase', FAST);
    expect(h.startsWith('scrypt$1024$8$1$')).toBe(true);
    expect(h).not.toContain('super secret');
    expect(h.split('$')).toHaveLength(6);
  });
  it('treats unicode-equivalent passwords as equal (NFKC)', async () => {
    const h = await hashPassword('caf\u00e9 au lait 2026', FAST);
    expect(await verifyPassword('cafe\u0301 au lait 2026', h)).toBe(true);
  });
  it('fails closed on malformed or hostile stored hashes', async () => {
    for (const bad of [
      '',
      'plaintext',
      'scrypt$1$2$3',
      'bcrypt$1024$8$1$AAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAA',
      'scrypt$0$8$1$AAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'scrypt$1000$8$1$AAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'scrypt$4294967296$8$1$AAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'scrypt$1024$8$1$AA$AA',
    ]) {
      expect(await verifyPassword('anything goes', bad), bad).toBe(false);
    }
  });
  it('flags hashes weaker than the current standard for upgrade at next login', async () => {
    expect(needsRehash(await hashPassword('a long enough password', FAST))).toBe(true);
    expect(needsRehash(await hashPassword('a long enough password', CURRENT_PARAMS))).toBe(false);
    expect(needsRehash('garbage')).toBe(true);
  });
  it('burnVerification does real work and never throws, so unknown users cost the same time', async () => {
    await expect(burnVerification('whatever')).resolves.toBeUndefined();
    const t0 = performance.now();
    await burnVerification('again');
    expect(performance.now() - t0).toBeGreaterThan(5);
  });
});

describe('password policy', () => {
  it('accepts a long, unremarkable passphrase', () =>
    expect(validatePassword('river-lantern-copper-2026')).toEqual([]));
  it('requires a minimum length', () => {
    expect(validatePassword('short1!')).toContain('Use at least 12 characters.');
    expect(validatePassword('exactly12chr')).toEqual([]);
    expect(validatePassword('elevenchars')).toHaveLength(1);
  });
  it('caps the length', () =>
    expect(validatePassword('a1'.repeat(70))).toContain('Use at most 128 characters.'));
  it('counts characters not bytes', () =>
    expect(validatePassword('\u{1F511}'.repeat(12) + 'abcd')).toEqual([]));
  it('rejects common passwords, case-insensitively', () => {
    expect(validatePassword('Password1234')).toContain('That password is too common.');
    expect(validatePassword('ADMINISTRATOR')).toContain('That password is too common.');
  });
  it('rejects heavy repetition', () =>
    expect(validatePassword('aaaaaaaaaaaaaaaa')).toContain(
      'That password repeats too few characters.',
    ));
  it('rejects passwords containing the username or a part of the display name', () => {
    expect(validatePassword('vera-is-the-best-2026', { username: 'vera' })).toContain(
      'Do not include your name or username in the password.',
    );
    expect(validatePassword('my-carlton-secret-1', { displayName: 'Carl Carlton' })).toContain(
      'Do not include your name or username in the password.',
    );
    expect(validatePassword('river-lantern-copper', { username: 'vi', displayName: 'Al' })).toEqual(
      [],
    );
  });
});
