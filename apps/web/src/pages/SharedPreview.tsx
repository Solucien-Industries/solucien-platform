import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, MessageSquarePlus, Send } from 'lucide-react';
import { relativeTime } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, PageLoading, TextAreaField, TextField, useAsync, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { LiveTemplatePreview, type PreviewDevice } from '../components/LiveTemplatePreview';
import { DEFAULT_SECTIONS, STARTER_ASSETS, STYLE_PRESETS } from '../components/StudioData';

export function SharedPreviewPage() {
  const { token = '' } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => api.publicPreview(token), [token]);
  const [device, setDevice] = useState<PreviewDevice>('desktop');
  const [mode, setMode] = useState<'light' | 'dark'>('light');
  const [pendingPin, setPendingPin] = useState<{ x: number; y: number } | null>(null);
  const [authorName, setAuthorName] = useState(user?.name ?? '');
  const [commentBody, setCommentBody] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading && !data) return <div className="container page"><PageLoading /></div>;
  if (error || !data) return <div className="container page"><ErrorState error={error ?? new Error('Preview link not found or expired.')} /></div>;

  const { share, template, comments } = data;
  const preset = STYLE_PRESETS.find((p) => p.id === share.presetId);
  const cfg = share.config ?? {};
  const primaryColor = typeof cfg.primaryColor === 'string' ? cfg.primaryColor : preset?.primaryColor ?? template.accent;
  const accentColor = typeof cfg.accentColor === 'string' ? cfg.accentColor : preset?.accentColor ?? '#1F4FD8';
  const coverId = typeof cfg.coverAssetId === 'string' ? cfg.coverAssetId : null;
  const coverCss = STARTER_ASSETS.find((a) => a.id === coverId)?.css ?? null;
  const coverImageUrl = typeof cfg.coverUploadId === 'string' && cfg.coverUploadId ? api.assetUrl(cfg.coverUploadId) : null;
  const logoUrl = typeof cfg.logoAssetId === 'string' && cfg.logoAssetId ? api.assetUrl(cfg.logoAssetId) : null;

  const submitComment = async () => {
    if (!authorName.trim() || !commentBody.trim()) return;
    setBusy(true);
    try {
      await api.addPreviewComment(token, {
        authorName: authorName.trim(),
        body: commentBody.trim(),
        pinX: pendingPin?.x ?? null,
        pinY: pendingPin?.y ?? null,
      });
      setCommentBody('');
      setPendingPin(null);
      reload();
      toast.success('Feedback added');
    } catch (e) {
      toast.error('Could not post comment', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container page"><div className="stack-lg">
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div>
          <div className="row-sm" style={{ marginBottom: 6 }}>
            <Badge tone="info" plain>Client review preview</Badge>
            <span className="small muted">{template.name}{template.version ? ` · v${template.version}` : ''}</span>
          </div>
          <h1>{share.title}</h1>
        </div>
        <Link className="btn btn-secondary btn-sm" to={`/templates/${template.slug}`}>View template</Link>
      </div>

      <div className="shared-preview-grid">
        <div className="stack-sm">
          <LiveTemplatePreview
            title={String(cfg.businessName || share.title || template.name)}
            tagline={String(cfg.tagline || template.summary)}
            category={template.category}
            primaryColor={primaryColor}
            accentColor={accentColor}
            fontPairing={(typeof cfg.fontPairing === 'string' ? cfg.fontPairing : preset?.fontPairing ?? 'inter') as any}
            logoUrl={logoUrl}
            coverCss={coverCss}
            coverImageUrl={coverImageUrl}
            contactEmail={typeof cfg.contactEmail === 'string' ? cfg.contactEmail : ''}
            phone={typeof cfg.phone === 'string' ? cfg.phone : ''}
            sections={share.sections.length ? share.sections : DEFAULT_SECTIONS}
            device={device}
            mode={mode}
            onDeviceChange={setDevice}
            onModeChange={setMode}
            comments={comments}
            pendingPin={pendingPin}
            onPinClick={(pin) => setPendingPin(pin)}
          />
          <p className="small muted">Tip: click anywhere on the preview canvas to drop a feedback pin.</p>
        </div>

        <Card>
          <CardHeader title={`Review comments (${comments.length})`} description="Leave pinned feedback before provisioning starts." />
          <div className="card-body stack">
            <div className="stack-sm">
              {pendingPin && (
                <Alert tone="info" title={`Pinned at ${Math.round(pendingPin.x)}%, ${Math.round(pendingPin.y)}%`}>
                  <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 0 }} onClick={() => setPendingPin(null)}>Clear pin</button>
                </Alert>
              )}
              <TextField label="Your name" value={authorName} onChange={(e) => setAuthorName(e.target.value)} placeholder="e.g. Sarah (Client)" maxLength={60} />
              <TextAreaField label="Feedback" rows={3} value={commentBody} onChange={(e) => setCommentBody(e.target.value)} placeholder="Share thoughts on colors, layout, or copy…" maxLength={600} />
              <Button variant="primary" loading={busy} disabled={!authorName.trim() || !commentBody.trim()} onClick={submitComment}>
                {pendingPin ? <MessageSquarePlus size={14} /> : <Send size={14} />}
                Post feedback
              </Button>
            </div>

            <hr className="divider" />

            {comments.length === 0 ? (
              <p className="small muted">No feedback comments yet.</p>
            ) : (
              <div className="stack-sm" style={{ maxHeight: 420, overflowY: 'auto' }}>
                {comments.map((cm, idx) => (
                  <div key={cm.id} className={`comment-item${cm.resolved ? ' resolved' : ''}`}>
                    <div className="row-between small">
                      <span className="row-sm">
                        {cm.pinX != null && <span className="comment-pin-num" style={{ background: primaryColor }}>{idx + 1}</span>}
                        <strong>{cm.authorName}</strong>
                      </span>
                      <span className="muted">{relativeTime(cm.createdAt)}</span>
                    </div>
                    <p className="small" style={{ marginTop: 4 }}>{cm.body}</p>
                    {cm.resolved && <span className="row-sm small" style={{ color: 'var(--success)', marginTop: 4 }}><CheckCircle2 size={12} />Resolved</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div></div>
  );
}
