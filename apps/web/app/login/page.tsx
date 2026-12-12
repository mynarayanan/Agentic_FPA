import { safeNext } from '@fpa/auth';
import { redirect } from 'next/navigation';
import { LoginCard } from '../../components/LoginCard';
import { SetupNotice } from '../../components/ui';
import { getDb } from '../../lib/db';
import { currentSession } from '../../lib/session';

export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const q = await searchParams;
  if (!getDb()) return <SetupNotice />;
  const next = safeNext(q.next);
  const s = await currentSession();
  if (s) redirect(s.user.must_change_password ? '/account/password' : next);
  return <LoginCard next={next} />;
}
