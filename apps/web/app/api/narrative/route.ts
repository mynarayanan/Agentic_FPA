import { can } from '@fpa/auth';
import { variancePayload } from '@fpa/db';
import type { VarianceReport } from '@fpa/engine';
import { anthropicClient, buildFactSheet, generateNarrative } from '@fpa/narrative';
import { getDb, noDb } from '../../../lib/db';
import { authenticate, isResponse } from '../../../lib/session';

export const dynamic = 'force-dynamic';
// Model calls can take several seconds; Vercel's default function limit may be shorter than that.
export const maxDuration = 30;

export async function GET(req: Request) {
  const s = await authenticate(req, { cap: 'view' });
  if (isResponse(s)) return s;
  const db = getDb();
  if (!db) return noDb();
  const q = new URL(req.url).searchParams;
  try {
    const { status, body } = await variancePayload(db, {
      period: q.get('period'),
      entity: q.get('entity'),
    });
    if (status !== 200) return Response.json(body, { status });
    const report = body as VarianceReport;
    // The model is used only for roles allowed to use AI, so signing in alone cannot spend model tokens.
    const key = process.env.ANTHROPIC_API_KEY;
    const llm =
      key && can(s.user.role, 'use_ai')
        ? anthropicClient({ apiKey: key, model: process.env.ANTHROPIC_MODEL || undefined })
        : null;
    const narrative = await generateNarrative(llm, report);
    return Response.json({
      period: report.period,
      entity_id: report.entity_id,
      narrative,
      facts: buildFactSheet(report).facts,
      calc_refs: report.calc_refs,
    });
  } catch (err) {
    console.error('narrative route failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
