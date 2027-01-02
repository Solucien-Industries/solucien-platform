import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, RefreshCw, Send, Trash2 } from 'lucide-react';
import { formatDate, formatMoney, fromMinor, toMinor } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { HelpArticleDto, SalesLeadDto, SupportTicketDto } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, DataTable, EmptyState, Modal, PageHeader, SelectField, Stat, StatusBadge, Tabs, TextAreaField, TextField, useAsync, useI18n, usePolling, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { downloadCsv } from '../csv';
import { usePlatform } from '../platform';

export function LeadsPage() {
  const { can } = useAuth(); const { t } = useI18n(); const { config } = usePlatform(); const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? '';
  const setStatus = (s: string) => { const n = new URLSearchParams(sp); if (s) n.set('status', s); else n.delete('status'); setSp(n, { replace: true }); };
  const leads = useAsync(() => api.adminLeads(status || undefined), [status]);
  const [editing, setEditing] = useState<SalesLeadDto | null>(null);
  const [draft, setDraft] = useState({ status: 'new' as SalesLeadDto['status'], quote: '', currency: config.regional.defaultCurrency, followUpAt: '', notes: '' });
  const [busy, setBusy] = useState(false);

  const openLead = (l: SalesLeadDto) => {
    setEditing(l);
    setDraft({
      status: l.status,
      quote: l.quotedAmountMinor ? fromMinor(l.quotedAmountMinor, l.currency).toFixed(2) : '',
      currency: l.currency || config.regional.defaultCurrency,
      followUpAt: l.followUpAt ? l.followUpAt.slice(0, 10) : '',
      notes: l.notes ?? '',
    });
  };

  const saveLead = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await api.updateLead(editing.id, {
        status: draft.status,
        quotedAmountMinor: draft.quote ? toMinor(draft.quote, draft.currency) : null,
        currency: draft.currency,
        followUpAt: draft.followUpAt ? new Date(draft.followUpAt).toISOString() : null,
        notes: draft.notes,
      });
      toast.success('Lead updated');
      setEditing(null);
      leads.reload();
    } catch (e) { toast.error('Could not save lead', errMsg(e)); } finally { setBusy(false); }
  };

  const exportCsv = () => {
    downloadCsv('solucien-leads.csv', ['ID', 'Name', 'Email', 'Company', 'Phone', 'Template', 'Status', 'Quote', 'Currency', 'Follow-up', 'Received'],
      (leads.data ?? []).map((r) => [r.id, r.name, r.email, r.company, r.phone, r.templateName ?? '', r.status, r.quotedAmountMinor ? fromMinor(r.quotedAmountMinor, r.currency).toFixed(2) : '', r.currency, r.followUpAt ?? '', r.createdAt]));
  };

  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.lead.title')} description={t('adm.lead.desc')}
        actions={<Button size="sm" onClick={exportCsv} disabled={!leads.data?.length}><Download size={14} />{t('adm.audit.export')}</Button>} />
      <Card>
        <div className="card-header"><SelectField value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 180 }} aria-label="Filter status">
          <option value="">{t('adm.pay.allStatuses')}</option><option value="new">New</option><option value="contacted">Contacted</option><option value="quoted">Quoted</option><option value="won">Won</option><option value="lost">Lost</option>
        </SelectField></div>
        <DataTable rows={leads.data ?? []} rowKey={(r) => r.id} onRowClick={openLead} empty={<EmptyState title={t('adm.lead.empty')} description={t('adm.lead.emptyDesc')} />}
          columns={[
            { key: 'n', header: t('adm.lead.contact'), render: (r) => <div><div className="strong">{r.name}</div><div className="small muted">{r.email}{r.company ? ` · ${r.company}` : ''}</div></div> },
            { key: 't', header: t('adm.tpl.template'), render: (r) => r.templateName ?? <span className="muted">General</span> },
            { key: 'q', header: t('adm.lead.quote'), align: 'right', render: (r) => r.quotedAmountMinor ? formatMoney(r.quotedAmountMinor, r.currency) : <span className="muted">—</span> },
            { key: 'f', header: t('adm.lead.followUp'), render: (r) => r.followUpAt ? <span className="small">{formatDate(r.followUpAt)}</span> : <span className="muted">—</span> },
            { key: 's', header: t('adm.pay.status'), render: (r) => <StatusBadge status={r.status} /> },
            { key: 'd', header: t('adm.lead.received'), render: (r) => <span className="small muted">{formatDate(r.createdAt)}</span> },
          ]} />
      </Card>
      {editing && (
        <Modal open onClose={() => setEditing(null)} size="lg" title={`${t('adm.lead.title')}: ${editing.name}`}
          footer={<><Button onClick={() => setEditing(null)}>{t('common.close')}</Button>{can('lead.manage') && <Button variant="primary" loading={busy} onClick={saveLead}>{t('adm.tple.saveChanges')}</Button>}</>}>
          <div className="stack">
            <div className="small text-2"><strong>{editing.email}</strong>{editing.company ? ` · ${editing.company}` : ''}{editing.phone ? ` · ${editing.phone}` : ''}{editing.templateName ? ` · ${editing.templateName}` : ''}</div>
            {editing.message && <Alert tone="info" title="Enquiry message">{editing.message}</Alert>}
            <div className="grid grid-3">
              <SelectField label="Status" disabled={!can('lead.manage')} value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as SalesLeadDto['status'] })}>
                <option value="new">New</option><option value="contacted">Contacted</option><option value="quoted">Quoted</option><option value="won">Won</option><option value="lost">Lost</option>
              </SelectField>
              <TextField label="Quote amount" type="number" step="0.01" min="0" disabled={!can('lead.manage')} value={draft.quote} onChange={(e) => setDraft({ ...draft, quote: e.target.value })} placeholder="e.g. 25000.00" />
              <SelectField label="Currency" disabled={!can('lead.manage')} value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })}>
                {config.regional.currencies.map((cur) => <option key={cur}>{cur}</option>)}
              </SelectField>
            </div>
            <TextField label="Follow-up date" type="date" disabled={!can('lead.manage')} value={draft.followUpAt} onChange={(e) => setDraft({ ...draft, followUpAt: e.target.value })} />
            <TextAreaField label="Internal notes" disabled={!can('lead.manage')} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Call summary, proposal links, stakeholders…" />
          </div>
        </Modal>
      )}
    </div>
  );
}

export function SupportAdminPage() {
  const { can } = useAuth(); const { t } = useI18n(); const toast = useToast();
  const [sp] = useSearchParams();
  const ticketStatus = sp.get('status') ?? undefined;
  const [tab, setTab] = useState<'tickets' | 'help' | 'announcements'>(() => (sp.get('tab') === 'help' ? 'help' : sp.get('tab') === 'announcements' ? 'announcements' : 'tickets'));
  const tickets = useAsync(() => api.adminTickets(ticketStatus ? { status: ticketStatus } : undefined), [ticketStatus]);
  const articles = useAsync(() => api.adminHelpArticles(), []);
  const anns = useAsync(() => (can('announcement.manage') ? api.adminAnnouncements() : Promise.resolve([])), []);
  const [openTicket, setOpenTicket] = useState<SupportTicketDto | null>(null);
  const [reply, setReply] = useState('');
  const [artDraft, setArtDraft] = useState<(Partial<HelpArticleDto> & { title: string; category: string; body: string; published: boolean; sortOrder: number }) | null>(null);
  const [ann, setAnn] = useState<{ title: string; body: string; tone: 'info' | 'success' | 'warning'; audience: 'all' | 'customers' | 'staff' }>({ title: '', body: '', tone: 'info', audience: 'customers' });

  const viewTicket = async (t: SupportTicketDto) => {
    try { setOpenTicket(await api.ticket(t.id)); setReply(''); } catch (e) { toast.error('Could not load ticket', errMsg(e)); }
  };

  const saveArticle = async () => {
    if (!artDraft) return;
    try {
      if (artDraft.id) await api.updateHelpArticle(artDraft.id, { title: artDraft.title, category: artDraft.category, body: artDraft.body, published: artDraft.published, sortOrder: artDraft.sortOrder });
      else await api.createHelpArticle({ title: artDraft.title, category: artDraft.category, body: artDraft.body, published: artDraft.published, sortOrder: artDraft.sortOrder });
      toast.success(artDraft.id ? 'Article updated' : 'Article published');
      setArtDraft(null);
      articles.reload();
    } catch (e) { toast.error('Could not save article', errMsg(e)); }
  };

  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.sup.title')} description={t('adm.sup.desc')} />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'tickets', label: t('adm.sup.tabTickets') },
        { id: 'help', label: `${t('adm.sup.tabHelp')}${articles.data?.length ? ` (${articles.data.length})` : ''}` },
        ...(can('announcement.manage') ? [{ id: 'announcements' as const, label: t('adm.sup.tabAnn') }] : []),
      ]} />

      {tab === 'tickets' && (
        <Card><DataTable rows={tickets.data?.data ?? []} rowKey={(r) => r.id} onRowClick={viewTicket} empty={<EmptyState title={t('adm.sup.noTickets')} description={t('adm.sup.noTicketsDesc')} />}
          columns={[
            { key: 's', header: t('adm.sup.subject'), render: (r) => <div><div className="strong">{r.subject}</div><div className="small muted">{r.userName} ({r.userEmail})</div></div> },
            { key: 'c', header: t('adm.sup.category'), render: (r) => <Badge plain>{r.category}</Badge> },
            { key: 'p', header: t('adm.sup.priority'), render: (r) => <Badge plain>{r.priority}</Badge> },
            { key: 'st', header: t('adm.pay.status'), render: (r) => <StatusBadge status={r.status} /> },
            { key: 'd', header: t('adm.prov.updated'), render: (r) => <span className="small muted">{formatDate(r.updatedAt, true)}</span> },
          ]} /></Card>
      )}

      {tab === 'help' && (
        <Card><CardHeader title={t('adm.sup.helpTitle')} actions={can('support.manage') && <Button variant="primary" size="sm" onClick={() => setArtDraft({ title: '', category: 'General', body: '', published: true, sortOrder: 10 })}>{t('adm.sup.newArticle')}</Button>} />
          <DataTable rows={articles.data ?? []} rowKey={(a) => a.id} onRowClick={can('support.manage') ? (a) => setArtDraft({ id: a.id, title: a.title, category: a.category, body: a.body, published: !!a.published, sortOrder: a.sortOrder ?? 10 }) : undefined}
            empty={<EmptyState title={t('adm.sup.noArticles')} />}
            columns={[
              { key: 't', header: t('adm.sup.subject'), render: (a) => <div><div className="strong">{a.title}</div><div className="small muted mono">{a.slug}</div></div> },
              { key: 'c', header: t('adm.sup.category'), render: (a) => <Badge plain>{a.category}</Badge> },
              { key: 'p', header: t('adm.src.state'), render: (a) => <Badge tone={a.published ? 'success' : 'neutral'} plain>{a.published ? t('adm.published') : 'Draft'}</Badge> },
              { key: 'd', header: t('adm.prov.updated'), render: (a) => <span className="small muted">{formatDate(a.updatedAt)}</span> },
              { key: 'x', header: '', align: 'right', render: (a) => can('support.manage') ? <Button size="sm" variant="ghost" icon aria-label={`Delete ${a.title}`} onClick={async (e) => { e.stopPropagation(); try { await api.deleteHelpArticle(a.id); articles.reload(); toast.success('Deleted'); } catch (err) { toast.error('Failed', errMsg(err)); } }}><Trash2 size={14} /></Button> : null },
            ]} />
        </Card>
      )}

      {tab === 'announcements' && (
        <div className="stack">
          <Card><CardHeader title={t('adm.sup.newAnn')} /><div className="card-body stack">
            <div className="grid grid-3"><TextField label="Title" value={ann.title} onChange={(e) => setAnn({ ...ann, title: e.target.value })} />
              <SelectField label="Tone" value={ann.tone} onChange={(e) => setAnn({ ...ann, tone: e.target.value as any })}><option value="info">Info</option><option value="success">Success</option><option value="warning">Warning</option></SelectField>
              <SelectField label="Audience" value={ann.audience} onChange={(e) => setAnn({ ...ann, audience: e.target.value as any })}><option value="customers">Customers</option><option value="staff">Staff</option><option value="all">Everyone</option></SelectField></div>
            <TextField label="Message" value={ann.body} onChange={(e) => setAnn({ ...ann, body: e.target.value })} />
            <div><Button variant="primary" disabled={ann.title.length < 2 || ann.body.length < 2} onClick={async () => {
              try { await api.createAnnouncement(ann); setAnn({ title: '', body: '', tone: 'info', audience: 'customers' }); anns.reload(); toast.success('Announcement published'); } catch (err) { toast.error('Failed', errMsg(err)); }
            }}>{t('adm.sup.publish')}</Button></div>
          </div></Card>
          <Card><DataTable rows={anns.data ?? []} rowKey={(r) => r.id} empty={<EmptyState title={t('adm.sup.noAnn')} />}
            columns={[
              { key: 't', header: 'Title', render: (r) => <div><div className="strong">{r.title}</div><div className="small muted">{r.body}</div></div> },
              { key: 'a', header: 'Audience', render: (r) => <Badge plain>{r.audience}</Badge> },
              { key: 'st', header: 'State', render: (r) => <Badge tone={r.active ? 'success' : 'neutral'} plain>{r.active ? 'Active' : 'Inactive'}</Badge> },
              { key: 'x', header: '', align: 'right', render: (r) => r.active ? <Button size="sm" variant="ghost" onClick={async () => { await api.deleteAnnouncement(r.id); anns.reload(); }}>Deactivate</Button> : null },
            ]} /></Card>
        </div>
      )}

      {openTicket && (
        <Modal open onClose={() => setOpenTicket(null)} size="lg" title={openTicket.subject} footer={<Button onClick={() => setOpenTicket(null)}>Close</Button>}>
          <div className="stack">
            <div className="row-between wrap">
              <div className="row-sm"><StatusBadge status={openTicket.status} /><Badge plain>{openTicket.category}</Badge><Badge plain>{openTicket.priority}</Badge></div>
              {can('support.manage') && (
                <div className="row-sm">
                  <div style={{ width: 128 }}><SelectField aria-label="Status" value={openTicket.status} onChange={async (e) => {
                    try { await api.updateAdminTicket(openTicket.id, { status: e.target.value }); setOpenTicket(await api.ticket(openTicket.id)); tickets.reload(); } catch (err) { toast.error('Failed', errMsg(err)); }
                  }}><option value="open">Open</option><option value="pending">Pending</option><option value="resolved">Resolved</option><option value="closed">Closed</option></SelectField></div>
                  <div style={{ width: 118 }}><SelectField aria-label="Priority" value={openTicket.priority} onChange={async (e) => {
                    try { await api.updateAdminTicket(openTicket.id, { priority: e.target.value }); setOpenTicket(await api.ticket(openTicket.id)); tickets.reload(); } catch (err) { toast.error('Failed', errMsg(err)); }
                  }}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></SelectField></div>
                </div>
              )}
            </div>
            <div className="stack-sm" style={{ maxHeight: 320, overflowY: 'auto' }}>
              {(openTicket.messages ?? []).map((m) => (
                <div key={m.id} style={{ padding: '10px 12px', borderRadius: 'var(--radius)', background: m.isStaff ? 'var(--primary-soft)' : 'var(--surface-2)', border: '1px solid var(--border)' }}>
                  <div className="row-between small muted" style={{ marginBottom: 4 }}><strong>{m.authorName ?? 'User'}{m.isStaff ? ' · Staff' : ''}</strong><span>{formatDate(m.createdAt, true)}</span></div>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{m.body}</div>
                </div>
              ))}
            </div>
            {can('support.manage') && (
              <div className="row">
                <div className="grow"><TextField placeholder={t('adm.sup.replyPlaceholder')} value={reply} onChange={(e) => setReply(e.target.value)} /></div>
                <Button variant="primary" disabled={!reply.trim()} onClick={async () => {
                  try { await api.replyTicket(openTicket.id, reply.trim()); setReply(''); setOpenTicket(await api.ticket(openTicket.id)); tickets.reload(); toast.success('Reply sent'); } catch (err) { toast.error('Could not reply', errMsg(err)); }
                }}><Send size={14} />{t('adm.sup.send')}</Button>
              </div>
            )}
          </div>
        </Modal>
      )}

      {artDraft && (
        <Modal open onClose={() => setArtDraft(null)} size="lg" title={artDraft.id ? 'Edit help article' : 'New help article'}
          footer={<><Button onClick={() => setArtDraft(null)}>Cancel</Button><Button variant="primary" disabled={artDraft.title.trim().length < 3 || artDraft.body.trim().length < 10} onClick={saveArticle}>{artDraft.id ? 'Save changes' : 'Publish article'}</Button></>}>
          <div className="stack">
            <div className="grid grid-3"><div style={{ gridColumn: 'span 2' }}><TextField label="Title" value={artDraft.title} onChange={(e) => setArtDraft({ ...artDraft, title: e.target.value })} /></div><TextField label="Category" value={artDraft.category} onChange={(e) => setArtDraft({ ...artDraft, category: e.target.value })} /></div>
            <TextAreaField label="Content" rows={8} value={artDraft.body} onChange={(e) => setArtDraft({ ...artDraft, body: e.target.value })} />
            <div className="row-between"><Checkbox checked={artDraft.published} onChange={(v) => setArtDraft({ ...artDraft, published: v })}>Published (visible to customers)</Checkbox><TextField label="Sort order" type="number" style={{ width: 90 }} value={artDraft.sortOrder} onChange={(e) => setArtDraft({ ...artDraft, sortOrder: Number(e.target.value) })} /></div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function SubscriptionsAdminPage() {
  const { t } = useI18n();
  const list = useAsync(() => api.adminSubscriptions(), []);
  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.sub.title')} description={t('adm.sub.desc')}
        actions={<Button size="sm" onClick={list.reload}><RefreshCw size={14} />{t('adm.sub.refresh')}</Button>} />
      <Card>
        <DataTable rows={list.data ?? []} rowKey={(r) => r.id} empty={<EmptyState title={t('adm.sub.empty')} description={t('adm.sub.emptyDesc')} />}
          columns={[
            { key: 'u', header: t('adm.pay.customer'), render: (r) => r.userEmail ?? r.userId },
            { key: 'p', header: t('adm.sub.plan'), render: (r) => <span className="strong">{r.planName ?? r.planId}</span> },
            { key: 's', header: t('adm.sub.seats'), align: 'right', render: (r) => r.seatCount },
            { key: 'st', header: t('adm.pay.status'), render: (r) => <div className="row-sm"><StatusBadge status={r.status} />{r.cancelAtPeriodEnd && <Badge tone="warning" plain>Cancelling</Badge>}</div> },
            { key: 'e', header: t('adm.sub.periodEnd'), render: (r) => <span className="small muted">{formatDate(r.currentPeriodEnd)}</span> },
          ]} />
      </Card>
    </div>
  );
}

export function MonitoringPage() {
  const { t } = useI18n();
  const [auto, setAuto] = useState(false);
  const m = useAsync(() => api.monitoring(), []);
  const funnel = useAsync(() => api.funnelAnalytics(), []);
  const refresh = () => { m.reload(); funnel.reload(); };
  usePolling(refresh, auto, 10_000);
  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.mon.title')} description={t('adm.mon.desc')}
        actions={<div className="row-sm"><Checkbox checked={auto} onChange={setAuto}>{t('adm.mon.autoRefresh')}</Checkbox><Button size="sm" onClick={refresh}><RefreshCw size={14} />{t('adm.sub.refresh')}</Button></div>} />
      {m.data && <>
        <div className="grid grid-4">
          <Stat label={t('adm.mon.requests')} value={m.data.requestsTotal.toLocaleString()} sub={`Uptime ${Math.round(m.data.uptimeSeconds)}s`} />
          <Stat label={t('adm.mon.latency')} value={`${m.data.latencyMs.p95} ms`} sub={`p50 ${m.data.latencyMs.p50} · p99 ${m.data.latencyMs.p99} (${m.data.latencyMs.samples} samples)`} />
          <Stat label={t('adm.mon.errors5xx')} value={m.data.errors5xxTotal} />
          <Stat label={t('adm.mon.exporters')} value={m.data.sentryConfigured || m.data.otelConfigured ? 'Active' : 'Local only'} sub={`Sentry: ${m.data.sentryConfigured ? 'on' : 'off'} · OTLP: ${m.data.otelConfigured ? 'on' : 'off'}`} />
        </div>
        {!m.data.sentryConfigured && !m.data.otelConfigured && <Alert tone="info">Set <code>SENTRY_DSN</code> or <code>OTEL_EXPORTER_OTLP_ENDPOINT</code> in the API environment to forward errors and spans externally.</Alert>}
      </>}
      {funnel.data && (
        <Card><CardHeader title={t('adm.mon.funnelTitle')} description={`${t('adm.mon.views')}: ${funnel.data.totals.views} → ${t('adm.mon.starts')}: ${funnel.data.totals.starts} (${funnel.data.totals.startRate}%) → ${t('adm.mon.ready')}: ${funnel.data.totals.ready} (${funnel.data.totals.completionRate}%)`} />
          <DataTable rows={funnel.data.byTemplate} rowKey={(r) => r.templateId} empty={<EmptyState title={t('adm.mon.noFunnel')} description={t('adm.mon.noFunnelDesc')} />}
            columns={[
              { key: 't', header: t('adm.tpl.template'), render: (r) => <span className="strong">{r.name}</span> },
              { key: 'v', header: t('adm.mon.views'), align: 'right', render: (r) => r.views },
              { key: 's', header: t('adm.mon.starts'), align: 'right', render: (r) => `${r.starts} (${r.startRate}%)` },
              { key: 'r', header: t('adm.mon.ready'), align: 'right', render: (r) => `${r.ready} (${r.completionRate}%)` },
              { key: 'f', header: t('adm.prov.failed'), align: 'right', render: (r) => r.failed },
            ]} />
        </Card>
      )}
      {m.data && (
        <Card><CardHeader title={t('adm.mon.recentErrors')} />
          <DataTable rows={m.data.recentErrors} rowKey={(r) => r.id} empty={<EmptyState title={t('adm.mon.noErrors')} description={t('adm.mon.noErrorsDesc')} />}
            columns={[
              { key: 'w', header: t('adm.audit.when'), render: (r) => <span className="small muted nowrap">{formatDate(r.createdAt, true)}</span> },
              { key: 'c', header: t('adm.mon.code'), render: (r) => <code>{r.code}</code> },
              { key: 'rt', header: t('adm.mon.route'), render: (r) => <span className="mono small">{r.method} {r.route}</span> },
              { key: 'm', header: t('adm.mon.message'), render: (r) => r.message },
            ]} />
        </Card>
      )}
    </div>
  );
}
