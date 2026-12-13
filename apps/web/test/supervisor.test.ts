import { beforeAll, describe, expect, it } from 'vitest';
import { generateRecommendations, recordEvent } from '@fpa/db';
import type { Db } from '@fpa/db';
import { supervise } from '../lib/supervisor';
import type { Supervised } from '../lib/supervisor';
import { testDb } from './helpers';

let db: Db;
beforeAll(async () => {
  db = (await testDb()).db;
});
const ask = async (question: string): Promise<Supervised> => {
  const r = await supervise(db, null, { question, period: null, entity: null });
  if ('error' in r) throw new Error(r.error);
  return r;
};
const text = (r: Supervised) =>
  r.runs
    .map((x) => [x.answer.headline.text, ...x.answer.statements.map((s) => s.text)].join(' '))
    .join(' | ');

describe('supervisor over the real engine figures', () => {
  it('variance: operating profit', async () => {
    const r = await ask('Why is operating profit below budget?');
    expect(r.runs.map((x) => x.agent)).toEqual(['variance']);
    expect(text(r)).toContain(
      'Operating profit for the group was ₹8.00 Cr against a budget of ₹15.00 Cr',
    );
  });
  it('trend: recurring overrun, from the monthly history', async () => {
    const r = await ask('Is the travel overrun a one-off or recurring?');
    expect(r.runs[0]?.topic).toBe('trend');
    expect(text(r)).toMatch(/was above budget in \d+ of \d+ months/);
  });
  it('forecast: the 50 Cr cut and its drivers', async () => {
    const r = await ask('How did the full-year forecast change?');
    expect(r.runs.map((x) => x.agent)).toEqual(['forecast']);
    const t = text(r);
    expect(t).toContain('₹1150.00 Cr, ₹50.00 Cr below the previous forecast of ₹1200.00 Cr');
    expect(t).toContain('Demand outlook changes the forecast by -₹25.00 Cr');
    expect(t).toContain('Foreign exchange changes the forecast by -₹10.00 Cr');
    expect(t).toContain('Delayed customer orders changes the forecast by -₹15.00 Cr');
    expect(t).toContain('run-rate baseline');
    expect(t).toContain('₹423.01 Cr (range ₹415.64 Cr to ₹423.01 Cr)');
    expect(t).toContain('₹41.01 Cr below that baseline, with 4 of 4 months outside the range');
  });
  it('scenario: percentages typed in the question are used, and the example otherwise', async () => {
    const given = await ask('What if sales volume falls 15% and material costs rise 3%?');
    expect(given.runs[0]?.agent).toBe('scenario');
    expect(text(given)).toContain('sales volume -15.00%, material cost 3.00%');
    expect(text(given)).not.toContain('no percentages');
    const assumed = await ask('Run a scenario for me');
    expect(text(assumed)).toContain('sales volume -5.00%, material cost 3.00%');
    expect(text(assumed)).toContain('no percentages');
    expect(text(assumed)).toContain('-₹15.90 Cr'); // the same figure the Forecast screen shows for the example
  });
  it('actions: says so when none are filed, then reports the 14.3 to 3.5 Cr story', async () => {
    expect(text(await ask('What should we do about it?'))).toContain(
      'No corrective actions have been filed',
    );
    await generateRecommendations(db, {
      period: '2026-11',
      requestedBy: 'rita',
      now: '2026-11-20T10:00:00.000Z',
    });
    await recordEvent(db, 'AI-INS-00002', {
      type: 'VALIDATE',
      actor: { id: 'vera', role: 'FINANCE_BUSINESS_PARTNER' },
      at: '2026-11-20T10:05:00.000Z',
    });
    const t = text(await ask('What should we do about it?'));
    expect(t).toContain('4 corrective actions');
    expect(t).toContain('₹14.30 Cr as submitted');
    expect(t).toContain('₹3.50 Cr of net in-year profit');
    expect(t).toContain('covers 50.00% of the ₹7.00 Cr operating profit gap');
    expect(t).toMatch(/awaiting|authorised/);
  });
  it('audit: the chain verifies', async () => {
    const r = await ask('Has the approval log been tampered with?');
    expect(r.runs[0]?.agent).toBe('audit');
    expect(text(r)).toMatch(/every hash chain and stored status verified intact/);
  });
  it('a compound question uses two agents in order and shows its steps', async () => {
    const r = await ask('Why is profit below budget and what should we do?');
    expect(r.runs.map((x) => x.agent)).toEqual(['variance', 'actions']);
    for (const run of r.runs) {
      expect(run.steps.length).toBeGreaterThanOrEqual(3);
      expect(run.answer.fact_sheet_hash).toMatch(/^[0-9a-f]{64}$/);
      // every figure in the answer is a fact in the evidence list
      const ids = new Set(run.facts.map((f) => f.id));
      for (const s of [run.answer.headline, ...run.answer.statements])
        for (const id of s.fact_ids) expect(ids.has(id)).toBe(true);
    }
  });
  it('an unknown period is reported, not guessed', async () => {
    const r = await supervise(db, null, {
      question: 'Why is profit low?',
      period: '2030-01',
      entity: null,
    });
    expect('error' in r && r.status).toBe(404);
  });
});
