import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RotateCcw, Workflow, XCircle } from 'lucide-react';
import { relativeTime } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { ProvisioningJob } from '@solucien/types';
import { Alert, Badge, Button, Card, DataTable, EmptyState, ErrorState, KeyValue, Modal, PageHeader, Pagination, ProgressSteps, Stat, StatusBadge, useAsync, useI18n, usePolling, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';

export function ProvisioningPage() {
  const { can } = useAuth(); const { t } = useI18n(); const toast = useToast(); const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? '';
  const setStatus = (s: string) => { const n = new URLSearchParams(sp); if (s) n.set('status', s); else n.delete('status'); setSp(n, { replace: true }); };
  const [page, setPage] = useState(1); const [open, setOpen] = useState<ProvisioningJob | null>(null);
  const sum = useAsync(() => api.provisioningSummary(), []); const list = useAsync(() => api.provisioning({ status, page }), [status, page]);
  const active = (list.data?.data ?? []).some((j) => ['queued', 'running'].includes(j.status));
  usePolling(() => { list.reload(); sum.reload(); }, active, 2000);
  const act = async (fn: () => Promise<ProvisioningJob>, ok: string) => { try { const j = await fn(); toast.success(ok); setOpen(j); list.reload(); sum.reload(); } catch (e) { toast.error('Action failed', errMsg(e)); } };
  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.prov.title')} description={t('adm.prov.desc')} />
      {sum.data && <div className="grid grid-4"><Stat label={t('adm.prov.totalJobs')} value={sum.data.total} /><Stat label={t('adm.prov.succeeded')} value={sum.data.succeeded} sub={sum.data.successRate == null ? undefined : `${sum.data.successRate}% success rate`} /><Stat label={t('adm.prov.failed')} value={sum.data.failed} sub={sum.data.failuresByTemplate[0] ? `Most: ${sum.data.failuresByTemplate[0].name}` : undefined} /><Stat label={t('adm.prov.inProgress')} value={sum.data.active} /></div>}
      <Card>
        <div className="card-header"><div className="segmented" role="group" aria-label="Filter">{['', 'queued', 'running', 'failed', 'succeeded', 'cancelled'].map((s) => <button key={s} aria-pressed={status === s} onClick={() => { setStatus(s); setPage(1); }}>{s ? s[0]!.toUpperCase() + s.slice(1) : t('adm.prov.all')}</button>)}</div></div>
        {list.error ? <div className="card-body"><ErrorState error={list.error} onRetry={list.reload} /></div> : <>
          <DataTable<ProvisioningJob> rows={list.data?.data ?? []} rowKey={(j) => j.id} onRowClick={setOpen} empty={<EmptyState icon={<Workflow size={20} />} title={t('adm.prov.empty')} description={t('adm.prov.emptyDesc')} />}
            columns={[{ key: 'p', header: t('adm.prj.project'), render: (j) => <div><div className="strong">{j.projectName}</div><div className="small muted">{j.templateName} · {j.ownerEmail}</div></div> }, { key: 's', header: t('adm.pay.status'), render: (j) => <StatusBadge status={j.status} /> },
              { key: 'g', header: t('adm.prov.stage'), render: (j) => <span className="muted">{j.stages.find((s) => s.key === j.stage)?.label ?? j.stage}</span> }, { key: 'a', header: 'Attempts', render: (j) => j.attempts },
              { key: 'e', header: t('adm.prov.error'), render: (j) => j.errorCode ? <code>{j.errorCode}</code> : <span className="muted">—</span> }, { key: 'u', header: t('adm.prov.updated'), render: (j) => <span className="muted">{relativeTime(j.updatedAt)}</span> }]} />
          {list.data && <Pagination page={page} pageSize={list.data.meta.pageSize} total={list.data.meta.total} onChange={setPage} />}</>}
      </Card>
      <Modal open={!!open} onClose={() => setOpen(null)} size="lg" title={open ? `Job for “${open.projectName}”` : ''} footer={open && <>
        {['failed', 'cancelled'].includes(open.status) && can('template.retry_provisioning') && <Button variant="primary" onClick={() => act(() => api.retryJob(open.id), 'Job re-queued')}><RotateCcw size={14} />{t('adm.prov.retry')}</Button>}
        {['queued', 'running'].includes(open.status) && can('template.cancel_provisioning') && <Button variant="danger-outline" onClick={() => act(() => api.cancelJob(open.id), 'Cancellation requested')}><XCircle size={14} />{t('adm.prov.cancelJob')}</Button>}<Button onClick={() => setOpen(null)}>{t('common.close')}</Button></>}>
        {open && <div className="grid grid-2" style={{ alignItems: 'start' }}><ProgressSteps steps={open.stages} /><div className="stack">
          {open.errorMessage && <Alert tone="danger" title={open.errorCode ?? t('adm.prov.error')}>{open.errorMessage}</Alert>}
          <KeyValue items={[[t('adm.pay.status'), <StatusBadge status={open.status} />], [t('adm.tpl.template'), open.templateName ?? '—'], [t('adm.prj.owner'), open.ownerEmail ?? '—'], ['Attempts', String(open.attempts)], ['Started', open.startedAt ? relativeTime(open.startedAt) : '—'], ['Finished', open.finishedAt ? relativeTime(open.finishedAt) : '—'], ['Job ID', <code>{open.id}</code>]]} />
          <Badge tone="info" plain>Completed stages are kept on retry</Badge></div></div>}
      </Modal>
    </div>
  );
}
