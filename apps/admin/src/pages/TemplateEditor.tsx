import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Check, CircleAlert, FileUp, Plus, Trash2 } from 'lucide-react';
import { formatDate, formatMoney, relativeTime, titleCase } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { AdminTemplate, ApprovedSource, TemplateAction, TemplateVersion, VersionChecks } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, ChipInput, DataTable, EmptyState, ErrorState, KeyValue, Modal, PageHeader, PageLoading, SelectField, StatusBadge, Switch, Tabs, TemplateThumb, TextAreaField, TextField, useAsync, useI18n, useToast, ConfirmDialog, Field } from '@solucien/ui';
import { api, errMsg } from '../api';
import { usePlatform } from '../platform';

type Tab = 'details' | 'media' | 'source' | 'review' | 'preview' | 'history';
const CHECKS: Array<keyof VersionChecks> = ['ci', 'security', 'dependencies', 'docs', 'license'];
const STYLES = ['website', 'web_app', 'dashboard', 'ecommerce', 'mobile_app', 'system', 'api'];

function RowsEditor<T>({ label, rows, onChange, blank, render, max = 20 }: { label: string; rows: T[]; onChange: (r: T[]) => void; blank: T; max?: number; render: (row: T, set: (p: Partial<T>) => void) => ReactNode }) {
  return <div className="stack-sm"><div className="row-between"><span className="label">{label}</span><Button size="sm" disabled={rows.length >= max} onClick={() => onChange([...rows, blank])}><Plus size={14} />Add</Button></div>
    <div className="rows-editor">{rows.length === 0 && <span className="small muted">None yet.</span>}{rows.map((r, i) => <div className="rrow" key={i} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}><div className="grid grid-3" style={{ alignItems: 'end' }}>{render(r, (p) => onChange(rows.map((x, j) => (j === i ? { ...x, ...p } : x))))}</div>
      <Button size="sm" variant="ghost" icon aria-label={`Remove ${label} ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></Button></div>)}</div></div>;
}

export function TemplateEditor() {
  const { id = '' } = useParams(); const { can } = useAuth(); const { t: tr } = useI18n(); const { config } = usePlatform();
  const { data: t, error, loading, reload, setData } = useAsync(() => api.adminTemplate(id), [id]);
  const [tab, setTab] = useState<Tab>('details');
  if (loading && !t) return <PageLoading />; if (error) return <ErrorState error={error} onRetry={reload} />; if (!t) return null;
  const refresh = (next: AdminTemplate) => setData(next);
  const editable = can('template.edit_metadata') && t.status !== 'archived';

  return (
    <div className="stack-lg">
      <PageHeader breadcrumbs={<><Link to="/templates"><ArrowLeft size={13} style={{ verticalAlign: -2 }} /> {tr('adm.tple.back')}</Link></>}
        title={<span className="row" style={{ gap: 12, flexWrap: 'wrap' }}>{t.name}<StatusBadge status={t.status} />{t.versionInfo && <Badge plain>v{t.versionInfo.version}</Badge>}</span>}
        description={t.summary || 'Add a summary in the Details tab.'} actions={<WorkflowActions t={t} onChange={refresh} />} />
      {t.status === 'draft' && t.reviewNotes && <Alert tone="warning" title="Changes requested by a reviewer">{t.reviewNotes}</Alert>}
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'details', label: tr('adm.tple.tabDetails') }, { id: 'media', label: tr('adm.tple.tabMedia') }, { id: 'source', label: `${tr('adm.tple.tabSource')} (${t.versions.length})` }, { id: 'review', label: tr('adm.tple.tabReview') }, { id: 'preview', label: tr('adm.tple.tabPreview') }, { id: 'history', label: tr('adm.tple.tabHistory') }]} />
      {tab === 'details' && <DetailsForm t={t} editable={editable} categories={config.categories} onSaved={refresh} canFeature={can('template.publish')} />}
      {tab === 'media' && <MediaTab t={t} editable={editable} onSaved={refresh} />}
      {tab === 'source' && <SourceTab t={t} onChange={refresh} />}
      {tab === 'review' && <ReviewTab t={t} onChange={refresh} />}
      {tab === 'preview' && <PreviewTab t={t} />}
      {tab === 'history' && <HistoryTab id={t.id} />}
    </div>
  );
}

// ---------- workflow ----------
function WorkflowActions({ t, onChange }: { t: AdminTemplate; onChange: (t: AdminTemplate) => void }) {
  const { can } = useAuth(); const toast = useToast(); const [pending, setPending] = useState<{ action: TemplateAction; label: string; notes: boolean; danger?: boolean; versionId?: string } | null>(null); const [notes, setNotes] = useState(''); const [busy, setBusy] = useState(false);
  const v = (s: string) => t.versions.find((x) => x.status === s);
  const btns: Array<{ action: TemplateAction; label: string; show: boolean; primary?: boolean; notes?: boolean; danger?: boolean; versionId?: string }> = [
    { action: 'submit', label: 'Submit for review', show: can('template.submit_review') && !!v('draft') && ['draft', 'published'].includes(t.status), versionId: v('draft')?.id },
    { action: 'approve', label: 'Approve', show: can('template.approve') && !!v('in_review'), primary: true, versionId: v('in_review')?.id },
    { action: 'reject', label: 'Request changes', show: can('template.approve') && !!v('in_review'), notes: true, versionId: v('in_review')?.id },
    { action: 'publish', label: t.status === 'published' ? 'Publish new version' : 'Publish', show: can('template.publish') && !!v('approved') && ['approved', 'published'].includes(t.status), primary: true, versionId: v('approved')?.id },
    { action: 'unpublish', label: 'Unpublish', show: can('template.publish') && t.status === 'published' },
    { action: 'deprecate', label: 'Deprecate', show: can('template.deprecate') && ['published', 'approved'].includes(t.status), danger: true },
    { action: 'archive', label: 'Archive', show: can('template.archive') && ['draft', 'approved', 'deprecated'].includes(t.status), danger: true },
    { action: 'restore', label: 'Restore', show: can('template.archive') && t.status === 'archived' },
  ];
  const run = async () => {
    if (!pending) return; setBusy(true);
    try { onChange(await api.transition(t.id, { action: pending.action, versionId: pending.versionId, notes: notes || undefined })); toast.success(`${pending.label} complete`); setPending(null); setNotes(''); }
    catch (e) { toast.error(`${pending.label} failed`, errMsg(e)); } finally { setBusy(false); }
  };
  return <>
    {btns.filter((b) => b.show).map((b) => <Button key={b.action} variant={b.primary ? 'primary' : b.danger ? 'danger-outline' : 'secondary'} onClick={() => setPending({ action: b.action, label: b.label, notes: !!b.notes, danger: b.danger, versionId: b.versionId })}>{b.label}</Button>)}
    <Modal open={!!pending} onClose={() => setPending(null)} title={pending?.label ?? ''} footer={<><Button onClick={() => setPending(null)}>Cancel</Button><Button variant={pending?.danger ? 'danger' : 'primary'} loading={busy} disabled={pending?.notes && !notes.trim()} onClick={run}>{pending?.label}</Button></>}>
      <div className="stack">
        <p>{{ submit: 'The draft version will be locked for review. Reviewers are asked to confirm metadata, source and checks.', approve: 'Approving does not publish. A publisher still has to release it.', reject: 'The template returns to draft with your notes visible to editors.', publish: 'The approved version becomes visible to customers immediately. Existing projects are unaffected.', unpublish: 'The template leaves the marketplace. Existing projects are unaffected.', deprecate: 'It will disappear from the marketplace and owners of existing projects are notified. This is hard to undo.', archive: 'Archived templates are hidden everywhere and cannot be edited until restored.', restore: 'The template returns to draft.' }[pending?.action ?? 'submit']}</p>
        {(pending?.notes || ['approve', 'deprecate'].includes(pending?.action ?? '')) && <TextAreaField label={pending?.notes ? 'Review notes (required)' : 'Notes (optional)'} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />}
      </div></Modal></>;
}

// ---------- details ----------
const pickForm = (t: AdminTemplate) => ({ name: t.name, summary: t.summary, description: t.description, category: t.category, productType: t.productType, industry: t.industry, complexity: t.complexity, tags: t.tags, platforms: t.platforms, technologies: t.technologies,
  features: t.features, requirements: t.requirements, screens: t.screens, integrations: t.integrations, limitations: t.limitations, docsUrl: t.docsUrl ?? '', demoUrl: t.demoUrl ?? '', access: t.access, priceCents: t.priceCents, currency: t.currency, featured: t.featured,
  capabilities: t.capabilities, configFields: t.configFields, requiredEnv: t.requiredEnv, externalServices: t.externalServices });

function DetailsForm({ t, editable, categories, onSaved, canFeature }: { t: AdminTemplate; editable: boolean; categories: string[]; onSaved: (t: AdminTemplate) => void; canFeature: boolean }) {
  const { t: tr } = useI18n();
  const toast = useToast(); const [f, setF] = useState(() => pickForm(t)); const [busy, setBusy] = useState(false); const [errs, setErrs] = useState<Record<string, string>>({});
  useEffect(() => { setF(pickForm(t)); }, [t]);
  const dirty = useMemo(() => JSON.stringify(f) !== JSON.stringify(pickForm(t)), [f, t]);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true); setErrs({});
    try { const body: Record<string, unknown> = { ...f }; if (!canFeature) delete body.featured; onSaved(await api.updateTemplate(t.id, body)); toast.success('Template saved'); }
    catch (e) { const fe: Record<string, string> = {}; const d = (e as { details?: Array<{ path: string; message: string }> }).details; if (Array.isArray(d)) for (const x of d) fe[x.path.split('.')[0]!] = x.message; setErrs(fe); toast.error('Could not save', errMsg(e)); } finally { setBusy(false); }
  };
  const dis = !editable;
  return (
    <div className="stack">
      {!editable && <Alert tone="info">You have read-only access to this template{t.status === 'archived' ? ' because it is archived' : ''}.</Alert>}
      <Card><CardHeader title="Catalogue listing" description="What customers see in search results and on the template page." /><div className="card-body stack">
        <div className="grid grid-2"><TextField label="Name" required value={f.name} disabled={dis} error={errs.name} onChange={(e) => set('name', e.target.value)} />
          <SelectField label="Category" value={f.category} disabled={dis} error={errs.category} onChange={(e) => set('category', e.target.value)}><option value="">Select…</option>{categories.map((c) => <option key={c}>{c}</option>)}</SelectField></div>
        <TextField label="Short summary" help="20+ characters. Shown on cards." value={f.summary} disabled={dis} error={errs.summary} maxLength={240} onChange={(e) => set('summary', e.target.value)} />
        <TextAreaField label="Description" help="50+ characters. Explain what it is, who it is for and what is included." rows={6} value={f.description} disabled={dis} error={errs.description} onChange={(e) => set('description', e.target.value)} />
        <div className="grid grid-3"><SelectField label="Product type" value={f.productType} disabled={dis} onChange={(e) => set('productType', e.target.value as typeof f.productType)}>{['website', 'web_app', 'mobile_app', 'system', 'api', 'other'].map((x) => <option key={x} value={x}>{titleCase(x)}</option>)}</SelectField>
          <TextField label="Industry" value={f.industry} disabled={dis} onChange={(e) => set('industry', e.target.value)} />
          <SelectField label="Complexity" value={f.complexity} disabled={dis} onChange={(e) => set('complexity', e.target.value as typeof f.complexity)}>{['starter', 'standard', 'advanced'].map((x) => <option key={x}>{x}</option>)}</SelectField></div>
        <div className="grid grid-2"><ChipInput label="Platforms" value={f.platforms} onChange={(v) => !dis && set('platforms', v)} placeholder="Web, iOS, Android…" /><ChipInput label="Technologies" value={f.technologies} onChange={(v) => !dis && set('technologies', v)} placeholder="React, Node.js…" /></div>
        <div className="grid grid-2"><ChipInput label="Key features" value={f.features} onChange={(v) => !dis && set('features', v)} placeholder="Press Enter to add" /><ChipInput label="Included screens / pages" value={f.screens} onChange={(v) => !dis && set('screens', v)} /></div>
        <div className="grid grid-2"><ChipInput label="Search tags" value={f.tags} onChange={(v) => !dis && set('tags', v)} /><ChipInput label="Requirements" value={f.requirements} onChange={(v) => !dis && set('requirements', v)} /></div>
        <TextAreaField label="Known limitations" rows={2} value={f.limitations} disabled={dis} onChange={(e) => set('limitations', e.target.value)} />
      </div></Card>
      <Card><CardHeader title="Links, access and pricing" /><div className="card-body stack">
        <div className="grid grid-2"><TextField label="Documentation URL" help="Required to publish." value={f.docsUrl} disabled={dis} error={errs.docsUrl} placeholder="https://" onChange={(e) => set('docsUrl', e.target.value)} /><TextField label="Live demo URL" value={f.demoUrl} disabled={dis} error={errs.demoUrl} placeholder="https://" onChange={(e) => set('demoUrl', e.target.value)} /></div>
        <div className="grid grid-3"><SelectField label="Access" value={f.access} disabled={dis} onChange={(e) => set('access', e.target.value as typeof f.access)}><option value="free">Free to start</option><option value="paid">Paid (one-off purchase)</option><option value="contact">Contact sales</option></SelectField>
          <TextField label="Price (minor units)" type="number" min={0} help={`e.g. 14900 = ${f.currency} 149.00`} value={f.priceCents} disabled={dis || f.access !== 'paid'} onChange={(e) => set('priceCents', Number(e.target.value))} />
          <SelectField label="Currency" value={f.currency} disabled={dis || f.access !== 'paid'} onChange={(e) => set('currency', e.target.value)}>{['USD', 'ZAR', 'NGN', 'KES', 'GHS', 'EUR', 'GBP'].map((c) => <option key={c}>{c}</option>)}</SelectField></div>
        <div className="row"><Switch checked={f.featured} onChange={(v) => set('featured', v)} label="Featured" disabled={dis || !canFeature} /><div><div className="strong">Featured on the marketplace home</div><div className="small muted">{canFeature ? 'Visible once the template is published.' : 'Only publishers can change this.'}</div></div></div>
      </div></Card>
      <Card><CardHeader title="Customer experience" description="Set expectations about editing and what the customer must provide." /><div className="card-body stack">
        <div className="grid grid-3">{(['branding', 'content', 'modules', 'repository', 'visualEditor'] as const).map((k) => <div className="row" key={k}><Switch checked={f.capabilities[k]} disabled={dis} label={k} onChange={(v) => set('capabilities', { ...f.capabilities, [k]: v })} /><span>{{ branding: 'Brand colours & name', content: 'Content editing', modules: 'Optional modules', repository: 'Full repository access', visualEditor: 'Visual editor' }[k]}</span></div>)}</div>
        <RowsEditor label="Configuration the customer fills in" rows={f.configFields} onChange={(r) => !dis && set('configFields', r)} blank={{ key: '', label: '', type: 'text', required: false }}
          render={(r, s) => <><TextField label="Key" value={r.key} placeholder="businessName" onChange={(e) => s({ key: e.target.value })} /><TextField label="Label" value={r.label} onChange={(e) => s({ label: e.target.value })} />
            <div className="row"><SelectField label="Type" value={r.type} onChange={(e) => s({ type: e.target.value as typeof r.type })}>{['text', 'select', 'boolean', 'color', 'url'].map((x) => <option key={x}>{x}</option>)}</SelectField><Field label="Required"><Switch checked={r.required} onChange={(v) => s({ required: v })} label="Required" /></Field></div>
            {r.type === 'select' && <TextField label="Options (comma separated)" value={(r.options ?? []).join(', ')} onChange={(e) => s({ options: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />}</>} />
        <RowsEditor label="Third-party integrations" rows={f.integrations} onChange={(r) => !dis && set('integrations', r)} blank={{ name: '', requiresCredentials: true }}
          render={(r, s) => <><TextField label="Service" value={r.name} onChange={(e) => s({ name: e.target.value })} /><TextField label="Note" value={r.note ?? ''} onChange={(e) => s({ note: e.target.value })} /><Field label="Needs customer credentials"><Switch checked={r.requiresCredentials} onChange={(v) => s({ requiresCredentials: v })} label="Needs credentials" /></Field></>} />
        <RowsEditor label="Environment variables" rows={f.requiredEnv} onChange={(r) => !dis && set('requiredEnv', r)} blank={{ name: '', description: '', secret: false }}
          render={(r, s) => <><TextField label="Name" value={r.name} placeholder="DATABASE_URL" onChange={(e) => s({ name: e.target.value.toUpperCase() })} /><TextField label="Description" value={r.description} onChange={(e) => s({ description: e.target.value })} /><Field label="Secret"><Switch checked={r.secret} onChange={(v) => s({ secret: v })} label="Secret" /></Field></>} />
        <ChipInput label="Other external services" value={f.externalServices} onChange={(v) => !dis && set('externalServices', v)} placeholder="PostgreSQL, Redis…" />
      </div></Card>
      {editable && <div className="row" style={{ position: 'sticky', bottom: 12, justifyContent: 'flex-end' }}><Card className="card-pad" ><div className="row"><span className="small muted">{dirty ? tr('adm.tple.unsaved') : tr('adm.tple.allSaved')}</span><Button variant="primary" loading={busy} disabled={!dirty} onClick={save}><Check size={16} />{tr('adm.tple.saveChanges')}</Button></div></Card></div>}
    </div>
  );
}

// ---------- media ----------
function MediaTab({ t, editable, onSaved }: { t: AdminTemplate; editable: boolean; onSaved: (t: AdminTemplate) => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const [style, setStyle] = useState(t.thumbnailStyle); const [accent, setAccent] = useState(t.accent);
  const upload = async (file: File, kind: 'thumbnail' | 'screenshot') => {
    if (file.size > 2 * 1024 * 1024) return toast.error('Image too large', 'The maximum size is 2 MB.');
    setBusy(true);
    try {
      const dataBase64 = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(new Error('Could not read file')); r.readAsDataURL(file); });
      const a = await api.uploadAsset({ filename: file.name, mime: file.type, dataBase64 });
      onSaved(await api.updateTemplate(t.id, kind === 'thumbnail' ? { thumbnailAssetId: a.id } : { screenshotAssetIds: [...t.screenshotAssetIds, a.id].slice(0, 8) })); toast.success('Image uploaded');
    } catch (e) { toast.error('Upload failed', errMsg(e)); } finally { setBusy(false); }
  };
  const save = async (patch: Record<string, unknown>) => { try { onSaved(await api.updateTemplate(t.id, patch)); toast.success('Saved'); } catch (e) { toast.error('Could not save', errMsg(e)); } };
  return (
    <div className="stack">
      <Card><CardHeader title="Preview image" description="PNG, JPEG or WebP up to 2 MB. If none is uploaded, a generated wireframe is shown." /><div className="card-body stack">
        <div className="upload-zone"><div style={{ width: 220, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border)' }}><TemplateThumb style={t.thumbnailStyle} accent={t.accent} src={api.assetUrl(t.thumbnailAssetId)} /></div>
          <div className="stack-sm"><label className={`btn btn-secondary ${!editable || busy ? 'btn-disabled' : ''}`} aria-disabled={!editable}><FileUp size={16} />Upload image<input hidden type="file" accept="image/png,image/jpeg,image/webp" disabled={!editable || busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, 'thumbnail'); e.target.value = ''; }} /></label>
            {t.thumbnailAssetId && editable && <Button variant="ghost" size="sm" onClick={() => save({ thumbnailAssetId: null })}>Remove and use generated preview</Button>}</div></div>
        <div className="grid grid-3"><SelectField label="Preview layout" value={style} disabled={!editable} onChange={(e) => setStyle(e.target.value)}>{STYLES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</SelectField>
          <Field label="Accent colour"><input type="color" className="input" style={{ padding: 3 }} value={accent} disabled={!editable} onChange={(e) => setAccent(e.target.value)} /></Field>
          <div style={{ alignSelf: 'end' }}><Button disabled={!editable || (style === t.thumbnailStyle && accent === t.accent)} onClick={() => save({ thumbnailStyle: style, accent })}>Apply</Button></div></div>
      </div></Card>
      <Card><CardHeader title="Screenshots" description="Up to 8 images shown on the template page." actions={editable && <label className="btn btn-secondary btn-sm"><Plus size={14} />Add<input hidden type="file" accept="image/png,image/jpeg,image/webp" disabled={busy || t.screenshotAssetIds.length >= 8} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, 'screenshot'); e.target.value = ''; }} /></label>} />
        <div className="card-body">{t.screenshotAssetIds.length === 0 ? <EmptyState title="No screenshots yet" description="Screenshots help customers judge fit before they start." /> : <div className="grid grid-4">{t.screenshotAssetIds.map((sid) => <div key={sid} className="card" style={{ overflow: 'hidden', position: 'relative' }}><img className="thumb" src={api.assetUrl(sid)!} alt="" />{editable && <Button size="sm" variant="secondary" icon aria-label="Remove screenshot" style={{ position: 'absolute', top: 6, right: 6 }} onClick={() => save({ screenshotAssetIds: t.screenshotAssetIds.filter((x) => x !== sid) })}><Trash2 size={14} /></Button>}</div>)}</div>}</div></Card>
    </div>
  );
}

// ---------- source & versions ----------
function SourceTab({ t, onChange }: { t: AdminTemplate; onChange: (t: AdminTemplate) => void }) {
  const { can } = useAuth(); const toast = useToast(); const canSource = can('template.manage_source');
  const sources = useAsync<ApprovedSource[]>(() => (canSource ? api.sources() : Promise.resolve([])), [canSource]);
  const [reg, setReg] = useState(false); const [checks, setChecks] = useState<TemplateVersion | null>(null); const [validation, setValidation] = useState<{ id: string; ok: boolean; messages: string[] } | null>(null);
  const validate = async (v: TemplateVersion) => { try { const r = await api.validateVersion(t.id, v.id); setValidation({ id: v.id, ...r }); } catch (e) { toast.error('Validation failed', errMsg(e)); } };
  return (
    <div className="stack">
      <Card><CardHeader title="Pinned versions" description="Provisioning always uses the exact commit recorded here, so a moved tag can never change what customers receive." actions={canSource && t.status !== 'archived' && <Button variant="primary" size="sm" onClick={() => setReg(true)}><Plus size={14} />Register version</Button>} />
        <DataTable<TemplateVersion> rows={t.versions} rowKey={(v) => v.id} empty={<EmptyState icon={<AlertTriangle size={20} />} title="No version registered" description="Pin a tag or commit from an approved repository before submitting for review." />}
          columns={[
            { key: 'v', header: 'Version', render: (v) => <div><span className="strong">{v.version}</span>{t.currentVersionId === v.id && <> <Badge tone="success" plain>Live</Badge></>}</div> },
            { key: 'r', header: 'Source', render: (v) => <div><div className="small">{v.sourceOrg}/{v.sourceRepo}</div><div className="small muted mono">{v.refType === 'tag' ? v.ref : 'commit'} · {v.commitSha.slice(0, 10)}</div></div> },
            { key: 's', header: 'Status', render: (v) => <StatusBadge status={v.status} /> },
            { key: 'c', header: 'Checks', render: (v) => <div className="row-sm wrap">{CHECKS.map((k) => <Badge key={k} tone={v.checks[k] === 'passed' ? 'success' : v.checks[k] === 'failed' ? 'danger' : 'neutral'} plain>{k}</Badge>)}</div> },
            { key: 'd', header: 'Registered', render: (v) => <span className="muted">{formatDate(v.createdAt)}</span> },
            { key: 'a', header: '', align: 'right', render: (v) => canSource ? <div className="row-sm" style={{ justifyContent: 'flex-end' }}><Button size="sm" onClick={() => validate(v)}>Verify</Button>{v.status !== 'published' && <Button size="sm" onClick={() => setChecks(v)}>Checks</Button>}</div> : null },
          ]} />
        {validation && <div className="card-footer"><Alert tone={validation.ok ? 'success' : 'warning'} title={validation.ok ? 'Verification passed' : 'Verification found a problem'}><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{validation.messages.map((m) => <li key={m}>{m}</li>)}</ul></Alert></div>}
      </Card>
      {reg && <RegisterVersion t={t} sources={sources.data ?? []} onClose={() => setReg(false)} onDone={(n) => { onChange(n); setReg(false); }} />}
      {checks && <ChecksModal t={t} v={checks} onClose={() => setChecks(null)} onDone={(n) => { onChange(n); setChecks(null); }} />}
    </div>
  );
}

function RegisterVersion({ t, sources, onClose, onDone }: { t: AdminTemplate; sources: ApprovedSource[]; onClose: () => void; onDone: (t: AdminTemplate) => void }) {
  const toast = useToast(); const active = sources.filter((s) => s.active);
  const [f, setF] = useState({ sourceId: active[0]?.id ?? '', version: '', refType: 'tag' as 'tag' | 'commit', ref: '', releaseNotes: '', compatibility: '', breakingChanges: '' }); const [busy, setBusy] = useState(false); const [tags, setTags] = useState<Array<{ tag: string }>>([]);
  const src = active.find((s) => s.id === f.sourceId);
  const loadTags = async () => { try { setTags(await api.releases(f.sourceId)); } catch (e) { toast.error('Could not list tags', errMsg(e)); } };
  const submit = async () => {
    if (!src) return; setBusy(true);
    try { onDone(await api.addVersion(t.id, { version: f.version, refType: f.refType, ref: f.ref, sourceOrg: src.org, sourceRepo: src.repo, releaseNotes: f.releaseNotes, compatibility: f.compatibility, breakingChanges: f.breakingChanges })); toast.success('Version pinned'); }
    catch (e) { toast.error('Could not register version', errMsg(e)); } finally { setBusy(false); }
  };
  return <Modal open onClose={onClose} size="lg" title="Register a pinned version" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!src || !f.version || !f.ref} onClick={submit}>Pin version</Button></>}>
    <div className="stack">
      {active.length === 0 ? <Alert tone="warning" title="No approved sources">Add a repository under Sources & GitHub first.</Alert> :
        <><SelectField label="Approved source repository" value={f.sourceId} onChange={(e) => setF({ ...f, sourceId: e.target.value })}>{active.map((s) => <option key={s.id} value={s.id}>{s.org}/{s.repo}</option>)}</SelectField>
          <div className="grid grid-3"><TextField label="Version" placeholder="1.2.0" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} help="Semantic version" />
            <SelectField label="Pin to" value={f.refType} onChange={(e) => setF({ ...f, refType: e.target.value as 'tag' | 'commit' })}><option value="tag">Release tag</option><option value="commit">Commit SHA</option></SelectField>
            <TextField label={f.refType === 'tag' ? 'Tag' : 'Commit SHA'} placeholder={f.refType === 'tag' ? 'v1.2.0' : '40-character SHA'} value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></div>
          {f.refType === 'tag' && <div className="row-sm"><Button size="sm" onClick={loadTags}>Browse tags</Button>{tags.slice(0, 6).map((x) => <button key={x.tag} className="tag" style={{ border: 0, cursor: 'pointer' }} onClick={() => setF({ ...f, ref: x.tag, version: f.version || x.tag.replace(/^v/, '') })}>{x.tag}</button>)}</div>}
          <TextAreaField label="Release notes" rows={3} value={f.releaseNotes} onChange={(e) => setF({ ...f, releaseNotes: e.target.value })} />
          <div className="grid grid-2"><TextField label="Compatibility" placeholder="Node.js 20+" value={f.compatibility} onChange={(e) => setF({ ...f, compatibility: e.target.value })} /><TextField label="Breaking changes" value={f.breakingChanges} onChange={(e) => setF({ ...f, breakingChanges: e.target.value })} /></div>
          <Alert tone="info">The tag or commit is resolved to a full commit SHA now and stored permanently. Registered versions cannot be edited.</Alert></>}
    </div></Modal>;
}

function ChecksModal({ t, v, onClose, onDone }: { t: AdminTemplate; v: TemplateVersion; onClose: () => void; onDone: (t: AdminTemplate) => void }) {
  const toast = useToast(); const [c, setC] = useState<VersionChecks>(v.checks); const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { onDone(await api.setChecks(t.id, v.id, c)); toast.success('Checks recorded'); } catch (e) { toast.error('Could not record checks', errMsg(e)); } finally { setBusy(false); } };
  return <Modal open onClose={onClose} title={`Automated checks · ${v.version}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={save}>Save results</Button></>}>
    <div className="stack"><p className="small">Normally written by your CI pipeline. Record them manually only when integrating without CI.</p>
      <div className="grid grid-2">{CHECKS.map((k) => <SelectField key={k} label={titleCase(k)} value={c[k]} onChange={(e) => setC({ ...c, [k]: e.target.value as VersionChecks[typeof k] })}><option value="pending">Pending</option><option value="passed">Passed</option><option value="failed">Failed</option></SelectField>)}</div></div></Modal>;
}

// ---------- review & preview & history ----------
function ReviewTab({ t, onChange }: { t: AdminTemplate; onChange: (t: AdminTemplate) => void }) {
  const { can } = useAuth(); const toast = useToast(); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const ready = t.readiness.filter((r) => r.key !== 'approval').every((r) => r.ok);
  const comment = async () => { setBusy(true); try { onChange(await api.addReview(t.id, { decision: 'comment', notes: note })); setNote(''); } catch (e) { toast.error('Could not add comment', errMsg(e)); } finally { setBusy(false); } };
  return (
    <div className="grid grid-2" style={{ alignItems: 'start' }}>
      <Card><CardHeader title="Publishing readiness" description="Every item must pass before a version can go live." actions={<Badge tone={ready ? 'success' : 'warning'}>{ready ? 'Ready' : 'Not ready'}</Badge>} />
        <div className="card-body">{t.readiness.map((r) => <div className="check-item" key={r.key}>{r.ok ? <Check size={18} className="check-ok" /> : <CircleAlert size={18} className="check-bad" />}<div><div className="strong">{r.label}</div>{r.detail && <div className="small muted">{r.detail}</div>}</div></div>)}</div></Card>
      <Card><CardHeader title="Review history" /><div className="card-body stack">
        {can('template.review') && <div className="stack-sm"><TextAreaField label="Add a comment" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /><div><Button size="sm" loading={busy} disabled={!note.trim()} onClick={comment}>Post comment</Button></div></div>}
        {t.reviews.length === 0 ? <p className="muted small">No reviews yet.</p> : t.reviews.map((r) => <div key={r.id} className="stack-sm" style={{ paddingTop: 10, borderTop: '1px solid var(--border)' }}><div className="row-between"><span className="strong">{r.reviewerName ?? 'Reviewer'}</span><span className="small muted">{relativeTime(r.createdAt)}</span></div><div><Badge tone={r.decision === 'approve' ? 'success' : r.decision === 'reject' ? 'danger' : 'neutral'}>{titleCase(r.decision)}</Badge></div>{r.notes && <p className="small">{r.notes}</p>}</div>)}
      </div></Card>
    </div>
  );
}

function PreviewTab({ t }: { t: AdminTemplate }) {
  return (
    <div className="stack">
      <Alert tone="info">This is how the template appears to customers once published{t.status !== 'published' ? ' (it is not live yet)' : ''}.</Alert>
      <div className="preview-frame"><div className="grid grid-2" style={{ alignItems: 'start' }}>
        <Card className="tpl-card"><TemplateThumb style={t.thumbnailStyle} accent={t.accent} src={api.assetUrl(t.thumbnailAssetId)} /><div className="body"><div className="row-between"><span className="tag">{t.category || 'Category'}</span>{t.versionInfo && <span className="small muted">v{t.versionInfo.version}</span>}</div><h3>{t.name}</h3><p className="small text-2">{t.summary || 'Summary appears here.'}</p><div className="row-sm wrap">{t.platforms.map((p) => <span className="tag" key={p}>{p}</span>)}</div></div></Card>
        <Card pad><div className="stack"><h2>{t.name}</h2><p className="text-2" style={{ whiteSpace: 'pre-wrap' }}>{t.description || 'Description appears here.'}</p>
          <KeyValue items={[['Access', t.access === 'paid' ? `Paid · ${formatMoney(t.priceCents, t.currency)}` : titleCase(t.access)], ['Technologies', t.technologies.join(', ') || '—'], ['Features', t.features.join(' · ') || '—'], ['Documentation', t.docsUrl ?? '—'], ['Editing', [t.capabilities.branding && 'Branding', t.capabilities.content && 'Content', t.capabilities.repository && 'Repository'].filter(Boolean).join(', ') || '—']]} /></div></Card>
      </div></div>
    </div>
  );
}

function HistoryTab({ id }: { id: string }) {
  const { data, error, loading, reload } = useAsync(() => api.audit({ entityType: 'template', entityId: id, pageSize: 50 }), [id]);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return <Card><CardHeader title="Change history" description="Every edit, review decision and publishing action." /><DataTable rows={data?.data ?? []} rowKey={(e) => e.id} empty={<EmptyState title={loading ? 'Loading…' : 'No history yet'} />}
    columns={[{ key: 'w', header: 'When', render: (e) => <span className="muted nowrap">{formatDate(e.createdAt, true)}</span> }, { key: 'a', header: 'Action', render: (e) => <code>{e.action}</code> }, { key: 'b', header: 'By', render: (e) => e.actorEmail ?? 'system' },
      { key: 'd', header: 'Detail', render: (e) => <span className="small muted">{summarise(e)}</span> }]} /></Card>;
}
function summarise(e: { before: unknown; after: unknown; meta: unknown }) {
  const m = e.meta as { notes?: string; version?: string } | null; const a = e.after as Record<string, unknown> | null;
  if (m?.notes) return m.notes; if (a && 'status' in a) return `→ ${a.status}${m?.version ? ` (v${m.version})` : ''}`; if (a) return Object.keys(a).slice(0, 4).join(', '); return '';
}
void ConfirmDialog;
