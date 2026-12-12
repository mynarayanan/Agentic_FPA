import { ChangePasswordForm } from '../../../components/ChangePasswordForm';
import { PageHeader, SetupNotice } from '../../../components/ui';
import { getDb } from '../../../lib/db';
import { requirePage } from '../../../lib/session';

export const dynamic = 'force-dynamic';

export default async function Page() {
  if (!getDb()) return <SetupNotice />;
  const s = await requirePage('/account/password');
  return (
    <>
      <PageHeader eyebrow="Account / Password" title="Change password">
        Signed in as {s.user.display_name}
      </PageHeader>
      <ChangePasswordForm forced={s.user.must_change_password} />
    </>
  );
}
