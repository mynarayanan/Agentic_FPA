import type { ReactNode } from 'react';
import type { Tone } from '../lib/format';
import { Icon } from './Icon';
import type { IconName } from './Icon';

export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: Tone | 'info';
  children: ReactNode;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

/** A headline number with its comparison. Tone is also stated in words so colour is never the only signal. */
export function Kpi({
  label,
  value,
  sub,
  tone = 'neutral',
  verdict,
  icon,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: Tone;
  verdict?: string;
  icon?: IconName;
}) {
  return (
    <div className="card kpi">
      <div className="kpi-top">
        <div className="kpi-label">{label}</div>
        {icon && (
          <span className="kpi-icon">
            <Icon name={icon} />
          </span>
        )}
      </div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
      {verdict && <Badge tone={tone}>{verdict}</Badge>}
    </div>
  );
}

/** Page title block: small-caps breadcrumb, large title, one-line description. */
export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div className="eyebrow">{eyebrow}</div>
      <h1>{title}</h1>
      {children && <p className="sub">{children}</p>}
    </div>
  );
}

/** A numbered list with a status on the right: used for alerts and readiness checks. */
export function StepList({
  rows,
}: {
  rows: Array<{ key: string; label: ReactNode; status: string; tone?: Tone | 'info' | 'warn' }>;
}) {
  return (
    <ol className="steplist">
      {rows.map((r, i) => (
        <li key={r.key}>
          <span className="step-num">{i + 1}</span>
          <span className="step-label">{r.label}</span>
          <span className={`step-status step-${r.tone ?? 'neutral'}`}>{r.status}</span>
        </li>
      ))}
    </ol>
  );
}

/** A checklist with a status dot, like a platform-status panel. */
export function StatusList({
  rows,
}: {
  rows: Array<{ key: string; icon: IconName; label: string; status: string; tone?: Tone }>;
}) {
  return (
    <ul className="statuslist">
      {rows.map((r) => (
        <li key={r.key}>
          <span className={`status-icon status-${r.tone ?? 'neutral'}`}>
            <Icon name={r.icon} size={16} />
          </span>
          <span>{r.label}</span>
          <strong className={r.tone === 'bad' ? 'bad' : undefined}>{r.status}</strong>
        </li>
      ))}
    </ul>
  );
}

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div
      className="progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={p}
      aria-label={label}
    >
      <div className="progress-fill" style={{ width: `${p}%` }} />
    </div>
  );
}

/** A titled block with a small-caps blue label above the title and optional content on the right. */
export function Section({
  title,
  id,
  children,
  aside,
  eyebrow,
}: {
  title: string;
  id?: string;
  children: ReactNode;
  aside?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <section className="section" id={id}>
      <div className="section-head">
        <div>
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h2>{title}</h2>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Notice({
  kind = 'info',
  title,
  children,
}: {
  kind?: 'info' | 'warn' | 'error';
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'note'}>
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}

export function SetupNotice() {
  return (
    <Notice kind="warn" title="The database is not connected">
      <p>
        Set <code>DATABASE_URL</code> for this deployment, then run <code>pnpm db:migrate</code> and{' '}
        <code>pnpm db:load</code>. See <code>docs/runbook-neon.md</code>.
      </p>
    </Notice>
  );
}

export function ErrorNotice({ message }: { message: string }) {
  return (
    <Notice kind="error" title="Something went wrong">
      {message}
    </Notice>
  );
}

export function Provenance({ refs }: { refs: Array<{ id: string; version: string }> }) {
  return (
    <p className="provenance">
      Calculated by the deterministic engine: {refs.map((r) => `${r.id} v${r.version}`).join(', ')}.
      See <code>docs/calc-registry.md</code>.
    </p>
  );
}
