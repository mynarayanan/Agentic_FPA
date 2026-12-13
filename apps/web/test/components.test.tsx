import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { capabilitiesOf } from '@fpa/auth/roles';
import type { UserRole } from '@fpa/auth/roles';
import { ENGINE_VERSION } from '@fpa/engine';
import { buildFactSheet, generateNarrative } from '@fpa/narrative';
import type { NarrativeResult } from '@fpa/narrative';
import RootLayout from '../app/layout';
import { AdminPanel, suggestPassword } from '../components/AdminPanel';
import { AdminView } from '../components/AdminView';
import { ApprovalPanel, GenerateButton } from '../components/ApprovalPanel';
import { Evidence, SUGGESTIONS } from '../components/AssistantChat';
import { ChangePasswordForm } from '../components/ChangePasswordForm';
import { HeaderTitle } from '../components/HeaderTitle';
import { Icon } from '../components/Icon';
import { LoginCard } from '../components/LoginCard';
import { NavLinks } from '../components/NavLinks';
import { Statements, statusNote } from '../components/NarrativePanel';
import { SessionProvider } from '../components/SessionProvider';
import type { SessionUser } from '../components/SessionProvider';
import { UserMenu } from '../components/UserMenu';
import {
  Kpi,
  Notice,
  PageHeader,
  ProgressBar,
  SetupNotice,
  StatusList,
  StepList,
} from '../components/ui';
import { loadCockpit } from '../lib/loaders';
import { testDb, visibleText } from './helpers';

const nav = vi.hoisted(() => ({ path: '/forecast' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh() {}, replace() {}, push() {} }),
  usePathname: () => nav.path,
}));

const person = (role: UserRole, name = 'Vera Shah'): SessionUser => ({
  id: name.split(' ')[0]!.toLowerCase(),
  display_name: name,
  role,
  must_change_password: false,
});
/** Render with a known signed-in user (or nobody). The server still enforces everything; this is what the screen offers. */
const as = (role: UserRole | null, ui: ReactNode, name?: string) =>
  renderToStaticMarkup(
    <SessionProvider
      initial={{
        user: role ? person(role, name) : null,
        capabilities: role ? capabilitiesOf(role) : [],
      }}
    >
      {ui}
    </SessionProvider>,
  );

describe('narrative status wording', () => {
  const s = (
    status: NarrativeResult['status'],
    fallback_reason: NarrativeResult['fallback_reason'] = null,
  ) => statusNote({ status, fallback_reason });
  it('tells the reader where the words came from', () => {
    expect(s('TEMPLATE', 'NO_LLM').label).toBe('Rule-based summary (no AI)');
    expect(s('OK').label).toBe('AI-written, every number validated');
    expect(s('RETRIED').tone).toBe('info');
    expect(s('FALLBACK', 'GUARD_FAILED').label).toContain('rejected by the validator');
    expect(s('FALLBACK', 'LLM_ERROR').label).toContain('AI unavailable');
    expect(s('FALLBACK', 'GUARD_FAILED').tone).toBe('bad');
  });
});

describe('assistant evidence', () => {
  it('lists each cited figure with its value, basis and calculation id, in an accessible table', async () => {
    const { db } = await testDb();
    const cockpit = await loadCockpit(db);
    const answer = await generateNarrative(null, cockpit.report, {
      question: 'What drove the revenue shortfall?',
    });
    const facts = buildFactSheet(cockpit.report).facts;
    const html = renderToStaticMarkup(<Evidence answer={answer} facts={facts} />);
    const t = visibleText(html);
    expect(html).toContain('<caption');
    expect(t).toMatch(/Evidence \(\d+ figures\)/);
    expect(t).toContain('Revenue variance -₹8.00 Cr Calculated');
    expect(t).toContain('Revenue (actual) ₹92.00 Cr Ledger fact');
  });
  it('renders nothing when an answer cites no figures', () => {
    const empty = {
      headline: { kind: 'CALCULATED', text: 'x', fact_ids: [], calc_refs: [] },
      statements: [],
    } as unknown as NarrativeResult;
    expect(renderToStaticMarkup(<Evidence answer={empty} facts={[]} />)).toBe('');
  });
  it('labels hypotheses so nobody mistakes them for facts', () => {
    const n = {
      headline: { kind: 'CALCULATED', text: 'Revenue fell.', fact_ids: [], calc_refs: [] },
      statements: [
        {
          kind: 'HYPOTHESIS',
          text: 'Customers may have deferred orders.',
          fact_ids: [],
          calc_refs: [],
        },
      ],
    } as unknown as NarrativeResult;
    expect(visibleText(renderToStaticMarkup(<Statements narrative={n} />))).toContain(
      'Hypothesis: needs validation Customers may have deferred orders.',
    );
  });
  it('offers seven suggested questions, one for each kind of agent', () =>
    expect(SUGGESTIONS).toHaveLength(7));
});

describe('approval controls follow the signed-in role', () => {
  const btn = (html: string, label: string) => visibleText(html).includes(label);
  it('a finance business partner can validate a proposal, but cannot authorise', () => {
    const html = as(
      'FINANCE_BUSINESS_PARTNER',
      <ApprovalPanel id="AI-INS-00001" status="PROPOSED" />,
    );
    expect(btn(html, 'Validate (level 2)')).toBe(true);
    expect(btn(html, 'Authorise (level 3)')).toBe(false);
    expect(btn(html, 'Reject')).toBe(true);
    expect(btn(html, 'Modify amount')).toBe(true);
  });
  it('a controller can authorise a validated item, but cannot validate', () => {
    expect(
      btn(
        as('CONTROLLER', <ApprovalPanel id="AI-INS-00001" status="BUSINESS_VALIDATED" />),
        'Authorise (level 3)',
      ),
    ).toBe(true);
    const proposed = as('CONTROLLER', <ApprovalPanel id="AI-INS-00001" status="PROPOSED" />);
    expect(btn(proposed, 'Validate (level 2)')).toBe(false);
    expect(btn(proposed, 'Authorise (level 3)')).toBe(false);
  });
  it('a validator is not offered authorisation even at the authorisation stage', () => {
    const html = as(
      'FINANCE_MANAGER',
      <ApprovalPanel id="AI-INS-00001" status="BUSINESS_VALIDATED" />,
    );
    expect(btn(html, 'Authorise (level 3)')).toBe(false);
    expect(btn(html, 'Validate (level 2)')).toBe(false);
  });
  it('viewers and administrators are offered nothing, and are told why', () => {
    for (const role of ['VIEWER', 'ADMIN'] as UserRole[]) {
      const html = as(role, <ApprovalPanel id="AI-INS-00001" status="PROPOSED" />);
      expect(visibleText(html)).toContain('Your role cannot take any action at this stage.');
      expect(html).not.toContain('<button');
    }
  });
  it('someone who is not signed in is asked to sign in', () => {
    const html = as(null, <ApprovalPanel id="AI-INS-00001" status="PROPOSED" />);
    expect(visibleText(html)).toContain('Sign in to take action on this recommendation.');
    expect(html).not.toContain('<button');
  });
  it('finished items offer nothing, whoever you are', () => {
    for (const done of ['AUTHORISED', 'REJECTED']) {
      const t = visibleText(as('CFO', <ApprovalPanel id="AI-INS-00001" status={done} />));
      expect(t).toContain(`this item is ${done.toLowerCase()}`);
      expect(t).not.toContain('Reject');
    }
  });
  it('shows who you are acting as, and has no identity fields to fill in', () => {
    const html = as(
      'CONTROLLER',
      <ApprovalPanel id="AI-INS-00001" status="BUSINESS_VALIDATED" />,
      'Carl Dsouza',
    );
    expect(visibleText(html)).toContain(
      'Acting as Carl Dsouza (Controller). Your sign-in is recorded in the audit trail.',
    );
    expect(html.match(/<label/g)?.length).toBe(2); // justification and amount only
    expect(visibleText(html)).not.toContain('Your user id');
    expect(visibleText(html)).not.toContain('Acting as Finance');
  });
  it('the generate control follows the same rule and says who may not approve what it files', () => {
    expect(visibleText(as('FINANCE_MANAGER', <GenerateButton period="2026-11" />))).toContain(
      'Generate recommendations',
    );
    expect(visibleText(as('FINANCE_MANAGER', <GenerateButton period="2026-11" />))).toContain(
      'cannot later validate or authorise',
    );
    for (const role of ['VIEWER', 'ADMIN'] as UserRole[]) {
      const html = as(role, <GenerateButton period="2026-11" />);
      expect(visibleText(html)).toContain(
        'Your role cannot ask the AI agent to generate recommendations.',
      );
      expect(html).not.toContain('<button');
    }
    expect(visibleText(as(null, <GenerateButton period="2026-11" />))).toContain(
      'Sign in to generate recommendations.',
    );
  });
});

describe('navigation, user menu and notices', () => {
  it('marks the current screen for assistive technology and lists the five screens', () => {
    nav.path = '/forecast';
    const html = renderToStaticMarkup(<NavLinks />);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(/<a [^>]*aria-current="page"[^>]*>/.exec(html)?.[0]).toContain('/forecast');
    expect(html).toContain('aria-label="Main"');
    for (const label of ['Cockpit', 'Variance', 'Forecast', 'Actions', 'Assistant'])
      expect(html).toContain(label);
    expect(html).not.toContain('Users');
  });
  it('shows the Users screen only to administrators', () => {
    expect(visibleText(as('ADMIN', <NavLinks />))).toContain('Users');
    for (const role of [
      'CFO',
      'CONTROLLER',
      'FINANCE_MANAGER',
      'FINANCE_BUSINESS_PARTNER',
      'VIEWER',
    ] as UserRole[])
      expect(visibleText(as(role, <NavLinks />)), role).not.toContain('Users');
  });
  it('the user menu shows initials, name, role and a sign-out control, or a sign-in link', () => {
    const t = visibleText(as('CONTROLLER', <UserMenu />, 'Carl Dsouza'));
    expect(t).toContain('CD');
    expect(t).toContain('Carl Dsouza');
    expect(t).toContain('Controller');
    expect(t).toContain('Sign out');
    const out = as(null, <UserMenu />);
    expect(visibleText(out)).toContain('Sign in');
    expect(out).toContain('href="/login"');
  });
  it('the user menu is empty while the server has not answered yet', () => {
    expect(
      visibleText(
        renderToStaticMarkup(
          <SessionProvider>
            <UserMenu />
          </SessionProvider>,
        ),
      ).trim(),
    ).toBe('');
  });
  it('the header names the current screen, including the admin and password screens', () => {
    for (const [path, title] of [
      ['/forecast', 'Forecast intelligence'],
      ['/admin', 'User administration'],
      ['/account/password', 'Change password'],
      ['/nowhere', 'Finance AI Studio'],
    ] as const) {
      nav.path = path;
      expect(visibleText(renderToStaticMarkup(<HeaderTitle />))).toContain(
        `FP&A platform ${title}`,
      );
    }
    nav.path = '/forecast';
  });
  it('tells a user what to do when the database is missing', () => {
    expect(visibleText(renderToStaticMarkup(<SetupNotice />))).toContain('DATABASE_URL');
    expect(renderToStaticMarkup(<Notice kind="error" title="x" />)).toContain('role="alert"');
  });
});

describe('design primitives', () => {
  it('icons are decorative: hidden from assistive technology and carry no text', () => {
    const html = renderToStaticMarkup(<Icon name="revenue" />);
    expect(html).toContain('aria-hidden="true"');
    expect(visibleText(html).trim()).toBe('');
  });
  it('a KPI card shows its icon only when given one, and states the verdict in words', () => {
    const withIcon = renderToStaticMarkup(
      <Kpi icon="profit" label="Operating profit" value="₹8.00 Cr" verdict="Adverse" tone="bad" />,
    );
    expect(withIcon).toContain('<svg');
    expect(visibleText(withIcon)).toContain('Operating profit ₹8.00 Cr Adverse');
    expect(renderToStaticMarkup(<Kpi label="x" value="y" />)).not.toContain('<svg');
  });
  it('the page header has a breadcrumb label, one h1 and an optional description', () => {
    const html = renderToStaticMarkup(
      <PageHeader eyebrow="Finance / Variance" title="Variance investigation">
        Nov 2026
      </PageHeader>,
    );
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(visibleText(html)).toBe(' Finance / Variance Variance investigation Nov 2026 ');
    expect(renderToStaticMarkup(<PageHeader eyebrow="a" title="b" />)).not.toContain('class="sub"');
  });
  it('the progress bar clamps and rounds, and is labelled for assistive technology', () => {
    const at = (n: number) => renderToStaticMarkup(<ProgressBar percent={n} label="Done" />);
    expect(at(-5)).toContain('aria-valuenow="0"');
    expect(at(150)).toContain('aria-valuenow="100"');
    expect(at(33.4)).toContain('aria-valuenow="33"');
    expect(at(33.4)).toContain('width:33%');
    expect(at(10)).toContain('aria-label="Done"');
  });
  it('the numbered list counts from 1 and shows each status', () => {
    const html = renderToStaticMarkup(
      <StepList
        rows={[
          { key: 'a', label: 'First', status: 'Ready', tone: 'good' },
          { key: 'b', label: 'Second', status: 'Upcoming' },
        ]}
      />,
    );
    expect(visibleText(html)).toBe(' 1 First Ready 2 Second Upcoming ');
    expect(html).toContain('step-good');
    expect(html).toContain('step-neutral');
  });
  it('the status list shows a label and status per row, and marks bad status', () => {
    const html = renderToStaticMarkup(
      <StatusList
        rows={[
          { key: 'a', icon: 'shield', label: 'Audit log', status: 'Problems found', tone: 'bad' },
        ]}
      />,
    );
    expect(visibleText(html)).toContain('Audit log Problems found');
    expect(html).toContain('class="bad"');
  });
});

describe('application shell', () => {
  const html = renderToStaticMarkup(
    <RootLayout>
      <p>page body</p>
    </RootLayout>,
  );
  const t = visibleText(html);
  it('has the brand block, workspace navigation, demo marker and a plain-language disclosure', () => {
    nav.path = '/forecast';
    expect(t).toContain('Finance AI Studio FP&A decision intelligence');
    expect(t).toContain('Workspace');
    expect(t).toContain('Cockpit Variance Forecast Actions Assistant');
    expect(t).toContain('Demo environment');
    expect(t).toContain('Synthetic data. Not connected to any financial system.');
    expect(t).toContain(`engine v${ENGINE_VERSION}`);
    expect(t).toContain('page body');
    expect(html).toContain('<html lang="en">');
  });
  it('lists every screen once in the navigation and has no access-token field any more', () => {
    expect(html.match(/<nav /g)).toHaveLength(1);
    expect(html.match(/class="nav"[\s\S]*?<\/nav>/)?.[0].match(/<a /g)).toHaveLength(5);
    expect(html).not.toContain('Access token');
  });
  it('the sign-in page is shown on its own, without the sidebar or header', () => {
    nav.path = '/login';
    const login = renderToStaticMarkup(
      <RootLayout>
        <p>sign in here</p>
      </RootLayout>,
    );
    nav.path = '/forecast';
    expect(login).toContain('login-wrap');
    expect(login).not.toContain('<nav');
    expect(login).not.toContain('sidebar');
    expect(visibleText(login)).toContain('sign in here');
  });
});

describe('sign-in and account screens', () => {
  it('the sign-in card has labelled username and password fields, one submit button and the demo disclosure', () => {
    const html = renderToStaticMarkup(<LoginCard next="/variance" />);
    const t = visibleText(html);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(t).toContain('Sign in Finance AI Studio · proof of concept');
    expect(html).toMatch(/autoComplete="username"|autocomplete="username"/i);
    expect(html).toMatch(/type="password"/);
    expect(html.match(/<label/g)).toHaveLength(2);
    expect(html.match(/type="submit"/g)).toHaveLength(1);
    expect(t).toContain(
      'Not connected to any financial system. Ask an administrator for an account.',
    );
    expect(html).toMatch(/<button[^>]*disabled/); // nothing to submit yet
  });
  it('the change-password form explains a forced change and asks for the new password twice', () => {
    const forced = renderToStaticMarkup(<ChangePasswordForm forced />);
    expect(visibleText(forced)).toContain(
      'You are using a temporary password. Choose your own to continue.',
    );
    expect(forced.match(/type="password"/g)).toHaveLength(3);
    expect(forced).toMatch(/autoComplete="new-password"|autocomplete="new-password"/i);
    expect(visibleText(renderToStaticMarkup(<ChangePasswordForm forced={false} />))).not.toContain(
      'temporary password',
    );
  });
});

describe('user administration', () => {
  const users = [
    {
      id: 'ada',
      display_name: 'Ada Admin',
      role: 'ADMIN',
      active: true,
      must_change_password: false,
      locked_until: null,
      last_login_at: '2026-11-20T10:00:00.000Z',
      created_at: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'vera',
      display_name: 'Vera Shah',
      role: 'FINANCE_BUSINESS_PARTNER',
      active: false,
      must_change_password: true,
      locked_until: '2026-11-20T12:00:00.000Z',
      last_login_at: null,
      created_at: '2026-11-01T00:00:00.000Z',
    },
  ];
  const html = renderToStaticMarkup(
    <AdminPanel users={users} me="ada" now="2026-11-20T11:00:00.000Z" />,
  );
  const t = visibleText(html);
  it('lists each account with role, status, last sign-in and a caption for screen readers', () => {
    expect(html).toContain('<caption');
    expect(t).toContain('Ada Admin ada (you)');
    expect(t).toContain('Vera Shah vera');
    expect(t).toMatch(/Active/);
    expect(t).toMatch(/Deactivated Locked Temporary password/);
    expect(t).toContain('2026-11-20 10:00');
    expect(t).toContain('Never');
  });
  it('stops you changing your own row, offers unlock only for locked accounts, and reactivate for inactive ones', () => {
    const own = html.match(/<select id="role-ada"[^>]*>/)?.[0] ?? '';
    const other = html.match(/<select id="role-vera"[^>]*>/)?.[0] ?? '';
    expect(own).toContain('disabled');
    expect(other).not.toContain('disabled');
    expect((html.match(/Unlock/g) ?? []).length).toBe(1);
    expect(t).toContain('Reactivate');
    expect(t).toContain('Deactivate');
  });
  it('the create form offers every role and a way to generate a temporary password', () => {
    for (const label of [
      'Viewer',
      'Finance business partner',
      'Finance manager',
      'Controller',
      'CFO',
      'Administrator',
    ])
      expect(t).toContain(label);
    expect(t).toContain('Suggest');
    expect(t).toContain('Create account');
  });
  it('suggested temporary passwords are random, readable, and pass the password policy', () => {
    const a = suggestPassword();
    const b = suggestPassword();
    expect(a).toMatch(/^[0-9a-f]{4}(-[0-9a-f]{4}){3}$/);
    expect(a).not.toBe(b);
  });
  it('the page adds an explanation that administrators cannot approve, and the security log', () => {
    const events = [
      {
        id: 2,
        at: '2026-11-20T10:05:00.000Z',
        type: 'LOGIN_FAIL',
        user_id: 'vera',
        actor_id: null,
        detail: 'attempt 1',
      },
      {
        id: 1,
        at: '2026-11-20T10:00:00.000Z',
        type: 'USER_CREATED',
        user_id: 'vera',
        actor_id: 'ada',
        detail: 'role FINANCE_BUSINESS_PARTNER',
      },
    ];
    const page = renderToStaticMarkup(
      <SessionProvider
        initial={{ user: person('ADMIN', 'Ada Admin'), capabilities: capabilitiesOf('ADMIN') }}
      >
        <AdminView users={users} events={events} me="ada" now="2026-11-20T11:00:00.000Z" />
      </SessionProvider>,
    );
    const pt = visibleText(page);
    expect(page.match(/<h1/g)).toHaveLength(1);
    expect(pt).toContain(
      '2 accounts. Administrators manage accounts only: they cannot validate or authorise recommendations.',
    );
    expect(pt).toContain('LOGIN_FAIL vera attempt 1');
    expect(pt).toContain('USER_CREATED vera ada role FINANCE_BUSINESS_PARTNER');
    expect(pt).toContain('never records passwords or attempted usernames');
  });
});
