import { can } from '@fpa/auth';
import { anthropicClient, cleanQuestion } from '@fpa/narrative';
import { getDb, noDb, readJson } from '../../../lib/db';
import { authenticate, isResponse } from '../../../lib/session';
import { supervise } from '../../../lib/supervisor';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * POST { question, period?, entity? }. A supervisor routes the question to specialist agents by fixed
 * keyword rules (never by a model). Each agent words the engine's figures for its own domain; the number
 * check applies to every answer. The model is used only for roles allowed to use AI.
 */
export async function POST(req: Request) {
  const s = await authenticate(req, { cap: 'view', write: true });
  if (isResponse(s)) return s;
  const db = getDb();
  if (!db) return noDb();
  const body = (await readJson(req)) as {
    question?: unknown;
    period?: unknown;
    entity?: unknown;
  } | null;
  const question = cleanQuestion(typeof body?.question === 'string' ? body.question : null);
  if (!question)
    return Response.json({ error: 'body must be { question: "..." }' }, { status: 400 });
  try {
    const key = process.env.ANTHROPIC_API_KEY;
    const llm =
      key && can(s.user.role, 'use_ai')
        ? anthropicClient({ apiKey: key, model: process.env.ANTHROPIC_MODEL || undefined })
        : null;
    const out = await supervise(db, llm, {
      question,
      period: typeof body?.period === 'string' ? body.period : null,
      entity: typeof body?.entity === 'string' ? body.entity : null,
    });
    if ('error' in out) return Response.json({ error: out.error }, { status: out.status });
    return Response.json(out);
  } catch (err) {
    console.error('assistant route failed', err);
    return Response.json({ error: 'internal error' }, { status: 500 });
  }
}
