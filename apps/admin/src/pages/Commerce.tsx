import { useState } from 'react';
import { BadgePercent, CreditCard, Download, Plus, Undo2 } from 'lucide-react';
import { formatDate, formatMoney, fromMinor, minorFactor, relativeTime, titleCase, toMinor } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { PromotionDto, ProviderInfo, TransactionDto, VoucherDto } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, DataTable, EmptyState, ErrorState, Modal, PageHeader, Pagination, SearchInput, SelectField, StatusBadge, Switch, Tabs, TextAreaField, TextField, useAsync, useDebounced, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { downloadCsv } from '../csv';
import { usePlatform } from '../platform';

export function PaymentsPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState<'tx' | 'providers'>('tx');
  return <div className="stack-lg"><PageHeader title={t('adm.pay.title')} description={t('adm.pay.desc')} />
    <Tabs value={tab} onChange={setTab} tabs={[{ id: 'tx', label: t('adm.pay.tabTx') }, { id: 'providers', label: t('adm.pay.tabProviders') }]} />{tab === 'tx' ? <Transactions /> : <Providers />}</div>;
}

function Transactions() {
  const { can } = useAuth(); const { t } = useI18n(); const toast = useToast(); const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [page, setPage] = useState(1); const dq = useDebounced(q);
  const list = useAsync(() => api.adminTransactions({ q: dq, status, page }), [dq, status, page]); const [ref, setRef] = useState<TransactionDto | null>(null); const [amt, setAmt] = useState(''); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false);
  const remaining = ref ? ref.amountMinor - ref.refundedMinor : 0;
  const refundMinor = ref ? toMinor(amt, ref.currency) : 0;
  const refundValid = Number.isFinite(refundMinor) && refundMinor >= 1 && refundMinor <= remaining;
  const refund = async () => { if (!ref || !refundValid) return; setBusy(true); try { await api.refund(ref.id, { amountMinor: refundMinor, reason }); toast.success('Refund issued'); setRef(null); list.reload(); } catch (e) { toast.error('Refund failed', errMsg(e)); } finally { setBusy(false); } };
  return <Card>
    <div className="card-header" style={{ flexWrap: 'wrap' }}><div style={{ width: 300, maxWidth: '100%' }}><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={t('adm.pay.search')} /></div>
      <div className="row-sm"><div style={{ width: 200 }}><SelectField aria-label={t('adm.pay.status')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">{t('adm.pay.allStatuses')}</option>{['pending', 'succeeded', 'failed', 'partially_refunded', 'refunded'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</SelectField></div>
      <Button size="sm" disabled={!list.data?.data?.length} onClick={() => downloadCsv('solucien-transactions.csv', ['ID', 'Customer', 'Reference', 'Method', 'Provider', 'Amount', 'Refunded', 'Currency', 'Status', 'Date'], (list.data?.data ?? []).map((tx) => [tx.id, tx.userEmail ?? '', tx.providerRef ?? '', tx.method, tx.provider, fromMinor(tx.amountMinor, tx.currency), fromMinor(tx.refundedMinor, tx.currency), tx.currency, tx.status, tx.createdAt]))}><Download size={14} />CSV</Button></div></div>
    {list.error ? <div className="card-body"><ErrorState error={list.error} onRetry={list.reload} /></div> : <>
      <DataTable<TransactionDto> rows={list.data?.data ?? []} rowKey={(tx) => tx.id} empty={<EmptyState icon={<CreditCard size={20} />} title={t('adm.pay.empty')} description={t('adm.pay.emptyDesc')} />}
        columns={[{ key: 'c', header: t('adm.pay.customer'), render: (tx) => <div><div className="strong">{tx.userEmail}</div><div className="small muted mono">{tx.providerRef}</div></div> }, { key: 'a', header: t('adm.pay.amount'), align: 'right', render: (tx) => <div><div className="strong">{formatMoney(tx.amountMinor, tx.currency)}</div>{tx.refundedMinor > 0 && <div className="small muted">−{formatMoney(tx.refundedMinor, tx.currency)} refunded</div>}</div> },
          { key: 'm', header: t('adm.pay.method'), render: (tx) => <span>{titleCase(tx.method)}<span className="muted"> · {tx.provider}</span></span> }, { key: 's', header: t('adm.pay.status'), render: (tx) => <StatusBadge status={tx.status} /> }, { key: 'd', header: t('adm.pay.date'), render: (tx) => <span className="muted nowrap">{formatDate(tx.createdAt, true)}</span> },
          { key: 'r', header: '', align: 'right', render: (tx) => can('payment.refund') && ['succeeded', 'partially_refunded'].includes(tx.status) ? <Button size="sm" onClick={() => { setRef(tx); setAmt(minorFactor(tx.currency) === 1 ? String(tx.amountMinor - tx.refundedMinor) : fromMinor(tx.amountMinor - tx.refundedMinor, tx.currency).toFixed(2)); setReason(''); }}><Undo2 size={14} />{t('adm.pay.refund')}</Button> : null }]} />
      {list.data && <Pagination page={page} pageSize={list.data.meta.pageSize} total={list.data.meta.total} onChange={setPage} />}</>}
    <Modal open={!!ref} onClose={() => setRef(null)} title={t('adm.pay.refundTitle')} footer={<><Button onClick={() => setRef(null)}>{t('common.cancel')}</Button><Button variant="danger" loading={busy} disabled={!amt || reason.trim().length < 3 || !refundValid} onClick={refund}>{t('adm.pay.refund')} {refundValid ? formatMoney(refundMinor, ref?.currency) : ''}</Button></>}>
      {ref && <div className="stack"><p className="small">Up to <strong>{formatMoney(remaining, ref.currency)}</strong> can still be refunded on this payment. This action is recorded in the audit log.</p><TextField label={t('adm.pay.amount')} type="number" step={minorFactor(ref.currency) === 1 ? '1' : '0.01'} min={minorFactor(ref.currency) === 1 ? '1' : '0.01'} value={amt} onChange={(e) => setAmt(e.target.value)} /><TextAreaField label={t('adm.pay.reason')} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></div>}
    </Modal></Card>;
}

function Providers() {
  const { can } = useAuth(); const { t } = useI18n(); const toast = useToast(); const providers = useAsync(() => api.providers(), []); const cfg = useAsync(() => api.adminConfig(), []); const configure = can('payment.configure');
  const [busy, setBusy] = useState(false); const [draft, setDraft] = useState<{ providers: Array<{ id: string; enabled: boolean; priority: number }>; methods: string[]; feePercent: number; feeFixedMinor: number; taxRatePercent: number } | null>(null);
  if (providers.error) return <ErrorState error={providers.error} onRetry={providers.reload} />; if (!providers.data || !cfg.data) return null;
  const p = draft ?? cfg.data.payments; const setProv = (id: string, patch: Partial<{ enabled: boolean; priority: number }>) => { const list = p.providers.some((x) => x.id === id) ? p.providers : [...p.providers, { id, enabled: false, priority: 10 }]; setDraft({ ...p, providers: list.map((x) => (x.id === id ? { ...x, ...patch } : x)) }); };
  const save = async () => { setBusy(true); try { await api.updateAdminConfig({ payments: p }); toast.success('Payment settings saved'); setDraft(null); cfg.reload(); providers.reload(); } catch (e) { toast.error('Could not save', errMsg(e)); } finally { setBusy(false); } };
  const ALL_METHODS = ['card', 'mobile_money', 'bank_transfer', 'crypto', 'wallet', 'voucher'];
  return <div className="stack">
    {!configure && <Alert tone="info">{t('adm.pay.readOnly')}</Alert>}
    <Card><CardHeader title={t('adm.pay.providers')} description={t('adm.pay.providersDesc')} />
      <DataTable<ProviderInfo> rows={providers.data} rowKey={(x) => x.id} columns={[
        { key: 'n', header: 'Provider', render: (x) => <div><div className="strong">{x.name}</div><div className="small muted">{x.implemented ? (x.configured ? 'Credentials configured' : 'Credentials missing — set via environment') : 'Adapter not installed'}</div></div> },
        { key: 'm', header: t('adm.pay.method'), render: (x) => <div className="row-sm wrap">{x.methods.map((m) => <span className="tag" key={m}>{titleCase(m)}</span>)}{!x.methods.length && <span className="muted">—</span>}</div> },
        { key: 'c', header: 'Currencies', render: (x) => <span className="small muted">{x.currencies.slice(0, 5).join(', ')}{x.currencies.length > 5 ? '…' : ''}</span> },
        { key: 'p', header: 'Priority', render: (x) => { const cur = p.providers.find((y) => y.id === x.id); return x.implemented ? <input className="input" style={{ width: 80 }} type="number" min={0} max={100} aria-label={`${x.name} priority`} value={cur?.priority ?? 0} disabled={!configure} onChange={(e) => setProv(x.id, { priority: Number(e.target.value) })} /> : <span className="muted">—</span>; } },
        { key: 'e', header: t('adm.promo.active'), align: 'right', render: (x) => x.implemented ? <Switch label={`Enable ${x.name}`} checked={!!p.providers.find((y) => y.id === x.id)?.enabled} disabled={!configure || !x.configured} onChange={(v) => setProv(x.id, { enabled: v })} /> : <Badge plain>Planned</Badge> }]} /></Card>
    <Card><CardHeader title={t('adm.pay.methodsTitle')} description={t('adm.pay.methodsDesc')} /><div className="card-body grid grid-3">{ALL_METHODS.map((m) => <Checkbox key={m} checked={p.methods.includes(m)} onChange={(v) => configure && setDraft({ ...p, methods: v ? [...p.methods, m] : p.methods.filter((x) => x !== m) })}>{titleCase(m)}</Checkbox>)}</div></Card>
    <Card><CardHeader title={t('adm.pay.feesTitle')} description={t('adm.pay.feesDesc')} /><div className="card-body grid grid-3">
      <TextField label="Processing fee (%)" type="number" step="0.1" min={0} value={p.feePercent} disabled={!configure} onChange={(e) => setDraft({ ...p, feePercent: Number(e.target.value) })} /><TextField label="Fixed fee (minor units)" type="number" min={0} value={p.feeFixedMinor} disabled={!configure} onChange={(e) => setDraft({ ...p, feeFixedMinor: Number(e.target.value) })} /><TextField label="Tax rate (%)" type="number" step="0.1" min={0} value={p.taxRatePercent} disabled={!configure} onChange={(e) => setDraft({ ...p, taxRatePercent: Number(e.target.value) })} /></div></Card>
    {configure && draft && <div className="row" style={{ justifyContent: 'flex-end' }}><Button onClick={() => setDraft(null)}>{t('adm.pay.discard')}</Button><Button variant="primary" loading={busy} onClick={save}>{t('adm.pay.saveSettings')}</Button></div>}
  </div>;
}

export function PromotionsPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState<'coupons' | 'vouchers'>('coupons');
  return <div className="stack-lg"><PageHeader title={t('adm.promo.title')} description={t('adm.promo.desc')} />
    <Tabs value={tab} onChange={setTab} tabs={[{ id: 'coupons', label: t('adm.promo.tabCoupons') }, { id: 'vouchers', label: t('adm.promo.tabVouchers') }]} />{tab === 'coupons' ? <Coupons /> : <Vouchers />}</div>;
}

function Coupons() {
  const { can } = useAuth(); const { t } = useI18n(); const toast = useToast(); const { config } = usePlatform(); const list = useAsync(() => api.promotions(), []); const manage = can('promotion.manage');
  const blank = { code: '', label: '', type: 'percent' as 'percent' | 'fixed', value: 10, currency: config.regional.defaultCurrency, minSpendMinor: 0, maxDiscountMinor: null as number | null, expiresAt: '', maxRedemptions: null as number | null, perUserLimit: null as number | null, stackable: false, newCustomersOnly: false, active: true };
  const [f, setF] = useState<(typeof blank & { id?: string }) | null>(null); const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!f) return; setBusy(true);
    try { const body = { code: f.code, label: f.label, type: f.type, value: f.type === 'fixed' ? toMinor(f.value, f.currency) : Math.round(f.value), currency: f.type === 'fixed' ? f.currency : null, minSpendMinor: f.minSpendMinor, maxDiscountMinor: f.maxDiscountMinor, expiresAt: f.expiresAt ? new Date(f.expiresAt).toISOString() : null, maxRedemptions: f.maxRedemptions, perUserLimit: f.perUserLimit, stackable: f.stackable, newCustomersOnly: f.newCustomersOnly, active: f.active };
      await api.savePromotion(body, f.id); toast.success(f.id ? 'Coupon updated' : 'Coupon created'); setF(null); list.reload(); } catch (e) { toast.error('Could not save coupon', errMsg(e)); } finally { setBusy(false); }
  };
  const toggle = async (p: PromotionDto) => { try { await api.savePromotion({ code: p.code, active: !p.active }, p.id); list.reload(); } catch (e) { toast.error('Could not update', errMsg(e)); } };
  const editRow = (p: PromotionDto) => setF({
    id: p.id, code: p.code, label: p.label, type: p.type,
    value: p.type === 'fixed' ? fromMinor(p.value, p.currency ?? config.regional.defaultCurrency) : p.value,
    currency: p.currency ?? config.regional.defaultCurrency, minSpendMinor: p.minSpendMinor, maxDiscountMinor: p.maxDiscountMinor,
    expiresAt: p.expiresAt ? p.expiresAt.slice(0, 10) : '', maxRedemptions: p.maxRedemptions, perUserLimit: p.perUserLimit,
    stackable: p.stackable, newCustomersOnly: p.newCustomersOnly, active: p.active,
  });
  return <Card><CardHeader title={t('adm.promo.couponsTitle')} actions={manage && <Button variant="primary" size="sm" onClick={() => setF(blank)}><Plus size={14} />{t('adm.promo.newCoupon')}</Button>} />
    {list.error ? <div className="card-body"><ErrorState error={list.error} onRetry={list.reload} /></div> : <DataTable<PromotionDto> rows={list.data ?? []} rowKey={(p) => p.id} onRowClick={manage ? editRow : undefined} empty={<EmptyState icon={<BadgePercent size={20} />} title={t('adm.promo.noCoupons')} />}
      columns={[{ key: 'c', header: t('adm.promo.code'), render: (p) => <div><code>{p.code}</code><div className="small muted">{p.label}</div></div> }, { key: 'v', header: t('adm.promo.discount'), render: (p) => p.type === 'percent' ? `${p.value}%` : formatMoney(p.value, p.currency ?? 'USD') },
        { key: 'r', header: t('adm.promo.rules'), render: (p) => <div className="row-sm wrap">{p.minSpendMinor > 0 && <span className="tag">Min {formatMoney(p.minSpendMinor, p.currency ?? 'USD')}</span>}{p.newCustomersOnly && <span className="tag">First order</span>}{p.perUserLimit && <span className="tag">{p.perUserLimit}/user</span>}{p.stackable && <span className="tag">Stackable</span>}</div> },
        { key: 'u', header: t('adm.promo.used'), render: (p) => `${p.redemptions}${p.maxRedemptions ? ` / ${p.maxRedemptions}` : ''}` }, { key: 'x', header: t('adm.promo.expires'), render: (p) => <span className="muted">{p.expiresAt ? formatDate(p.expiresAt) : 'Never'}</span> },
        { key: 'a', header: t('adm.promo.active'), align: 'right', render: (p) => <span onClick={(e) => e.stopPropagation()}><Switch label={`Toggle ${p.code}`} checked={p.active} disabled={!manage} onChange={() => toggle(p)} /></span> }]} />}
    <Modal open={!!f} onClose={() => setF(null)} size="lg" title={f?.id ? `Edit coupon ${f.code}` : t('adm.promo.newCoupon')} footer={<><Button onClick={() => setF(null)}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!f || f.code.length < 3} onClick={save}>{f?.id ? t('adm.tple.saveChanges') : t('adm.promo.newCoupon')}</Button></>}>
      {f && <div className="stack"><div className="grid grid-2"><TextField label={t('adm.promo.code')} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="SUMMER20" /><TextField label="Label" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
        <div className="grid grid-3"><SelectField label={t('adm.promo.type')} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as 'percent' | 'fixed' })}><option value="percent">Percentage</option><option value="fixed">Fixed amount</option></SelectField><TextField label={f.type === 'percent' ? 'Percent off' : 'Amount off'} type="number" min={f.type === 'percent' ? 1 : minorFactor(f.currency) === 1 ? 1 : 0.01} step={f.type === 'percent' ? 1 : minorFactor(f.currency) === 1 ? 1 : 0.01} value={f.value} onChange={(e) => setF({ ...f, value: Number(e.target.value) })} />
          {f.type === 'fixed' ? <SelectField label="Currency" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{config.regional.currencies.map((c) => <option key={c}>{c}</option>)}</SelectField> : <TextField label="Max discount (minor units)" type="number" min={1} value={f.maxDiscountMinor ?? ''} onChange={(e) => setF({ ...f, maxDiscountMinor: e.target.value ? Number(e.target.value) : null })} />}</div>
        <div className="grid grid-3"><TextField label="Minimum spend (minor units)" type="number" min={0} value={f.minSpendMinor} onChange={(e) => setF({ ...f, minSpendMinor: Number(e.target.value) })} /><TextField label="Total redemptions" type="number" min={1} value={f.maxRedemptions ?? ''} onChange={(e) => setF({ ...f, maxRedemptions: e.target.value ? Number(e.target.value) : null })} placeholder="Unlimited" /><TextField label="Per customer" type="number" min={1} value={f.perUserLimit ?? ''} onChange={(e) => setF({ ...f, perUserLimit: e.target.value ? Number(e.target.value) : null })} placeholder="Unlimited" /></div>
        <TextField label={t('adm.promo.expires')} type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /><div className="row"><Checkbox checked={f.newCustomersOnly} onChange={(v) => setF({ ...f, newCustomersOnly: v })}>First orders only</Checkbox><Checkbox checked={f.stackable} onChange={(v) => setF({ ...f, stackable: v })}>Can be combined with other offers</Checkbox></div></div>}
    </Modal></Card>;
}

function Vouchers() {
  const { can } = useAuth(); const { t } = useI18n(); const toast = useToast(); const { config } = usePlatform(); const list = useAsync(() => api.vouchers(), []); const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ kind: 'gift' as 'gift' | 'credit', currency: config.regional.defaultCurrency, amount: '50', ownerEmail: '', code: '' });
  const issue = async () => { setBusy(true); try { const v = await api.createVoucher({ kind: f.kind, currency: f.currency, amountMinor: toMinor(f.amount, f.currency), ownerEmail: f.kind === 'credit' ? f.ownerEmail : undefined, code: f.code || undefined }); toast.success('Issued', `Code ${v.code}`); setOpen(false); list.reload(); } catch (e) { toast.error('Could not issue', errMsg(e)); } finally { setBusy(false); } };
  return <Card><CardHeader title={t('adm.promo.vouchersTitle')} actions={can('promotion.manage') && <Button variant="primary" size="sm" onClick={() => setOpen(true)}><Plus size={14} />{t('adm.promo.issue')}</Button>} />
    {list.error ? <div className="card-body"><ErrorState error={list.error} onRetry={list.reload} /></div> : <DataTable<VoucherDto> rows={list.data ?? []} rowKey={(v) => v.id} empty={<EmptyState title={t('adm.promo.noVouchers')} />}
      columns={[{ key: 'c', header: t('adm.promo.code'), render: (v) => <code>{v.code}</code> }, { key: 'k', header: t('adm.promo.type'), render: (v) => <Badge tone={v.kind === 'credit' ? 'info' : 'primary'} plain>{v.kind === 'credit' ? 'Store credit' : 'Gift voucher'}</Badge> }, { key: 'o', header: t('adm.promo.owner'), render: (v) => v.ownerEmail ?? <span className="muted">Anyone with the code</span> },
        { key: 'b', header: t('adm.promo.balance'), align: 'right', render: (v) => <span><span className="strong">{formatMoney(v.balanceMinor, v.currency)}</span><span className="muted"> / {formatMoney(v.initialMinor, v.currency)}</span></span> }, { key: 's', header: t('adm.pay.status'), render: (v) => <StatusBadge status={v.status} /> }, { key: 'd', header: t('adm.promo.issued'), render: (v) => <span className="muted">{relativeTime(v.createdAt)}</span> }]} />}
    <Modal open={open} onClose={() => setOpen(false)} title={t('adm.promo.vouchersTitle')} footer={<><Button onClick={() => setOpen(false)}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!f.amount || (f.kind === 'credit' && !f.ownerEmail)} onClick={issue}>{t('adm.promo.issue')}</Button></>}>
      <div className="stack"><SelectField label={t('adm.promo.type')} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'gift' | 'credit' })}><option value="gift">Gift voucher (redeemable by code)</option><option value="credit">Store credit (tied to a customer)</option></SelectField>
        <div className="grid grid-2"><TextField label={t('adm.pay.amount')} type="number" min={minorFactor(f.currency) === 1 ? '1' : '0.01'} step={minorFactor(f.currency) === 1 ? '1' : '0.01'} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /><SelectField label="Currency" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{config.regional.currencies.map((c) => <option key={c}>{c}</option>)}</SelectField></div>
        {f.kind === 'credit' ? <TextField label="Customer email" type="email" value={f.ownerEmail} onChange={(e) => setF({ ...f, ownerEmail: e.target.value })} /> : <TextField label="Custom code (optional)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} help="Leave blank to generate one." />}</div></Modal></Card>;
}
