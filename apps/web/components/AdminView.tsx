import type { AdminUserRow, authEvent } from '@fpa/db';
import { AdminPanel } from './AdminPanel';
import { PageHeader, Section } from './ui';

type AuthEventRow = typeof authEvent.$inferSelect;

export function AdminView({
  users,
  events,
  me,
  now,
}: {
  users: AdminUserRow[];
  events: AuthEventRow[];
  me: string;
  now: string;
}) {
  return (
    <>
      <PageHeader eyebrow="Admin / Users" title="User administration">
        {users.length} accounts. Administrators manage accounts only: they cannot validate or
        authorise recommendations.
      </PageHeader>
      <AdminPanel users={users} me={me} now={now} />
      <Section eyebrow="Security log" title="Recent sign-in and account events">
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">Most recent security events, newest first</caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Event</th>
                <th scope="col">Account</th>
                <th scope="col">By</th>
                <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td>{e.at.replace('T', ' ').slice(0, 19)}</td>
                  <th scope="row">{e.type}</th>
                  <td>{e.user_id ?? ''}</td>
                  <td>{e.actor_id ?? ''}</td>
                  <td>{e.detail ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="chart-note">
          The log is append-only and never records passwords or attempted usernames.
        </p>
      </Section>
    </>
  );
}
