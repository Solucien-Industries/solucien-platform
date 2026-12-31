import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Copy, ExternalLink, FolderGit2, GitBranch, Plus, RotateCcw, Trash2, UserPlus } from 'lucide-react';
import { formatDate, relativeTime } from '@solucien/utils';
import { Alert, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, KeyValue, Modal, PageHeader, PageLoading, ProgressSteps, SelectField, StatusBadge, TemplateThumb, TextField, useAsync, usePolling, useToast } from '@solucien/ui';
import type { Project } from '@solucien/types';
import { api, errMsg } from '../api';

export function ProjectsList() {
  const list = useAsync(() => api.projects(), []); const busy = (list.data ?? []).some((p) => p.status === 'provisioning'); usePolling(list.reload, busy, 2500);
  if (list.error) return <div className="container page"><ErrorState error={list.error} onRetry={list.reload} /></div>; if (list.loading && !list.data) return <div className="container page"><PageLoading /></div>;
  return <div className="container page"><div className="stack-lg"><PageHeader title="My projects" description="Everything you own or have been invited to." actions={<Link className="btn btn-primary" to="/templates"><Plus size={16} />New project</Link>} />
    {list.data?.length ? <div className="stack-sm">{list.data.map((p) => <Link key={p.id} to={`/projects/${p.id}`} className="card project-card"><div className="thumb-box"><TemplateThumb style={p.thumbnailStyle} accent={p.accent} /></div><div className="grow"><div className="row wrap" style={{ gap: 8 }}><h3>{p.name}</h3><StatusBadge status={p.status} />{p.myRole !== 'owner' && <Badge plain>{p.myRole}</Badge>}</div><div className="small muted" style={{ marginTop: 4 }}>{p.templateName} · v{p.versionLabel} · active {relativeTime(p.lastActivityAt)}</div>{p.status === 'provisioning' && p.job && <div className="small" style={{ marginTop: 6, color: 'var(--primary)' }}>{p.job.stages.find((s) => s.status === 'running')?.label ?? 'Queued…'}</div>}</div></Link>)}</div>
      : <div className="card"><EmptyState icon={<FolderGit2 size={20} />} title="No projects yet" description="Pick a template and we’ll set up your private repository." action={<Link className="btn btn-primary" to="/templates">Browse templates</Link>} /></div>}</div></div>;
}

export function ProjectWorkspace() {
  const { id = '' } = useParams(); const nav = useNavigate(); const toast = useToast(); const { data: p, error, loading, reload, setData } = useAsync(() => api.project(id), [id]);
  usePolling(reload, p?.status === 'provisioning', 1500);
  const [dialog, setDialog] = useState<'share' | 'rename' | 'archive' | 'transfer' | null>(null); const [copied, setCopied] = useState(false);
  if (loading && !p) return <div className="container page"><PageLoading /></div>; if (error) return <div className="container page"><ErrorState error={error} onRetry={reload} /></div>; if (!p) return null;
  const owner = p.myRole === 'owner'; const canEdit = p.myRole !== 'viewer'; const clone = p.repoUrl ? `git clone ${p.repoUrl}.git` : '';
  const retry = async () => { try { setData(await api.retryProject(p.id)); toast.info('Retrying', 'Completed steps are kept; nothing is duplicated.'); } catch (e) { toast.error('Could not retry', errMsg(e)); } };
  return <div className="container page"><div className="stack-lg">
    <div><Link to="/projects" className="row-sm small" style={{ marginBottom: 12 }}><ArrowLeft size={14} />My projects</Link>
      <div className="page-header"><div><div className="row wrap" style={{ gap: 10 }}><h1>{p.name}</h1><StatusBadge status={p.status} />{!owner && <Badge plain>{p.myRole}</Badge>}</div><p>{p.templateName} · v{p.versionLabel} · created {formatDate(p.createdAt)}</p></div>{canEdit && <Button onClick={() => setDialog('rename')}>Rename</Button>}</div></div>
    {p.status === 'provisioning' && p.job && <Card><CardHeader title="Setting up your project" description="This usually takes under a minute. You can leave this page — we’ll notify you when it’s ready." /><div className="card-body"><ProgressSteps steps={p.job.stages} /></div></Card>}
    {p.status === 'failed' && <Alert tone="danger" title="Setup didn’t finish" action={owner ? <Button variant="primary" size="sm" onClick={retry}><RotateCcw size={14} />Retry safely</Button> : undefined}>{p.job?.errorMessage ?? 'Something went wrong.'} Nothing was duplicated, so retrying is safe.{p.job && <div style={{ marginTop: 16 }}><ProgressSteps steps={p.job.stages} /></div>}</Alert>}
    {p.status === 'cancelled' && <Alert tone="warning" title="Setup was cancelled" action={owner ? <Button size="sm" onClick={retry}>Resume</Button> : undefined}>Provisioning was stopped before it finished.</Alert>}
    {p.status === 'ready' && <div className="grid grid-2" style={{ alignItems: 'start' }}>
      <Card><CardHeader title="Your repository" description="Private, and yours to change." /><div className="card-body stack">
        {p.mode === 'sandbox' && <Alert tone="warning" title="Sandbox repository">This is a demo environment, so the repository below was simulated and does not exist on GitHub.</Alert>}
        {p.repoUrl && <><a className="btn btn-primary" href={p.repoUrl} target="_blank" rel="noreferrer noopener"><GitBranch size={16} />Open on GitHub<ExternalLink size={14} /></a><div className="clone"><span className="grow truncate">{clone}</span><button className="btn btn-ghost btn-sm btn-icon" aria-label="Copy clone command" onClick={() => { void navigator.clipboard?.writeText(clone); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check size={14} /> : <Copy size={14} />}</button></div></>}
        <KeyValue items={[['Repository', p.repoFullName ?? '—'], ['Template version', `v${p.versionLabel}`], ['Pinned commit', <code>{p.commitSha.slice(0, 10)}</code>]]} /></div></Card>
      <ConfigCard p={p} canEdit={canEdit} onSaved={setData} /></div>}
    <Card><CardHeader title="Collaborators" description={owner ? 'People you share this project with.' : undefined} actions={owner && p.status !== 'failed' && <Button size="sm" onClick={() => setDialog('share')}><UserPlus size={14} />Share</Button>} />
      <div className="card-body stack-sm"><div className="row-between"><div className="row-sm"><span className="strong">{p.ownerName ?? 'Owner'}</span></div><Badge plain>Owner</Badge></div>
        {(p.members ?? []).map((m) => <div key={m.userId} className="row-between" style={{ paddingTop: 8, borderTop: '1px solid var(--border)' }}><div><div className="strong">{m.name}</div><div className="small muted">{m.email}</div></div><div className="row-sm"><Badge plain>{m.role}</Badge>{owner && <Button size="sm" variant="ghost" icon aria-label={`Remove ${m.name}`} onClick={async () => { try { setData(await api.removeMember(p.id, m.userId)); } catch (e) { toast.error('Could not remove', errMsg(e)); } }}><Trash2 size={14} /></Button>}</div></div>)}</div></Card>
    {owner && <Card><CardHeader title="Danger zone" /><div className="card-body row-between wrap"><div><div className="strong">Transfer or archive</div><div className="small muted">Archiving hides the project. Your repository is never deleted automatically.</div></div><div className="row-sm"><Button onClick={() => setDialog('transfer')}>Transfer ownership</Button><Button variant="danger-outline" onClick={() => setDialog('archive')}>Archive project</Button></div></div></Card>}
    {dialog === 'rename' && <RenameDialog p={p} onClose={() => setDialog(null)} onDone={setData} />}{dialog === 'share' && <ShareDialog p={p} onClose={() => setDialog(null)} onDone={setData} />}
    <ConfirmDialog open={dialog === 'archive'} danger title="Archive this project?" confirmLabel="Archive project" requireText={p.name} onClose={() => setDialog(null)} onConfirm={async () => { await api.archiveProject(p.id, p.name); toast.success('Project archived'); nav('/projects'); }}><p>It will disappear from your projects. The repository on GitHub is left untouched.</p></ConfirmDialog>
    {dialog === 'transfer' && <TransferDialog p={p} onClose={() => setDialog(null)} onDone={() => nav('/projects')} />}
  </div></div>;
}

function ConfigCard({ p, canEdit, onSaved }: { p: Project; canEdit: boolean; onSaved: (p: Project) => void }) {
  const toast = useToast();
  const [vals, setVals] = useState<Record<string, string | boolean>>(() => ({ ...(p.config ?? {}) }) as Record<string, string | boolean>);
  const [busy, setBusy] = useState(false);
  const configKey = JSON.stringify(p.config ?? {});
  useEffect(() => { setVals({ ...(p.config ?? {}) } as Record<string, string | boolean>); }, [configKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = Object.keys(p.config ?? {});
  const dirty = JSON.stringify(vals) !== configKey;
  const save = async () => { setBusy(true); try { onSaved(await api.updateProjectConfig(p.id, vals)); toast.success('Configuration saved', 'Applies to future deployments of your repository.'); } catch (e) { toast.error('Could not save', errMsg(e)); } finally { setBusy(false); } };
  return <Card><CardHeader title="Configuration" description="Values you provided when creating the project." /><div className="card-body stack">{keys.length === 0 ? <p className="muted small">This template has no configuration values.</p> : keys.map((k) => {
    const label = k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
    return typeof (p.config ?? {})[k] === 'boolean'
      ? <label key={k} className="checkbox"><input type="checkbox" checked={!!vals[k]} disabled={!canEdit} onChange={(e) => setVals({ ...vals, [k]: e.target.checked })} /><span>{label}</span></label>
      : <TextField key={k} label={label} value={String(vals[k] ?? '')} disabled={!canEdit} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} />;
  })}
    {canEdit && keys.length > 0 && <div><Button variant="primary" loading={busy} disabled={!dirty} onClick={save}>Save configuration</Button></div>}</div></Card>;
}
function RenameDialog({ p, onClose, onDone }: { p: Project; onClose: () => void; onDone: (p: Project) => void }) {
  const [name, setName] = useState(p.name); const [busy, setBusy] = useState(false); const toast = useToast();
  return <Modal open onClose={onClose} title="Rename project" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={name.trim().length < 2 || name === p.name} onClick={async () => { setBusy(true); try { onDone(await api.renameProject(p.id, name)); onClose(); } catch (e) { toast.error('Could not rename', errMsg(e)); } finally { setBusy(false); } }}>Save</Button></>}><TextField label="Project name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus /></Modal>;
}
function ShareDialog({ p, onClose, onDone }: { p: Project; onClose: () => void; onDone: (p: Project) => void }) {
  const [email, setEmail] = useState(''); const [role, setRole] = useState<'editor' | 'viewer'>('viewer'); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  return <Modal open onClose={onClose} title="Share project" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!email} onClick={async () => { setBusy(true); setErr(null); try { onDone(await api.addMember(p.id, email, role)); onClose(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } }}>Share</Button></>}>
    <div className="stack">{err && <Alert tone="danger">{err}</Alert>}<TextField label="Their email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} help="They need an account already." autoFocus /><SelectField label="Access" value={role} onChange={(e) => setRole(e.target.value as 'editor' | 'viewer')}><option value="viewer">Viewer — can see the project</option><option value="editor">Editor — can also rename and change configuration</option></SelectField></div></Modal>;
}
function TransferDialog({ p, onClose, onDone }: { p: Project; onClose: () => void; onDone: () => void }) {
  const [email, setEmail] = useState(''); const [confirm, setConfirm] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const toast = useToast();
  return <Modal open onClose={onClose} title="Transfer ownership" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} disabled={!email || confirm !== p.name} onClick={async () => { setBusy(true); setErr(null); try { await api.transferProject(p.id, email, confirm); toast.success('Ownership transferred'); onDone(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } }}>Transfer</Button></>}>
    <div className="stack">{err && <Alert tone="danger">{err}</Alert>}<Alert tone="warning">You’ll become an editor. Only the new owner can undo this.</Alert><TextField label="New owner’s email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /><TextField label={`Type “${p.name}” to confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div></Modal>;
}
