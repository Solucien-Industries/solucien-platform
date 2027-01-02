import { useState } from 'react';
import { ExternalLink, GitBranch, KeyRound, Lock, Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import { formatDate, relativeTime } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import { Alert, Badge, Button, Card, CardHeader, ConfirmDialog, DataTable, EmptyState, ErrorState, KeyValue, Modal, PageHeader, TextAreaField, TextField, useAsync, useI18n, useToast } from '@solucien/ui';
import type { ApprovedSource } from '@solucien/types';
import { api, errMsg } from '../api';
import { usePlatform } from '../platform';

export function SourcesPage() {
  const { can } = useAuth(); const { t } = useI18n(); const toast = useToast(); const manage = can('template.manage_source'); const { config } = usePlatform(); const [browse, setBrowse] = useState(false);
  const sources = useAsync(() => api.sources(), []); const conn = useAsync(() => api.githubConnection(), []);
  const [adding, setAdding] = useState(false); const [f, setF] = useState({ org: config.sourceOrg, repo: '', description: '' }); const [busy, setBusy] = useState(false); const [revoke, setRevoke] = useState<ApprovedSource | null>(null);
  const [creds, setCreds] = useState(false); const [c, setC] = useState({ appId: '', installationId: '', sourceInstallationId: '', privateKey: '' }); const [testing, setTesting] = useState(false);
  const add = async () => { setBusy(true); try { await api.addSource(f); toast.success('Source approved'); setAdding(false); setF({ org: config.sourceOrg, repo: '', description: '' }); sources.reload(); } catch (e) { toast.error('Could not add source', errMsg(e)); } finally { setBusy(false); } };
  const saveCreds = async () => { setBusy(true); try { await api.saveGithubSecrets({ appId: c.appId, installationId: c.installationId, ...(c.sourceInstallationId.trim() ? { sourceInstallationId: c.sourceInstallationId.trim() } : {}), privateKey: c.privateKey }); toast.success('Credentials stored securely'); setCreds(false); setC({ appId: '', installationId: '', sourceInstallationId: '', privateKey: '' }); conn.reload(); } catch (e) { toast.error('Could not store credentials', errMsg(e)); } finally { setBusy(false); } };
  const test = async () => { setTesting(true); try { const r = await api.testGithub(); conn.setData(r); if (r.healthy) toast.success('Connection healthy'); else toast.warn('Connection problem', r.message); } catch (e) { toast.error('Check failed', errMsg(e)); } finally { setTesting(false); } };
  const k = conn.data;
  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.src.title')} description={t('adm.src.desc')} />
      <Card><CardHeader title={t('adm.src.connTitle')} description={t('adm.src.connDesc')} actions={<>{manage && <Button size="sm" onClick={() => setCreds(true)}><KeyRound size={14} />{t('adm.src.updateCreds')}</Button>}{manage && <Button size="sm" loading={testing} onClick={test}><RefreshCw size={14} />{t('adm.src.testConn')}</Button>}</>} />
        <div className="card-body stack">{conn.error ? <ErrorState error={conn.error} onRetry={conn.reload} /> : k && <>
          {k.mode === 'sandbox' && <Alert tone="warning" title="Sandbox mode">{k.message} Set <code>GITHUB_MODE=live</code> and GitHub App credentials to create real repositories.</Alert>}
          {k.mode === 'live' && <Alert tone={k.healthy ? 'success' : 'danger'} title={k.healthy ? t('adm.healthy') : 'Connection problem'}>{k.message}</Alert>}
          <KeyValue items={[['Mode', <Badge tone={k.mode === 'live' ? 'success' : 'warning'}>{k.mode}</Badge>], ['Target organisation', <code>{k.targetOrg}</code>], ['App ID', k.appId ?? <span className="muted">Not configured</span>], ['Installation ID', k.installationId ?? <span className="muted">Not configured</span>], ['Private key', k.privateKeyConfigured ? <Badge tone="success">Stored (hidden)</Badge> : <span className="muted">Not configured</span>], ['Last checked', relativeTime(k.checkedAt)], ...(k.rateLimitRemaining != null ? [['API rate limit remaining', String(k.rateLimitRemaining)] as [string, string]] : [])]} /></>}</div></Card>
      <Card><CardHeader title={t('adm.src.approvedTitle')} actions={manage && <><Button size="sm" onClick={() => setBrowse(true)}><GitBranch size={14} />{t('adm.src.browse')} {config.sourceOrg}</Button><Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus size={14} />{t('adm.src.approveRepo')}</Button></>} />
        {sources.error ? <div className="card-body"><ErrorState error={sources.error} onRetry={sources.reload} /></div> : <DataTable<ApprovedSource> rows={sources.data ?? []} rowKey={(s) => s.id} empty={<EmptyState icon={<GitBranch size={20} />} title={t('adm.src.empty')} description={t('adm.src.emptyDesc')} />}
          columns={[{ key: 'r', header: t('adm.src.repository'), render: (s) => <div className="row-sm"><GitBranch size={15} /><span className="strong">{s.org}/{s.repo}</span></div> }, { key: 'd', header: t('adm.src.description'), render: (s) => <span className="muted">{s.description || '—'}</span> },
            { key: 's', header: t('adm.src.state'), render: (s) => s.active ? <Badge tone="success">{t('adm.src.approved')}</Badge> : <Badge>{t('adm.src.revoked')}</Badge> }, { key: 'c', header: t('adm.src.added'), render: (s) => <span className="muted">{formatDate(s.createdAt)}</span> },
            { key: 'a', header: '', align: 'right', render: (s) => manage && s.active ? <Button size="sm" variant="danger-outline" onClick={() => setRevoke(s)}><ShieldAlert size={14} />{t('adm.src.revoke')}</Button> : null }]} />}</Card>
      <Modal open={adding} onClose={() => setAdding(false)} title={t('adm.src.approveRepo')} footer={<><Button onClick={() => setAdding(false)}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!f.org || !f.repo} onClick={add}>{t('adm.src.approveRepo')}</Button></>}>
        <div className="stack"><div className="grid grid-2"><TextField label="Organisation" value={f.org} onChange={(e) => setF({ ...f, org: e.target.value })} placeholder={config.sourceOrg} /><TextField label={t('adm.src.repository')} value={f.repo} onChange={(e) => setF({ ...f, repo: e.target.value })} placeholder="corporate-website" /></div><TextField label={t('adm.src.description')} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div></Modal>
      <Modal open={creds} onClose={() => setCreds(false)} size="lg" title={t('adm.src.updateCreds')} footer={<><Button onClick={() => setCreds(false)}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!c.appId || !c.installationId || !c.privateKey} onClick={saveCreds}>{t('common.save')}</Button></>}>
        <div className="stack"><Alert tone="info">Values are encrypted before storage and cannot be read back. Entering new values replaces the old ones.</Alert><div className="grid grid-3"><TextField label="App ID" inputMode="numeric" value={c.appId} onChange={(e) => setC({ ...c, appId: e.target.value })} autoComplete="off" /><TextField label="Target Installation ID" inputMode="numeric" value={c.installationId} onChange={(e) => setC({ ...c, installationId: e.target.value })} autoComplete="off" /><TextField label="Source Installation ID" inputMode="numeric" placeholder="Optional (defaults to target)" value={c.sourceInstallationId} onChange={(e) => setC({ ...c, sourceInstallationId: e.target.value })} autoComplete="off" /></div>
          <TextAreaField label="Private key (PEM)" rows={6} value={c.privateKey} onChange={(e) => setC({ ...c, privateKey: e.target.value })} autoComplete="off" spellCheck={false} style={{ fontFamily: 'var(--mono)', fontSize: 12 }} /></div></Modal>
      <ConfirmDialog open={!!revoke} danger title="Revoke approval?" confirmLabel="Revoke" onClose={() => setRevoke(null)} onConfirm={async () => { await api.removeSource(revoke!.id); toast.success('Approval revoked'); sources.reload(); }}>
        <p>New versions can no longer be pinned from <strong>{revoke?.org}/{revoke?.repo}</strong>, and provisioning from existing versions will fail validation until it is approved again.</p></ConfirmDialog>
      {browse && <BrowseOrg onClose={() => setBrowse(false)} onApproved={() => sources.reload()} />}
    </div>
  );
}

function BrowseOrg({ onClose, onApproved }: { onClose: () => void; onApproved: () => void }) {
  const toast = useToast(); const { data, error, loading, reload, setData } = useAsync(() => api.orgRepositories(), []); const [busy, setBusy] = useState<string | null>(null);
  const approve = async (name: string, description: string) => {
    if (!data) return; setBusy(name);
    try { await api.addSource({ org: data.org, repo: name, description }); toast.success(`${name} approved`); setData({ ...data, repositories: data.repositories.map((r) => (r.name === name ? { ...r, approved: true } : r)) }); onApproved(); }
    catch (e) { toast.error('Could not approve', errMsg(e)); } finally { setBusy(null); }
  };
  return <Modal open onClose={onClose} size="lg" title={`Repositories in ${data?.org ?? 'your organisation'}`} footer={<Button onClick={onClose}>Done</Button>}>
    {error ? <ErrorState error={error} onRetry={reload} /> : loading || !data ? <p>Loading repositories…</p> : data.mode === 'sandbox' ? <Alert tone="warning" title="GitHub is in sandbox mode">Repository browsing needs a live GitHub connection. Add your GitHub App credentials and set <code>GITHUB_MODE=live</code>, or type a repository name under “Approve repository”.</Alert> :
      data.repositories.length === 0 ? <EmptyState icon={<GitBranch size={20} />} title="No repositories visible" description="Install the GitHub App on the organisation and grant it access to the template repositories." /> :
      <div className="stack-sm" style={{ maxHeight: 420, overflow: 'auto' }}>{data.repositories.map((r) => <div key={r.name} className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
        <div className="grow"><div className="row-sm"><a href={r.url} target="_blank" rel="noreferrer noopener" className="strong">{r.name}</a><ExternalLink size={12} />{r.private && <Badge plain><Lock size={11} style={{ marginRight: 3 }} />Private</Badge>}{r.isTemplate && <Badge tone="info" plain>Template repo</Badge>}{r.language && <span className="tag">{r.language}</span>}</div><div className="small muted">{r.description || 'No description'}</div></div>
        {r.approved ? <Badge tone="success">Approved</Badge> : <Button size="sm" loading={busy === r.name} onClick={() => approve(r.name, r.description)}>Approve</Button>}</div>)}</div>}
  </Modal>;
}
