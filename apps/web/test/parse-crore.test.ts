import { describe, expect, it } from 'vitest';
import { parseCrore } from '../lib/format';

describe('parseCrore', () => {
  it('turns typed crore into exact whole rupees', () => {
    expect(parseCrore('12')).toBe(120_000_000);
    expect(parseCrore('-3.5')).toBe(-35_000_000);
    expect(parseCrore('0.07')).toBe(700_000);
    expect(parseCrore(' 1.10 ')).toBe(11_000_000);
    expect(parseCrore('0.29')).toBe(2_900_000); // 0.29 * 1e7 is inexact in floating point
    expect(parseCrore('-0')).toBe(0);
  });
  it('refuses anything else', () => {
    for (const bad of ['', 'abc', '1,000', '₹5', '1.234', '1e3', '--1', '12.', '.5'])
      expect(parseCrore(bad)).toBeNull();
  });
});
