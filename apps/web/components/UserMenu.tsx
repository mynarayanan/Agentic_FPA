'use client';

import { ROLE_LABEL } from '@fpa/auth/roles';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '../lib/api';
import { Icon } from './Icon';
import { useSession } from './SessionProvider';

/** Who is signed in, and how to sign out. */
export function UserMenu() {
  const { user, loading, refresh } = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (loading) return <div className="user" aria-hidden="true" />;
  if (!user) {
    return (
      <div className="user">
        <Link href="/login">Sign in</Link>
      </div>
    );
  }
  return (
    <div className="user">
      <span className="avatar" aria-hidden="true">
        {user.display_name
          .split(/\s+/)
          .map((w) => w[0])
          .join('')
          .slice(0, 2)
          .toUpperCase()}
      </span>
      <span className="user-text">
        <strong>{user.display_name}</strong>
        <small>{ROLE_LABEL[user.role]}</small>
      </span>
      <button
        type="button"
        className="link-button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await api('/api/auth/logout', { method: 'POST', body: '{}' });
          await refresh();
          router.replace('/login');
          router.refresh();
        }}
      >
        <Icon name="key" size={14} /> Sign out
      </button>
    </div>
  );
}
