import { can } from '@fpa/auth';
import { adminListUsers, listAuthEvents } from '@fpa/db';
import { AdminView } from '../../components/AdminView';
import { Notice, SetupNotice } from '../../components/ui';
import { getDb } from '../../lib/db';
import { requirePage } from '../../lib/session';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const db = getDb();
  if (!db) return <SetupNotice />;
  const s = await requirePage('/admin');
  if (!can(s.user.role, 'manage_users'))
    return (
      <Notice kind="error" title="Administrators only">
        Your role cannot manage accounts.
      </Notice>
    );
  const [users, events] = await Promise.all([adminListUsers(db), listAuthEvents(db, 40)]);
  return <AdminView users={users} events={events} me={s.user.id} now={new Date().toISOString()} />;
}
