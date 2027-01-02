import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, GitBranch, Lock } from 'lucide-react';
import { Alert, Button, Card, CardHeader, ErrorState, Field, PageLoading, SelectField, Switch, TemplateThumb, TextField, useAsync, useI18n } from '@solucien/ui';
import { api, errMsg, fieldErrors } from '../api';
import { usePlatform } from '../platform';

export function StartProject() {
  const { slug = '' } = useParams();
  const nav = useNavigate();
  const { config } = usePlatform();
  const { t: tr } = useI18n();
  const { data: t, error, loading, reload } = useAsync(() => api.template(slug), [slug]);
  const teams = useAsync(() => api.teams().catch(() => []), []);
  const [name, setName] = useState('');
  const [githubUsername, setGithubUsername] = useState('');
  const [teamId, setTeamId] = useState('');
  const [vals, setVals] = useState<Record<string, string | boolean>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const key = useRef(crypto.randomUUID());

  if (loading && !t) return <div className="container page"><PageLoading /></div>;
  if (error) return <div className="container page"><ErrorState error={error} onRetry={reload} /></div>;
  if (!t) return null;

  const blocked = t.access === 'contact' ? 'This template is provided through our sales team.'
    : t.access === 'paid' && !t.entitled ? 'Purchase this template before creating a project.'
    : null;
  const blockedAction = t.access === 'paid'
    ? <Link className="btn btn-primary btn-sm" to={`/checkout?template=${t.slug}`}>{tr('proj.purchase')}</Link>
    : t.access === 'contact'
      ? <Link className="btn btn-primary btn-sm" to={`/templates/${t.slug}?quote=1`}>{tr('proj.requestQuote')}</Link>
      : undefined;

  const submit = async () => {
    setBusy(true); setErr(null); setFe({});
    try {
      const p = await api.createProject({ templateSlug: t.slug, name, githubUsername: githubUsername.trim() || undefined, teamId: teamId || undefined, config: vals }, key.current);
      nav(`/projects/${p.id}`);
    } catch (e) { setErr(errMsg(e)); setFe(fieldErrors(e)); }
    finally { setBusy(false); }
  };
  const missing = t.configFields.some((f) => f.required && (vals[f.key] === undefined || vals[f.key] === ''));

  return <div className="container page"><div style={{ maxWidth: 720, margin: '0 auto' }} className="stack-lg">
    <div><Link to={`/templates/${t.slug}`} className="row-sm small" style={{ marginBottom: 12 }}><ArrowLeft size={14} />{t.name}</Link><h1>{tr('proj.startTitle')}</h1><p className="muted" style={{ marginTop: 6 }}>We’ll create a private repository from <strong>{t.name}</strong> v{t.versionInfo?.version}.</p></div>
    {blocked && <Alert tone="warning" title="Not available yet" action={blockedAction}>{blocked}</Alert>}
    {config.provisioningMode === 'sandbox' && <Alert tone="info" title="Demo environment">Provisioning is simulated end to end. No repository is created on GitHub.</Alert>}
    <Card><CardHeader title={tr('proj.details')} /><div className="card-body stack">{err && !Object.keys(fe).length && <Alert tone="danger">{err}</Alert>}
      <TextField label={tr('proj.projectName')} required value={name} error={fe.name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Consulting website" help="Used for your repository name." disabled={!!blocked} />
      <TextField label={tr('proj.githubUser')} value={githubUsername} error={fe.githubUsername} onChange={(e) => setGithubUsername(e.target.value)} placeholder="e.g. octocat" help="We’ll invite this account with write access once the private repository is created." disabled={!!blocked} />
      {(teams.data?.length ?? 0) > 0 && <SelectField label={tr('proj.teamScope')} value={teamId} onChange={(e) => setTeamId(e.target.value)} disabled={!!blocked}><option value="">{tr('proj.personalProject')}</option>{teams.data!.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}</SelectField>}
      {t.configFields.map((f) => f.type === 'select' ? <SelectField key={f.key} label={f.label} required={f.required} help={f.help} error={fe[f.key]} value={String(vals[f.key] ?? '')} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} disabled={!!blocked}><option value="">Select…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</SelectField>
        : f.type === 'boolean' ? <Field key={f.key} label={f.label} help={f.help}><Switch checked={!!vals[f.key]} onChange={(v) => setVals({ ...vals, [f.key]: v })} label={f.label} /></Field>
        : f.type === 'color' ? <Field key={f.key} label={f.label} required={f.required} help={f.help} error={fe[f.key]}><div className="row"><input type="color" className="input" style={{ width: 56, padding: 3 }} value={String(vals[f.key] || config.brand.primary)} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} disabled={!!blocked} /><code>{String(vals[f.key] || 'not set')}</code>{!vals[f.key] && !blocked && <Button size="sm" variant="ghost" onClick={() => setVals({ ...vals, [f.key]: config.brand.primary })}>Use {config.brand.primary}</Button>}</div></Field>
        : <TextField key={f.key} label={f.label} required={f.required} help={f.help} error={fe[f.key]} placeholder={f.placeholder} value={String(vals[f.key] ?? '')} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} disabled={!!blocked} />)}
      <Alert tone="info"><span className="row-sm"><Lock size={14} />Don’t enter passwords or API keys here. Configuration values are stored in your repository; add secrets to your own environment later.</span></Alert></div></Card>
    <div className="row" style={{ justifyContent: 'space-between' }}><div className="row-sm muted small"><GitBranch size={14} />Pinned to commit {t.versionInfo ? `v${t.versionInfo.version}` : ''}</div><Button variant="primary" size="lg" loading={busy} disabled={!!blocked || name.trim().length < 2 || missing} onClick={submit}>{tr('proj.createBtn')}</Button></div>
    <div className="card" style={{ overflow: 'hidden', maxWidth: 320 }}>
      <TemplateThumb style={t.thumbnailStyle} accent={typeof vals.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(vals.primaryColor) ? vals.primaryColor : t.accent} src={api.assetUrl(t.thumbnailAssetId)} />
      <div style={{ padding: '10px 14px', borderTop: '1px solid var(--border)' }} className="row-between small">
        <span className="strong truncate">{typeof vals.businessName === 'string' && vals.businessName.trim() ? vals.businessName : name || t.name}</span>
        <span className="mono muted">{String(vals.primaryColor || t.accent).toUpperCase()}</span>
      </div>
    </div>
  </div></div>;
}
