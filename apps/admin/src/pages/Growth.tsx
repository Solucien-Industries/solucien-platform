import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, RefreshCw, Send, Trash2 } from 'lucide-react';
import { formatDate, formatMoney, fromMinor, toMinor } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { HelpArticleDto, SalesLeadDto, SupportTicketDto } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, DataTable, EmptyState, Modal, PageHeader, SelectField, Stat, StatusBadge, Tabs, TextAreaField, TextField, useAsync, usePolling, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { downloadCsv } from '../csv';
import { usePlatform } from '../platform';

export function LeadsPage() {
  const { can } = useAuth(); const { config } = usePlatform(); const toast = useToast();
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
      <PageHeader title="Sales leads" description="Manage Contact Sales enquiries, quotes, and follow-ups."
        actions={<Button size="sm" onClick={exportCsv} disabled={!leads.data?.length}><Download size={14} />Export CSV</Button>} />
      <Card>
        <div className="card-header"><SelectField value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 180 }} aria-label="Filter status">
          <option value="">All statuses</option><option value="new">New</option><option value="contacted">Contacted</option><option value="quoted">Quoted</option><option value="won">Won</option><option value="lost">Lost</option>
        </SelectField></div>
        <DataTable rows={leads.data ?? []} rowKey={(r) => r.id} onRowClick={openLead} empty={<EmptyState title="No leads yet" description="Enquiries submitted on Contact sales templates and /about appear here." />}
          columns={[
            { key: 'n', header: 'Contact', render: (r) => <div><div className="strong">{r.name}</div><div className="small muted">{r.email}{r.company ? ` · ${r.company}` : ''}</div></div> },
            { key: 't', header: 'Template', render: (r) => r.templateName ?? <span className="muted">General</span> },
            { key: 'q', header: 'Quote', align: 'right', render: (r) => r.quotedAmountMinor ? formatMoney(r.quotedAmountMinor, r.currency) : <span className="muted">—</span> },
            { key: 'f', header: 'Follow-up', render: (r) => r.followUpAt ? <span className="small">{formatDate(r.followUpAt)}</span> : <span className="muted">—</span> },
            { key: 's', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'd', header: 'Received', render: (r) => <span className="small muted">{formatDate(r.createdAt)}</span> },
          ]} />
      </Card>
      {editing && (
        <Modal open onClose={() => setEditing(null)} size="lg" title={`Lead: ${editing.name}`}
          footer={<><Button onClick={() => setEditing(null)}>Close</Button>{can('lead.manage') && <Button variant="primary" loading={busy} onClick={saveLead}>Save changes</Button>}</>}>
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
  const { can } = useAuth(); const toast = useToast();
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
      <PageHeader title="Support & communications" description="Respond to customer tickets, manage help articles, and broadcast announcements." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'tickets', label: 'Tickets' },
        { id: 'help', label: `Help centre${articles.data?.length ? ` (${articles.data.length})` : ''}` },
        ...(can('announcement.manage') ? [{ id: 'announcements' as const, label: 'Announcements' }] : []),
      ]} />

      {tab === 'tickets' && (
        <Card><DataTable rows={tickets.data?.data ?? []} rowKey={(r) => r.id} onRowClick={viewTicket} empty={<EmptyState title="No tickets" description="Customer support requests appear here." />}
          columns={[
            { key: 's', header: 'Subject', render: (r) => <div><div className="strong">{r.subject}</div><div className="small muted">{r.userName} ({r.userEmail})</div></div> },
            { key: 'c', header: 'Category', render: (r) => <Badge plain>{r.category}</Badge> },
            { key: 'p', header: 'Priority', render: (r) => <Badge plain>{r.priority}</Badge> },
            { key: 'st', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            { key: 'd', header: 'Updated', render: (r) => <span className="small muted">{formatDate(r.updatedAt, true)}</span> },
          ]} /></Card>
      )}

      {tab === 'help' && (
        <Card><CardHeader title="Help articles" actions={can('support.manage') && <Button variant="primary" size="sm" onClick={() => setArtDraft({ title: '', category: 'General', body: '', published: true, sortOrder: 10 })}>New article</Button>} />
          <DataTable rows={articles.data ?? []} rowKey={(a) => a.id} onRowClick={can('support.manage') ? (a) => setArtDraft({ id: a.id, title: a.title, category: a.category, body: a.body, published: !!a.published, sortOrder: a.sortOrder ?? 10 }) : undefined}
            empty={<EmptyState title="No help articles" />}
            columns={[
              { key: 't', header: 'Title', render: (a) => <div><div className="strong">{a.title}</div><div className="small muted mono">{a.slug}</div></div> },
              { key: 'c', header: 'Category', render: (a) => <Badge plain>{a.category}</Badge> },
              { key: 'p', header: 'State', render: (a) => <Badge tone={a.published ? 'success' : 'neutral'} plain>{a.published ? 'Published' : 'Draft'}</Badge> },
              { key: 'd', header: 'Updated', render: (a) => <span className="small muted">{formatDate(a.updatedAt)}</span> },
              { key: 'x', header: '', align: 'right', render: (a) => can('support.manage') ? <Button size="sm" variant="ghost" icon aria-label={`Delete ${a.title}`} onClick={async (e) => { e.stopPropagation(); try { await api.deleteHelpArticle(a.id); articles.reload(); toast.success('Deleted'); } catch (err) { toast.error('Failed', errMsg(err)); } }}><Trash2 size={14} /></Button> : null },
            ]} />
        </Card>
      )}

      {tab === 'announcements' && (
        <div className="stack">
          <Card><CardHeader title="New announcement" /><div className="card-body stack">
            <div className="grid grid-3"><TextField label="Title" value={ann.title} onChange={(e) => setAnn({ ...ann, title: e.target.value })} />
              <SelectField label="Tone" value={ann.tone} onChange={(e) => setAnn({ ...ann, tone: e.target.value as any })}><option value="info">Info</option><option value="success">Success</option><option value="warning">Warning</option></SelectField>
              <SelectField label="Audience" value={ann.audience} onChange={(e) => setAnn({ ...ann, audience: e.target.value as any })}><option value="customers">Customers</option><option value="staff">Staff</option><option value="all">Everyone</option></SelectField></div>
            <TextField label="Message" value={ann.body} onChange={(e) => setAnn({ ...ann, body: e.target.value })} />
            <div><Button variant="primary" disabled={ann.title.length < 2 || ann.body.length < 2} onClick={async () => {
              try { await api.createAnnouncement(ann); setAnn({ title: '', body: '', tone: 'info', audience: 'customers' }); anns.reload(); toast.success('Announcement published'); } catch (err) { toast.error('Failed', errMsg(err)); }
            }}>Publish</Button></div>
          </div></Card>
          <Card><DataTable rows={anns.data ?? []} rowKey={(r) => r.id} empty={<EmptyState title="No announcements" />}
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
                  <select className="select" style={{ height: 30, fontSize: 12.5, width: 120 }} aria-label="Status" value={openTicket.status} onChange={async (e) => {
                    try { await api.updateAdminTicket(openTicket.id, { status: e.target.value }); setOpenTicket(await api.ticket(openTicket.id)); tickets.reload(); } catch (err) { toast.error('Failed', errMsg(err)); }
                  }}><option value="open">Open</option><option value="pending">Pending</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select>
                  <select className="select" style={{ height: 30, fontSize: 12.5, width: 110 }} aria-label="Priority" value={openTicket.priority} onChange={async (e) => {
                    try { await api.updateAdminTicket(openTicket.id, { priority: e.target.value }); setOpenTicket(await api.ticket(openTicket.id)); tickets.reload(); } catch (err) { toast.error('Failed', errMsg(err)); }
                  }}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select>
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
                <div className="grow"><TextField placeholder="Reply as staff…" value={reply} onChange={(e) => setReply(e.target.value)} /></div>
                <Button variant="primary" disabled={!reply.trim()} onClick={async () => {
                  try { await api.replyTicket(openTicket.id, reply.trim()); setReply(''); setOpenTicket(await api.ticket(openTicket.id)); tickets.reload(); toast.success('Reply sent'); } catch (err) { toast.error('Could not reply', errMsg(err)); }
                }}><Send size={14} />Send</Button>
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
  const list = useAsync(() => api.adminSubscriptions(), []);
  return (
    <div className="stack-lg">
      <PageHeader title="Subscriptions" description="Active and past customer and team plans."
        actions={<Button size="sm" onClick={list.reload}><RefreshCw size={14} />Refresh</Button>} />
      <Card>
        <DataTable rows={list.data ?? []} rowKey={(r) => r.id} empty={<EmptyState title="No subscriptions yet" description="Plans activated on /plans appear here." />}
          columns={[
            { key: 'u', header: 'Customer', render: (r) => r.userEmail ?? r.userId },
            { key: 'p', header: 'Plan', render: (r) => <span className="strong">{r.planName ?? r.planId}</span> },
            { key: 's', header: 'Seats', align: 'right', render: (r) => r.seatCount },
            { key: 'st', header: 'Status', render: (r) => <div className="row-sm"><StatusBadge status={r.status} />{r.cancelAtPeriodEnd && <Badge tone="warning" plain>Cancelling</Badge>}</div> },
            { key: 'e', header: 'Period end', render: (r) => <span className="small muted">{formatDate(r.currentPeriodEnd)}</span> },
          ]} />
      </Card>
    </div>
  );
}

export function MonitoringPage() {
  const [auto, setAuto] = useState(false);
  const m = useAsync(() => api.monitoring(), []);
  const funnel = useAsync(() => api.funnelAnalytics(), []);
  const refresh = () => { m.reload(); funnel.reload(); };
  usePolling(refresh, auto, 10_000);
  return (
    <div className="stack-lg">
      <PageHeader title="Monitoring & funnel analytics" description="Request latency percentiles, captured exceptions, and template conversion funnels."
        actions={<div className="row-sm"><Checkbox checked={auto} onChange={setAuto}>Auto-refresh (10s)</Checkbox><Button size="sm" onClick={refresh}><RefreshCw size={14} />Refresh</Button></div>} />
      {m.data && <>
        <div className="grid grid-4">
          <Stat label="Requests handled" value={m.data.requestsTotal.toLocaleString()} sub={`Uptime ${Math.round(m.data.uptimeSeconds)}s`} />
          <Stat label="p50 / p95 / p99 latency" value={`${m.data.latencyMs.p95} ms`} sub={`p50 ${m.data.latencyMs.p50} · p99 ${m.data.latencyMs.p99} (${m.data.latencyMs.samples} samples)`} />
          <Stat label="5xx errors" value={m.data.errors5xxTotal} />
          <Stat label="Exporters" value={m.data.sentryConfigured || m.data.otelConfigured ? 'Active' : 'Local only'} sub={`Sentry: ${m.data.sentryConfigured ? 'on' : 'off'} · OTLP: ${m.data.otelConfigured ? 'on' : 'off'}`} />
        </div>
        {!m.data.sentryConfigured && !m.data.otelConfigured && <Alert tone="info">Set <code>SENTRY_DSN</code> or <code>OTEL_EXPORTER_OTLP_ENDPOINT</code> in the API environment to forward errors and spans externally.</Alert>}
      </>}
      {funnel.data && (
        <Card><CardHeader title="Conversion funnel" description={`Views: ${funnel.data.totals.views} → Starts: ${funnel.data.totals.starts} (${funnel.data.totals.startRate}%) → Ready: ${funnel.data.totals.ready} (${funnel.data.totals.completionRate}%)`} />
          <DataTable rows={funnel.data.byTemplate} rowKey={(r) => r.templateId} empty={<EmptyState title="No funnel events yet" description="Views and project starts are recorded automatically." />}
            columns={[
              { key: 't', header: 'Template', render: (r) => <span className="strong">{r.name}</span> },
              { key: 'v', header: 'Views', align: 'right', render: (r) => r.views },
              { key: 's', header: 'Starts', align: 'right', render: (r) => `${r.starts} (${r.startRate}%)` },
              { key: 'r', header: 'Ready', align: 'right', render: (r) => `${r.ready} (${r.completionRate}%)` },
              { key: 'f', header: 'Failed', align: 'right', render: (r) => r.failed },
            ]} />
        </Card>
      )}
      {m.data && (
        <Card><CardHeader title="Recent error events" />
          <DataTable rows={m.data.recentErrors} rowKey={(r) => r.id} empty={<EmptyState title="Zero captured errors" description="Unhandled server errors appear here with request IDs." />}
            columns={[
              { key: 'w', header: 'When', render: (r) => <span className="small muted nowrap">{formatDate(r.createdAt, true)}</span> },
              { key: 'c', header: 'Code', render: (r) => <code>{r.code}</code> },
              { key: 'rt', header: 'Route', render: (r) => <span className="mono small">{r.method} {r.route}</span> },
              { key: 'm', header: 'Message', render: (r) => r.message },
            ]} />
        </Card>
      )}
    </div>
  );
}
