import { can } from '@fpa/auth';
import { pnlWhatIfPayload } from '@fpa/db';
import type { WhatIfResult } from '@fpa/db';
import { anthropicClient, generateNarrative } from '@fpa/narrative';
import { getDb, noDb, readJson } from '../../../lib/db';
import { authenticate, isResponse } from '../../../lib/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** POST { period, entity?, overrides: { accountId: rupees }, explain?: boolean }. Nothing is saved. */
export async function POST(req: Request) {
  const s = await authenticate(req, { cap: 'view', write: true });
  if (isResponse(s)) return s;
  const db = getDb();
  if (!db) return noDb();
  try {
    const body = await readJson(req);
    const { status, body: out } = await pnlWhatIfPayload(db, body);
    if (status !== 200 || !(body as { explain?: unknown })?.explain)
      return Response.json(out, { status });
    const r = out as WhatIfResult;
    const key = process.env.ANTHROPIC_API_KEY;
    const llm =
      key && can(s.user.role, 'use_ai')
        ? anthropicClient({ apiKey: key, model: process.env.ANTHROPIC_MODEL || undefined })
        : null;
    // The wording describes the edited P&L; every number in it is still checked against the engine's figures.
    const narrative = await generateNarrative(llm, r.after);
    return Response.json({ ...r, narrative });
  } catch (err) {
    console.error('pnl what-if failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
