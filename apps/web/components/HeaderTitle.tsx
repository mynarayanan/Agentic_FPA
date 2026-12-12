'use client';

import { usePathname } from 'next/navigation';
import { ADMIN_SCREEN, SCREENS } from './NavLinks';

const EXTRA: Record<string, string> = { '/account/password': 'Change password' };

/** Names the current screen in the top bar, like a breadcrumb. */
export function HeaderTitle() {
  const path = usePathname();
  const title =
    [...SCREENS, ADMIN_SCREEN].find((s) => s.href === path)?.title ??
    EXTRA[path] ??
    'Finance AI Studio';
  return (
    <div>
      <div className="eyebrow eyebrow-muted">FP&amp;A platform</div>
      <div className="header-title">{title}</div>
    </div>
  );
}
