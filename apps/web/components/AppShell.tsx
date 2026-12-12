'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { HeaderTitle } from './HeaderTitle';
import { NavLinks } from './NavLinks';
import { UserMenu } from './UserMenu';

/** The sidebar-and-header frame. The sign-in page is shown on its own, without navigation. */
export function AppShell({
  children,
  engineVersion,
}: {
  children: ReactNode;
  engineVersion: string;
}) {
  const path = usePathname();
  if (path === '/login') return <div className="login-wrap">{children}</div>;
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            FA
          </div>
          <div>
            <div className="brand-name">Finance AI Studio</div>
            <div className="brand-sub">FP&amp;A decision intelligence</div>
          </div>
        </div>
        <div className="side-label">Workspace</div>
        <NavLinks />
        <div className="side-foot">
          <span className="dot" aria-hidden="true" />
          <div>
            <div>Proof of concept · engine v{engineVersion}</div>
            <small>Synthetic data. Not connected to any financial system.</small>
          </div>
        </div>
      </aside>
      <div className="content">
        <header className="header">
          <HeaderTitle />
          <div className="header-right">
            <span className="env-pill">Demo environment</span>
            <UserMenu />
          </div>
        </header>
        <main>{children}</main>
      </div>
    </div>
  );
}
