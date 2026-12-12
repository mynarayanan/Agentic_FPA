'use client';

import { can } from '@fpa/auth/roles';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { useSession } from './SessionProvider';

export const SCREENS: ReadonlyArray<{
  href: string;
  label: string;
  title: string;
  icon: IconName;
}> = [
  { href: '/', label: 'Cockpit', title: 'Finance cockpit', icon: 'overview' },
  { href: '/variance', label: 'Variance', title: 'Variance investigation', icon: 'variance' },
  { href: '/forecast', label: 'Forecast', title: 'Forecast intelligence', icon: 'forecast' },
  { href: '/actions', label: 'Actions', title: 'Corrective actions', icon: 'actions' },
  { href: '/assistant', label: 'Assistant', title: 'Finance assistant', icon: 'assistant' },
];
export const ADMIN_SCREEN = {
  href: '/admin',
  label: 'Users',
  title: 'User administration',
  icon: 'users',
} as const;

export const DATA_SCREEN = {
  href: '/data',
  label: 'Data',
  title: 'Load data',
  icon: 'data',
} as const;

export function NavLinks() {
  const path = usePathname();
  const { user } = useSession();
  const items = [
    ...SCREENS,
    ...(user && can(user.role, 'load_data') ? [DATA_SCREEN] : []),
    ...(user && can(user.role, 'manage_users') ? [ADMIN_SCREEN] : []),
  ];
  return (
    <nav className="nav" aria-label="Main">
      {items.map((s) => (
        <Link key={s.href} href={s.href} aria-current={path === s.href ? 'page' : undefined}>
          <Icon name={s.icon} />
          <span>{s.label}</span>
        </Link>
      ))}
    </nav>
  );
}
