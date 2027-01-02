import { useState } from 'react';
import { ExternalLink, FolderGit2, LockKeyhole } from 'lucide-react';
import { formatDate, relativeTime } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { Project } from '@solucien/types';
import { Alert, Button, Card, DataTable, EmptyState, ErrorState, KeyValue, Modal, PageHeader, Pagination, SearchInput, SelectField, StatusBadge, TextAreaField, useAsync, useDebounced, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';

export function ProjectsPage() {
  const { t } = useI18n();
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1); const dq = useDebounced(q); const [openId, setOpenId] = useState<string | null>(null);
  const list = useAsync(() => api.adminProjects({ q: dq, status, page }), [dq, status, page]);
  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.prj.title')} description={t('adm.prj.desc')} />
      <Card>
        <div className="card-header" style={{ flexWrap: 'wrap' }}><div style={{ width: 300, maxWidth: '100%' }}><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={t('adm.prj.search')} /></div>
          <div style={{ width: 180 }}><SelectField aria-label={t('adm.pay.status')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">{t('adm.pay.allStatuses')}</option>{['provisioning', 'ready', 'failed', 'cancelled', 'archived'].map((s) => <option key={s}>{s}</option>)}</SelectField></div></div>
        {list.error ? <div className="card-body"><ErrorState error={list.error} onRetry={list.reload} /></div> : <>
          <DataTable<Project> rows={list.data?.data ?? []} rowKey={(p) => p.id} onRowClick={(p) => setOpenId(p.id)} empty={<EmptyState icon={<FolderGit2 size={20} />} title={t('adm.prj.empty')} />}
            columns={[{ key: 'n', header: t('adm.prj.project'), render: (p) => <div><div className="strong">{p.name}</div><div className="small muted">{p.templateName} · v{p.versionLabel}</div></div> }, { key: 'o', header: t('adm.prj.owner'), render: (p) => p.ownerEmail }, { key: 's', header: t('adm.pay.status'), render: (p) => <StatusBadge status={p.status} /> }, { key: 'u', header: t('adm.prj.activity'), render: (p) => <span className="muted">{relativeTime(p.lastActivityAt)}</span> }]} />
          {list.data && <Pagination page={page} pageSize={list.data.meta.pageSize} total={list.data.meta.total} onChange={setPage} />}</>}
      </Card>
      {openId && <ProjectDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function ProjectDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth(); const { t } = useI18n(); const toast = useToast(); const { data: p, error, reload } = useAsync(() => api.adminProject(id), [id]);
  const [reason, setReason] = useState(''); const [hours, setHours] = useState('2'); const [busy, setBusy] = useState(false);
  const grant = async () => { setBusy(true); try { await api.grantAccess(id, { reason, hours: Number(hours) }); toast.success('Access granted', 'This view is now recorded in the audit log.'); setReason(''); reload(); } catch (e) { toast.error('Could not grant access', errMsg(e)); } finally { setBusy(false); } };
  return <Modal open onClose={onClose} size="lg" title={p?.name ?? t('adm.prj.project')} footer={<Button onClick={onClose}>{t('common.close')}</Button>}>
    {error ? <ErrorState error={error} onRetry={reload} /> : !p ? <p>{t('common.loading')}</p> : <div className="stack">
      <KeyValue items={[[t('adm.pay.status'), <StatusBadge status={p.status} />], [t('adm.prj.owner'), `${p.ownerName} · ${p.ownerEmail}`], [t('adm.tpl.template'), `${p.templateName} v${p.versionLabel}`], ['Pinned commit', <code>{p.commitSha.slice(0, 12)}</code>], [t('adm.src.repository'), p.repoUrl ? <a href={p.repoUrl} target="_blank" rel="noreferrer noopener">{p.repoFullName} <ExternalLink size={12} /></a> : '—'], ['Mode', p.mode], ['Created', formatDate(p.createdAt, true)], ['Collaborators', p.members?.length ? p.members.map((m) => `${m.email} (${m.role})`).join(', ') : 'None']]} />
      {p.job?.errorMessage && <Alert tone="danger" title={p.job.errorCode ?? 'Provisioning error'}>{p.job.errorMessage}</Alert>}
      <div><h4 style={{ marginBottom: 8 }}>{t('adm.prj.attempts')}</h4>{p.history.map((j) => <div key={j.id} className="row-between small" style={{ padding: '6px 0', borderTop: '1px solid var(--border)' }}><span><StatusBadge status={j.status} /> · attempt {j.attempts}</span><span className="muted">{relativeTime(j.updatedAt)}</span></div>)}</div>
      <div><h4 style={{ marginBottom: 8 }}>{t('adm.prj.config')}</h4>
        {p.grants?.length > 0 && <div className="stack-sm" style={{ marginBottom: 12 }}>
          {p.grants.map((g) => (
            <div key={g.id} className="row-between small" style={{ padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--surface-2)' }}>
              <div><div className="strong">Grant · expires {formatDate(g.expiresAt, true)}</div><div className="muted">{g.reason}</div></div>
              {can('project.grant_access') && <Button size="sm" variant="danger-outline" onClick={async () => {
                try { await api.revokeAccessGrant(p.id, g.id); toast.success('Access grant revoked'); reload(); } catch (e) { toast.error('Could not revoke', errMsg(e)); }
              }}>{t('adm.prj.revoke')}</Button>}
            </div>
          ))}
        </div>}
        {p.config ? <><Alert tone="warning" title="Private data — this view is audited"><div className="json" style={{ marginTop: 8 }}>{JSON.stringify(p.config, null, 2)}</div></Alert></> :
          <div className="stack-sm"><div className="row-sm muted"><LockKeyhole size={15} />{t('adm.prj.hidden')}</div>
            {can('project.grant_access') && <div className="stack-sm"><TextAreaField label="Reason (ticket reference and purpose)" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /><div className="row"><div style={{ width: 160 }}><SelectField label="Duration" value={hours} onChange={(e) => setHours(e.target.value)}>{['1', '2', '4', '8', '24'].map((h) => <option key={h} value={h}>{h} hour{h === '1' ? '' : 's'}</option>)}</SelectField></div><Button variant="primary" style={{ alignSelf: 'end' }} loading={busy} disabled={reason.trim().length < 10} onClick={grant}>{t('adm.prj.grantBtn')}</Button></div></div>}</div>}</div>
    </div>}</Modal>;
}
