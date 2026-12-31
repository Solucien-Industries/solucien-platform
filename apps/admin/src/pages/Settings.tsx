import { useEffect, useState } from 'react';
import { MODULES, AUTH_METHODS, type ModuleId } from '@solucien/config';
import { useAuth } from '@solucien/auth/react';
import type { AdminConfig } from '@solucien/api-client';
import { Alert, Badge, Button, Card, CardHeader, ChipInput, ErrorState, PageHeader, PageLoading, Switch, Tabs, TextField, useAsync, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { usePlatform } from '../platform';

export function SettingsPage() {
  const { can } = useAuth(); const toast = useToast(); const platform = usePlatform(); const { data, error, reload } = useAsync(() => api.adminConfig(), []); const manage = can('config.manage');
  const [tab, setTab] = useState<'modules' | 'brand' | 'auth' | 'regional'>('modules'); const [cfg, setCfg] = useState<AdminConfig | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setCfg(data); }, [data]);
  if (error) return <ErrorState error={error} onRetry={reload} />; if (!cfg) return <PageLoading />;
  const save = async (patch: Parameters<typeof api.updateAdminConfig>[0], ok: string) => { setBusy(true); try { setCfg(await api.updateAdminConfig(patch)); platform.reload(); toast.success(ok); } catch (e) { toast.error('Could not save settings', errMsg(e)); } finally { setBusy(false); } };
  return (
    <div className="stack-lg">
      <PageHeader title="Platform settings" description="Turn optional modules on or off, set branding and control how customers sign in. Every change is audited." />
      {!manage && <Alert tone="info">You can view settings but not change them.</Alert>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'modules', label: 'Modules' }, { id: 'brand', label: 'Branding' }, { id: 'auth', label: 'Sign-in methods' }, { id: 'regional', label: 'Regional & catalogue' }]} />
      {tab === 'modules' && <Card><CardHeader title="Optional modules" description="Disabling a module removes its API routes, background work and user-interface entries immediately." />
        <div className="card-body stack">{(Object.keys(MODULES) as ModuleId[]).map((m) => <div key={m} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><div><div className="strong">{MODULES[m].label}</div><div className="small muted">{MODULES[m].description}</div></div>
          <Switch label={MODULES[m].label} checked={cfg.modules[m]} disabled={!manage || busy} onChange={(v) => save({ modules: { [m]: v } as AdminConfig['modules'] }, `${MODULES[m].label} ${v ? 'enabled' : 'disabled'}`)} /></div>)}</div></Card>}
      {tab === 'brand' && <Card><CardHeader title="Branding" description="Applied across the customer site and this admin panel without redeploying." /><div className="card-body stack">
        <div className="grid grid-2"><TextField label="Product name" value={cfg.brand.name} disabled={!manage} onChange={(e) => setCfg({ ...cfg, brand: { ...cfg.brand, name: e.target.value } })} /><TextField label="Support email" type="email" value={cfg.brand.supportEmail} disabled={!manage} onChange={(e) => setCfg({ ...cfg, brand: { ...cfg.brand, supportEmail: e.target.value } })} /></div>
        <TextField label="Tagline" value={cfg.brand.tagline} disabled={!manage} onChange={(e) => setCfg({ ...cfg, brand: { ...cfg.brand, tagline: e.target.value } })} />
        <div className="row"><label className="field" style={{ width: 120 }}><span className="label">Primary colour</span><input type="color" className="input" style={{ padding: 3 }} value={cfg.brand.primary} disabled={!manage} onChange={(e) => setCfg({ ...cfg, brand: { ...cfg.brand, primary: e.target.value } })} /></label>
          <Button variant="primary" style={{ alignSelf: 'end' }} loading={busy} disabled={!manage} onClick={() => save({ brand: { name: cfg.brand.name, tagline: cfg.brand.tagline, primary: cfg.brand.primary, supportEmail: cfg.brand.supportEmail } }, 'Branding saved')}>Save branding</Button></div></div></Card>}
      {tab === 'auth' && <Card><CardHeader title="Sign-in methods" description="Email and password is always available as the account-recovery path." /><div className="card-body stack">{(Object.keys(AUTH_METHODS) as Array<keyof typeof AUTH_METHODS>).map((k) => <div key={k} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
        <div className="row"><span className="strong">{AUTH_METHODS[k].label}</span>{!AUTH_METHODS[k].implemented && <Badge plain>Adapter-ready</Badge>}{k === 'google' && !platform.config.authMethods.find((a) => a.id === 'google')?.enabled && cfg.auth.google && <Badge tone="warning" plain>Needs GOOGLE_CLIENT_ID / SECRET</Badge>}</div>
        <Switch label={AUTH_METHODS[k].label} checked={!!cfg.auth[k]} disabled={!manage || busy || k === 'password' || !AUTH_METHODS[k].implemented} onChange={(v) => save({ auth: { [k]: v } }, `${AUTH_METHODS[k].label} ${v ? 'enabled' : 'disabled'}`)} /></div>)}</div></Card>}
      {tab === 'regional' && <div className="stack"><Card><CardHeader title="Currencies & countries" /><div className="card-body stack"><ChipInput label="Enabled currencies" help="ISO 4217 codes" value={cfg.regional.currencies} onChange={(v) => manage && setCfg({ ...cfg, regional: { ...cfg.regional, currencies: v.map((x) => x.toUpperCase()) } })} />
        <div className="grid grid-2"><TextField label="Default currency" value={cfg.regional.defaultCurrency} disabled={!manage} maxLength={3} onChange={(e) => setCfg({ ...cfg, regional: { ...cfg.regional, defaultCurrency: e.target.value.toUpperCase() } })} /><ChipInput label="Countries" help="ISO 3166 alpha-2" value={cfg.regional.countries} onChange={(v) => manage && setCfg({ ...cfg, regional: { ...cfg.regional, countries: v.map((x) => x.toUpperCase()) } })} /></div>
        <div><Button variant="primary" loading={busy} disabled={!manage} onClick={() => save({ regional: cfg.regional }, 'Regional settings saved')}>Save</Button></div></div></Card>
        <Card><CardHeader title="Catalogue categories" description="Templates must belong to one of these." /><div className="card-body stack"><ChipInput value={cfg.categories} onChange={(v) => manage && setCfg({ ...cfg, categories: v })} /><div><Button variant="primary" loading={busy} disabled={!manage || cfg.categories.length === 0} onClick={() => save({ categories: cfg.categories }, 'Categories saved')}>Save categories</Button></div></div></Card></div>}
    </div>
  );
}
