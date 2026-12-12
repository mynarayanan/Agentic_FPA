'use client';

import type { Capability, UserRole } from '@fpa/auth/roles';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

export interface SessionUser {
  id: string;
  display_name: string;
  role: UserRole;
  must_change_password: boolean;
}
interface SessionState {
  user: SessionUser | null;
  capabilities: readonly Capability[];
  /** True until the first answer from the server arrives. */
  loading: boolean;
  refresh: () => Promise<void>;
}

const SessionContext = createContext<SessionState>({
  user: null,
  capabilities: [],
  loading: true,
  refresh: async () => {},
});

/**
 * Tells the interface who is signed in and what they may do. This is for showing the right controls only:
 * every action is checked again on the server, which is the real gate.
 */
export function SessionProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: { user: SessionUser | null; capabilities: readonly Capability[] };
}) {
  const [state, setState] = useState<{
    user: SessionUser | null;
    capabilities: readonly Capability[];
    loading: boolean;
  }>({
    user: initial?.user ?? null,
    capabilities: initial?.capabilities ?? [],
    loading: initial === undefined,
  });

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' });
      if (res.ok) {
        const body = (await res.json()) as { user: SessionUser; capabilities: Capability[] };
        setState({ user: body.user, capabilities: body.capabilities, loading: false });
      } else setState({ user: null, capabilities: [], loading: false });
    } catch {
      setState({ user: null, capabilities: [], loading: false });
    }
  }, []);

  useEffect(() => {
    if (initial === undefined) void refresh();
  }, [initial, refresh]);

  const value = useMemo(() => ({ ...state, refresh }), [state, refresh]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export const useSession = (): SessionState => useContext(SessionContext);
export function useCan(cap: Capability): boolean {
  return useContext(SessionContext).capabilities.includes(cap);
}
