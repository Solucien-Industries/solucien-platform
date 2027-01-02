import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Check, Copy, ExternalLink, Eye, GitBranch, Heart, Info, KeyRound, Lock, Maximize2, Star } from 'lucide-react';
import { formatDate, titleCase } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, KeyValue, Modal, PageLoading, TemplateThumb, TextAreaField, TextField, useAsync, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { usePlatform } from '../platform';
import { priceLabel } from './Marketplace';

export function TemplateDetail() {
  const { slug = '' } = useParams(); const [sp] = useSearchParams(); const { user } = useAuth(); const nav = useNavigate(); const { config } = usePlatform(); const toast = useToast(); const { t: tr } = useI18n();
  const { data: t, error, loading, reload } = useAsync(() => api.template(slug), [slug, user?.id]);
  const reviews = useAsync(() => api.templateReviews(slug), [slug]);
  const favs = useAsync(() => (user ? api.favorites() : Promise.resolve([])), [user?.id]);
  const [demoOpen, setDemoOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [copiedSrc, setCopiedSrc] = useState(false);
  const [leadOpen, setLeadOpen] = useState(() => sp.get('quote') === '1');
  const [rating, setRating] = useState(5); const [hoverRating, setHoverRating] = useState<number | null>(null); const [revTitle, setRevTitle] = useState(''); const [revBody, setRevBody] = useState(''); const [revBusy, setRevBusy] = useState(false);
  const [lead, setLead] = useState({ name: user?.name ?? '', email: user?.email ?? '', company: '', phone: '', message: '' });

  useEffect(() => {
    if (t?.id) void api.trackEvent({ eventType: 'template.view', templateId: t.id }).catch(() => undefined);
  }, [t?.id]);

  if (loading && !t) return <div className="container page"><PageLoading /></div>;
  if (error) return <div className="container page"><Link to="/templates" className="row-sm"><ArrowLeft size={14} />Back to templates</Link><div style={{ marginTop: 16 }}>{(error as { status?: number }).status === 404 ? <Alert tone="info" title="Template not found">It may have been retired or is not available yet.</Alert> : <ErrorState error={error} onRetry={reload} />}</div></div>;
  if (!t) return null;

  const start = `/templates/${t.slug}/start`;
  const isFav = (favs.data ?? []).includes(t.id);
  const cta = t.access === 'contact' ? <Button variant="primary" size="lg" block onClick={() => setLeadOpen(true)}>{tr('detail.requestQuote')}</Button>
    : t.access === 'paid' && !t.entitled ? <Button variant="primary" size="lg" block onClick={() => nav(user ? `/checkout?template=${t.slug}` : '/login', { state: { from: `/checkout?template=${t.slug}` } })}>{tr('detail.buyFor')} {priceLabel(t, tr)}</Button>
    : <Button variant="primary" size="lg" block onClick={() => nav(user ? start : '/login', { state: { from: start } })}>{tr('detail.useTemplate')}</Button>;
  const caps = [t.capabilities.branding && 'Brand colours and name', t.capabilities.content && 'Content and copy', t.capabilities.modules && 'Optional modules', t.capabilities.repository && 'Full repository access'].filter(Boolean) as string[];

  const toggleFav = async () => {
    if (!user) { nav('/login', { state: { from: `/templates/${t.slug}` } }); return; }
    try { const r = await api.toggleFavorite(t.slug); favs.reload(); toast.success(r.favorited ? 'Saved to favourites' : 'Removed from favourites'); }
    catch (e) { toast.error('Could not update favourite', errMsg(e)); }
  };

  return <div className="container page"><div className="stack-lg">
    <div><Link to="/templates" className="row-sm small" style={{ marginBottom: 12 }}><ArrowLeft size={14} />{tr('detail.allTemplates')}</Link>
      <div className="row-between wrap" style={{ alignItems: 'flex-start' }}>
        <div><div className="row wrap" style={{ gap: 8 }}><span className="tag">{t.category}</span>{t.industry && <span className="tag">{t.industry}</span>}<Badge plain>{titleCase(t.complexity)}</Badge>
          {reviews.data && reviews.data.count > 0 && <Badge tone="warning" plain><Star size={11} style={{ marginRight: 3 }} />{reviews.data.average} ({reviews.data.count})</Badge>}</div>
          <h1 style={{ fontSize: 34, marginTop: 10 }}>{t.name}</h1><p className="text-2" style={{ fontSize: 17, marginTop: 8, maxWidth: 720 }}>{t.summary}</p></div>
        <Button variant={isFav ? 'primary' : 'secondary'} size="sm" onClick={toggleFav}><Heart size={14} fill={isFav ? 'currentColor' : 'none'} />{isFav ? tr('detail.saved') : tr('detail.save')}</Button>
      </div></div>
    <div className="detail"><div className="stack-lg">
      <div className="hero-media">
        <button type="button" className="hero-media-btn" aria-label={tr('detail.expandPreview')} onClick={() => setLightboxOpen(true)}>
          <TemplateThumb style={t.thumbnailStyle} accent={t.accent} src={api.assetUrl(t.thumbnailAssetId)} alt={`${t.name} preview`} />
          <span className="hero-zoom-hint"><Maximize2 size={12} />{tr('detail.expandPreview')}</span>
        </button>
      </div>
      {t.screenshotAssetIds.length > 0 && <div className="grid grid-3">{t.screenshotAssetIds.map((s) => <img key={s} className="thumb card" src={api.assetUrl(s)!} alt={`${t.name} screenshot`} loading="lazy" />)}</div>}
      <section><h2>{tr('detail.about')}</h2><p className="prose" style={{ marginTop: 10 }}>{t.description}</p></section>
      {t.features.length > 0 && <section><h2>{tr('detail.included')}</h2><ul className="feature-list" style={{ marginTop: 12 }}>{t.features.map((f) => <li key={f}><Check size={16} />{f}</li>)}</ul></section>}
      {t.screens.length > 0 && <section><h3>{tr('detail.screens')}</h3><div className="row-sm wrap" style={{ marginTop: 10 }}>{t.screens.map((s) => <span className="tag" key={s}>{s}</span>)}</div></section>}
      <Card><CardHeader title={tr('detail.beforeStart')} description={tr('detail.beforeStartSub')} /><div className="card-body stack">
        {t.requirements.length > 0 && <KeyValue items={[['Requirements', t.requirements.join(' · ')]]} />}
        {t.integrations.length > 0 && <div><h4 style={{ marginBottom: 8 }}>Third-party services</h4>{t.integrations.map((i) => <div key={i.name} className="row-sm" style={{ padding: '6px 0' }}><KeyRound size={14} className="muted" /><span className="strong">{i.name}</span><span className="muted small">{i.requiresCredentials ? 'You provide credentials' : 'No credentials needed'}{i.note ? ` · ${i.note}` : ''}</span></div>)}</div>}
        {t.requiredEnv.length > 0 && <div><h4 style={{ marginBottom: 8 }}>Environment variables</h4>{t.requiredEnv.map((e) => <div key={e.name} className="row-sm" style={{ padding: '4px 0' }}><code>{e.name}</code>{e.secret && <Badge plain><Lock size={10} style={{ marginRight: 3 }} />Secret</Badge>}<span className="muted small">{e.description}</span></div>)}</div>}
        {t.limitations && <Alert tone="warning" title="Limitations">{t.limitations}</Alert>}</div></Card>

      <Card><CardHeader title={tr('detail.reviews')} description={reviews.data?.count ? `${reviews.data.average} out of 5 across ${reviews.data.count} review${reviews.data.count === 1 ? '' : 's'}` : 'Be the first to review this template.'} /><div className="card-body stack">
        {(reviews.data?.items ?? []).map((rv) => (
          <div key={rv.id} style={{ paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
            <div className="row-between"><div className="row-sm"><strong>{rv.authorName}</strong><span className="rating-star-row" aria-label={`${rv.rating} out of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={13} fill={n <= rv.rating ? 'currentColor' : 'none'} style={{ opacity: n <= rv.rating ? 1 : 0.32 }} aria-hidden />)}</span></div><span className="small muted">{formatDate(rv.createdAt)}</span></div>
            {rv.title && <div className="strong small" style={{ marginTop: 4 }}>{rv.title}</div>}
            {rv.body && <p className="text-2 small" style={{ marginTop: 2 }}>{rv.body}</p>}
          </div>
        ))}
        {user ? (
          <div className="stack-sm">
            <h4>{tr('detail.leaveReview')}</h4>
            <div className="rating-pick-row" role="group" aria-label="Rating" onMouseLeave={() => setHoverRating(null)}>{[1, 2, 3, 4, 5].map((n) => {
              const on = (hoverRating ?? rating) >= n;
              return <button key={n} type="button" className={`rating-pick-btn${on ? ' on' : ''}`} onMouseEnter={() => setHoverRating(n)} onClick={() => setRating(n)} aria-label={`Rate ${n} stars`} aria-pressed={rating === n}><Star size={15} fill={on ? 'currentColor' : 'none'} aria-hidden /></button>;
            })}</div>
            <TextField placeholder="Short headline (optional)" value={revTitle} onChange={(e) => setRevTitle(e.target.value)} />
            <TextAreaField placeholder="Share what worked well or what to watch out for." value={revBody} onChange={(e) => setRevBody(e.target.value)} />
            <div><Button variant="primary" size="sm" loading={revBusy} onClick={async () => {
              setRevBusy(true);
              try { await api.saveTemplateReview(t.slug, { rating, title: revTitle, body: revBody }); setRevTitle(''); setRevBody(''); reviews.reload(); toast.success('Review saved'); }
              catch (e) { toast.error('Could not save review', errMsg(e)); } finally { setRevBusy(false); }
            }}>{tr('detail.submitReview')}</Button></div>
          </div>
        ) : <p className="small muted"><Link to="/login">Sign in</Link> to post a review.</p>}
      </div></Card>
    </div>
    <aside className="stack"><Card pad><div className="stack">
      <div><div className="price">{priceLabel(t, tr)}</div>{t.access === 'paid' && <div className="small muted">One-off purchase · unlimited projects</div>}{t.access === 'free' && <div className="small muted">No payment needed to create a project</div>}</div>
      {cta}{t.entitled && <Alert tone="success">You own this template.</Alert>}
      <hr className="divider" />
      <KeyValue items={[...(t.sourceOrg && t.sourceRepo ? [['Source', (
        <span className="source-pill" title={`${t.sourceOrg}/${t.sourceRepo}`}>
          <code>{t.sourceOrg}/{t.sourceRepo}</code>
          <button
            type="button"
            className="source-copy"
            aria-label={copiedSrc ? tr('detail.copied') : tr('detail.copy')}
            onClick={() => {
              void navigator.clipboard?.writeText(`${t.sourceOrg}/${t.sourceRepo}`);
              setCopiedSrc(true);
              setTimeout(() => setCopiedSrc(false), 1600);
            }}
          >
            {copiedSrc ? <Check size={12} /> : <Copy size={12} />}
          </button>
        </span>
      )] as [string, any]] : []), ['Version', t.versionInfo ? `v${t.versionInfo.version}` : '—'], ['Released', t.versionInfo?.releasedAt ? formatDate(t.versionInfo.releasedAt) : '—'], ['Platforms', t.platforms.join(', ') || '—'], ['Built with', t.technologies.join(', ') || '—']]} />
      <div className="row-sm wrap">
        {t.docsUrl && <a className="btn btn-secondary btn-sm" href={t.docsUrl} target="_blank" rel="noreferrer noopener">{t.docsUrl.includes('github.com') ? <GitBranch size={14} /> : <BookOpen size={14} />}{t.docsUrl.includes('github.com') ? tr('detail.viewGithub') : tr('detail.docs')}</a>}
        {t.demoUrl && <Button size="sm" onClick={() => { setDemoOpen(true); void api.trackEvent({ eventType: 'demo.open', templateId: t.id }).catch(() => undefined); }}><Eye size={14} />{tr('detail.previewDemo')}</Button>}
        {t.demoUrl && <a className="btn btn-ghost btn-sm" href={t.demoUrl} target="_blank" rel="noreferrer noopener"><ExternalLink size={14} />Open</a>}
      </div></div></Card>
      <Card pad><div className="stack-sm"><h4 className="row-sm"><GitBranch size={15} />{tr('detail.howEditing')}</h4><p className="small text-2">You receive your own private repository. {caps.length ? `You can change: ${caps.join(', ').toLowerCase()}.` : ''} {t.capabilities.visualEditor ? 'A visual editor is available.' : 'Changes are made directly in code.'}</p></div></Card>
      {t.versionInfo?.notes && <Card pad><div className="stack-sm"><h4 className="row-sm"><Info size={15} />{tr('detail.releaseNotes')}</h4><p className="small text-2" style={{ whiteSpace: 'pre-wrap' }}>{t.versionInfo.notes}</p>{t.versionInfo.breakingChanges && <Alert tone="warning" title="Breaking changes">{t.versionInfo.breakingChanges}</Alert>}</div></Card>}
    </aside></div>

    {lightboxOpen && (
      <Modal open onClose={() => setLightboxOpen(false)} title={`${t.name} preview`} size="lg" footer={<Button variant="primary" onClick={() => setLightboxOpen(false)}>{tr('common.close')}</Button>}>
        <div style={{ borderRadius: 'var(--radius)', overflow: 'hidden', border: '1px solid var(--border)', background: 'var(--surface-2)' }}>
          <TemplateThumb style={t.thumbnailStyle} accent={t.accent} src={api.assetUrl(t.thumbnailAssetId)} alt={`${t.name} preview`} />
        </div>
      </Modal>
    )}

    {demoOpen && t.demoUrl && (
      <Modal open onClose={() => setDemoOpen(false)} title={`${t.name} live preview`} size="lg" footer={<><a className="btn btn-secondary" href={t.demoUrl} target="_blank" rel="noreferrer noopener"><ExternalLink size={14} />Open in new tab</a><Button variant="primary" onClick={() => setDemoOpen(false)}>Close</Button></>}>
        <div className="stack-sm">
          <p className="small muted">Sandboxed preview of <code>{t.demoUrl}</code>. Some sites block embedding; use “Open in new tab” if blank.</p>
          <iframe src={t.demoUrl} title={`${t.name} demo`} sandbox="allow-scripts allow-same-origin" style={{ width: '100%', height: 420, border: '1px solid var(--border)', borderRadius: 'var(--radius)' }} />
        </div>
      </Modal>
    )}

    {leadOpen && (
      <Modal open onClose={() => setLeadOpen(false)} title={`Request a quote: ${t.name}`} footer={<><Button onClick={() => setLeadOpen(false)}>Cancel</Button><Button variant="primary" disabled={!lead.name || !lead.email} onClick={async () => {
        try { await api.submitLead({ templateId: t.id, ...lead }); setLeadOpen(false); toast.success('Enquiry sent', `Our sales team will follow up at ${lead.email}.`); }
        catch (e) { toast.error('Could not submit enquiry', errMsg(e)); }
      }}>Send enquiry</Button></>}>
        <div className="stack">
          <TextField label="Full name" required value={lead.name} onChange={(e) => setLead({ ...lead, name: e.target.value })} />
          <TextField label="Work email" type="email" required value={lead.email} onChange={(e) => setLead({ ...lead, email: e.target.value })} />
          <div className="grid grid-2"><TextField label="Company" value={lead.company} onChange={(e) => setLead({ ...lead, company: e.target.value })} /><TextField label="Phone" value={lead.phone} onChange={(e) => setLead({ ...lead, phone: e.target.value })} /></div>
          <TextAreaField label="Project requirements" value={lead.message} onChange={(e) => setLead({ ...lead, message: e.target.value })} placeholder="Timeline, team size, custom integrations…" />
          <p className="small muted">Prefer email? Contact <a href={`mailto:${config.brand.supportEmail}`}>{config.brand.supportEmail}</a>.</p>
        </div>
      </Modal>
    )}
  </div></div>;
}
