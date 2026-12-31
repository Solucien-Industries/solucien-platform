import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ApiClient } from '@solucien/api-client';
import type { SessionUser } from '@solucien/types';

interface AuthState {
  user: SessionUser | null; loading: boolean;
  login(email: string, password: string): Promise<SessionUser>;
  register(input: { name: string; email: string; password: string }): Promise<SessionUser>;
  completeSocial(code: string): Promise<SessionUser>;
  logout(): Promise<void>; refresh(): Promise<void>;
  can(permission: string): boolean;
}
const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(!!client.getToken());

  const refresh = useCallback(async () => {
    if (!client.getToken()) { setUser(null); setLoading(false); return; }
    try { setUser(await client.me()); } catch { client.setToken(null); setUser(null); } finally { setLoading(false); }
  }, [client]);
  useEffect(() => { void refresh(); client.onUnauthorized(() => setUser(null)); }, [client, refresh]);

  const value = useMemo<AuthState>(() => ({
    user, loading, refresh,
    async login(email, password) { const r = await client.login(email, password); setUser(r.user); return r.user; },
    async register(input) { const r = await client.register(input); setUser(r.user); return r.user; },
    async completeSocial(code) { const r = await client.exchangeOAuthCode(code); setUser(r.user); return r.user; },
    async logout() { try { await client.logout(); } finally { client.setToken(null); setUser(null); } },
    can: (p) => !!user && (user.permissions.includes('*') || user.permissions.includes(p)),
  }), [user, loading, client, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}
