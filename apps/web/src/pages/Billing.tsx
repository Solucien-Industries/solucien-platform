import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, CreditCard, FlaskConical, Plus, Printer, Receipt as ReceiptIcon, Tag, Wallet, XCircle } from 'lucide-react';
import { formatDate, formatMoney, titleCase, toMinor } from '@solucien/utils';
import type { Quote, TransactionDto } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, DataTable, EmptyState, ErrorState, PageHeader, PageLoading, Spinner, Stat, StatusBadge, TextField, useAsync, useToast, Checkbox } from '@solucien/ui';
import { COMPANY_INFO } from '@solucien/config';
import { ApiError } from '@solucien/api-client';
import { api, errMsg } from '../api';
import { usePlatform } from '../platform';

export function BillingPage() {
  const [sp] = useSearchParams(); const orderId = sp.get('order'); const { config } = usePlatform(); const tx = useAsync(() => api.myTransactions(), []); const bal = useAsync(() => api.paymentBalance(), []);
  const [tick, setTick] = useState(0); const order = tx.data?.find((t) => t.orderId === orderId);
  useEffect(() => { if (order?.status === 'pending' && tick < 8) { const t = setTimeout(() => { tx.reload(); setTick((n) => n + 1); }, 1500); return () => clearTimeout(t); } }, [order?.status, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  if (tx.error) return <div className="container page"><ErrorState error={tx.error} onRetry={tx.reload} /></div>; if (tx.loading && !tx.data) return <div className="container page"><PageLoading /></div>;
  return <div className="container page"><div className="stack-lg"><PageHeader title="Billing" description="Your balance, payments and receipts." actions={<Link className="btn btn-primary" to="/checkout?topup=1"><Plus size={16} />Add credit</Link>} />
    {order?.status === 'succeeded' && <Alert tone="success" title="Payment received" action={<Link className="btn btn-secondary btn-sm" to={`/receipts/${order.orderId}`}>View receipt</Link>}>Thank you — your purchase is complete.</Alert>}
    {order?.status === 'failed' && <Alert tone="danger" title="Payment didn’t go through">{order.failureReason ?? 'Your payment was declined.'} You have not been charged.</Alert>}
    {order?.status === 'pending' && <Alert tone="info" title="Confirming your payment"><span className="row-sm"><Spinner />This usually takes a few seconds.</span></Alert>}
    <div className="grid grid-3"><Stat label="Store credit" value={bal.data?.length ? bal.data.map((b) => formatMoney(b.balanceMinor, b.currency)).join(' · ') : formatMoney(0, config.regional.defaultCurrency)} sub="Applied automatically at checkout when you choose" /></div>
    <Card><CardHeader title="Payment history" /><DataTable<TransactionDto> rows={tx.data ?? []} rowKey={(t) => t.id} empty={<EmptyState icon={<CreditCard size={20} />} title="No payments yet" description="Purchases and top-ups will appear here." />}
      columns={[{ key: 'd', header: 'Date', render: (t) => <span className="nowrap">{formatDate(t.createdAt, true)}</span> }, { key: 'm', header: 'Method', render: (t) => titleCase(t.method) }, { key: 'a', header: 'Amount', align: 'right', render: (t) => <div><span className="strong">{formatMoney(t.amountMinor, t.currency)}</span>{t.refundedMinor > 0 && <div className="small muted">{formatMoney(t.refundedMinor, t.currency)} refunded</div>}</div> },
        { key: 's', header: 'Status', render: (t) => <StatusBadge status={t.status} /> }, { key: 'r', header: '', align: 'right', render: (t) => ['succeeded', 'partially_refunded', 'refunded'].includes(t.status) ? <Link className="btn btn-ghost btn-sm" to={`/receipts/${t.orderId}`}><ReceiptIcon size={14} />Receipt</Link> : null }]} /></Card></div></div>;
}

export function CheckoutPage() {
  const [sp] = useSearchParams(); const slug = sp.get('template'); const topup = sp.get('topup'); const { config } = usePlatform(); const toast = useToast(); const nav = useNavigate();
  const tpl = useAsync(() => (slug ? api.template(slug) : Promise.resolve(null)), [slug]); const bal = useAsync(() => api.paymentBalance(), []);
  const [amount, setAmount] = useState('50'); const [promo, setPromo] = useState(''); const [voucher, setVoucher] = useState(''); const [useCredit, setUseCredit] = useState(false); const [method, setMethod] = useState(''); const [busy, setBusy] = useState(false); const [quote, setQuote] = useState<Quote | null>(null); const [err, setErr] = useState<string | null>(null);
  const currency = tpl.data?.currency ?? config.regional.defaultCurrency; const key = useRef<string | null>(null);
  const lines = slug ? (tpl.data ? [{ type: 'template' as const, templateId: tpl.data.id, quantity: 1 }] : []) : [{ type: 'credit' as const, amountMinor: toMinor(amount, currency), quantity: 1 }];
  const methods = useAsync(() => api.paymentMethods(currency), [currency]); const lineKey = JSON.stringify(lines);
  useEffect(() => { const minor = toMinor(amount, currency); if (!lines.length || (!slug && (!Number.isFinite(minor) || minor < 500))) { setQuote(null); return; } const t = setTimeout(() => { api.quote({ lines, currency, promoCode: promo || undefined, voucherCode: voucher || undefined, useCredit }).then((q) => { setQuote(q); setErr(null); }).catch((e) => { setQuote(null); setErr(errMsg(e)); }); }, 300); return () => clearTimeout(t); }, [lineKey, promo, voucher, useCredit, currency]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!method && methods.data?.length) setMethod(methods.data[0]!.id); else if (method && methods.data && !methods.data.some((m) => m.id === method)) setMethod(methods.data[0]?.id ?? ''); }, [methods.data, method]);
  useEffect(() => { key.current = null; }, [lineKey, promo, voucher, useCredit, method, currency]);
  if (!slug && !topup) return <div className="container page"><Alert tone="info">Nothing to check out. <Link to="/billing">Go to billing</Link></Alert></div>;
  if (tpl.loading && slug) return <div className="container page"><PageLoading /></div>; if (tpl.error) return <div className="container page"><ErrorState error={tpl.error} onRetry={tpl.reload} /></div>;
  const pay = async () => {
    setBusy(true); setErr(null); key.current ??= crypto.randomUUID();
    try { const r = await api.checkout({ lines, currency, method: method || 'card', promoCode: promo || undefined, voucherCode: voucher || undefined, useCredit }, key.current); key.current = null;
      if (r.status === 'paid') { toast.success('Payment complete'); nav(slug ? `/templates/${slug}/start` : `/billing?order=${r.orderId}`); } else if (r.status === 'failed') setErr('This payment attempt failed. Change your order or try again.'); else if (r.redirectUrl) window.location.assign(r.redirectUrl); else nav(`/billing?order=${r.orderId}`); }
    catch (e) {
      // Keep the idempotency key on network/5xx errors so retrying never creates a duplicate order.
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) key.current = null;
      setErr(errMsg(e));
    } finally { setBusy(false); }
  };
  const free = quote?.totalMinor === 0; const creditMinor = (bal.data ?? []).filter((b) => b.currency === currency).reduce((s, b) => s + b.balanceMinor, 0);
  return <div className="container page"><div style={{ maxWidth: 900, margin: '0 auto' }} className="stack-lg"><PageHeader title={slug ? 'Checkout' : 'Add account credit'} description={slug ? `One-off purchase of ${tpl.data?.name}.` : 'Credit never expires and can be used on any purchase.'} />
    <div className="checkout-grid">
      <div className="stack">
        {!slug && <Card pad><TextField label={`Amount (${currency})`} type="number" min="5" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} help="Minimum 5.00" /></Card>}
        <Card><CardHeader title="Discounts & credit" /><div className="card-body stack">
          <TextField label="Promo code" value={promo} onChange={(e) => setPromo(e.target.value.trim())} placeholder="Enter code" error={quote?.promoError} />{quote?.promoCode && <Badge tone="success"><Tag size={11} style={{ marginRight: 4 }} />{quote.promoCode} applied</Badge>}
          <TextField label="Gift voucher code" value={voucher} onChange={(e) => setVoucher(e.target.value.trim())} placeholder="Optional" error={quote?.voucherError} />
          {creditMinor > 0 && <Checkbox checked={useCredit} onChange={setUseCredit}><span className="row-sm"><Wallet size={14} />Use my store credit ({formatMoney(creditMinor, currency)})</span></Checkbox>}</div></Card>
        {!free && <Card><CardHeader title="Payment method" /><div className="card-body stack-sm">{methods.loading ? <Spinner /> : methods.data?.length ? methods.data.map((m) => <label key={m.id} className="method"><input type="radio" name="method" checked={method === m.id} onChange={() => setMethod(m.id)} /><div><div className="strong">{m.label}</div><div className="small muted">{m.description}</div></div></label>) : <Alert tone="warning">No payment methods are available for {currency} right now.</Alert>}</div></Card>}
      </div>
      <Card className="card-pad" ><div className="stack"><h3>Order summary</h3>{err && <Alert tone="danger">{err}</Alert>}
        {quote ? <><div className="stack-sm">{quote.lines.map((l, i) => <div className="sum-row" key={i}><span>{l.label}</span><span>{formatMoney(l.amountMinor * l.quantity, currency)}</span></div>)}
          {quote.discountMinor > 0 && <div className="sum-row" style={{ color: 'var(--success)' }}><span>Discount</span><span>−{formatMoney(quote.discountMinor, currency)}</span></div>}{quote.feeMinor > 0 && <div className="sum-row muted"><span>Processing fee</span><span>{formatMoney(quote.feeMinor, currency)}</span></div>}{quote.taxMinor > 0 && <div className="sum-row muted"><span>Tax</span><span>{formatMoney(quote.taxMinor, currency)}</span></div>}{quote.voucherMinor > 0 && <div className="sum-row" style={{ color: 'var(--success)' }}><span>Voucher / credit</span><span>−{formatMoney(quote.voucherMinor, currency)}</span></div>}</div>
          <div className="sum-row total"><span>Total due</span><span>{formatMoney(quote.totalMinor, currency)}</span></div></> : <p className="muted small">Enter an amount to see your total.</p>}
        <Button variant="primary" size="lg" block loading={busy} disabled={!quote || (!free && !method)} onClick={pay}>{free ? 'Complete order' : quote ? `Pay ${formatMoney(quote.totalMinor, currency)}` : 'Pay'}</Button>
        {config.paymentsSandbox && <p className="small muted row-sm"><FlaskConical size={13} />Test mode — no real money moves.</p>}</div></Card>
    </div></div></div>;
}

export function SandboxPayPage() {
  const { ref = '' } = useParams(); const [sp] = useSearchParams(); const nav = useNavigate(); const { data, error, loading } = useAsync(() => api.sandboxSession(ref), [ref]); const [busy, setBusy] = useState<'success' | 'failure' | null>(null); const [err, setErr] = useState<string | null>(null);
  const back = (() => { try { const u = new URL(sp.get('return') ?? '', location.origin); return u.origin === location.origin ? u.pathname + u.search : '/billing'; } catch { return '/billing'; } })();
  const done = async (outcome: 'success' | 'failure') => { setBusy(outcome); setErr(null); try { await api.sandboxComplete(ref, outcome); nav(back, { replace: true }); } catch (e) { setErr(errMsg(e)); setBusy(null); } };
  if (loading) return <div className="container page"><PageLoading /></div>;
  return <div className="container page"><div className="pay-box"><Card pad><div className="stack">
    <div className="row-sm"><FlaskConical size={18} color="var(--warning)" /><strong>Test payment page</strong></div><Alert tone="warning">This simulates a payment provider. No card is charged.</Alert>{(error || err) && <Alert tone="danger">{err ?? error?.message}</Alert>}
    {data && <><div className="sum-row total" style={{ border: 0, paddingTop: 0 }}><span>Amount</span><span>{formatMoney(data.amountMinor, data.currency)}</span></div><p className="small muted">Method: {titleCase(data.method)}</p>
      {data.status !== 'pending' ? <Alert tone="info">This payment is already {data.status}. <Link to="/billing">Back to billing</Link></Alert> : <div className="stack-sm"><Button variant="primary" size="lg" block loading={busy === 'success'} disabled={!!busy} onClick={() => done('success')}><CheckCircle2 size={16} />Simulate successful payment</Button><Button size="lg" block loading={busy === 'failure'} disabled={!!busy} onClick={() => done('failure')}><XCircle size={16} />Simulate declined payment</Button></div>}</>}</div></Card></div></div>;
}

export function ReceiptPage() {
  const { orderId = '' } = useParams(); const { data: r, error, loading } = useAsync(() => api.receipt(orderId), [orderId]);
  if (loading) return <div className="container page"><PageLoading /></div>; if (error) return <div className="container page"><ErrorState error={error} /></div>; if (!r) return null;
  const row = (l: string, v: number, sign = '') => v ? <div className="sum-row"><span>{l}</span><span>{sign}{formatMoney(v, r.currency)}</span></div> : null;
  return <div className="container page"><div className="no-print row-between" style={{ maxWidth: 720, margin: '0 auto 16px' }}><Link to="/billing" className="small">← Billing</Link><Button onClick={() => window.print()}><Printer size={14} />Print / save as PDF</Button></div>
    <div className="receipt stack-lg"><div className="row-between"><div><h2>Receipt</h2><div className="muted small">{r.number}</div></div><div className="right small"><div className="strong">{COMPANY_INFO.legalName}</div><div className="muted">Reg. {COMPANY_INFO.registrationNumber}</div><div className="muted">{COMPANY_INFO.addressLines[0]}, Pretoria, 0181</div><div className="muted">{COMPANY_INFO.email} · {COMPANY_INFO.phone}</div></div></div>
      <div className="grid grid-2 small"><div><div className="muted">Billed to</div><div className="strong">{r.customer.name}</div><div>{r.customer.email}</div></div><div><div className="muted">Issued</div><div className="strong">{formatDate(r.issuedAt, true)}</div><div className="muted">Paid by {r.method ? titleCase(r.method) : 'balance'}</div></div></div>
      <div className="stack-sm">{r.lines.map((l, i) => <div className="sum-row" key={i}><span>{l.label}</span><span>{formatMoney(l.amountMinor * l.quantity, r.currency)}</span></div>)}<hr className="divider" />{row('Subtotal', r.subtotalMinor)}{row('Discount', r.discountMinor, '−')}{row('Processing fee', r.feeMinor)}{row('Tax', r.taxMinor)}{row('Voucher / credit', r.voucherMinor, '−')}<div className="sum-row total"><span>Total paid</span><span>{formatMoney(r.totalMinor, r.currency)}</span></div></div></div></div>;
}
