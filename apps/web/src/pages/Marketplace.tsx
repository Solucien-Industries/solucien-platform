import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, FileCheck2, GitBranch, Search, SearchX, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { formatMoney, titleCase } from '@solucien/utils';
import type { TemplateCard } from '@solucien/types';
import { Badge, Button, EmptyState, ErrorState, Pagination, SearchInput, Skeleton, TemplateThumb, useAsync, useDebounced } from '@solucien/ui';
import { api } from '../api';
import { usePlatform } from '../platform';

export function priceLabel(t: Pick<TemplateCard, 'access' | 'priceCents' | 'currency'>) { return t.access === 'free' ? 'Free to start' : t.access === 'paid' ? formatMoney(t.priceCents, t.currency) : 'Contact sales'; }

export function TemplateTile({ t }: { t: TemplateCard }) {
  return <Link to={`/templates/${t.slug}`} className="card tpl" aria-label={`${t.name}: ${t.summary}`}>
    <div className="media"><TemplateThumb style={t.thumbnailStyle} accent={t.accent} src={api.assetUrl(t.thumbnailAssetId)} alt="" /></div>
    <div className="body"><div className="row-between"><span className="tag">{t.category}</span>{t.version && <span className="small muted">v{t.version}</span>}</div><h3>{t.name}</h3><p>{t.summary}</p>
      <div className="row-sm wrap">{t.platforms.slice(0, 3).map((p) => <span className="tag" key={p}>{p}</span>)}</div>
      <div className="foot"><span className="strong">{priceLabel(t)}</span><span className="row-sm" style={{ color: 'var(--primary)', fontWeight: 600 }}>View<ArrowRight size={14} /></span></div></div></Link>;
}
const GridSkeleton = () => <div className="tpl-grid">{Array.from({ length: 6 }, (_, i) => <div className="card" key={i} style={{ overflow: 'hidden' }}><Skeleton h={170} r={0} /><div style={{ padding: 16 }} className="stack-sm"><Skeleton h={14} w={80} /><Skeleton h={20} w="70%" /><Skeleton h={14} /></div></div>)}</div>;

export function Home() {
  const { config } = usePlatform(); const nav = useNavigate(); const [q, setQ] = useState(''); const home = useAsync(() => api.marketplaceHome(), []);
  const go = (e: FormEvent) => { e.preventDefault(); nav(`/templates?q=${encodeURIComponent(q)}`); };
  return <>
    <section className="hero"><div className="container">
      <h1>{config.brand.tagline.replace(/\.$/, '') === 'Production-ready foundations for software teams' ? 'Start from a proven foundation.' : config.brand.tagline}</h1>
      <p className="lead">Reviewed, versioned templates provisioned into your own private repository in minutes — with the documentation and configuration you need to make it yours.</p>
      <form className="hero-search" onSubmit={go} role="search"><div className="input-group"><Search size={18} /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates, e.g. booking, store, dashboard" aria-label="Search templates" /></div><Button type="submit" variant="primary">Search</Button></form>
      {home.data && <div className="chip-row">{home.data.categories.slice(0, 8).map((c) => <Link key={c.value} className="pill" to={`/templates?category=${encodeURIComponent(c.value)}`}>{c.value} <span className="muted" style={{ marginLeft: 6 }}>{c.count}</span></Link>)}</div>}
      <div className="trust"><div><ShieldCheck size={20} /><p><strong>Reviewed before release</strong><span>Every template passes security, dependency and documentation checks.</span></p></div><div><GitBranch size={20} /><p><strong>Your own private repository</strong><span>Pinned to an exact version, so what you get never changes underneath you.</span></p></div><div><FileCheck2 size={20} /><p><strong>Documented configuration</strong><span>Clear setup guidance, required services and honest limitations up front.</span></p></div></div>
    </div></section>
    <div className="container page" style={{ paddingTop: 8 }}>
      {home.error && <ErrorState error={home.error} onRetry={home.reload} />}{home.loading && !home.data && <div className="section"><GridSkeleton /></div>}
      {home.data && <>
        {home.data.featured.length > 0 && <section className="section"><div className="section-head"><div><h2>Featured templates</h2><p>Our most popular starting points.</p></div></div><div className="tpl-grid">{home.data.featured.map((t) => <TemplateTile key={t.id} t={t} />)}</div></section>}
        {home.data.recent.length > 0 && <section className="section"><div className="section-head"><div><h2>Recently published</h2></div><Link to="/templates?sort=newest" className="row-sm">View all<ArrowRight size={14} /></Link></div><div className="tpl-grid">{home.data.recent.slice(0, 4).map((t) => <TemplateTile key={t.id} t={t} />)}</div></section>}
        {home.data.featured.length === 0 && home.data.recent.length === 0 && <EmptyState icon={<SearchX size={20} />} title="No templates are available yet" description="Check back soon — new templates are added regularly." />}</>}
    </div></>;
}

export function Catalogue() {
  const [sp, setSp] = useSearchParams(); const get = (k: string) => sp.get(k) ?? ''; const urlQ = get('q'); const [q, setQ] = useState(urlQ); const dq = useDebounced(q, 350);
  useEffect(() => { setQ(urlQ); }, [urlQ]);
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n, { replace: true }); };
  useEffect(() => { if (dq !== urlQ) set('q', dq); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const params = { q: dq || undefined, category: get('category') || undefined, productType: get('productType') || undefined, platform: get('platform') || undefined, technology: get('technology') || undefined, access: get('access') || undefined, sort: (get('sort') || 'relevance') as 'relevance' | 'newest' | 'name', page: Number(get('page') || 1), pageSize: 12 };
  const list = useAsync(() => api.catalogue(params), [JSON.stringify(params)]); const facets = useAsync(() => api.facets(), []);
  const active = ['category', 'productType', 'platform', 'technology', 'access'].filter((k) => get(k));
  const Group = ({ title, k, items, fmt = (s: string) => s }: { title: string; k: string; items?: Array<{ value: string; count: number }>; fmt?: (s: string) => string }) => items?.length ? <div><h4>{title}</h4>{items.map((i) => <button key={i.value} className="filter-opt" aria-pressed={get(k) === i.value} onClick={() => set(k, get(k) === i.value ? '' : i.value)}><span>{fmt(i.value)}</span><span>{i.count}</span></button>)}</div> : null;
  const heading = useMemo(() => get('category') || (dq ? `Results for “${dq}”` : 'All templates'), [sp, dq]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="container page"><div className="stack-lg">
    <div className="page-header"><div><h1>{heading}</h1>{list.data && <p>{list.data.meta.total} template{list.data.meta.total === 1 ? '' : 's'}</p>}</div>
      <div className="row"><div style={{ width: 280, maxWidth: '100%' }}><SearchInput value={q} onChange={setQ} placeholder="Search templates" /></div><select className="select" style={{ width: 150 }} aria-label="Sort" value={get('sort') || 'relevance'} onChange={(e) => set('sort', e.target.value)}><option value="relevance">Relevance</option><option value="newest">Newest</option><option value="name">Name A–Z</option></select></div></div>
    <div className="catalogue"><aside className="filters" aria-label="Filters"><div className="row-between"><strong className="row-sm"><SlidersHorizontal size={15} />Filters</strong>{active.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => setSp(q ? { q } : {})}>Clear</button>}</div>
      <Group title="Category" k="category" items={facets.data?.categories} /><Group title="Type" k="productType" items={facets.data?.productTypes} fmt={titleCase} /><Group title="Platform" k="platform" items={facets.data?.platforms} /><Group title="Technology" k="technology" items={facets.data?.technologies.slice(0, 8)} /><Group title="Pricing" k="access" items={facets.data?.access} fmt={(s) => ({ free: 'Free to start', paid: 'Paid', contact: 'Contact sales' }[s] ?? s)} /></aside>
      <div>{list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : list.loading && !list.data ? <GridSkeleton /> : list.data && list.data.data.length === 0 ? <EmptyState icon={<SearchX size={20} />} title="No templates match" description="Try removing a filter or searching for something broader." action={<Button onClick={() => { setQ(''); setSp({}); }}>Clear all filters</Button>} /> :
        <><div className="tpl-grid">{list.data?.data.map((t) => <TemplateTile key={t.id} t={t} />)}</div>{list.data && list.data.meta.total > list.data.meta.pageSize && <div className="card" style={{ marginTop: 24 }}><Pagination page={list.data.meta.page} pageSize={list.data.meta.pageSize} total={list.data.meta.total} onChange={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); window.scrollTo({ top: 0 }); }} /></div>}</>}</div></div>
  </div></div>;
}
void Badge;
