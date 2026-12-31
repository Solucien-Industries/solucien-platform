import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Boxes, CircleDollarSign, FolderGit2, Users } from 'lucide-react';
import { formatMoney, fromMinor, toMinor } from '@solucien/utils';
import { BarChart, Card, CardHeader, DataTable, EmptyState, ErrorState, LineChart, PageHeader, PageLoading, Stat, useAsync } from '@solucien/ui';
import { useAuth } from '@solucien/auth/react';
import { api } from '../api';
import { usePlatform } from '../platform';

export function Dashboard() {
  const { data, error, loading, reload } = useAsync(() => api.dashboard(), []); const { config } = usePlatform(); const { can } = useAuth(); const nav = useNavigate();
  if (loading && !data) return <PageLoading />; if (error) return <ErrorState error={error} onRetry={reload} />; if (!data) return null;
  const cur = config.regional.defaultCurrency; const pub = data.templates.published ?? 0; const review = data.templates.in_review ?? 0;
  return (
    <div className="stack-lg">
      <PageHeader title="Dashboard" description="Platform health and activity over the last 14 days." />
      <div className="grid grid-4">
        <Stat label="Users" value={data.users.toLocaleString()} sub={`${data.customers.toLocaleString()} customers`} />
        <Stat label="Live templates" value={pub} sub={review ? `${review} awaiting review` : 'Nothing awaiting review'} />
        <Stat label="Projects" value={data.projects.toLocaleString()} sub={`${data.activeProvisioning} provisioning now`} />
        <Stat label="Provisioning success" value={data.provisioningSuccessRate == null ? '—' : `${data.provisioningSuccessRate}%`} sub="Completed jobs" />
      </div>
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
      <div className="row-sm muted small"><Users size={14} /><FolderGit2 size={14} /><CircleDollarSign size={14} />Figures update on every page load.</div>
    </div>
  );
}
