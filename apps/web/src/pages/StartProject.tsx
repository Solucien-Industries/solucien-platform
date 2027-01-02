import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Copy, Eye, EyeOff, GitBranch, GripVertical, Lock, Palette, Redo2, Share2, Shuffle, Undo2, Upload, X } from 'lucide-react';
import type { FontPairingId, StudioSectionConfig } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, Field, Modal, PageLoading, SelectField, Switch, TextField, useAsync, useI18n, useToast } from '@solucien/ui';
import { api, errMsg, fieldErrors } from '../api';
import { usePlatform } from '../platform';
import { LiveTemplatePreview, type PreviewDevice } from '../components/LiveTemplatePreview';
import { DEFAULT_SECTIONS, FONT_PAIRINGS, STARTER_ASSETS, STYLE_PRESETS, fileToBase64 } from '../components/StudioData';

interface StudioSnapshot {
  vals: Record<string, string | boolean>;
  presetId: string;
  primaryColor: string;
  accentColor: string;
  fontPairing: FontPairingId;
  coverAssetId: string | null;
  coverUploadId: string | null;
  logoAssetId: string | null;
  previewMode: 'light' | 'dark';
  sections: StudioSectionConfig[];
}

const WALKTHROUGH_KEY = 'sl-studio-walkthrough-done';
const WALKTHROUGH_STEPS = [
  { title: '1. Apply Brand Kit', text: 'Load your saved logo, colors, and contact details in one click.' },
  { title: '2. Style & Assets', text: 'Pick a curated preset, shuffle palettes, or drop in a cover image.' },
  { title: '3. Reorder & Share', text: 'Drag sections into order, check Mobile view, or send a client review link.' },
];

export function StartProject() {
  const { slug = '' } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const { config } = usePlatform();
  const { t: tr } = useI18n();
  const { data: t, error, loading, reload } = useAsync(() => api.template(slug), [slug]);
  const teams = useAsync(() => api.teams().catch(() => []), []);
  const kits = useAsync(() => api.brandKits().catch(() => []), []);

  const [name, setName] = useState('');
  const [githubUsername, setGithubUsername] = useState('');
  const [teamId, setTeamId] = useState('');
  const [device, setDevice] = useState<PreviewDevice>('desktop');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [shareModal, setShareModal] = useState<{ url: string; expiresAt: string } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [walkStep, setWalkStep] = useState<number | null>(() => {
    try { return localStorage.getItem(WALKTHROUGH_KEY) ? null : 0; } catch { return null; }
  });

  const [history, setHistory] = useState<StudioSnapshot[]>([
    {
      vals: {},
      presetId: 'solucien',
      primaryColor: '#A70B18',
      accentColor: '#1E293B',
      fontPairing: 'inter',
      coverAssetId: 'asset-ocean-glass',
      coverUploadId: null,
      logoAssetId: null,
      previewMode: 'light',
      sections: DEFAULT_SECTIONS,
    },
  ]);
  const [hIdx, setHIdx] = useState(0);
  const current = history[hIdx]!;
  const key = useRef(crypto.randomUUID());

  const commit = useCallback((patch: Partial<StudioSnapshot> | ((prev: StudioSnapshot) => StudioSnapshot)) => {
    setHistory((prev) => {
      const base = prev[hIdx]!;
      const next = typeof patch === 'function' ? patch(base) : { ...base, ...patch };
      const sliced = prev.slice(0, hIdx + 1);
      const updated = [...sliced, next].slice(-30);
      setHIdx(updated.length - 1);
      return updated;
    });
  }, [hIdx]);

  const canUndo = hIdx > 0;
  const canRedo = hIdx < history.length - 1;
  const undo = useCallback(() => setHIdx((i) => Math.max(0, i - 1)), []);
  const redo = useCallback(() => setHIdx((i) => Math.min(history.length - 1, i + 1)), [history.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  useEffect(() => {
    if (t) {
      setHistory((prev) => {
        if (prev.length > 1) return prev;
        return [{ ...prev[0]!, primaryColor: t.accent || '#A70B18' }];
      });
    }
  }, [t?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !t) return <div className="container page"><PageLoading /></div>;
  if (error) return <div className="container page"><ErrorState error={error} onRetry={reload} /></div>;
  if (!t) return null;

  const blocked = t.access === 'contact' ? 'This template is provided through our sales team.'
    : t.access === 'paid' && !t.entitled ? 'Purchase this template before creating a project.'
    : null;
  const blockedAction = t.access === 'paid'
    ? <Link className="btn btn-primary btn-sm" to={`/checkout?template=${t.slug}`}>{tr('proj.purchase')}</Link>
    : t.access === 'contact'
      ? <Link className="btn btn-primary btn-sm" to={`/templates/${t.slug}?quote=1`}>{tr('proj.requestQuote')}</Link>
      : undefined;

  const activeKit = (kits.data ?? []).find((k) => (teamId ? k.teamId === teamId : !k.teamId)) ?? kits.data?.[0] ?? null;

  const applyBrandKit = () => {
    if (!activeKit) {
      toast.info('No Brand Kit yet', 'Save one under Account → Brand Kit to reuse it everywhere.');
      return;
    }
    const nextVals = { ...current.vals };
    for (const f of t.configFields) {
      const k = f.key.toLowerCase();
      if (k.includes('business') || k.includes('company') || k === 'brandname') nextVals[f.key] = activeKit.name;
      else if (k.includes('primary') && k.includes('color')) nextVals[f.key] = activeKit.primaryColor;
      else if (k.includes('accent') && k.includes('color')) nextVals[f.key] = activeKit.accentColor;
      else if (k.includes('tagline') && activeKit.tagline) nextVals[f.key] = activeKit.tagline;
      else if (k.includes('email') && activeKit.contactEmail) nextVals[f.key] = activeKit.contactEmail;
      else if (k.includes('phone') && activeKit.phone) nextVals[f.key] = activeKit.phone;
    }
    commit({
      vals: nextVals,
      primaryColor: activeKit.primaryColor,
      accentColor: activeKit.accentColor,
      fontPairing: activeKit.fontPairing,
      logoAssetId: activeKit.logoAssetId,
    });
    toast.success('Brand Kit applied', activeKit.name);
  };

  const applyPreset = (presetId: string) => {
    const p = STYLE_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    commit((prev) => ({
      ...prev,
      presetId: p.id,
      primaryColor: p.primaryColor,
      accentColor: p.accentColor,
      fontPairing: p.fontPairing,
      previewMode: p.previewMode,
      vals: {
        ...prev.vals,
        ...(t.configFields.some((f) => f.key === 'primaryColor') ? { primaryColor: p.primaryColor } : {}),
      },
    }));
  };

  const shufflePalette = () => {
    const others = STYLE_PRESETS.filter((p) => p.id !== current.presetId);
    const pick = others[Math.floor(Math.random() * others.length)] ?? STYLE_PRESETS[0]!;
    applyPreset(pick.id);
  };

  const uploadCover = async (file: File) => {
    if (file.size > 1024 * 1024) {
      toast.error('Image too large', 'Use a PNG, JPEG, or WebP under 1 MB.');
      return;
    }
    setUploading(true);
    try {
      const b64 = await fileToBase64(file);
      const res = await api.uploadStudioAsset({ filename: file.name, dataBase64: b64 });
      commit({ coverUploadId: res.id });
      toast.success('Cover image uploaded');
    } catch (e) {
      toast.error('Upload failed', errMsg(e));
    } finally {
      setUploading(false);
    }
  };

  const onSectionDrop = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) { setDragIdx(null); return; }
    commit((prev) => {
      const list = [...prev.sections];
      const [moved] = list.splice(dragIdx, 1);
      list.splice(targetIdx, 0, moved!);
      return { ...prev, sections: list };
    });
    setDragIdx(null);
  };

  const dismissWalkthrough = () => {
    setWalkStep(null);
    try { localStorage.setItem(WALKTHROUGH_KEY, '1'); } catch { /* ignore */ }
  };

  const createShare = async () => {
    setSharing(true);
    try {
      const share = await api.createPreviewShare({
        templateId: t.id,
        title: name.trim() || `${t.name} Preview`,
        config: {
          ...current.vals,
          businessName: String(current.vals.businessName || name || t.name),
          primaryColor: current.primaryColor,
          accentColor: current.accentColor,
          fontPairing: current.fontPairing,
          ...(current.coverAssetId ? { coverAssetId: current.coverAssetId } : {}),
          ...(current.coverUploadId ? { coverUploadId: current.coverUploadId } : {}),
          ...(current.logoAssetId ? { logoAssetId: current.logoAssetId } : {}),
          ...(activeKit?.tagline ? { tagline: activeKit.tagline } : {}),
          ...(activeKit?.contactEmail ? { contactEmail: activeKit.contactEmail } : {}),
          ...(activeKit?.phone ? { phone: activeKit.phone } : {}),
        },
        sections: current.sections,
        presetId: current.presetId,
        expiresInDays: 7,
      });
      setShareModal({ url: `${location.origin}/preview/${share.token}`, expiresAt: share.expiresAt });
    } catch (e) {
      toast.error('Could not create share link', errMsg(e));
    } finally {
      setSharing(false);
    }
  };

  const submit = async () => {
    setBusy(true); setErr(null); setFe({});
    try {
      const p = await api.createProject({ templateSlug: t.slug, name, githubUsername: githubUsername.trim() || undefined, teamId: teamId || undefined, config: current.vals }, key.current);
      nav(`/projects/${p.id}`);
    } catch (e) { setErr(errMsg(e)); setFe(fieldErrors(e)); }
    finally { setBusy(false); }
  };

  const missing = t.configFields.some((f) => f.required && (current.vals[f.key] === undefined || current.vals[f.key] === ''));
  const coverCss = STARTER_ASSETS.find((a) => a.id === current.coverAssetId)?.css ?? null;
  const coverImageUrl = api.assetUrl(current.coverUploadId);
  const logoUrl = api.assetUrl(current.logoAssetId);
  const previewTitle = String(current.vals.businessName || name || t.name);

  return (
    <div className="container page"><div className="stack-lg">
      <div className="row-between wrap" style={{ gap: 12 }}>
        <div>
          <Link to={`/templates/${t.slug}`} className="row-sm small" style={{ marginBottom: 8 }}><ArrowLeft size={14} />{t.name}</Link>
          <h1>{tr('proj.startTitle')}</h1>
          <p className="muted" style={{ marginTop: 4 }}>Live customizer studio · pinned to <strong>{t.name}</strong> v{t.versionInfo?.version}</p>
        </div>
        <div className="row-sm wrap">
          <Button size="sm" variant="secondary" disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)"><Undo2 size={14} /></Button>
          <Button size="sm" variant="secondary" disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Shift+Z)"><Redo2 size={14} /></Button>
          <Button size="sm" variant="secondary" onClick={applyBrandKit}><Palette size={14} />{activeKit ? 'Apply Brand Kit' : 'Brand Kit'}</Button>
          <Button size="sm" variant="secondary" loading={sharing} onClick={createShare}><Share2 size={14} />Share preview</Button>
        </div>
      </div>

      {walkStep !== null && (
        <div className="walkthrough-bar" role="status">
          <div className="stack-sm" style={{ gap: 2 }}>
            <strong className="small">{WALKTHROUGH_STEPS[walkStep]!.title}</strong>
            <span className="small muted">{WALKTHROUGH_STEPS[walkStep]!.text}</span>
          </div>
          <div className="row-sm">
            {walkStep < WALKTHROUGH_STEPS.length - 1 ? (
              <Button size="sm" variant="primary" onClick={() => setWalkStep(walkStep + 1)}>Next tip</Button>
            ) : (
              <Button size="sm" variant="primary" onClick={dismissWalkthrough}>Got it</Button>
            )}
            <Button size="sm" variant="ghost" icon aria-label="Dismiss guide" onClick={dismissWalkthrough}><X size={14} /></Button>
          </div>
        </div>
      )}

      {blocked && <Alert tone="warning" title="Not available yet" action={blockedAction}>{blocked}</Alert>}
      {config.provisioningMode === 'sandbox' && <Alert tone="info" title="Demo environment">Provisioning is simulated end to end. No repository is created on GitHub.</Alert>}

      <div className="studio-split">
        {/* Left column: Controls */}
        <div className="stack">
          <Card>
            <CardHeader title={tr('proj.details')} />
            <div className="card-body stack">
              {err && !Object.keys(fe).length && <Alert tone="danger">{err}</Alert>}
              <TextField label={tr('proj.projectName')} required value={name} error={fe.name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Consulting website" help="Used for your repository name." disabled={!!blocked} />
              <TextField label={tr('proj.githubUser')} value={githubUsername} error={fe.githubUsername} onChange={(e) => setGithubUsername(e.target.value)} placeholder="e.g. octocat" help="Invited with write access once created." disabled={!!blocked} />
              {(teams.data?.length ?? 0) > 0 && (
                <SelectField label={tr('proj.teamScope')} value={teamId} onChange={(e) => setTeamId(e.target.value)} disabled={!!blocked}>
                  <option value="">{tr('proj.personalProject')}</option>
                  {teams.data!.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
                </SelectField>
              )}
              {t.configFields.map((f) => f.type === 'select' ? (
                <SelectField key={f.key} label={f.label} required={f.required} help={f.help} error={fe[f.key]} value={String(current.vals[f.key] ?? '')} onChange={(e) => commit((prev) => ({ ...prev, vals: { ...prev.vals, [f.key]: e.target.value } }))} disabled={!!blocked}>
                  <option value="">Select…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}
                </SelectField>
              ) : f.type === 'boolean' ? (
                <Field key={f.key} label={f.label} help={f.help}><Switch checked={!!current.vals[f.key]} onChange={(v) => commit((prev) => ({ ...prev, vals: { ...prev.vals, [f.key]: v } }))} label={f.label} /></Field>
              ) : f.type === 'color' ? (
                <Field key={f.key} label={f.label} required={f.required} help={f.help} error={fe[f.key]}>
                  <div className="row">
                    <input type="color" className="input" style={{ width: 52, padding: 3 }} value={String(current.vals[f.key] || current.primaryColor)} onChange={(e) => commit((prev) => ({ ...prev, primaryColor: f.key === 'primaryColor' ? e.target.value : prev.primaryColor, vals: { ...prev.vals, [f.key]: e.target.value } }))} disabled={!!blocked} />
                    <code>{String(current.vals[f.key] || 'not set')}</code>
                  </div>
                </Field>
              ) : (
                <TextField key={f.key} label={f.label} required={f.required} help={f.help} error={fe[f.key]} placeholder={f.placeholder} value={String(current.vals[f.key] ?? '')} onChange={(e) => commit((prev) => ({ ...prev, vals: { ...prev.vals, [f.key]: e.target.value } }))} disabled={!!blocked} />
              ))}
              <Alert tone="info"><span className="row-sm"><Lock size={14} />Don’t enter passwords or API keys here. Add secrets to your own environment later.</span></Alert>
            </div>
          </Card>

          <Card>
            <CardHeader title="Style presets & fonts" description="One-click palettes inspired by design studios." actions={<Button size="sm" variant="ghost" onClick={shufflePalette}><Shuffle size={14} />Shuffle</Button>} />
            <div className="card-body stack">
              <div className="preset-grid">
                {STYLE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={current.presetId === p.id}
                    className={`preset-card${current.presetId === p.id ? ' active' : ''}`}
                    onClick={() => applyPreset(p.id)}
                  >
                    <span className="preset-swatches">
                      <i style={{ background: p.primaryColor }} />
                      <i style={{ background: p.accentColor }} />
                    </span>
                    <span className="small strong truncate">{p.label}</span>
                  </button>
                ))}
              </div>
              <SelectField label="Typography pairing" value={current.fontPairing} onChange={(e) => commit({ fontPairing: e.target.value as FontPairingId })}>
                {FONT_PAIRINGS.map((f) => <option key={f.id} value={f.id}>{f.label} — {f.sample}</option>)}
              </SelectField>
            </div>
          </Card>

          <Card>
            <CardHeader title="Starter cover library" description="Choose a built-in banner or upload your own PNG/JPEG/WebP." />
            <div className="card-body stack">
              <div className="asset-grid">
                {STARTER_ASSETS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={`asset-tile${!current.coverUploadId && current.coverAssetId === a.id ? ' active' : ''}`}
                    style={{ background: a.css }}
                    onClick={() => commit({ coverAssetId: a.id, coverUploadId: null })}
                    title={a.label}
                  >
                    <span>{a.label}</span>
                  </button>
                ))}
              </div>
              <div className="row-between wrap" style={{ gap: 8 }}>
                <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                  <Upload size={14} />{uploading ? 'Uploading…' : 'Upload custom cover'}
                  <input hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadCover(f); e.target.value = ''; }} />
                </label>
                {current.coverUploadId && (
                  <Button size="sm" variant="ghost" onClick={() => commit({ coverUploadId: null })}>Use starter asset</Button>
                )}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Layout sections" description="Drag to reorder sections or toggle visibility before launch." actions={t.capabilities.visualEditor ? <Badge tone="success" plain>Visual editor</Badge> : undefined} />
            <div className="card-body stack-sm">
              {current.sections.map((sec, idx) => (
                <div
                  key={sec.id}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e: DragEvent<HTMLDivElement>) => e.preventDefault()}
                  onDrop={() => onSectionDrop(idx)}
                  className={`section-drag-row${sec.visible ? '' : ' muted'}${dragIdx === idx ? ' dragging' : ''}`}
                >
                  <div className="row-sm">
                    <GripVertical size={15} className="muted" />
                    <span className="small strong">{sec.label}</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-icon"
                    aria-label={sec.visible ? `Hide ${sec.label}` : `Show ${sec.label}`}
                    onClick={() => commit((prev) => ({
                      ...prev,
                      sections: prev.sections.map((s) => (s.id === sec.id ? { ...s, visible: !s.visible } : s)),
                    }))}
                  >
                    {sec.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                </div>
              ))}
            </div>
          </Card>

          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div className="row-sm muted small"><GitBranch size={14} />Pinned to commit {t.versionInfo ? `v${t.versionInfo.version}` : ''}</div>
            <Button variant="primary" size="lg" loading={busy} disabled={!!blocked || name.trim().length < 2 || missing} onClick={submit}>{tr('proj.createBtn')}</Button>
          </div>
        </div>

        {/* Right column: Sticky Live Preview */}
        <div className="studio-sticky">
          <LiveTemplatePreview
            title={previewTitle}
            tagline={activeKit?.tagline || t.summary}
            category={t.category}
            primaryColor={current.primaryColor}
            accentColor={current.accentColor}
            fontPairing={current.fontPairing}
            logoUrl={logoUrl}
            coverCss={coverCss}
            coverImageUrl={coverImageUrl}
            contactEmail={activeKit?.contactEmail}
            phone={activeKit?.phone}
            sections={current.sections}
            device={device}
            mode={current.previewMode}
            onDeviceChange={setDevice}
            onModeChange={(m) => commit({ previewMode: m })}
          />
        </div>
      </div>

      <Modal open={!!shareModal} onClose={() => { setShareModal(null); setCopiedShare(false); }} title="Share preview for client review" footer={<Button onClick={() => setShareModal(null)}>Done</Button>}>
        {shareModal && (
          <div className="stack">
            <p className="small text-2">Anyone with this link can view your configured draft and drop pinned feedback comments until <strong>{new Date(shareModal.expiresAt).toLocaleDateString()}</strong>.</p>
            <div className="clone">
              <span className="grow truncate">{shareModal.url}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-icon"
                aria-label="Copy share link"
                onClick={() => { void navigator.clipboard?.writeText(shareModal.url); setCopiedShare(true); setTimeout(() => setCopiedShare(false), 1800); }}
              >
                {copiedShare ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
            <div><a className="btn btn-primary btn-sm" href={shareModal.url} target="_blank" rel="noreferrer noopener">Open preview</a></div>
          </div>
        )}
      </Modal>
    </div></div>
  );
}
