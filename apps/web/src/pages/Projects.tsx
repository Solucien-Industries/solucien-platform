import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Copy, Download, ExternalLink, FolderGit2, GitBranch, GitPullRequest, History, Plus, Printer, Rocket, RotateCcw, Save, Trash2, UserPlus } from 'lucide-react';
import { formatDate, relativeTime } from '@solucien/utils';
import { Alert, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, Field, KeyValue, Modal, PageHeader, PageLoading, ProgressSteps, Segmented, SelectField, StatusBadge, TemplateThumb, TextField, useAsync, useI18n, usePolling, useToast } from '@solucien/ui';
import type { Project } from '@solucien/types';
import { api, errMsg } from '../api';

export function ProjectsList() {
  const { t } = useI18n();
  const list = useAsync(() => api.projects(), []);
  const teams = useAsync(() => api.teams().catch(() => []), []);
  const [scope, setScope] = useState<string>('all');
  const busy = (list.data ?? []).some((p) => p.status === 'provisioning');
  usePolling(list.reload, busy, 2500);
  if (list.error) return <div className="container page"><ErrorState error={list.error} onRetry={list.reload} /></div>;
  if (list.loading && !list.data) return <div className="container page"><PageLoading /></div>;
  const filtered = (list.data ?? []).filter((p) => scope === 'all' ? true : scope === 'personal' ? !p.teamId : p.teamId === scope);
  const scopeOptions = [{ id: 'all', label: t('projects.all') }, { id: 'personal', label: t('projects.personal') }, ...(teams.data ?? []).map((tm) => ({ id: tm.id, label: tm.name }))];
  return <div className="container page"><div className="stack-lg"><PageHeader title={t('projects.title')} description={t('projects.desc')} actions={<Link className="btn btn-primary" to="/templates"><Plus size={16} />{t('projects.new')}</Link>} />
    {(teams.data?.length ?? 0) > 0 && <div style={{ overflowX: 'auto' }}><Segmented options={scopeOptions} value={scope} onChange={setScope} /></div>}
    {filtered.length ? <div className="stack-sm">{filtered.map((p) => <Link key={p.id} to={`/projects/${p.id}`} className="card project-card"><div className="thumb-box"><TemplateThumb style={p.thumbnailStyle} accent={p.accent} src={api.assetUrl(p.thumbnailAssetId)} /></div><div className="grow"><div className="row wrap" style={{ gap: 8 }}><h3>{p.name}</h3><StatusBadge status={p.status} />{p.myRole !== 'owner' && <Badge plain>{p.myRole}</Badge>}</div><div className="small muted" style={{ marginTop: 4 }}>{p.templateName} · v{p.versionLabel} · active {relativeTime(p.lastActivityAt)}</div>{p.status === 'provisioning' && p.job && <div className="small" style={{ marginTop: 6, color: 'var(--primary-ink)' }}>{p.job.stages.find((s) => s.status === 'running')?.label ?? 'Queued…'}</div>}</div></Link>)}</div>
      : <div className="card"><EmptyState icon={<FolderGit2 size={20} />} title={t('projects.emptyTitle')} description={t('projects.emptyDesc')} action={<Link className="btn btn-primary" to="/templates">{t('saved.browse')}</Link>} /></div>}</div></div>;
}

export function ProjectWorkspace() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const { data: p, error, loading, reload, setData } = useAsync(() => api.project(id), [id]);
  usePolling(reload, p?.status === 'provisioning', 1500);
  const [dialog, setDialog] = useState<'share' | 'rename' | 'archive' | 'transfer' | null>(null);
  const [copied, setCopied] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const upgrades = useAsync(() => (p?.status === 'ready' ? api.projectUpgrades(id) : Promise.resolve(null)), [id, p?.status]);
  const deployLinks = useAsync(() => (p?.status === 'ready' ? api.deployLinks(id) : Promise.resolve([])), [id, p?.status]);

  if (loading && !p) return <div className="container page"><PageLoading /></div>;
  if (error) return <div className="container page"><ErrorState error={error} onRetry={reload} /></div>;
  if (!p) return null;

  const owner = p.myRole === 'owner';
  const canEdit = p.myRole !== 'viewer';
  const clone = p.repoUrl ? `git clone ${p.repoUrl}.git` : '';
  const retry = async () => {
    try { setData(await api.retryProject(p.id)); toast.info('Retrying', 'Completed steps are kept; nothing is duplicated.'); }
    catch (e) { toast.error('Could not retry', errMsg(e)); }
  };

  return <div className="container page"><div className="stack-lg">
    <div><Link to="/projects" className="row-sm small" style={{ marginBottom: 12 }}><ArrowLeft size={14} />{t('proj.backList')}</Link>
      <div className="page-header"><div><div className="row wrap" style={{ gap: 10 }}><h1>{p.name}</h1><StatusBadge status={p.status} />{!owner && <Badge plain>{p.myRole}</Badge>}</div><p>{p.templateName} · v{p.versionLabel} · created {formatDate(p.createdAt)}</p></div>{canEdit && <Button onClick={() => setDialog('rename')}>{t('proj.rename')}</Button>}</div></div>
    {p.status === 'provisioning' && p.job && <Card><CardHeader title={t('proj.settingUp')} description={t('proj.settingUpSub')} /><div className="card-body"><ProgressSteps steps={p.job.stages} /></div></Card>}
    {p.status === 'failed' && <Alert tone="danger" title={t('proj.setupFailed')} action={owner ? <Button variant="primary" size="sm" onClick={retry}><RotateCcw size={14} />{t('proj.retrySafely')}</Button> : undefined}>{p.job?.errorMessage ?? 'Something went wrong.'} Nothing was duplicated, so retrying is safe.{p.job && <div style={{ marginTop: 16 }}><ProgressSteps steps={p.job.stages} /></div>}</Alert>}
    {p.status === 'cancelled' && <Alert tone="warning" title="Setup was cancelled" action={owner ? <Button size="sm" onClick={retry}>Resume</Button> : undefined}>Provisioning was stopped before it finished.</Alert>}
    {p.status === 'ready' && <div className="grid grid-2" style={{ alignItems: 'start' }}>
      <Card><CardHeader title={t('proj.yourRepo')} description={t('proj.yourRepoSub')} /><div className="card-body stack">
        {p.mode === 'sandbox' && <Alert tone="warning" title="Sandbox repository">This is a demo environment, so the repository below was simulated and does not exist on GitHub.</Alert>}
        {p.repoUrl && <><a className="btn btn-primary" href={p.repoUrl} target="_blank" rel="noreferrer noopener"><GitBranch size={16} />{t('proj.openGithub')}<ExternalLink size={14} /></a><div className="clone"><span className="grow truncate">{clone}</span><button className="btn btn-ghost btn-sm btn-icon" aria-label="Copy clone command" onClick={() => { void navigator.clipboard?.writeText(clone); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check size={14} /> : <Copy size={14} />}</button></div></>}
        <KeyValue items={[['Repository', p.repoFullName ?? '—'], ['Template version', `v${p.versionLabel}`], ['Pinned commit', <code>{p.commitSha.slice(0, 10)}</code>], ...(p.githubUsername ? [['Collaborator invited', <code>@{p.githubUsername}</code>] as [string, any]] : [])]} /></div></Card>
      <ConfigCard p={p} canEdit={canEdit} onSaved={setData} /></div>}
    {p.status === 'ready' && <SetupChecklistCard p={p} canEdit={canEdit} onSaved={setData} />}
    {p.status === 'ready' && <SnapshotsCard p={p} canEdit={canEdit} onRestored={reload} />}
    {p.status === 'ready' && (deployLinks.data?.length ?? 0) > 0 && <Card><CardHeader title={t('proj.deploy')} description={t('proj.deploySub')} /><div className="card-body grid grid-2">
      {deployLinks.data!.map((d) => <a key={d.provider} href={d.url} target="_blank" rel="noreferrer noopener" className="card card-pad row-between" style={{ textDecoration: 'none', color: 'inherit' }}>
        <div><div className="strong row-sm"><Rocket size={14} color="var(--primary-ink)" />{d.label}</div><div className="small muted" style={{ marginTop: 3 }}>{d.description}</div></div>
        <ExternalLink size={14} className="muted" />
      </a>)}
    </div></Card>}
    {p.status === 'ready' && upgrades.data && (upgrades.data.latestVersion || upgrades.data.upgrades.length > 0) && <Card><CardHeader title={t('proj.upgrades')} description={`Currently pinned to v${upgrades.data.currentVersion}.`} /><div className="card-body stack">
      {upgrades.data.latestVersion && <div className="stack-sm">
        <div className="row-between wrap"><div><div className="strong">Version v{upgrades.data.latestVersion.version} is available</div><div className="small muted">{upgrades.data.latestVersion.releaseNotes || 'Open a pull request to bump your pinned template manifest.'}</div></div>
          {canEdit && <Button variant="primary" size="sm" loading={upgrading} onClick={async () => {
            setUpgrading(true);
            try { const u = await api.openUpgradePr(p.id); toast.success('Upgrade PR opened', u.prUrl ?? u.branchName); upgrades.reload(); }
            catch (e) { toast.error('Could not open upgrade PR', errMsg(e)); } finally { setUpgrading(false); }
          }}><GitPullRequest size={14} />{t('proj.openPr')}</Button>}</div>
        {upgrades.data.latestVersion.breakingChanges && <Alert tone="warning" title="Breaking changes">{upgrades.data.latestVersion.breakingChanges}</Alert>}
      </div>}
      {upgrades.data.upgrades.length > 0 && <div className="stack-sm">{upgrades.data.upgrades.map((u) => <div key={u.id} className="row-between" style={{ paddingTop: 8, borderTop: '1px solid var(--border)' }}>
        <div className="small"><strong>v{u.toVersionLabel}</strong> · <code>{u.branchName}</code></div>
        <div className="row-sm"><StatusBadge status={u.status === 'pr_open' ? 'ready' : u.status} />{u.prUrl && <a className="btn btn-ghost btn-sm" href={u.prUrl} target="_blank" rel="noreferrer noopener">View PR<ExternalLink size={12} /></a>}</div>
      </div>)}</div>}
    </div></Card>}
    <Card><CardHeader title={t('proj.collab')} description={owner ? t('proj.collabSub') : undefined} actions={owner && p.status !== 'failed' && <Button size="sm" onClick={() => setDialog('share')}><UserPlus size={14} />{t('proj.share')}</Button>} />
      <div className="card-body stack-sm"><div className="row-between"><div className="row-sm"><span className="strong">{p.ownerName ?? 'Owner'}</span></div><Badge plain>Owner</Badge></div>
        {(p.members ?? []).map((m) => <div key={m.userId} className="row-between" style={{ paddingTop: 8, borderTop: '1px solid var(--border)' }}><div><div className="strong">{m.name}</div><div className="small muted">{m.email}</div></div><div className="row-sm"><Badge plain>{m.role}</Badge>{owner && <Button size="sm" variant="ghost" icon aria-label={`Remove ${m.name}`} onClick={async () => { try { setData(await api.removeMember(p.id, m.userId)); } catch (e) { toast.error('Could not remove', errMsg(e)); } }}><Trash2 size={14} /></Button>}</div></div>)}</div></Card>
    {owner && <Card><CardHeader title={t('proj.danger')} /><div className="card-body row-between wrap"><div><div className="strong">{t('proj.transfer')}</div><div className="small muted">Archiving hides the project. Your repository is never deleted automatically.</div></div><div className="row-sm"><Button onClick={() => setDialog('transfer')}>{t('proj.transfer')}</Button><Button variant="danger-outline" onClick={() => setDialog('archive')}>{t('proj.archive')}</Button></div></div></Card>}
    {dialog === 'rename' && <RenameDialog p={p} onClose={() => setDialog(null)} onDone={setData} />}
    {dialog === 'share' && <ShareDialog p={p} onClose={() => setDialog(null)} onDone={setData} />}
    <ConfirmDialog open={dialog === 'archive'} danger title="Archive this project?" confirmLabel={t('proj.archive')} requireText={p.name} onClose={() => setDialog(null)} onConfirm={async () => { await api.archiveProject(p.id, p.name); toast.success('Project archived'); nav('/projects'); }}><p>It will disappear from your projects. The repository on GitHub is left untouched.</p></ConfirmDialog>
    {dialog === 'transfer' && <TransferDialog p={p} onClose={() => setDialog(null)} onDone={() => nav('/projects')} />}
  </div></div>;
}

function downloadSpecCardPng(p: Project, doneCount: number, totalCount: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const primary = isHexColor(p.config?.primaryColor) ? String(p.config.primaryColor) : (p.accent || '#A70B18');
  const grad = ctx.createLinearGradient(0, 0, 1200, 675);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.55, primary);
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 675);

  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.roundRect(56, 56, 1088, 563, 28);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  ctx.fillText('SOLUCIEN PROJECT SPEC CARD', 100, 124);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 54px system-ui, -apple-system, sans-serif';
  ctx.fillText(p.name.slice(0, 32), 100, 210);

  ctx.fillStyle = 'rgba(255,255,255,0.86)';
  ctx.font = '500 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${p.templateName}  ·  v${p.versionLabel}  ·  ${p.status.toUpperCase()}`, 100, 260);

  ctx.font = '500 20px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.fillText(`Repository: ${p.repoFullName ?? p.name}`, 100, 340);
  ctx.fillText(`Pinned commit: ${p.commitSha.slice(0, 12)}`, 100, 380);
  ctx.fillText(`Launch checklist: ${doneCount}/${totalCount} complete`, 100, 420);

  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.font = '500 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Generated ${new Date().toLocaleDateString()} · Solucien Industries (Pty) Ltd.`, 100, 560);

  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  const safeSlug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || p.id;
  a.download = `${safeSlug}-spec-card.png`;
  a.click();
}

function SetupChecklistCard({ p, canEdit, onSaved }: { p: Project; canEdit: boolean; onSaved: (p: Project) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [celebrate, setCelebrate] = useState(false);
  const items: Array<{ key: 'cloned' | 'env' | 'team' | 'deployed' | 'verified'; label: string }> = [
    { key: 'cloned', label: t('checklist.cloned') },
    { key: 'env', label: t('checklist.env') },
    { key: 'team', label: t('checklist.team') },
    { key: 'deployed', label: t('checklist.deployed') },
    { key: 'verified', label: t('checklist.verified') },
  ];
  const state = p.checklist ?? {};
  const doneCount = items.filter((i) => !!state[i.key]).length;
  const pct = Math.round((doneCount / items.length) * 100);
  const ringR = 20;
  const ringC = 2 * Math.PI * ringR;
  const toggle = async (key: 'cloned' | 'env' | 'team' | 'deployed' | 'verified', done: boolean) => {
    try {
      const updated = await api.updateProjectChecklist(p.id, key, done);
      onSaved(updated);
      const nextDone = items.filter((i) => !!(updated.checklist ?? {})[i.key]).length;
      if (done && nextDone === items.length) {
        setCelebrate(true);
        toast.success('Ready to share!', 'Every launch checklist step is complete.');
        setTimeout(() => setCelebrate(false), 3200);
      }
    } catch (e) { toast.error('Could not update checklist', errMsg(e)); }
  };
  return (
    <Card className={`checklist-card${celebrate ? ' celebrate' : ''}`}>
      {celebrate && (
        <div className="confetti-layer" aria-hidden>
          {Array.from({ length: 14 }, (_, i) => (
            <span key={i} className="confetti-piece" style={{ left: `${8 + (i * 6.5)}%`, animationDelay: `${(i % 5) * 80}ms` }} />
          ))}
        </div>
      )}
      <CardHeader
        title={t('checklist.title')}
        description={t('checklist.desc')}
        actions={
          <div className="row-sm wrap">
            <div className="progress-ring-wrap" aria-label={`${pct}% complete`}>
              <svg width="48" height="48" viewBox="0 0 48 48">
                <circle cx="24" cy="24" r={ringR} fill="none" stroke="rgba(128,128,128,0.2)" strokeWidth="4" />
                <circle cx="24" cy="24" r={ringR} fill="none" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" strokeDasharray={ringC} strokeDashoffset={ringC - (ringC * pct) / 100} transform="rotate(-90 24 24)" style={{ transition: 'stroke-dashoffset 0.35s ease' }} />
              </svg>
              <span className="progress-ring-label mono">{doneCount}/{items.length}</span>
            </div>
            <Button size="sm" variant="secondary" onClick={() => downloadSpecCardPng(p, doneCount, items.length)}><Download size={13} />Spec card</Button>
            <Button size="sm" variant="ghost" onClick={() => window.print()}><Printer size={13} />PDF</Button>
          </div>
        }
      />
      <div className="card-body stack">
        {doneCount === items.length && <Alert tone="success" title="Launch complete">Your project is ready to share — download the spec card above for client handoff.</Alert>}
        <div className="stack-sm">
          {items.map((item) => (
            <label key={item.key} className={`checklist-item ${state[item.key] ? 'done' : ''}`}>
              <input type="checkbox" checked={!!state[item.key]} disabled={!canEdit} onChange={(e) => void toggle(item.key, e.target.checked)} />
              <span className="small">{item.label}</span>
            </label>
          ))}
        </div>
      </div>
    </Card>
  );
}

function SnapshotsCard({ p, canEdit, onRestored }: { p: Project; canEdit: boolean; onRestored: () => void }) {
  const toast = useToast();
  const snaps = useAsync(() => api.projectSnapshots(p.id).catch(() => []), [p.id, p.updatedAt]);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const saveSnap = async () => {
    setBusy(true);
    try {
      await api.createProjectSnapshot(p.id, label.trim() || `Checkpoint ${new Date().toLocaleTimeString()}`);
      setLabel('');
      snaps.reload();
      toast.success('Snapshot saved');
    } catch (e) { toast.error('Could not save snapshot', errMsg(e)); }
    finally { setBusy(false); }
  };

  const restore = async (id: string, snapLabel: string) => {
    try {
      await api.restoreProjectSnapshot(p.id, id);
      toast.success('Snapshot restored', `Reverted to “${snapLabel}”.`);
      onRestored();
      snaps.reload();
    } catch (e) { toast.error('Could not restore', errMsg(e)); }
  };

  return (
    <Card>
      <CardHeader title="Version snapshots" description="Restore earlier branding or configuration states at any time." />
      <div className="card-body stack">
        {canEdit && (
          <div className="row wrap" style={{ gap: 8 }}>
            <div className="grow" style={{ minWidth: 200 }}>
              <TextField placeholder="Snapshot label, e.g. Before color refresh" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} />
            </div>
            <Button size="sm" variant="secondary" loading={busy} onClick={saveSnap}><Save size={14} />Save snapshot</Button>
          </div>
        )}
        {(snaps.data?.length ?? 0) === 0 ? (
          <p className="small muted">Snapshots appear automatically whenever you save project settings.</p>
        ) : (
          <div className="stack-sm">
            {snaps.data!.slice(0, 6).map((s) => (
              <div key={s.id} className="row-between wrap" style={{ padding: '8px 0', borderTop: '1px solid var(--border)', gap: 8 }}>
                <div className="row-sm small">
                  <History size={14} className="muted" />
                  <strong>{s.label}</strong>
                  <span className="muted">{relativeTime(s.createdAt)}{s.createdByName ? ` · ${s.createdByName}` : ''}</span>
                </div>
                {canEdit && (
                  <Button size="sm" variant="ghost" onClick={() => void restore(s.id, s.label)}><RotateCcw size={13} />Restore</Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());

function ConfigCard({ p, canEdit, onSaved }: { p: Project; canEdit: boolean; onSaved: (p: Project) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [vals, setVals] = useState<Record<string, string | boolean>>(() => ({ ...(p.config ?? {}) }) as Record<string, string | boolean>);
  const [busy, setBusy] = useState(false);
  const configKey = JSON.stringify(p.config ?? {});
  useEffect(() => { setVals({ ...(p.config ?? {}) } as Record<string, string | boolean>); }, [configKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = Object.keys(p.config ?? {});
  const dirty = JSON.stringify(vals) !== configKey;
  const save = async () => { setBusy(true); try { onSaved(await api.updateProjectConfig(p.id, vals)); toast.success('Configuration saved', 'Applies to future deployments of your repository.'); } catch (e) { toast.error('Could not save', errMsg(e)); } finally { setBusy(false); } };
  return <Card><CardHeader title={t('proj.config')} description={t('proj.configSub')} /><div className="card-body stack">{keys.length === 0 ? <p className="muted small">This template has no configuration values.</p> : keys.map((k) => {
    const label = k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
    const raw = (p.config ?? {})[k];
    if (typeof raw === 'boolean') {
      return <label key={k} className="checkbox"><input type="checkbox" checked={!!vals[k]} disabled={!canEdit} onChange={(e) => setVals({ ...vals, [k]: e.target.checked })} /><span>{label}</span></label>;
    }
    if (/color/i.test(k) || isHexColor(raw)) {
      const hex = isHexColor(vals[k]) ? String(vals[k]) : '#a70b18';
      return (
        <Field key={k} label={label}>
          <div className="row">
            <input type="color" className="input" style={{ width: 56, padding: 3 }} value={hex} disabled={!canEdit} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} aria-label={label} />
            <TextField value={String(vals[k] ?? '')} disabled={!canEdit} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />
          </div>
        </Field>
      );
    }
    return <TextField key={k} label={label} value={String(vals[k] ?? '')} disabled={!canEdit} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />;
  })}
    {canEdit && keys.length > 0 && <div><Button variant="primary" loading={busy} disabled={!dirty} onClick={save}>{t('proj.saveConfig')}</Button></div>}</div></Card>;
}
function RenameDialog({ p, onClose, onDone }: { p: Project; onClose: () => void; onDone: (p: Project) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(p.name); const [busy, setBusy] = useState(false); const toast = useToast();
  return <Modal open onClose={onClose} title={t('proj.rename')} footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={name.trim().length < 2 || name === p.name} onClick={async () => { setBusy(true); try { onDone(await api.renameProject(p.id, name)); onClose(); } catch (e) { toast.error('Could not rename', errMsg(e)); } finally { setBusy(false); } }}>{t('common.save')}</Button></>}><TextField label={t('proj.projectName')} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus /></Modal>;
}
function ShareDialog({ p, onClose, onDone }: { p: Project; onClose: () => void; onDone: (p: Project) => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState(''); const [role, setRole] = useState<'editor' | 'viewer'>('viewer'); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  return <Modal open onClose={onClose} title={t('proj.share')} footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!email} onClick={async () => { setBusy(true); setErr(null); try { onDone(await api.addMember(p.id, email, role)); onClose(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } }}>{t('proj.share')}</Button></>}>
    <div className="stack">{err && <Alert tone="danger">{err}</Alert>}<TextField label="Their email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} help="They need an account already." autoFocus /><SelectField label="Access" value={role} onChange={(e) => setRole(e.target.value as 'editor' | 'viewer')}><option value="viewer">Viewer — can see the project</option><option value="editor">Editor — can also rename and change configuration</option></SelectField></div></Modal>;
}
function TransferDialog({ p, onClose, onDone }: { p: Project; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState(''); const [confirm, setConfirm] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const toast = useToast();
  return <Modal open onClose={onClose} title={t('proj.transfer')} footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="danger" loading={busy} disabled={!email || confirm !== p.name} onClick={async () => { setBusy(true); setErr(null); try { await api.transferProject(p.id, email, confirm); toast.success('Ownership transferred'); onDone(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } }}>{t('proj.transfer')}</Button></>}>
    <div className="stack">{err && <Alert tone="danger">{err}</Alert>}<Alert tone="warning">You’ll become an editor. Only the new owner can undo this.</Alert><TextField label="New owner’s email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /><TextField label={`Type “${p.name}” to confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div></Modal>;
}
