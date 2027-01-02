import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DollarSign,
  History,
  LifeBuoy,
  MessageSquare,
  Plus,
  RefreshCw,
  TrendingUp,
  Users,
  Workflow,
} from 'lucide-react';
import { formatMoney, fromMinor, toMinor } from '@solucien/utils';
import { EmptyState, ErrorState, PageLoading, useAsync } from '@solucien/ui';
import { useAuth } from '@solucien/auth/react';
import { api } from '../api';
import { usePlatform } from '../platform';
import { V2BarChart, V2DonutChart, type DonutSegment } from '../components/V2Charts';

type MetricTab = 'signups' | 'projects' | 'revenue';

function greetingPrefix() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function Dashboard() {
  const [days, setDays] = useState<7 | 14 | 30>(14);
  const { data, error, loading, reload } = useAsync(() => api.dashboard(days), [days]);
  const funnel = useAsync(() => api.funnelAnalytics().catch(() => null), []);
  const { config } = usePlatform();
  const { user, can } = useAuth();
  const nav = useNavigate();
  const [tab, setTab] = useState<MetricTab>('signups');

  const prov = useAsync(() => (can('template.view_provisioning') ? api.provisioningSummary().catch(() => null) : Promise.resolve(null)), []);
  const leads = useAsync(() => (can('lead.view') ? api.adminLeads('new').catch(() => []) : Promise.resolve([])), []);
  const tickets = useAsync(() => (can('support.view') ? api.adminTickets({ status: 'open' }).catch(() => null) : Promise.resolve(null)), []);

  if (loading && !data) return <PageLoading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;

  const cur = config.regional.defaultCurrency;
  const tplCounts = (data.templates ?? {}) as Record<string, number>;
  const pub = tplCounts.published ?? 0;
  const review = tplCounts.in_review ?? 0;
  const draft = tplCounts.draft ?? 0;
  const deprecated = (tplCounts.deprecated ?? 0) + (tplCounts.archived ?? 0);
  const failedJobs = prov.data?.failed ?? 0;
  const newLeads = Array.isArray(leads.data) ? leads.data.length : 0;
  const openTickets = tickets.data?.meta?.total ?? 0;
  const attention = review + failedJobs + newLeads + openTickets;
  const firstName = (user?.name ?? 'Admin').split(' ')[0];
  const todayLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const refreshAll = () => { reload(); funnel.reload(); prov.reload(); leads.reload(); tickets.reload(); };

  const activeTab: MetricTab = tab === 'revenue' && !config.modules.payments ? 'signups' : tab;
  const chartData = activeTab === 'signups'
    ? data.signups.map((p) => ({ label: p.date, value: p.value }))
    : activeTab === 'projects'
      ? data.projectsByDay.map((p) => ({ label: p.date, value: p.value }))
      : data.revenueByDay.map((p) => ({ label: p.date, value: fromMinor(p.value, cur) }));
  const chartTotal = activeTab === 'revenue'
    ? formatMoney(data.revenueMinor, cur)
    : `${chartData.reduce((acc, d) => acc + d.value, 0).toLocaleString()}`;
  const chartTitle = activeTab === 'signups' ? 'Account sign-ups' : activeTab === 'projects' ? 'Projects created' : 'Net revenue';
  const chartSub = activeTab === 'signups'
    ? `${chartTotal} new accounts in the last ${days} days`
    : activeTab === 'projects'
      ? `${chartTotal} provisioning requests in the last ${days} days`
      : `${chartTotal} net of refunds across ${data.transactions} payment${data.transactions === 1 ? '' : 's'}`;
  const chartFmt = activeTab === 'revenue' ? (n: number) => formatMoney(toMinor(n, cur), cur) : (n: number) => String(Math.round(n));
  const chartAxisFmt = activeTab === 'revenue' ? (n: number) => (n === 0 ? '0' : n >= 1000 ? `${(n / 1000).toFixed(0)}k` : String(Math.round(n))) : (n: number) => String(Math.round(n));

  const donutSegments: DonutSegment[] = [
    { key: 'published', label: 'Published', value: pub, color: '#2563eb', to: '/templates?status=published' },
    { key: 'in_review', label: 'In review', value: review, color: '#10b981', to: '/templates?status=in_review' },
    { key: 'draft', label: 'Draft', value: draft, color: '#f59e0b', to: '/templates?status=draft' },
    { key: 'deprecated', label: 'Retired', value: deprecated, color: '#ef4444', to: '/templates?status=deprecated' },
  ];

  const kpis = [
    {
      label: 'Active users',
      value: data.users.toLocaleString(),
      sub: `${data.customers.toLocaleString()} customers registered`,
      icon: <Users size={15} />,
      to: can('user.view') ? '/users' : undefined,
      pill: undefined,
    },
    {
      label: 'Waiting for review',
      value: review.toLocaleString(),
      sub: review ? 'Templates awaiting approval' : 'Review queue is clear',
      icon: <ClipboardCheck size={15} />,
      to: can('template.view') ? '/templates?status=in_review' : undefined,
      pill: review > 0 ? { text: `${review} open`, tone: 'warn' } : { text: 'Clear', tone: 'ok' },
    },
    {
      label: 'Live templates',
      value: pub.toLocaleString(),
      sub: `${draft} draft · ${deprecated} retired`,
      icon: <Boxes size={15} />,
      to: can('template.view') ? '/templates?status=published' : undefined,
      pill: undefined,
    },
    {
      label: 'Revenue',
      value: config.modules.payments ? formatMoney(data.revenueMinor, cur) : 'Off',
      sub: config.modules.payments ? `${data.transactions} payments net of refunds` : 'Payments module disabled',
      icon: <DollarSign size={15} />,
      to: config.modules.payments && can('payment.view') ? '/payments' : undefined,
      pill: config.modules.payments ? { text: cur, tone: 'neutral' } : undefined,
    },
    {
      label: 'New sales leads',
      value: newLeads.toLocaleString(),
      sub: newLeads ? 'Open quote enquiries' : 'No pending enquiries',
      icon: <MessageSquare size={15} />,
      to: can('lead.view') ? '/leads?status=new' : undefined,
      pill: newLeads > 0 ? { text: `${newLeads} new`, tone: 'warn' } : undefined,
    },
    {
      label: 'Conversion rate',
      value: funnel.data?.totals ? `${funnel.data.totals.completionRate}%` : '—',
      sub: funnel.data?.totals ? `${funnel.data.totals.ready} ready from ${funnel.data.totals.views} views` : 'No funnel events yet',
      icon: <TrendingUp size={15} />,
      to: '/monitoring',
      pill: funnel.data?.totals ? { text: `${funnel.data.totals.startRate}% start`, tone: 'ok' } : undefined,
    },
    {
      label: 'Open support tickets',
      value: openTickets.toLocaleString(),
      sub: openTickets ? 'Awaiting staff reply' : 'Inbox clear',
      icon: <LifeBuoy size={15} />,
      to: can('support.view') ? '/support?status=open' : undefined,
      pill: openTickets > 0 ? { text: 'Action', tone: 'warn' } : undefined,
    },
    {
      label: 'Provisioning success',
      value: data.provisioningSuccessRate == null ? '—' : `${data.provisioningSuccessRate}%`,
      sub: `${failedJobs} failed · ${data.activeProvisioning} running now`,
      icon: <Activity size={15} />,
      to: can('template.view_provisioning') ? `/provisioning${failedJobs > 0 ? '?status=failed' : ''}` : undefined,
      pill: failedJobs > 0 ? { text: `${failedJobs} failed`, tone: 'danger' } : { text: 'Healthy', tone: 'ok' },
    },
  ];

  const topMax = Math.max(1, ...data.topTemplates.map((r) => r.projects));

  return (
    <div className="v2-dash">
      {/* Greeting header */}
      <div className="v2-greeting">
        <div>
          <h1>{greetingPrefix()}, {firstName}</h1>
          <p>{todayLabel} · {attention === 0 ? 'All queues are clear' : `${attention} item${attention === 1 ? '' : 's'} need${attention === 1 ? 's' : ''} your attention`}</p>
        </div>
        <div className="v2-greet-actions">
          {can('audit.view') && (
            <Link to="/audit" className="v2-pill-btn"><History size={15} />Activity log</Link>
          )}
          <button type="button" className="v2-pill-btn" onClick={refreshAll}><RefreshCw size={14} />Refresh</button>
          {can('template.view') && (
            <Link to="/templates" className="v2-pill-btn dark"><Plus size={15} />New template</Link>
          )}
        </div>
      </div>

      {/* Primary analytics row: interactive bar chart + status donut */}
      <div className="v2-top-grid">
        <section className="v2-glass-card">
          <div className="v2-card-head">
            <div>
              <h2>{chartTitle}</h2>
              <p>{chartSub}</p>
            </div>
            <div className="row-sm wrap" style={{ gap: 8 }}>
              <div className="v2-seg" role="group" aria-label="Date range">
                {([7, 14, 30] as const).map((d) => (
                  <button key={d} type="button" aria-pressed={days === d} className={days === d ? 'active' : ''} onClick={() => setDays(d)}>{d}d</button>
                ))}
              </div>
              <div className="v2-seg" role="tablist" aria-label="Metric">
                <button type="button" role="tab" aria-selected={activeTab === 'signups'} className={activeTab === 'signups' ? 'active' : ''} onClick={() => setTab('signups')}>Sign-ups</button>
                <button type="button" role="tab" aria-selected={activeTab === 'projects'} className={activeTab === 'projects' ? 'active' : ''} onClick={() => setTab('projects')}>Projects</button>
                {config.modules.payments && (
                  <button type="button" role="tab" aria-selected={activeTab === 'revenue'} className={activeTab === 'revenue' ? 'active' : ''} onClick={() => setTab('revenue')}>Revenue</button>
                )}
              </div>
              <Link to="/monitoring" className="v2-pill-btn dark sm">Full metrics<ArrowRight size={13} /></Link>
            </div>
          </div>
          <V2BarChart data={chartData} format={chartFmt} axisFormat={chartAxisFmt} />
        </section>

        <section className="v2-glass-card">
          <div className="v2-card-head">
            <div>
              <h2>Catalogue by status</h2>
              <p>Click a segment to open Templates.</p>
            </div>
          </div>
          <V2DonutChart
            segments={donutSegments}
            centerLabel="templates"
            onSelect={(seg) => { if (can('template.view') && seg.to) nav(seg.to); }}
          />
        </section>
      </div>

      {/* 2 x 4 frosted KPI tiles */}
      <div className="v2-kpi-grid">
        {kpis.map((k) => {
          const inner = (
            <>
              <div className="v2-kpi-top">
                <span className="v2-kpi-icon">{k.icon}</span>
                {k.pill && <span className={`v2-kpi-pill ${k.pill.tone}`}>{k.pill.text}</span>}
              </div>
              <div>
                <div className="v2-kpi-val">{k.value}</div>
                <div className="v2-kpi-label">{k.label}</div>
                <div className="v2-kpi-sub">{k.sub}</div>
              </div>
            </>
          );
          return k.to ? (
            <Link key={k.label} to={k.to} className="v2-kpi">{inner}</Link>
          ) : (
            <div key={k.label} className="v2-kpi">{inner}</div>
          );
        })}
      </div>

      {/* Quick action strip */}
      <div className="v2-action-strip">
        {can('template.view') && (
          <Link to="/templates?status=in_review" className="v2-action-tile">
            <span className="v2-kpi-icon"><ClipboardCheck size={15} /></span>
            <div className="grow"><strong>Review catalogue</strong><span>{review} waiting for approval</span></div>
            <ArrowRight size={14} className="muted" />
          </Link>
        )}
        {can('template.view_provisioning') && (
          <Link to="/provisioning?status=failed" className="v2-action-tile">
            <span className="v2-kpi-icon"><Workflow size={15} /></span>
            <div className="grow"><strong>Provisioning queue</strong><span>{failedJobs} failed · {data.activeProvisioning} running</span></div>
            <ArrowRight size={14} className="muted" />
          </Link>
        )}
        {can('support.view') && (
          <Link to="/support?status=open" className="v2-action-tile">
            <span className="v2-kpi-icon"><Clock size={15} /></span>
            <div className="grow"><strong>Support & notices</strong><span>{openTickets} open customer ticket{openTickets === 1 ? '' : 's'}</span></div>
            <ArrowRight size={14} className="muted" />
          </Link>
        )}
      </div>

      {/* Lower analytics row */}
      <div className="v2-bottom-grid">
        <section className="v2-glass-card">
          <div className="v2-card-head">
            <div>
              <h2>Most used templates</h2>
              <p>Ranked by customer projects created.</p>
            </div>
            {can('template.view') && <Link to="/templates" className="small row-sm" style={{ color: 'var(--v2-ink-2)', fontWeight: 550 }}>All templates<ArrowRight size={13} /></Link>}
          </div>
          {data.topTemplates.length === 0 ? (
            <EmptyState icon={<Boxes size={20} />} title="No projects yet" description="Template usage appears here once customers create projects." />
          ) : (
            <div>
              {data.topTemplates.map((r, i) => (
                <button key={r.id} type="button" className="v2-rank-row" onClick={() => nav(`/templates/${r.id}`)}>
                  <span className="v2-rank-num">0{i + 1}</span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row-between"><strong className="small truncate">{r.name}</strong><span className="mono small">{r.projects}</span></div>
                    <div className="v2-meter-bar"><div className="v2-meter-fill" style={{ width: `${Math.round((r.projects / topMax) * 100)}%` }} /></div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="v2-glass-card">
          <div className="v2-card-head">
            <div>
              <h2>Conversion funnel</h2>
              <p>End-to-end customer flow across the marketplace.</p>
            </div>
            <Link to="/monitoring" className="small row-sm" style={{ color: 'var(--v2-ink-2)', fontWeight: 550 }}>Open funnel<ArrowRight size={13} /></Link>
          </div>
          {funnel.data?.totals ? (
            <div className="stack-sm">
              {[
                { label: 'Template views', value: funnel.data.totals.views, pct: 100 },
                { label: 'Project starts', value: funnel.data.totals.starts, pct: Math.min(100, funnel.data.totals.startRate) },
                { label: 'Projects ready', value: funnel.data.totals.ready, pct: Math.min(100, funnel.data.totals.completionRate) },
              ].map((s) => (
                <div key={s.label} className="v2-funnel-row">
                  <div className="row-between small"><strong>{s.label}</strong><span className="mono">{s.value.toLocaleString()} ({s.pct}%)</span></div>
                  <div className="v2-meter-bar"><div className="v2-meter-fill" style={{ width: `${s.value > 0 ? Math.max(4, s.pct) : 0}%` }} /></div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={<CheckCircle2 size={20} />} title="No funnel events yet" description="Views and launches appear once customers browse templates." />
          )}
          {data.repeatedFailures.length > 0 && (
            <div style={{ marginTop: 6, paddingTop: 12, borderTop: '1px solid var(--v2-grid)' }}>
              <div className="row-sm small strong" style={{ marginBottom: 6, color: '#b45309' }}><AlertTriangle size={14} />Templates with repeated failures</div>
              {data.repeatedFailures.map((r) => (
                <button key={r.templateId} type="button" className="v2-rank-row" onClick={() => nav(`/templates/${r.templateId}`)}>
                  <span className="grow small strong truncate">{r.name}</span>
                  <span className="v2-kpi-pill danger">{r.failures} failed</span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
