import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { PublicConfig } from '@solucien/config';
import { applyBrand, Alert, Button, PageLoading } from '@solucien/ui';
import { api, errMsg } from './api';

const Ctx = createContext<{ config: PublicConfig; reload: () => void } | null>(null);
export function PlatformProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null); const [error, setError] = useState<string | null>(null);
  const load = () => api.publicConfig().then((c) => { setConfig(c); applyBrand({ primary: c.brand.primary, name: `${c.brand.name} Admin` }); setError(null); }).catch((e) => setError(errMsg(e)));
  useEffect(() => { void load(); }, []);
  if (error) return <div style={{ padding: 40, maxWidth: 520, margin: '0 auto' }}><Alert tone="danger" title="Cannot reach the API" action={<Button size="sm" onClick={() => void load()}>Retry</Button>}>{error}</Alert></div>;
  if (!config) return <div style={{ padding: 40 }}><PageLoading /></div>;
  return <Ctx.Provider value={{ config, reload: () => void load() }}>{children}</Ctx.Provider>;
}
export function usePlatform() { const v = useContext(Ctx); if (!v) throw new Error('PlatformProvider missing'); return v; }
