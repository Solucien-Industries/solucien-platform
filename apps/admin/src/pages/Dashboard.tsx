import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowRight, Boxes, CheckCircle2, ClipboardCheck, Clock,
  DollarSign, History, LifeBuoy, MessageSquare, Plus, RefreshCw, TrendingUp, Users, Workflow,
} from 'lucide-react';
import { formatMoney, fromMinor, toMinor } from '@solucien/utils';
import { EmptyState, ErrorState, PageLoading, useAsync, useI18n } from '@solucien/ui';
import { useAuth } from '@solucien/auth/react';
import { api } from '../api';
import { usePlatform } from '../platform';
import { V2BarChart, V2DonutChart, type DonutSegment } from '../components/V2Charts';

type MetricTab = 'signups' | 'projects' | 'revenue';

export function Dashboard() {
  const [days, setDays] = useState<7 | 14 | 30>(14);
  const { t, locale } = useI18n();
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

  const h = new Date().getHours();
  const greeting = h < 12 ? t('adm.greetMorning') : h < 18 ? t('adm.greetAfternoon') : t('adm.greetEvening');
  const dateLocale = locale === 'fr' ? 'fr-FR' : locale === 'af' ? 'af-ZA' : undefined;
  const todayLabel = new Date().toLocaleDateString(dateLocale, { weekday: 'long', month: 'long', day: 'numeric' });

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
  const chartTitle = activeTab === 'signups' ? t('adm.chartSignups') : activeTab === 'projects' ? t('adm.chartProjects') : t('adm.chartRevenue');
  const chartSub = `${chartTotal} · ${t('adm.lastDays')} ${days} ${t('adm.days')}`;
  const chartFmt = activeTab === 'revenue' ? (n: number) => formatMoney(toMinor(n, cur), cur) : (n: number) => String(Math.round(n));
  const chartAxisFmt = activeTab === 'revenue' ? (n: number) => (n === 0 ? '0' : n >= 1000 ? `${(n / 1000).toFixed(0)}k` : String(Math.round(n))) : (n: number) => String(Math.round(n));

  const donutSegments: DonutSegment[] = [
    { key: 'published', label: t('adm.stPublished'), value: pub, color: '#2563eb', to: '/templates?status=published' },
    { key: 'in_review', label: t('adm.stReview'), value: review, color: '#10b981', to: '/templates?status=in_review' },
    { key: 'draft', label: t('adm.stDraft'), value: draft, color: '#f59e0b', to: '/templates?status=draft' },
    { key: 'deprecated', label: t('adm.stRetired'), value: deprecated, color: '#ef4444', to: '/templates?status=deprecated' },
  ];

  const kpis = [
    { label: t('adm.kpiUsers'), value: data.users.toLocaleString(), sub: `${data.customers.toLocaleString()} ${t('adm.kpiUsersSub')}`, icon: <Users size={15} />, to: can('user.view') ? '/users' : undefined, pill: undefined },
    { label: t('adm.kpiReview'), value: review.toLocaleString(), sub: review ? t('adm.kpiReviewSub') : t('adm.kpiReviewClear'), icon: <ClipboardCheck size={15} />, to: can('template.view') ? '/templates?status=in_review' : undefined, pill: review > 0 ? { text: `${review} ${t('adm.open')}`, tone: 'warn' } : { text: t('adm.clear'), tone: 'ok' } },
    { label: t('adm.kpiLive'), value: pub.toLocaleString(), sub: `${draft} ${t('adm.draft')} · ${deprecated} ${t('adm.retired')}`, icon: <Boxes size={15} />, to: can('template.view') ? '/templates?status=published' : undefined, pill: undefined },
    { label: t('adm.kpiRevenue'), value: config.modules.payments ? formatMoney(data.revenueMinor, cur) : 'Off', sub: config.modules.payments ? `${data.transactions} ${t('adm.kpiRevenueSub')}` : '—', icon: <DollarSign size={15} />, to: config.modules.payments && can('payment.view') ? '/payments' : undefined, pill: config.modules.payments ? { text: cur, tone: 'neutral' } : undefined },
    { label: t('adm.kpiLeads'), value: newLeads.toLocaleString(), sub: newLeads ? t('adm.kpiLeadsSub') : t('adm.kpiLeadsClear'), icon: <MessageSquare size={15} />, to: can('lead.view') ? '/leads?status=new' : undefined, pill: newLeads > 0 ? { text: `${newLeads} ${t('adm.new')}`, tone: 'warn' } : undefined },
    { label: t('adm.kpiConv'), value: funnel.data?.totals ? `${funnel.data.totals.completionRate}%` : '—', sub: funnel.data?.totals ? `${funnel.data.totals.ready} / ${funnel.data.totals.views}` : t('adm.noFunnel'), icon: <TrendingUp size={15} />, to: '/monitoring', pill: funnel.data?.totals ? { text: `${funnel.data.totals.startRate}%`, tone: 'ok' } : undefined },
    { label: t('adm.kpiTickets'), value: openTickets.toLocaleString(), sub: openTickets ? t('adm.kpiTicketsSub') : t('adm.kpiTicketsClear'), icon: <LifeBuoy size={15} />, to: can('support.view') ? '/support?status=open' : undefined, pill: openTickets > 0 ? { text: t('adm.action'), tone: 'warn' } : undefined },
    { label: t('adm.kpiProv'), value: data.provisioningSuccessRate == null ? '—' : `${data.provisioningSuccessRate}%`, sub: `${failedJobs} ${t('adm.failed')} · ${data.activeProvisioning} ${t('adm.running')}`, icon: <Activity size={15} />, to: can('template.view_provisioning') ? `/provisioning${failedJobs > 0 ? '?status=failed' : ''}` : undefined, pill: failedJobs > 0 ? { text: `${failedJobs} ${t('adm.failed')}`, tone: 'danger' } : { text: t('adm.healthy'), tone: 'ok' } },
  ];

  const topMax = Math.max(1, ...data.topTemplates.map((r) => r.projects));

  return (
    <div className="v2-dash">
      <div className="v2-greeting">
        <div>
          <h1>{greeting}, {firstName}</h1>
          <p>{todayLabel} · {attention === 0 ? t('adm.queuesClear') : `${attention} ${attention === 1 ? t('adm.needOne') : t('adm.needMany')}`}</p>
        </div>
        <div className="v2-greet-actions">
          {can('audit.view') && <Link to="/audit" className="v2-pill-btn"><History size={15} />{t('adm.activityLog')}</Link>}
          <button type="button" className="v2-pill-btn" onClick={refreshAll}><RefreshCw size={14} />{t('adm.refresh')}</button>
          {can('template.view') && <Link to="/templates" className="v2-pill-btn dark"><Plus size={15} />{t('adm.newTemplate')}</Link>}
        </div>
      </div>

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
                <button type="button" role="tab" aria-selected={activeTab === 'signups'} className={activeTab === 'signups' ? 'active' : ''} onClick={() => setTab('signups')}>{t('adm.tabSignups')}</button>
                <button type="button" role="tab" aria-selected={activeTab === 'projects'} className={activeTab === 'projects' ? 'active' : ''} onClick={() => setTab('projects')}>{t('adm.tabProjects')}</button>
                {config.modules.payments && (
                  <button type="button" role="tab" aria-selected={activeTab === 'revenue'} className={activeTab === 'revenue' ? 'active' : ''} onClick={() => setTab('revenue')}>{t('adm.tabRevenue')}</button>
                )}
              </div>
              <Link to="/monitoring" className="v2-pill-btn dark sm">{t('adm.fullMetrics')}<ArrowRight size={13} /></Link>
            </div>
          </div>
          <V2BarChart data={chartData} format={chartFmt} axisFormat={chartAxisFmt} />
        </section>

        <section className="v2-glass-card">
          <div className="v2-card-head">
            <div>
              <h2>{t('adm.statusTitle')}</h2>
              <p>{t('adm.statusSub')}</p>
            </div>
          </div>
          <V2DonutChart segments={donutSegments} centerLabel={t('adm.templatesWord')} onSelect={(seg) => { if (can('template.view') && seg.to) nav(seg.to); }} />
        </section>
      </div>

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
          return k.to ? <Link key={k.label} to={k.to} className="v2-kpi">{inner}</Link> : <div key={k.label} className="v2-kpi">{inner}</div>;
        })}
      </div>

      <div className="v2-action-strip">
        {can('template.view') && (
          <Link to="/templates?status=in_review" className="v2-action-tile">
            <span className="v2-kpi-icon"><ClipboardCheck size={15} /></span>
            <div className="grow"><strong>{t('adm.actReview')}</strong><span>{review} {t('adm.actReviewSub')}</span></div>
            <ArrowRight size={14} className="muted" />
          </Link>
        )}
        {can('template.view_provisioning') && (
          <Link to="/provisioning?status=failed" className="v2-action-tile">
            <span className="v2-kpi-icon"><Workflow size={15} /></span>
            <div className="grow"><strong>{t('adm.actProv')}</strong><span>{failedJobs} {t('adm.failed')} · {data.activeProvisioning} {t('adm.running')}</span></div>
            <ArrowRight size={14} className="muted" />
          </Link>
        )}
        {can('support.view') && (
          <Link to="/support?status=open" className="v2-action-tile">
            <span className="v2-kpi-icon"><Clock size={15} /></span>
            <div className="grow"><strong>{t('adm.actSupport')}</strong><span>{openTickets} {t('adm.actSupportSub')}</span></div>
            <ArrowRight size={14} className="muted" />
          </Link>
        )}
      </div>

      <div className="v2-bottom-grid">
        <section className="v2-glass-card">
          <div className="v2-card-head">
            <div>
              <h2>{t('adm.topTemplates')}</h2>
              <p>{t('adm.topTemplatesSub')}</p>
            </div>
            {can('template.view') && <Link to="/templates" className="small row-sm" style={{ color: 'var(--v2-ink-2)', fontWeight: 550 }}>{t('adm.allTemplates')}<ArrowRight size={13} /></Link>}
          </div>
          {data.topTemplates.length === 0 ? (
            <EmptyState icon={<Boxes size={20} />} title={t('adm.noProjects')} description={t('adm.noProjectsSub')} />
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
              <h2>{t('adm.funnelTitle')}</h2>
              <p>{t('adm.funnelSub')}</p>
            </div>
            <Link to="/monitoring" className="small row-sm" style={{ color: 'var(--v2-ink-2)', fontWeight: 550 }}>{t('adm.openFunnel')}<ArrowRight size={13} /></Link>
          </div>
          {funnel.data?.totals ? (
            <div className="stack-sm">
              {[
                { label: t('adm.views'), value: funnel.data.totals.views, pct: 100 },
                { label: t('adm.starts'), value: funnel.data.totals.starts, pct: Math.min(100, funnel.data.totals.startRate) },
                { label: t('adm.ready'), value: funnel.data.totals.ready, pct: Math.min(100, funnel.data.totals.completionRate) },
              ].map((s) => (
                <div key={s.label} className="v2-funnel-row">
                  <div className="row-between small"><strong>{s.label}</strong><span className="mono">{s.value.toLocaleString()} ({s.pct}%)</span></div>
                  <div className="v2-meter-bar"><div className="v2-meter-fill" style={{ width: `${s.value > 0 ? Math.max(4, s.pct) : 0}%` }} /></div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={<CheckCircle2 size={20} />} title={t('adm.noFunnel')} description={t('adm.noProjectsSub')} />
          )}
          {data.repeatedFailures.length > 0 && (
            <div style={{ marginTop: 6, paddingTop: 12, borderTop: '1px solid var(--v2-grid)' }}>
              <div className="row-sm small strong" style={{ marginBottom: 6, color: '#b45309' }}><AlertTriangle size={14} />{t('adm.failedJobs')}</div>
              {data.repeatedFailures.map((r) => (
                <button key={r.templateId} type="button" className="v2-rank-row" onClick={() => nav(`/templates/${r.templateId}`)}>
                  <span className="grow small strong truncate">{r.name}</span>
                  <span className="v2-kpi-pill danger">{r.failures} {t('adm.failed')}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
