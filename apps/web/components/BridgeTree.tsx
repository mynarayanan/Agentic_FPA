'use client';

import { useState } from 'react';
import type { BridgeNode } from '@fpa/engine';
import { fmtBps, fmtCr, tone } from '../lib/format';

/** Entity, then business unit: the revenue bridge as an expandable tree. Parents are exact sums of their children. */
export function BridgeTree({
  tree,
  entities,
  bus,
  totals,
  single,
}: {
  tree: BridgeNode[];
  entities: Record<string, string>;
  bus: Record<string, string>;
  totals: { timing: number; price: number; volume: number; mix: number; total: number };
  /** One entity selected: start with it open. */
  single: boolean;
}) {
  const visible = tree.filter((e) => e.total !== 0 || e.children.some((c) => c.total !== 0));
  const [open, setOpen] = useState<Record<string, boolean>>(
    single ? Object.fromEntries(visible.map((e) => [e.id, true])) : {},
  );
  const allOpen = visible.every((e) => open[e.id]);
  const money = (v: number) => (
    <td className={`num ${tone(v, 'income')}`}>{fmtCr(v, { signed: true })}</td>
  );
  const row = (n: BridgeNode, label: string, child: boolean) => (
    <>
      <td className="num">{fmtBps(n.unit_change_bps, { signed: true })}</td>
      {money(n.timing)}
      {money(n.price)}
      {money(n.volume)}
      {money(n.mix)}
      <td className={`num ${tone(n.total, 'income')}`}>
        <strong>{fmtCr(n.total, { signed: true })}</strong>
      </td>
      <td className="visually-hidden">{child ? `${label} detail` : `${label} total`}</td>
    </>
  );
  return (
    <div>
      <p className="toolbar">
        <button
          type="button"
          className="secondary"
          onClick={() => setOpen(Object.fromEntries(visible.map((e) => [e.id, !allOpen])))}
        >
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </p>
      <div className="table-wrap">
        <table className="tree">
          <caption className="visually-hidden">
            Revenue variance and delivered units by entity, expandable to business unit
          </caption>
          <thead>
            <tr>
              <th scope="col">Entity / business unit</th>
              <th scope="col" className="num">
                Delivered units vs budget
              </th>
              <th scope="col" className="num">
                Timing
              </th>
              <th scope="col" className="num">
                Price
              </th>
              <th scope="col" className="num">
                Volume
              </th>
              <th scope="col" className="num">
                Mix
              </th>
              <th scope="col" className="num">
                Total
              </th>
              <th scope="col" className="visually-hidden">
                Level
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((e) => {
              const isOpen = !!open[e.id];
              const name = entities[e.id] ?? e.id;
              return [
                <tr key={e.id} className="tree-parent">
                  <th scope="row">
                    <button
                      type="button"
                      className="tree-toggle"
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${name}`}
                      onClick={() => setOpen({ ...open, [e.id]: !isOpen })}
                    >
                      <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> {name}
                    </button>
                  </th>
                  {row(e, name, false)}
                </tr>,
                ...(isOpen
                  ? e.children
                      .filter((c) => c.total !== 0)
                      .map((c) => (
                        <tr key={`${e.id}${c.id}`} className="tree-child">
                          <th scope="row" className="indent">
                            {bus[c.id] ?? c.id}
                          </th>
                          {row(c, bus[c.id] ?? c.id, true)}
                        </tr>
                      ))
                  : []),
              ];
            })}
            <tr className="tree-total">
              <th scope="row">{single ? 'Selected entity' : 'Group'}</th>
              <td className="num" />
              {money(totals.timing)}
              {money(totals.price)}
              {money(totals.volume)}
              {money(totals.mix)}
              <td className={`num ${tone(totals.total, 'income')}`}>
                <strong>{fmtCr(totals.total, { signed: true })}</strong>
              </td>
              <td className="visually-hidden">Total</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
