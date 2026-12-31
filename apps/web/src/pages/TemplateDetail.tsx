import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Check, ExternalLink, GitBranch, Info, KeyRound, Lock } from 'lucide-react';
import { formatDate, titleCase } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, KeyValue, PageLoading, TemplateThumb, useAsync } from '@solucien/ui';
import { api } from '../api';
import { usePlatform } from '../platform';
import { priceLabel } from './Marketplace';

export function TemplateDetail() {
  const { slug = '' } = useParams(); const { user } = useAuth(); const nav = useNavigate(); const { config } = usePlatform();
  const { data: t, error, loading, reload } = useAsync(() => api.template(slug), [slug, user?.id]);
  if (loading && !t) return <div className="container page"><PageLoading /></div>;
  if (error) return <div className="container page"><Link to="/templates" className="row-sm"><ArrowLeft size={14} />Back to templates</Link><div style={{ marginTop: 16 }}>{(error as { status?: number }).status === 404 ? <Alert tone="info" title="Template not found">It may have been retired or is not available yet.</Alert> : <ErrorState error={error} onRetry={reload} />}</div></div>;
  if (!t) return null;
  const start = `/templates/${t.slug}/start`;
  const cta = t.access === 'contact' ? <a className="btn btn-primary btn-lg btn-block" href={`mailto:${config.brand.supportEmail}?subject=${encodeURIComponent(`Enquiry: ${t.name}`)}`}>Contact sales</a>
    : t.access === 'paid' && !t.entitled ? <Button variant="primary" size="lg" block onClick={() => nav(user ? `/checkout?template=${t.slug}` : '/login', { state: { from: `/checkout?template=${t.slug}` } })}>Buy for {priceLabel(t)}</Button>
    : <Button variant="primary" size="lg" block onClick={() => nav(user ? start : '/login', { state: { from: start } })}>Use this template</Button>;
  const caps = [t.capabilities.branding && 'Brand colours and name', t.capabilities.content && 'Content and copy', t.capabilities.modules && 'Optional modules', t.capabilities.repository && 'Full repository access'].filter(Boolean) as string[];
  return <div className="container page"><div className="stack-lg">
    <div><Link to="/templates" className="row-sm small" style={{ marginBottom: 12 }}><ArrowLeft size={14} />All templates</Link>
      <div className="row wrap" style={{ gap: 10 }}><span className="tag">{t.category}</span>{t.industry && <span className="tag">{t.industry}</span>}<Badge plain>{titleCase(t.complexity)}</Badge></div><h1 style={{ fontSize: 34, marginTop: 10 }}>{t.name}</h1><p className="text-2" style={{ fontSize: 17, marginTop: 8, maxWidth: 720 }}>{t.summary}</p></div>
    <div className="detail"><div className="stack-lg">
      <div className="hero-media"><TemplateThumb style={t.thumbnailStyle} accent={t.accent} src={api.assetUrl(t.thumbnailAssetId)} alt={`${t.name} preview`} /></div>
      {t.screenshotAssetIds.length > 0 && <div className="grid grid-3">{t.screenshotAssetIds.map((s) => <img key={s} className="thumb card" src={api.assetUrl(s)!} alt={`${t.name} screenshot`} loading="lazy" />)}</div>}
      <section><h2>About this template</h2><p className="prose" style={{ marginTop: 10 }}>{t.description}</p></section>
      {t.features.length > 0 && <section><h2>What’s included</h2><ul className="feature-list" style={{ marginTop: 12 }}>{t.features.map((f) => <li key={f}><Check size={16} />{f}</li>)}</ul></section>}
      {t.screens.length > 0 && <section><h3>Pages & screens</h3><div className="row-sm wrap" style={{ marginTop: 10 }}>{t.screens.map((s) => <span className="tag" key={s}>{s}</span>)}</div></section>}
      <Card><CardHeader title="Before you start" description="Know what you’ll need — and what isn’t included." /><div className="card-body stack">
        {t.requirements.length > 0 && <KeyValue items={[['Requirements', t.requirements.join(' · ')]]} />}
        {t.integrations.length > 0 && <div><h4 style={{ marginBottom: 8 }}>Third-party services</h4>{t.integrations.map((i) => <div key={i.name} className="row-sm" style={{ padding: '6px 0' }}><KeyRound size={14} className="muted" /><span className="strong">{i.name}</span><span className="muted small">{i.requiresCredentials ? 'You provide credentials' : 'No credentials needed'}{i.note ? ` · ${i.note}` : ''}</span></div>)}</div>}
        {t.requiredEnv.length > 0 && <div><h4 style={{ marginBottom: 8 }}>Environment variables</h4>{t.requiredEnv.map((e) => <div key={e.name} className="row-sm" style={{ padding: '4px 0' }}><code>{e.name}</code>{e.secret && <Badge plain><Lock size={10} style={{ marginRight: 3 }} />Secret</Badge>}<span className="muted small">{e.description}</span></div>)}</div>}
        {t.limitations && <Alert tone="warning" title="Limitations">{t.limitations}</Alert>}</div></Card>
    </div>
    <aside className="stack"><Card pad><div className="stack">
      <div><div className="price">{priceLabel(t)}</div>{t.access === 'paid' && <div className="small muted">One-off purchase · unlimited projects</div>}{t.access === 'free' && <div className="small muted">No payment needed to create a project</div>}</div>
      {cta}{t.entitled && <Alert tone="success">You own this template.</Alert>}
      <hr className="divider" />
      <KeyValue items={[['Version', t.versionInfo ? `v${t.versionInfo.version}` : '—'], ['Released', t.versionInfo?.releasedAt ? formatDate(t.versionInfo.releasedAt) : '—'], ['Platforms', t.platforms.join(', ') || '—'], ['Built with', t.technologies.join(', ') || '—']]} />
      <div className="row-sm wrap">{t.docsUrl && <a className="btn btn-secondary btn-sm" href={t.docsUrl} target="_blank" rel="noreferrer noopener"><BookOpen size={14} />Documentation</a>}{t.demoUrl && <a className="btn btn-secondary btn-sm" href={t.demoUrl} target="_blank" rel="noreferrer noopener"><ExternalLink size={14} />Live demo</a>}</div></div></Card>
      <Card pad><div className="stack-sm"><h4 className="row-sm"><GitBranch size={15} />How editing works</h4><p className="small text-2">You receive your own private repository. {caps.length ? `You can change: ${caps.join(', ').toLowerCase()}.` : ''} {t.capabilities.visualEditor ? 'A visual editor is available.' : 'There is no visual editor — changes are made in code.'}</p></div></Card>
      {t.versionInfo?.notes && <Card pad><div className="stack-sm"><h4 className="row-sm"><Info size={15} />Release notes</h4><p className="small text-2" style={{ whiteSpace: 'pre-wrap' }}>{t.versionInfo.notes}</p>{t.versionInfo.breakingChanges && <Alert tone="warning" title="Breaking changes">{t.versionInfo.breakingChanges}</Alert>}</div></Card>}
    </aside></div>
  </div></div>;
}
