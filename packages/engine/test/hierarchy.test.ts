import { describe, expect, it } from 'vitest';
import { bridgeHierarchy, buildVarianceReport } from '../src';
import { loadTable } from './fixtures';

const CR = 10_000_000;
const gl = loadTable('fact_gl');
const accounts = loadTable('dim_account');
const sales = loadTable('fact_sales_line');
const rows = (v: string) => gl.filter((r) => r.version_id === v && r.period === '2026-11');
const base = () => ({
  period: '2026-11',
  actualVersion: 'ACT_FY27',
  budgetVersion: 'BUD_FY27',
  actualGl: rows('ACT_FY27'),
  budgetGl: rows('BUD_FY27'),
  accounts,
  actualLines: sales.filter((r) => r.version_id === 'ACT_FY27'),
  budgetLines: sales.filter((r) => r.version_id === 'BUD_FY27'),
});

describe('bridgeHierarchy', () => {
  const b = buildVarianceReport(base())!.revenue_bridge!;
  const tree = bridgeHierarchy(b.cells);
  it('groups business units under entities and every parent is the exact sum of its children', () => {
    expect(tree.length).toBe(3);
    for (const e of tree) {
      expect(e.level).toBe('entity');
      for (const k of [
        'timing',
        'price',
        'volume',
        'mix',
        'total',
        'budget',
        'actual',
        'units_budget',
        'units_actual',
      ] as const)
        expect(e.children.reduce((s, c) => s + c[k], 0)).toBe(e[k]);
      expect(e.total).toBe(e.timing + e.price + e.volume + e.mix);
    }
  });
  it('the entities add up to the group bridge', () => {
    expect(tree.reduce((s, e) => s + e.total, 0)).toBe(b.total);
    expect(tree.reduce((s, e) => s + e.volume, 0)).toBe(b.volume);
    expect(tree.reduce((s, e) => s + e.mix, 0)).toBe(b.mix);
  });
  it('unit change matches the group figure per business unit when summed across entities', () => {
    const units = (bu: string) =>
      tree
        .flatMap((e) => e.children.filter((c) => c.id === bu))
        .reduce((s, c) => [s[0]! + c.units_budget, s[1]! + c.units_actual], [0, 0]);
    const [ub, ua] = units('BU-IE');
    const g = b.byBu.find((x) => x.bu_id === 'BU-IE')!;
    expect(Math.round(((ua! - ub!) / ub!) * 10000)).toBe(g.unit_change_bps);
  });
});

describe('what-if overrides in the report', () => {
  const orig = buildVarianceReport(base())!;
  it('replace an account actual and move the line and profit by exactly the difference', () => {
    const mat = orig.accounts.find((a) => a.account_id === '5000')!;
    const r = buildVarianceReport({ ...base(), actualOverrides: { '5000': mat.actual - 2 * CR } })!;
    expect(r.accounts.find((a) => a.account_id === '5000')!.actual).toBe(mat.actual - 2 * CR);
    expect(r.pnl.otherOperatingCosts.actual).toBe(orig.pnl.otherOperatingCosts.actual - 2 * CR);
    expect(r.pnl.operatingProfit.actual).toBe(orig.pnl.operatingProfit.actual + 2 * CR);
    expect(r.pnl.revenue).toEqual(orig.pnl.revenue);
    expect(r.revenue_bridge).not.toBeNull(); // a cost edit leaves the revenue bridge valid
  });
  it('drop the revenue bridge when revenue is edited, and refuse bad input', () => {
    const rev = orig.accounts.find((a) => a.type === 'REVENUE')!;
    const r = buildVarianceReport({
      ...base(),
      actualOverrides: { [rev.account_id]: rev.actual - CR },
    })!;
    expect(r.revenue_bridge).toBeNull();
    expect(r.pnl.revenue.actual).toBe(orig.pnl.revenue.actual - CR);
    expect(() => buildVarianceReport({ ...base(), actualOverrides: { NOPE: 1 } })).toThrow(
      'unknown account',
    );
    expect(() => buildVarianceReport({ ...base(), actualOverrides: { '5000': 1.5 } })).toThrow();
  });
  it('adds an account that had no actual rows', () => {
    const noAct = { ...base(), actualGl: rows('ACT_FY27').filter((r) => r.account_id !== '5000') };
    const r = buildVarianceReport({ ...noAct, actualOverrides: { '5000': 5 * CR } })!;
    expect(r.accounts.find((a) => a.account_id === '5000')!.actual).toBe(5 * CR);
  });
});

describe('product level', () => {
  it('business unit equals the sum of its products', () => {
    const mkc = (sku: string, n: number) => ({
      entity_id: 'E-A',
      bu_id: 'BU-1',
      sku_id: sku,
      timing: n,
      price: 2 * n,
      volume: 3 * n,
      mix: -n,
      total: 5 * n,
      budget: 100,
      actual: 100 + 5 * n,
      units_budget: 10,
      units_actual: 10 + n,
    });
    const cell = {
      entity_id: 'E-A',
      bu_id: 'BU-1',
      timing: 3,
      price: 6,
      volume: 9,
      mix: -3,
      total: 15,
      budget: 200,
      actual: 215,
      units_budget: 20,
      units_actual: 23,
    };
    const tree = bridgeHierarchy([cell], [mkc('P1', 1), mkc('P2', 2)]);
    const bu = tree[0]!.children[0]!;
    expect(bu.children.map((c) => c.id)).toEqual(['P1', 'P2']);
    expect(bu.children.reduce((s, c) => s + c.total, 0)).toBe(bu.total);
    expect(bu.children[0]!.level).toBe('sku');
  });
});
