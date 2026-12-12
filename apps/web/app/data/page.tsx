import { can } from '@fpa/auth';
import { tableCounts } from '@fpa/db';
import { DataView } from '../../components/DataView';
import { Notice, SetupNotice } from '../../components/ui';
import { getDb } from '../../lib/db';
import { requirePage } from '../../lib/session';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const db = getDb();
  if (!db) return <SetupNotice />;
  const s = await requirePage('/data');
  if (!can(s.user.role, 'load_data'))
    return (
      <Notice kind="error" title="Not available for your role">
        Loading data is limited to finance managers, the controller, the CFO and administrators.
      </Notice>
    );
  return <DataView counts={await tableCounts(db)} />;
}
