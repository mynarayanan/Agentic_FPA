import { roundDiv } from './allocate';
import type { BridgeCell } from './bridge';
import type { Rupees } from './money';

export interface BridgeNode {
  id: string;
  level: 'entity' | 'bu';
  timing: Rupees;
  price: Rupees;
  volume: Rupees;
  mix: Rupees;
  total: Rupees;
  budget: Rupees;
  actual: Rupees;
  units_budget: number;
  units_actual: number;
  /** Change in delivered units versus budget, basis points. Null when there are no budget units. */
  unit_change_bps: number | null;
  children: BridgeNode[];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const node = (id: string, level: BridgeNode['level'], cells: BridgeCell[]): BridgeNode => {
  const sum = (f: (c: BridgeCell) => number): number => cells.reduce((s, c) => s + f(c), 0);
  const ub = sum((c) => c.units_budget);
  const ua = sum((c) => c.units_actual);
  return {
    id,
    level,
    timing: sum((c) => c.timing),
    price: sum((c) => c.price),
    volume: sum((c) => c.volume),
    mix: sum((c) => c.mix),
    total: sum((c) => c.total),
    budget: sum((c) => c.budget),
    actual: sum((c) => c.actual),
    units_budget: ub,
    units_actual: ua,
    unit_change_bps: ub === 0 ? null : roundDiv(BigInt(ua - ub) * 10000n, BigInt(ub)),
    children: [],
  };
};

/**
 * Roll the bridge cells up as entity, then business unit. Every parent is the exact sum of its children
 * (units too), so collapsing or expanding never changes a total. Pure presentation grouping: no new maths.
 */
export function bridgeHierarchy(cells: BridgeCell[]): BridgeNode[] {
  return [...new Set(cells.map((c) => c.entity_id))].sort(cmp).map((e) => {
    const mine = cells.filter((c) => c.entity_id === e);
    const n = node(e, 'entity', mine);
    n.children = [...new Set(mine.map((c) => c.bu_id))].sort(cmp).map((bu) =>
      node(
        bu,
        'bu',
        mine.filter((c) => c.bu_id === bu),
      ),
    );
    return n;
  });
}
