import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RotateCcw, Workflow, XCircle } from 'lucide-react';
import { relativeTime } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { ProvisioningJob } from '@solucien/types';
import { Alert, Badge, Button, Card, DataTable, EmptyState, ErrorState, KeyValue, Modal, PageHeader, Pagination, ProgressSteps, Stat, StatusBadge, useAsync, usePolling, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';

export function ProvisioningPage() {
  const { can } = useAuth(); const toast = useToast(); const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? '';
  const setStatus = (s: string) => { const n = new URLSearchParams(sp); if (s) n.set('status', s); else n.delete('status'); setSp(n, { replace: true }); };
  const [page, setPage] = useState(1); const [open, setOpen] = useState<ProvisioningJob | null>(null);
  const sum = useAsync(() => api.provisioningSummary(), []); const list = useAsync(() => api.provisioning({ status, page }), [status, page]);
  const active = (list.data?.data ?? []).some((j) => ['queued', 'running'].includes(j.status));
  usePolling(() => { list.reload(); sum.reload(); }, active, 2000);
  const act = async (fn: () => Promise<ProvisioningJob>, ok: string) => { try { const j = await fn(); toast.success(ok); setOpen(j); list.reload(); sum.reload(); } catch (e) { toast.error('Action failed', errMsg(e)); } };
  return (
    <div className="stack-lg">
      <PageHeader title="Provisioning" description="Every request to create a project from a template. Retries resume from the last completed stage and never create duplicate repositories." />
      {sum.data && <div className="grid grid-4"><Stat label="Total jobs" value={sum.data.total} /><Stat label="Succeeded" value={sum.data.succeeded} sub={sum.data.successRate == null ? undefined : `${sum.data.successRate}% success rate`} /><Stat label="Failed" value={sum.data.failed} sub={sum.data.failuresByTemplate[0] ? `Most: ${sum.data.failuresByTemplate[0].name}` : undefined} /><Stat label="In progress" value={sum.data.active} /></div>}
      <Card>
        <div className="card-header"><div className="segmented" role="group" aria-label="Filter">{['', 'queued', 'running', 'failed', 'succeeded', 'cancelled'].map((s) => <button key={s} aria-pressed={status === s} onClick={() => { setStatus(s); setPage(1); }}>{s ? s[0]!.toUpperCase() + s.slice(1) : 'All'}</button>)}</div></div>
        {list.error ? <div className="card-body"><ErrorState error={list.error} onRetry={list.reload} /></div> : <>
          <DataTable<ProvisioningJob> rows={list.data?.data ?? []} rowKey={(j) => j.id} onRowClick={setOpen} empty={<EmptyState icon={<Workflow size={20} />} title="No jobs" description="Jobs appear when customers create projects." />}
            columns={[{ key: 'p', header: 'Project', render: (j) => <div><div className="strong">{j.projectName}</div><div className="small muted">{j.templateName} · {j.ownerEmail}</div></div> }, { key: 's', header: 'Status', render: (j) => <StatusBadge status={j.status} /> },
              { key: 'g', header: 'Stage', render: (j) => <span className="muted">{j.stages.find((s) => s.key === j.stage)?.label ?? j.stage}</span> }, { key: 'a', header: 'Attempts', render: (j) => j.attempts },
              { key: 'e', header: 'Error', render: (j) => j.errorCode ? <code>{j.errorCode}</code> : <span className="muted">—</span> }, { key: 'u', header: 'Updated', render: (j) => <span className="muted">{relativeTime(j.updatedAt)}</span> }]} />
          {list.data && <Pagination page={page} pageSize={list.data.meta.pageSize} total={list.data.meta.total} onChange={setPage} />}</>}
      </Card>
      <Modal open={!!open} onClose={() => setOpen(null)} size="lg" title={open ? `Job for “${open.projectName}”` : ''} footer={open && <>
        {['failed', 'cancelled'].includes(open.status) && can('template.retry_provisioning') && <Button variant="primary" onClick={() => act(() => api.retryJob(open.id), 'Job re-queued')}><RotateCcw size={14} />Retry</Button>}
        {['queued', 'running'].includes(open.status) && can('template.cancel_provisioning') && <Button variant="danger-outline" onClick={() => act(() => api.cancelJob(open.id), 'Cancellation requested')}><XCircle size={14} />Cancel job</Button>}<Button onClick={() => setOpen(null)}>Close</Button></>}>
        {open && <div className="grid grid-2" style={{ alignItems: 'start' }}><ProgressSteps steps={open.stages} /><div className="stack">
          {open.errorMessage && <Alert tone="danger" title={open.errorCode ?? 'Error'}>{open.errorMessage}</Alert>}
          <KeyValue items={[['Status', <StatusBadge status={open.status} />], ['Template', open.templateName ?? '—'], ['Owner', open.ownerEmail ?? '—'], ['Attempts', String(open.attempts)], ['Started', open.startedAt ? relativeTime(open.startedAt) : '—'], ['Finished', open.finishedAt ? relativeTime(open.finishedAt) : '—'], ['Job ID', <code>{open.id}</code>]]} />
          <Badge tone="info" plain>Completed stages are kept on retry</Badge></div></div>}
      </Modal>
    </div>
  );
}
