import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Boxes, Plus } from 'lucide-react';
import { relativeTime, titleCase } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import { Button, Card, DataTable, EmptyState, ErrorState, Modal, PageHeader, Pagination, SearchInput, SelectField, Stat, StatusBadge, TemplateThumb, TextField, useAsync, useDebounced, useI18n, useToast } from '@solucien/ui';
import type { TemplateListItem } from '@solucien/types';
import { api, errMsg } from '../api';
import { usePlatform } from '../platform';

const STATUSES = ['draft', 'in_review', 'approved', 'published', 'deprecated', 'archived'];

export function TemplatesPage() {
  const nav = useNavigate(); const { can } = useAuth(); const { t } = useI18n(); const { config } = usePlatform(); const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? '';
  const setStatus = (s: string) => { const n = new URLSearchParams(sp); if (s) n.set('status', s); else n.delete('status'); setSp(n, { replace: true }); };
  const [q, setQ] = useState(''); const [page, setPage] = useState(1); const dq = useDebounced(q);
  const overview = useAsync(() => api.templateOverview(), []);
  const list = useAsync(() => api.adminTemplates({ status, q: dq, page }), [status, dq, page]);
  const [creating, setCreating] = useState(false); const [name, setName] = useState(''); const [category, setCategory] = useState(config.categories[0] ?? ''); const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try { const t = await api.createTemplate({ name, category }); toast.success('Template created'); nav(`/templates/${t.id}`); } catch (e) { toast.error('Could not create template', errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.tpl.title')} description={t('adm.tpl.desc')}
        actions={can('template.create') && <Button variant="primary" onClick={() => setCreating(true)}><Plus size={16} />{t('adm.tpl.new')}</Button>} />
      {overview.data && <div className="grid grid-4">
        <Stat label={t('adm.tpl.live')} value={overview.data.counts.published} />
        <Stat label={t('adm.tpl.review')} value={overview.data.counts.in_review} sub={overview.data.counts.approved ? `${overview.data.counts.approved} approved, ready to publish` : undefined} />
        <Stat label={t('adm.tpl.drafts')} value={overview.data.counts.draft} />
        <Stat label={t('adm.tpl.provisioning')} value={`${overview.data.provisioning.succeeded}/${overview.data.provisioning.total}`} sub={`${overview.data.provisioning.failed} failed · ${overview.data.provisioning.active} active`} />
      </div>}
      <Card>
        <div className="card-header" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div style={{ width: 280, maxWidth: '100%' }}><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={t('adm.tpl.search')} /></div>
          <div className="segmented" role="group" aria-label="Filter by status" style={{ overflowX: 'auto', maxWidth: '100%' }}>
            <button aria-pressed={status === ''} onClick={() => { setStatus(''); setPage(1); }}>{t('adm.prov.all')}</button>
            {STATUSES.map((s) => <button key={s} aria-pressed={status === s} onClick={() => { setStatus(s); setPage(1); }}>{titleCase(s)}{overview.data ? ` ${overview.data.counts[s as keyof typeof overview.data.counts]}` : ''}</button>)}
          </div>
        </div>
        {list.error ? <div className="card-body"><ErrorState error={list.error} onRetry={list.reload} /></div> : <>
          <DataTable<TemplateListItem> rows={list.data?.data ?? []} rowKey={(r) => r.id} onRowClick={(r) => nav(`/templates/${r.id}`)}
            empty={<EmptyState icon={<Boxes size={20} />} title={list.loading ? t('common.loading') : t('adm.tpl.empty')} description={t('adm.tpl.emptyDesc')} />}
            columns={[
              { key: 'n', header: t('adm.tpl.template'), render: (r) => <div className="row"><div className="thumb-sm"><TemplateThumb style={r.thumbnailStyle} accent={r.accent} src={api.assetUrl(r.thumbnailAssetId)} /></div><div><div className="strong">{r.name}</div><div className="small muted">{r.category || 'Uncategorised'}</div></div></div> },
              { key: 's', header: t('adm.pay.status'), render: (r) => <StatusBadge status={r.status} /> },
              { key: 'v', header: t('adm.tpl.liveVersion'), render: (r) => r.version ? <code>{r.version}</code> : <span className="muted">—</span> },
              { key: 'o', header: t('adm.prj.owner'), render: (r) => r.ownerName ?? <span className="muted">—</span> },
              { key: 'u', header: t('adm.prov.updated'), render: (r) => <span className="muted">{relativeTime(r.updatedAt)}</span> },
            ]} />
          {list.data && <Pagination page={page} pageSize={list.data.meta.pageSize} total={list.data.meta.total} onChange={setPage} />}</>}
      </Card>
      <Modal open={creating} onClose={() => setCreating(false)} title={t('adm.tpl.new')} footer={<><Button onClick={() => setCreating(false)}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={name.trim().length < 2} onClick={create}>{t('adm.tpl.createDraft')}</Button></>}>
        <div className="stack"><p className="small">A draft is invisible to customers. You will add details, pin a source version and submit it for review next.</p>
          <TextField label="Template name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Clinic Booking System" autoFocus />
          <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>{config.categories.map((c) => <option key={c}>{c}</option>)}</SelectField></div>
      </Modal>
    </div>
  );
}
