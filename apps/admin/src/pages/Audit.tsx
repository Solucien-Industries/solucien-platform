import { useState } from 'react';
import { Download, ScrollText } from 'lucide-react';
import { formatDate } from '@solucien/utils';
import type { AuditEvent } from '@solucien/types';
import { Button, Card, DataTable, EmptyState, ErrorState, KeyValue, Modal, PageHeader, Pagination, SelectField, TextField, useAsync, useDebounced, useI18n } from '@solucien/ui';
import { api } from '../api';
import { downloadCsv } from '../csv';

export function AuditPage() {
  const { t } = useI18n();
  const [entityType, setEntityType] = useState(''); const [action, setAction] = useState(''); const [page, setPage] = useState(1); const da = useDebounced(action); const [open, setOpen] = useState<AuditEvent | null>(null);
  const list = useAsync(() => api.audit({ entityType, action: da, page, pageSize: 25 }), [entityType, da, page]);
  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.audit.title')} description={t('adm.audit.desc')}
        actions={<Button size="sm" disabled={!list.data?.data?.length} onClick={() => downloadCsv('solucien-audit.csv', ['ID', 'When', 'Action', 'Entity Type', 'Entity ID', 'Actor', 'IP'], (list.data?.data ?? []).map((e) => [e.id, e.createdAt, e.action, e.entityType, e.entityId ?? '', e.actorEmail ?? 'system', e.ip ?? '']))}><Download size={14} />{t('adm.audit.export')}</Button>} />
      <Card>
        <div className="card-header" style={{ flexWrap: 'wrap' }}><div className="row" style={{ flexWrap: 'wrap' }}><div style={{ width: 200 }}><SelectField aria-label="Entity type" value={entityType} onChange={(e) => { setEntityType(e.target.value); setPage(1); }}><option value="">{t('adm.audit.allEntities')}</option>{['template', 'project', 'user', 'role', 'config', 'transaction', 'order', 'promotion', 'voucher', 'source', 'github', 'asset', 'provisioning_job', 'subscription', 'team', 'lead', 'ticket', 'announcement', 'help_article', 'api_key', 'webhook'].map((et) => <option key={et}>{et}</option>)}</SelectField></div>
          <div style={{ width: 240 }}><TextField aria-label="Action prefix" placeholder={t('adm.audit.actionPlaceholder')} value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} /></div></div></div>
        {list.error ? <div className="card-body"><ErrorState error={list.error} onRetry={list.reload} /></div> : <>
          <DataTable<AuditEvent> rows={list.data?.data ?? []} rowKey={(e) => e.id} onRowClick={setOpen} empty={<EmptyState icon={<ScrollText size={20} />} title={t('adm.audit.empty')} />}
            columns={[{ key: 'w', header: t('adm.audit.when'), render: (e) => <span className="muted nowrap">{formatDate(e.createdAt, true)}</span> }, { key: 'a', header: t('adm.action'), render: (e) => <code>{e.action}</code> }, { key: 'e', header: t('adm.audit.entity'), render: (e) => <span>{e.entityType}<span className="muted mono"> {e.entityId?.slice(0, 14)}</span></span> }, { key: 'u', header: t('adm.audit.actor'), render: (e) => e.actorEmail ?? <span className="muted">system</span> }, { key: 'i', header: t('adm.audit.ip'), render: (e) => <span className="muted mono">{e.ip ?? '—'}</span> }]} />
          {list.data && <Pagination page={page} pageSize={list.data.meta.pageSize} total={list.data.meta.total} onChange={setPage} />}</>}
      </Card>
      <Modal open={!!open} onClose={() => setOpen(null)} size="lg" title={t('adm.audit.eventTitle')} footer={<Button onClick={() => setOpen(null)}>{t('common.close')}</Button>}>
        {open && <div className="stack"><KeyValue items={[[t('adm.action'), <code>{open.action}</code>], [t('adm.audit.actor'), open.actorEmail ?? 'system'], [t('adm.audit.when'), formatDate(open.createdAt, true)], [t('adm.audit.entity'), `${open.entityType} ${open.entityId ?? ''}`], [t('adm.audit.ip'), open.ip ?? '—']]} />
          {open.before != null && <div><h4>{t('adm.audit.before')}</h4><div className="json">{JSON.stringify(open.before, null, 2)}</div></div>}{open.after != null && <div><h4>{t('adm.audit.after')}</h4><div className="json">{JSON.stringify(open.after, null, 2)}</div></div>}{open.meta != null && <div><h4>{t('adm.audit.details')}</h4><div className="json">{JSON.stringify(open.meta, null, 2)}</div></div>}</div>}
      </Modal>
    </div>
  );
}
