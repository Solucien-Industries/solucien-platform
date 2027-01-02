import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Columns2, ExternalLink, GitBranch, Heart, Search, SearchX, SlidersHorizontal, Star, X } from 'lucide-react';
import { formatMoney, titleCase } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { TemplateCard } from '@solucien/types';
import { COMPANY_INFO } from '@solucien/config';
import { Badge, Button, EmptyState, ErrorState, Modal, Pagination, SearchInput, SelectField, Skeleton, TemplateThumb, useAsync, useDebounced, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { usePlatform } from '../platform';
import { AnnouncementBar } from '../components/AnnouncementBar';

export function priceLabel(t: Pick<TemplateCard, 'access' | 'priceCents' | 'currency'>, tr?: (key: string, fallback?: string) => string) {
  return t.access === 'free' ? (tr ? tr('common.free', 'Free to start') : 'Free to start')
    : t.access === 'paid' ? formatMoney(t.priceCents, t.currency)
    : (tr ? tr('common.contactSales', 'Contact sales') : 'Contact sales');
}

function useFavIds() {
  const { user } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const { t } = useI18n();
  const [ids, setIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!user) { setIds(new Set()); return; }
    api.favorites().then((d) => setIds(new Set(d))).catch(() => undefined);
  }, [user]);
  const toggle = async (tpl: TemplateCard) => {
    if (!user) { nav('/login', { state: { from: `/templates/${tpl.slug}` } }); return; }
    try {
      const r = await api.toggleFavorite(tpl.slug);
      setIds((prev) => { const n = new Set(prev); if (r.favorited) n.add(tpl.id); else n.delete(tpl.id); return n; });
      toast.success(r.favorited ? t('saved.title') : t('saved.remove'));
    } catch (e) { toast.error('Could not update', errMsg(e)); }
  };
  return { ids, toggle };
}

export function TemplateTile({
  t: tpl,
  favorited,
  onToggleFavorite,
  compared,
  onToggleCompare,
  index = 0,
}: {
  t: TemplateCard;
  favorited?: boolean;
  onToggleFavorite?: (tpl: TemplateCard) => void;
  compared?: boolean;
  onToggleCompare?: (tpl: TemplateCard) => void;
  index?: number;
}) {
  const { t } = useI18n();
  const { config } = usePlatform();
  const isOrgRepo = !!tpl.sourceOrg && tpl.sourceOrg.toLowerCase() === config.sourceOrg.toLowerCase();
  return (
    <article className="card tpl" style={{ animationDelay: `${Math.min(index, 7) * 35}ms` }}>
      <div className="media">
        <Link to={`/templates/${tpl.slug}`} className="tpl-media-link" aria-label={`${tpl.name}: ${tpl.summary}`}>
          <TemplateThumb style={tpl.thumbnailStyle} accent={tpl.accent} src={api.assetUrl(tpl.thumbnailAssetId)} alt="" />
        </Link>
        <div className="tpl-quick-strip" aria-hidden>
          <span className="mono">{titleCase(tpl.complexity)}</span>
          {tpl.version && <span className="mono">v{tpl.version}</span>}
          <span>{tpl.platforms.slice(0, 2).join(' · ')}</span>
        </div>
        {onToggleCompare && (
          <button
            type="button"
            className={`tpl-cmp${compared ? ' active' : ''}`}
            aria-label={compared ? `Remove ${tpl.name} from compare` : `Compare ${tpl.name}`}
            aria-pressed={!!compared}
            title="Compare side-by-side"
            onClick={() => onToggleCompare(tpl)}
          >
            <Columns2 size={13} />
          </button>
        )}
        {onToggleFavorite && (
          <button
            type="button"
            className={`tpl-fav${favorited ? ' active' : ''}`}
            aria-label={favorited ? t('card.unsave') : t('card.save')}
            aria-pressed={!!favorited}
            onClick={() => onToggleFavorite(tpl)}
          >
            <Heart size={14} fill={favorited ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
      <Link to={`/templates/${tpl.slug}`} className="body">
        <div className="row-between" style={{ gap: 8 }}>
          <span className="tag">{tpl.category}</span>
          <div className="row-sm" style={{ gap: 8 }}>
            {(tpl.ratingCount ?? 0) > 0 && tpl.ratingAverage != null && (
              <span className="tpl-rating mono"><Star size={11} fill="currentColor" />{tpl.ratingAverage.toFixed(1)}</span>
            )}
            {tpl.version && <span className="mono muted">v{tpl.version}</span>}
          </div>
        </div>
        {isOrgRepo && tpl.sourceRepo && <div className="row-sm small mono muted" style={{ fontSize: 11.5 }}><GitBranch size={12} /><span className="truncate">{tpl.sourceOrg}/{tpl.sourceRepo}</span></div>}
        <h3>{tpl.name}</h3>
        <p>{tpl.summary}</p>
        <div className="row-sm wrap">{tpl.platforms.slice(0, 3).map((p) => <span className="tag" key={p}>{p}</span>)}</div>
        <div className="foot"><span className="strong">{priceLabel(tpl, t)}</span><span className="tpl-cta">{t('common.view')}<ArrowRight size={13} /></span></div>
      </Link>
    </article>
  );
}

const GridSkeleton = () => <div className="tpl-grid">{Array.from({ length: 6 }, (_, i) => <div className="card" key={i} style={{ overflow: 'hidden' }}><Skeleton h={180} r={0} /><div style={{ padding: 18 }} className="stack-sm"><Skeleton h={14} w={80} /><Skeleton h={20} w="68%" /><Skeleton h={14} /></div></div>)}</div>;

export function Home() {
  const { config } = usePlatform(); const { t } = useI18n(); const nav = useNavigate(); const [q, setQ] = useState('');
  const home = useAsync(() => api.marketplaceHome(), []);
  const fav = useFavIds();
  const go = (e: FormEvent) => { e.preventDefault(); nav(`/templates?q=${encodeURIComponent(q)}`); };

  // Deduplicate sections on the landing page so no card repeats down the scroll.
  const { orgRepos, featuredUnique, recentUnique, deckItems } = useMemo(() => {
    const d = home.data;
    if (!d) return { orgRepos: [], featuredUnique: [], recentUnique: [], deckItems: [] };
    const org = d.repositories ?? [];
    const seen = new Set(org.map((x) => x.id));
    const feat = d.featured.filter((x) => { if (seen.has(x.id)) return false; seen.add(x.id); return true; });
    const rec = d.recent.filter((x) => { if (seen.has(x.id)) return false; seen.add(x.id); return true; }).slice(0, 4);
    const pool = [...org, ...d.featured, ...d.recent];
    const bySlug = new Map(pool.map((x) => [x.slug, x]));
    const picked = ['gods-eye-view', 'analytics-dashboard-kit', 'wallet-mobile-app']
      .map((s) => bySlug.get(s))
      .filter((x): x is TemplateCard => !!x);
    const deck = picked.length >= 3 ? picked : pool.filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i).slice(0, 3);
    return { orgRepos: org, featuredUnique: feat, recentUnique: rec, deckItems: deck };
  }, [home.data]);

  const leadRepos = orgRepos.slice(0, 2);
  const moreRepos = orgRepos.slice(2);

  return <>
    <section className="hero"><div className="container">
      <div className="hero-grid">
        <div>
          <div className="hero-eyebrow">{config.sourceOrg} · {t('home.eyebrow')}</div>
          <h1>{config.brand.tagline.replace(/\.$/, '') === 'Production-ready foundations for software teams' ? t('hero.title') : config.brand.tagline}</h1>
          <p className="lead">{t('hero.lead')}</p>
          <form className="hero-search" onSubmit={go} role="search"><div className="input-group"><Search size={17} /><input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('hero.searchPlaceholder')} aria-label="Search templates" /></div><Button type="submit" variant="primary">{t('hero.search')}</Button></form>
          {home.data && <div className="chip-row">{home.data.categories.slice(0, 8).map((c) => <Link key={c.value} className="pill" to={`/templates?category=${encodeURIComponent(c.value)}`}>{c.value}<span className="pill-count">{c.count}</span></Link>)}</div>}
        </div>
        {deckItems.length > 0 && (
          <div className="hero-deck" aria-label="Featured previews">
            {deckItems.map((tpl, i) => (
              <Link key={tpl.id} to={`/templates/${tpl.slug}`} className={`deck-card deck-${i}`}>
                <div className="deck-media"><TemplateThumb style={tpl.thumbnailStyle} accent={tpl.accent} src={api.assetUrl(tpl.thumbnailAssetId)} alt={tpl.name} /></div>
                <div className="deck-cap">
                  <span className="strong truncate">{tpl.name}</span>
                  <span className="mono muted">{tpl.version ? `v${tpl.version}` : tpl.category}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
      <div className="trust">
        <div><span className="trust-num">01</span><div><strong>{t('trust.1.title')}</strong><span>{t('trust.1.desc')}</span></div></div>
        <div><span className="trust-num">02</span><div><strong>{t('trust.2.title')}</strong><span>{t('trust.2.desc')}</span></div></div>
        <div><span className="trust-num">03</span><div><strong>{t('trust.3.title')}</strong><span>{t('trust.3.desc')}</span></div></div>
      </div>
    </div></section>
    <AnnouncementBar />
    <div className="container page" style={{ paddingTop: 4 }}>
      {home.error && <ErrorState error={home.error} onRetry={home.reload} />}{home.loading && !home.data && <div className="section"><GridSkeleton /></div>}
      {home.data && <>
        {orgRepos.length > 0 && (
          <section className="section">
            <div className="section-head">
              <div><h2>{config.sourceOrg} {t('section.orgRepos')}</h2><p>{t('section.orgReposSub')}</p></div>
              <div className="row"><a href={`https://github.com/${config.sourceOrg}`} target="_blank" rel="noreferrer noopener" className="section-link">{t('section.githubOrg')}<ExternalLink size={13} /></a><Link to={`/templates?sourceOrg=${encodeURIComponent(config.sourceOrg)}`} className="section-link">{t('section.viewAll')}<ArrowRight size={14} /></Link></div>
            </div>
            {leadRepos.length > 0 && (
              <div className="repo-lead-grid">
                {leadRepos.map((tpl, i) => <TemplateTile key={tpl.id} t={tpl} index={i} favorited={fav.ids.has(tpl.id)} onToggleFavorite={fav.toggle} />)}
              </div>
            )}
            {moreRepos.length > 0 && (
              <div className="tpl-grid-4" style={{ marginTop: 18 }}>
                {moreRepos.map((tpl, i) => <TemplateTile key={tpl.id} t={tpl} index={i + 2} favorited={fav.ids.has(tpl.id)} onToggleFavorite={fav.toggle} />)}
              </div>
            )}
          </section>
        )}
        {featuredUnique.length > 0 && <section className="section"><div className="section-head"><div><h2>{t('section.featured')}</h2><p>{t('section.featuredSub')}</p></div><Link to="/templates" className="section-link">{t('section.browseAll')}<ArrowRight size={14} /></Link></div><div className="tpl-grid">{featuredUnique.map((tpl, i) => <TemplateTile key={tpl.id} t={tpl} index={i} favorited={fav.ids.has(tpl.id)} onToggleFavorite={fav.toggle} />)}</div></section>}
        {recentUnique.length > 0 && <section className="section"><div className="section-head"><div><h2>{t('section.recent')}</h2><p>{t('section.recentSub')}</p></div><Link to="/templates?sort=newest" className="section-link">{t('section.viewAll')}<ArrowRight size={14} /></Link></div><div className="tpl-grid">{recentUnique.map((tpl, i) => <TemplateTile key={tpl.id} t={tpl} index={i} favorited={fav.ids.has(tpl.id)} onToggleFavorite={fav.toggle} />)}</div></section>}
        {home.data.featured.length === 0 && home.data.recent.length === 0 && <EmptyState icon={<SearchX size={20} />} title="No templates are available yet" description="Check back soon as new templates are published." />}</>}
      <section className="section">
        <div className="section-head"><div><h2>{COMPANY_INFO.legalName.replace(/ \(Pty\) Ltd\.$/, '')}</h2><p>{COMPANY_INFO.summary}</p></div><Link to="/about" className="section-link">{t('section.companyContact')}<ArrowRight size={14} /></Link></div>
        <div className="grid grid-3">
          {COMPANY_INFO.services.map((s) => (
            <div key={s.index} className="card card-pad"><div className="stack-sm"><span className="mono small" style={{ color: 'var(--primary-ink)', fontWeight: 600 }}>{s.index}</span><h3>{s.title}</h3><p className="small text-2">{s.description}</p></div></div>
          ))}
        </div>
        <div className="row wrap" style={{ marginTop: 18, gap: 8 }}>
          <span className="small muted mono" style={{ marginRight: 4 }}>{t('section.productsLabel')}</span>
          {COMPANY_INFO.products.map((p) => p.url ? (
            <a key={p.name} className="pill" href={p.url} target="_blank" rel="noreferrer noopener">{p.name}</a>
          ) : (
            <Link key={p.name} className="pill" to="/about">{p.name}</Link>
          ))}
        </div>
      </section>
    </div></>;
}

function useCompareTray() {
  const toast = useToast();
  const [items, setItems] = useState<TemplateCard[]>([]);
  const [open, setOpen] = useState(false);
  const toggle = (tpl: TemplateCard) => {
    setItems((prev) => {
      if (prev.some((x) => x.id === tpl.id)) return prev.filter((x) => x.id !== tpl.id);
      if (prev.length >= 3) {
        toast.info('Compare limit', 'You can compare up to 3 templates side by side.');
        return prev;
      }
      return [...prev, tpl];
    });
  };
  const clear = () => { setItems([]); setOpen(false); };
  const tray = items.length > 0 ? (
    <>
      <div className="compare-tray" role="region" aria-label="Template comparison tray">
        <div className="row-sm wrap" style={{ gap: 8 }}>
          <strong className="small">Compare ({items.length}/3):</strong>
          {items.map((x) => (
            <span key={x.id} className="compare-chip">
              <span className="truncate" style={{ maxWidth: 140 }}>{x.name}</span>
              <button type="button" aria-label={`Remove ${x.name}`} onClick={() => toggle(x)}><X size={12} /></button>
            </span>
          ))}
        </div>
        <div className="row-sm">
          <Button size="sm" variant="ghost" onClick={clear}>Clear</Button>
          <Button size="sm" variant="primary" disabled={items.length < 2} onClick={() => setOpen(true)}><Columns2 size={14} />Compare</Button>
        </div>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} size="lg" title="Side-by-side comparison" footer={<Button onClick={() => setOpen(false)}>Close</Button>}>
        <div className="compare-grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
          {items.map((x) => (
            <div key={x.id} className="card" style={{ overflow: 'hidden' }}>
              <div style={{ height: 110, overflow: 'hidden' }}><TemplateThumb style={x.thumbnailStyle} accent={x.accent} src={api.assetUrl(x.thumbnailAssetId)} alt="" /></div>
              <div className="card-pad stack-sm small">
                <div className="strong" style={{ fontSize: 15 }}>{x.name}</div>
                <div className="row-between"><span className="muted">Price</span><strong>{priceLabel(x)}</strong></div>
                <div className="row-between"><span className="muted">Complexity</span><span>{titleCase(x.complexity)}</span></div>
                <div className="row-between"><span className="muted">Version</span><code>{x.version ? `v${x.version}` : '—'}</code></div>
                <div className="row-between"><span className="muted">Platforms</span><span className="right">{x.platforms.join(', ')}</span></div>
                <div><div className="muted" style={{ marginBottom: 4 }}>Tech stack</div><div className="row-sm wrap">{x.technologies.slice(0, 5).map((tech) => <span className="tag" key={tech}>{tech}</span>)}</div></div>
                <div><div className="muted" style={{ marginBottom: 4 }}>Key features</div><ul style={{ margin: 0, paddingLeft: 16 }}>{x.features.slice(0, 4).map((f) => <li key={f}>{f}</li>)}</ul></div>
                <Link className="btn btn-primary btn-sm" to={`/templates/${x.slug}`} onClick={() => setOpen(false)}>Open template</Link>
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </>
  ) : null;
  return { ids: new Set(items.map((x) => x.id)), toggle, tray };
}

export function Catalogue() {
  const { t } = useI18n();
  const { config } = usePlatform();
  const fav = useFavIds();
  const cmp = useCompareTray();
  const [sp, setSp] = useSearchParams(); const get = (k: string) => sp.get(k) ?? ''; const urlQ = get('q'); const [q, setQ] = useState(urlQ); const dq = useDebounced(q, 350);
  useEffect(() => { setQ(urlQ); }, [urlQ]);
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); n.delete('page'); setSp(n, { replace: true }); };
  useEffect(() => { if (dq !== urlQ) set('q', dq); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps
  const params = { q: dq || undefined, category: get('category') || undefined, productType: get('productType') || undefined, platform: get('platform') || undefined, technology: get('technology') || undefined, access: get('access') || undefined, sourceOrg: get('sourceOrg') || undefined, sort: (get('sort') || 'relevance') as 'relevance' | 'newest' | 'name', page: Number(get('page') || 1), pageSize: 24 };
  const list = useAsync(() => api.catalogue(params), [JSON.stringify(params)]); const facets = useAsync(() => api.facets(), []);
  const active = ['category', 'productType', 'platform', 'technology', 'access', 'sourceOrg'].filter((k) => get(k));
  const Group = ({ title, k, items, fmt = (s: string) => s }: { title: string; k: string; items?: Array<{ value: string; count: number }>; fmt?: (s: string) => string }) => items?.length ? <div><h4>{title}</h4>{items.map((i) => <button key={i.value} className="filter-opt" aria-pressed={get(k) === i.value} onClick={() => set(k, get(k) === i.value ? '' : i.value)}><span>{fmt(i.value)}</span><span>{i.count}</span></button>)}</div> : null;
  const heading = useMemo(() => get('sourceOrg') ? `${get('sourceOrg')} ${t('section.orgRepos')}` : get('category') || (dq ? `${t('cat.resultsFor')} “${dq}”` : t('catalogue.all')), [sp, dq, t]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="container page"><div className="stack-lg">
    <div className="page-header"><div><h1>{heading}</h1>{list.data && <p className="tabular">{list.data.meta.total} template{list.data.meta.total === 1 ? '' : 's'}</p>}</div>
      <div className="row"><div style={{ width: 280, maxWidth: '100%' }}><SearchInput value={q} onChange={setQ} placeholder={t('hero.search')} /></div><div style={{ width: 164 }}><SelectField aria-label="Sort" value={get('sort') || 'relevance'} onChange={(e) => set('sort', e.target.value)}><option value="relevance">{t('catalogue.sortRelevance')}</option><option value="newest">{t('catalogue.sortNewest')}</option><option value="name">{t('catalogue.sortName')}</option></SelectField></div></div></div>
    <div className="catalogue"><aside className="filters" aria-label={t('catalogue.filters')}><div className="row-between"><strong className="row-sm small"><SlidersHorizontal size={14} />{t('catalogue.filters')}</strong>{active.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => setSp(q ? { q } : {})}>{t('catalogue.clear')}</button>}</div>
      <div><h4>{t('catalogue.source')}</h4><button className="filter-opt" aria-pressed={get('sourceOrg') === config.sourceOrg} onClick={() => set('sourceOrg', get('sourceOrg') === config.sourceOrg ? '' : config.sourceOrg)}><span>{config.sourceOrg}</span><GitBranch size={12} /></button></div>
      <Group title={t('catalogue.category')} k="category" items={facets.data?.categories} /><Group title={t('catalogue.type')} k="productType" items={facets.data?.productTypes} fmt={titleCase} /><Group title={t('catalogue.platform')} k="platform" items={facets.data?.platforms} /><Group title={t('catalogue.technology')} k="technology" items={facets.data?.technologies.slice(0, 8)} /><Group title={t('catalogue.pricing')} k="access" items={facets.data?.access} fmt={(s) => ({ free: t('common.free'), paid: t('catalogue.paid'), contact: t('common.contactSales') }[s] ?? s)} /></aside>
      <div>{list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : list.loading && !list.data ? <GridSkeleton /> : list.data && list.data.data.length === 0 ? <EmptyState icon={<SearchX size={20} />} title={t('catalogue.emptyTitle')} description={t('catalogue.emptyDesc')} action={<Button onClick={() => { setQ(''); setSp({}); }}>{t('catalogue.clear')}</Button>} /> :
        <><div className="tpl-grid">{list.data?.data.map((tpl, i) => <TemplateTile key={tpl.id} t={tpl} index={i} favorited={fav.ids.has(tpl.id)} onToggleFavorite={fav.toggle} compared={cmp.ids.has(tpl.id)} onToggleCompare={cmp.toggle} />)}</div>{list.data && list.data.meta.total > list.data.meta.pageSize && <div className="card" style={{ marginTop: 24 }}><Pagination page={list.data.meta.page} pageSize={list.data.meta.pageSize} total={list.data.meta.total} onChange={(p) => { const n = new URLSearchParams(sp); n.set('page', String(p)); setSp(n); window.scrollTo({ top: 0 }); }} /></div>}</>}</div></div>
    {cmp.tray}
  </div></div>;
}
void Badge;
