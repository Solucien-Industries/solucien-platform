import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Boxes, RefreshCw } from 'lucide-react';
import { formatMoney, fromMinor, toMinor } from '@solucien/utils';
import { BarChart, Button, Card, CardHeader, DataTable, EmptyState, ErrorState, LineChart, PageHeader, PageLoading, Stat, useAsync } from '@solucien/ui';
import { useAuth } from '@solucien/auth/react';
import { api } from '../api';
import { usePlatform } from '../platform';

export function Dashboard() {
  const { data, error, loading, reload } = useAsync(() => api.dashboard(), []);
  const funnel = useAsync(() => api.funnelAnalytics().catch(() => null), []);
  const { config } = usePlatform(); const { can } = useAuth(); const nav = useNavigate();
  const prov = useAsync(() => (can('template.view_provisioning') ? api.provisioningSummary().catch(() => null) : Promise.resolve(null)), []);
  const leads = useAsync(() => (can('lead.view') ? api.adminLeads('new').catch(() => []) : Promise.resolve([])), []);
  const tickets = useAsync(() => (can('support.view') ? api.adminTickets({ status: 'open' }).catch(() => null) : Promise.resolve(null)), []);

  if (loading && !data) return <PageLoading />; if (error) return <ErrorState error={error} onRetry={reload} />; if (!data) return null;
  const cur = config.regional.defaultCurrency; const pub = data.templates.published ?? 0; const review = data.templates.in_review ?? 0;
  const failedJobs = prov.data?.failed ?? 0;
  const newLeads = Array.isArray(leads.data) ? leads.data.length : 0;
  const openTickets = tickets.data?.meta?.total ?? 0;
  const refreshAll = () => { reload(); funnel.reload(); prov.reload(); leads.reload(); tickets.reload(); };

  const queues = [
    can('template.view') && { to: '/templates', label: 'Awaiting review', count: review },
    can('template.view_provisioning') && { to: '/provisioning', label: 'Failed jobs', count: failedJobs },
    can('lead.view') && { to: '/leads', label: 'New sales leads', count: newLeads },
    can('support.view') && { to: '/support', label: 'Open tickets', count: openTickets },
  ].filter(Boolean) as Array<{ to: string; label: string; count: number }>;

  return (
    <div className="stack-lg">
      <PageHeader title="Dashboard" description="Platform health and activity over the last 14 days."
        actions={<Button size="sm" onClick={refreshAll}><RefreshCw size={14} />Refresh</Button>} />
      <div className="grid grid-4">
        <Stat label="Users" value={data.users.toLocaleString()} sub={`${data.customers.toLocaleString()} customers`} />
        <Stat label="Live templates" value={pub} sub={review ? `${review} awaiting review` : 'Nothing awaiting review'} />
        <Stat label="Projects" value={data.projects.toLocaleString()} sub={`${data.activeProvisioning} provisioning now`} />
        <Stat label="Provisioning success" value={data.provisioningSuccessRate == null ? '—' : `${data.provisioningSuccessRate}%`} sub="Completed jobs" />
      </div>
      {queues.length > 0 && (
        <div className="grid grid-4">
          {queues.map((q) => (
            <Link key={q.to} to={q.to} className="card queue-card">
              <div><div className="small muted">{q.label}</div><div className="strong tabular" style={{ fontSize: 22, marginTop: 2 }}>{q.count}</div></div>
              <ArrowRight size={15} className="muted" />
            </Link>
          ))}
        </div>
      )}
      {funnel.data?.totals && (
        <Card><CardHeader title="Conversion funnel" description="Customer flow across the marketplace" actions={<Link to="/monitoring" className="small row-sm">Full metrics<ArrowRight size={13} /></Link>} />
          <div className="card-body grid grid-3">
            <div><div className="small muted">Template views</div><div className="strong tabular" style={{ fontSize: 24 }}>{funnel.data.totals.views}</div></div>
            <div><div className="small muted">Project starts</div><div className="strong tabular" style={{ fontSize: 24 }}>{funnel.data.totals.starts} <span className="small muted" style={{ fontWeight: 400 }}>({funnel.data.totals.startRate}%)</span></div></div>
            <div><div className="small muted">Projects ready</div><div className="strong tabular" style={{ fontSize: 24 }}>{funnel.data.totals.ready} <span className="small muted" style={{ fontWeight: 400 }}>({funnel.data.totals.completionRate}%)</span></div></div>
          </div>
        </Card>
      )}
      <div className="grid grid-2">
        <Card><CardHeader title="Sign-ups" description="New accounts per day" /><div className="card-body"><LineChart data={data.signups.map((p) => ({ label: p.date, value: p.value }))} /></div></Card>
        <Card><CardHeader title="Projects created" description="Provisioning requests per day" /><div className="card-body"><BarChart data={data.projectsByDay.map((p) => ({ label: p.date, value: p.value }))} /></div></Card>
      </div>
      <div className="grid grid-2">
        {config.modules.payments && <Card><CardHeader title="Revenue" description={`Net of refunds · ${formatMoney(data.revenueMinor, cur)} total · ${data.transactions} payments`} />
          <div className="card-body"><LineChart data={data.revenueByDay.map((p) => ({ label: p.date, value: fromMinor(p.value, cur) }))} format={(n) => formatMoney(toMinor(n, cur), cur)} /></div></Card>}
        <Card><CardHeader title="Most used templates" actions={can('template.view') && <Link to="/templates">All templates</Link>} />
          <DataTable rows={data.topTemplates} rowKey={(r) => r.id} onRowClick={(r) => nav(`/templates/${r.id}`)} empty={<EmptyState icon={<Boxes size={20} />} title="No projects yet" description="Template usage appears here once customers create projects." />}
            columns={[{ key: 'n', header: 'Template', render: (r) => <span className="strong">{r.name}</span> }, { key: 'p', header: 'Projects', align: 'right', render: (r) => r.projects }]} /></Card>
        {data.repeatedFailures.length > 0 && <Card><CardHeader title="Templates with provisioning failures" description="Investigate recurring problems" actions={<AlertTriangle size={16} color="var(--warning)" />} />
          <DataTable rows={data.repeatedFailures} rowKey={(r) => r.templateId} onRowClick={(r) => nav(`/templates/${r.templateId}`)} columns={[{ key: 'n', header: 'Template', render: (r) => r.name }, { key: 'f', header: 'Failed jobs', align: 'right', render: (r) => r.failures }]} /></Card>}
      </div>
      <div className="muted small mono">Live metrics · refreshed on page load</div>
    </div>
  );
}
