import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, CreditCard, FlaskConical, Plus, Printer, Receipt as ReceiptIcon, Tag, Wallet, XCircle } from 'lucide-react';
import { formatDate, formatMoney, titleCase, toMinor } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { Quote, TransactionDto } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, DataTable, EmptyState, ErrorState, PageHeader, PageLoading, Spinner, StatusBadge, TemplateThumb, useAsync, useI18n, useToast } from '@solucien/ui';
import { COMPANY_INFO } from '@solucien/config';
import { ApiError } from '@solucien/api-client';
import { api, errMsg } from '../api';
import { usePlatform } from '../platform';
import { PaymentCardVisual, formatCardInput } from '../components/PaymentCardVisual';

const TOPUP_PRESETS = ['25', '50', '100', '250'];

export function BillingPage() {
  const [sp] = useSearchParams();
  const orderId = sp.get('order');
  const { config } = usePlatform();
  const { user } = useAuth();
  const { t } = useI18n();
  const tx = useAsync(() => api.myTransactions(), []);
  const bal = useAsync(() => api.paymentBalance(), []);
  const [tick, setTick] = useState(0);
  const order = tx.data?.find((x) => x.orderId === orderId);
  useEffect(() => {
    if (order?.status === 'pending' && tick < 8) {
      const tm = setTimeout(() => { tx.reload(); setTick((n) => n + 1); }, 1500);
      return () => clearTimeout(tm);
    }
  }, [order?.status, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  if (tx.error) return <div className="container page"><ErrorState error={tx.error} onRetry={tx.reload} /></div>;
  if (tx.loading && !tx.data) return <div className="container page"><PageLoading /></div>;
  const balText = bal.data?.length ? bal.data.map((b) => formatMoney(b.balanceMinor, b.currency)).join(' · ') : formatMoney(0, config.regional.defaultCurrency);
  return (
    <div className="container page"><div className="stack-lg">
      <PageHeader title={t('bill.title')} description={t('bill.desc')} actions={<Link className="btn btn-primary" to="/checkout?topup=1"><Plus size={16} />{t('bill.addCredit')}</Link>} />
      {order?.status === 'succeeded' && <Alert tone="success" title={t('bill.received')} action={<Link className="btn btn-secondary btn-sm" to={`/receipts/${order.orderId}`}>{t('bill.receipt')}</Link>}>{t('bill.receivedBody')}</Alert>}
      {order?.status === 'failed' && <Alert tone="danger" title={t('bill.failedTitle')}>{order.failureReason ?? 'Your payment was declined.'} You have not been charged.</Alert>}
      {order?.status === 'pending' && <Alert tone="info" title={t('bill.pendingTitle')}><span className="row-sm"><Spinner />{t('bill.pendingBody')}</span></Alert>}
      <div className="billing-balance-grid">
        <div>
          <PaymentCardVisual holder={user?.name ?? 'Account'} number="" expiry="CREDIT" subtitle="BALANCE" variant="obsidian" />
        </div>
        <div className="card card-pad">
          <div className="stack-sm">
            <span className="small muted mono" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>{t('bill.creditLabel')}</span>
            <div className="price">{balText}</div>
            <p className="small text-2">{t('bill.creditNote')}</p>
            <div className="row-sm" style={{ marginTop: 6 }}><Link className="btn btn-secondary btn-sm" to="/checkout?topup=1"><Plus size={14} />{t('bill.topUp')}</Link></div>
          </div>
        </div>
      </div>
      <Card><CardHeader title={t('bill.history')} />
        <DataTable<TransactionDto> rows={tx.data ?? []} rowKey={(x) => x.id} empty={<EmptyState icon={<CreditCard size={20} />} title={t('bill.emptyTitle')} description={t('bill.emptyDesc')} />}
          columns={[
            { key: 'd', header: t('bill.date'), render: (x) => <span className="nowrap">{formatDate(x.createdAt, true)}</span> },
            { key: 'm', header: t('bill.method'), render: (x) => titleCase(x.method) },
            { key: 'a', header: t('bill.amount'), align: 'right', render: (x) => <div><span className="strong">{formatMoney(x.amountMinor, x.currency)}</span>{x.refundedMinor > 0 && <div className="small muted">{formatMoney(x.refundedMinor, x.currency)} refunded</div>}</div> },
            { key: 's', header: t('bill.status'), render: (x) => <StatusBadge status={x.status} /> },
            { key: 'r', header: '', align: 'right', render: (x) => ['succeeded', 'partially_refunded', 'refunded'].includes(x.status) ? <Link className="btn btn-ghost btn-sm" to={`/receipts/${x.orderId}`}><ReceiptIcon size={14} />{t('bill.receipt')}</Link> : null },
          ]} />
      </Card>
    </div></div>
  );
}

export function CheckoutPage() {
  const [sp] = useSearchParams();
  const slug = sp.get('template');
  const topup = sp.get('topup');
  const { config } = usePlatform();
  const { user } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const nav = useNavigate();
  const tpl = useAsync(() => (slug ? api.template(slug) : Promise.resolve(null)), [slug]);
  const bal = useAsync(() => api.paymentBalance(), []);
  const [amount, setAmount] = useState('50');
  const [promo, setPromo] = useState('');
  const [voucher, setVoucher] = useState('');
  const [useCredit, setUseCredit] = useState(false);
  const [method, setMethod] = useState('');
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const currency = tpl.data?.currency ?? config.regional.defaultCurrency;
  const key = useRef<string | null>(null);
  const lines = slug ? (tpl.data ? [{ type: 'template' as const, templateId: tpl.data.id, quantity: 1 }] : []) : [{ type: 'credit' as const, amountMinor: toMinor(amount, currency), quantity: 1 }];
  const methods = useAsync(() => api.paymentMethods(currency), [currency]);
  const lineKey = JSON.stringify(lines);

  useEffect(() => {
    const minor = toMinor(amount, currency);
    if (!lines.length || (!slug && (!Number.isFinite(minor) || minor < 500))) { setQuote(null); return; }
    const tm = setTimeout(() => {
      api.quote({ lines, currency, promoCode: promo || undefined, voucherCode: voucher || undefined, useCredit })
        .then((q) => { setQuote(q); setErr(null); })
        .catch((e) => { setQuote(null); setErr(errMsg(e)); });
    }, 300);
    return () => clearTimeout(tm);
  }, [lineKey, currency, promo, voucher, useCredit]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!method && methods.data?.length) setMethod(methods.data[0]!.id);
  }, [methods.data, method]);

  if (!slug && !topup) return <div className="container page"><Alert tone="info" title="Nothing to check out">Pick a template or <Link to="/checkout?topup=1">add account credit</Link>.</Alert></div>;
  if (slug && tpl.loading) return <div className="container page"><PageLoading /></div>;
  if (slug && tpl.error) return <div className="container page"><ErrorState error={tpl.error} /></div>;
  if (slug && tpl.data?.entitled) return <div className="container page"><Alert tone="success" title="You already own this template" action={<Link className="btn btn-primary btn-sm" to={`/templates/${slug}/start`}>Create project</Link>}>Go ahead and start a project with it.</Alert></div>;

  const creditMinor = bal.data?.find((b) => b.currency === currency)?.balanceMinor ?? 0;
  const free = quote && quote.totalMinor === 0;
  const selectedMethodObj = methods.data?.find((m) => m.id === method);
  const cardVariant = method === 'mobile_money' ? 'emerald' : method === 'bank_transfer' ? 'obsidian' : 'obsidian';
  const cardLabel = selectedMethodObj ? selectedMethodObj.label.toUpperCase() : 'CARD';

  const pay = async () => {
    if (!key.current) key.current = crypto.randomUUID();
    setBusy(true);
    setErr(null);
    try {
      const r = await api.checkout({ lines, currency, method: method || 'card', promoCode: promo || undefined, voucherCode: voucher || undefined, useCredit }, key.current);
      if (r.redirectUrl) {
        try {
          const u = new URL(r.redirectUrl, location.origin);
          if (u.origin === location.origin) { nav(u.pathname + u.search); return; }
          const safeRemote = u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'));
          if (!safeRemote) throw new Error('Blocked unsafe redirect URL');
          location.assign(u.toString());
        } catch {
          key.current = null;
          setErr('Could not open the payment provider page safely.');
        }
        return;
      }
      if (r.status === 'failed') {
        key.current = null;
        setErr(r.transaction?.failureReason ?? 'Your payment was declined.');
        return;
      }
      if (r.status === 'pending') {
        toast.info('Payment pending', 'Follow the confirmation updates on your billing page.');
      }
      nav(`/billing?order=${r.orderId}`);
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) key.current = null;
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pay-stage">
      <div className="container">
        <div className="pay-steps" aria-label="Checkout progress">
          <span className="done">{slug ? t('bill.stepTemplate') : t('bill.stepCredit')}</span>
          <span className="done">{t('bill.stepSummary')}</span>
          <span className="active">{t('bill.stepPayment')}</span>
        </div>

        <div className="pay-v6-grid">
          <div>
            <PaymentCardVisual
              holder={user?.name ?? 'Customer'}
              number=""
              expiry={slug ? 'ONE-OFF' : 'TOP-UP'}
              subtitle={cardLabel.slice(0, 12)}
              variant={cardVariant}
            />

            {tpl.data && (
              <div className="pay-tpl-mini">
                <div className="pay-tpl-mini-thumb">
                  <TemplateThumb style={tpl.data.thumbnailStyle} accent={tpl.data.accent} src={api.assetUrl(tpl.data.thumbnailAssetId)} alt="" />
                </div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="strong small truncate">{tpl.data.name}</div>
                  <div className="small muted">{tpl.data.category}{tpl.data.versionInfo ? ` · v${tpl.data.versionInfo.version}` : ''}</div>
                </div>
              </div>
            )}

            <div className="pay-summary">
              {quote ? (
                <>
                  {quote.lines.map((l, i) => (
                    <div className="pay-sum-line" key={i}>
                      <span>{l.label}</span>
                      <span>{formatMoney(l.amountMinor * l.quantity, currency)}</span>
                    </div>
                  ))}
                  {quote.discountMinor > 0 && <div className="pay-sum-line" style={{ color: 'var(--success)' }}><span>{t('bill.discount')}</span><span>−{formatMoney(quote.discountMinor, currency)}</span></div>}
                  {quote.feeMinor > 0 && <div className="pay-sum-line"><span>{t('bill.fee')}</span><span>{formatMoney(quote.feeMinor, currency)}</span></div>}
                  {quote.taxMinor > 0 && <div className="pay-sum-line"><span>{t('bill.tax')}</span><span>{formatMoney(quote.taxMinor, currency)}</span></div>}
                  {quote.voucherMinor > 0 && <div className="pay-sum-line" style={{ color: 'var(--success)' }}><span>{t('bill.voucherCredit')}</span><span>−{formatMoney(quote.voucherMinor, currency)}</span></div>}
                  <div className="pay-sum-total">
                    <span>{t('bill.total')}</span>
                    <strong>{formatMoney(quote.totalMinor, currency)}</strong>
                  </div>
                </>
              ) : (
                <p className="small muted" style={{ marginTop: 8 }}>{t('bill.enterAmount')}</p>
              )}
            </div>
          </div>

          <div>
            <h1 className="pay-form-title">{free ? t('bill.completeOrder') : slug ? `${t('bill.payBy')} ${selectedMethodObj?.label.toLowerCase() ?? 'card'}` : t('bill.addCreditTitle')}</h1>

            {!free && !methods.loading && (methods.data?.length ?? 0) > 0 && (
              <div className="pay-method-pills" role="radiogroup" aria-label={t('bill.method')}>
                {methods.data!.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={method === m.id}
                    className={`pay-method-pill${method === m.id ? ' active' : ''}`}
                    onClick={() => setMethod(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
            {!free && methods.loading && <div style={{ marginBottom: 14 }}><Spinner /></div>}
            {!free && !methods.loading && !(methods.data?.length) && (
              <div style={{ marginBottom: 14 }}><Alert tone="warning">{t('bill.noMethods')}</Alert></div>
            )}

            {!slug && (
              <div className="topup-pills" role="group" aria-label="Preset amounts">
                {TOPUP_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={amount === preset}
                    className={`pay-method-pill${amount === preset ? ' active' : ''}`}
                    onClick={() => setAmount(preset)}
                  >
                    {formatMoney(toMinor(preset, currency), currency)}
                  </button>
                ))}
              </div>
            )}

            {err && <div style={{ marginBottom: 14 }}><Alert tone="danger">{err}</Alert></div>}

            <div className="pay-sheet">
              {!slug && (
                <div className="pay-field-row">
                  <label htmlFor="pay-amount">{t('bill.amount')} ({currency})</label>
                  <input id="pay-amount" type="number" min="5" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="50" />
                </div>
              )}
              <div className="pay-field-row">
                <label htmlFor="pay-promo">{t('bill.promoCode')}</label>
                <input id="pay-promo" value={promo} onChange={(e) => setPromo(e.target.value.trim())} placeholder={t('bill.promoPlaceholder')} />
                {quote?.promoCode && <Badge tone="success"><Tag size={11} style={{ marginRight: 3 }} />{quote.promoCode}</Badge>}
              </div>
              {quote?.promoError && <div className="pay-field-err">{quote.promoError}</div>}
              <div className="pay-field-row">
                <label htmlFor="pay-voucher">{t('bill.voucher')}</label>
                <input id="pay-voucher" value={voucher} onChange={(e) => setVoucher(e.target.value.trim())} placeholder={t('bill.voucherPlaceholder')} />
              </div>
              {quote?.voucherError && <div className="pay-field-err">{quote.voucherError}</div>}
              {creditMinor > 0 && (
                <div className="pay-field-row">
                  <Checkbox checked={useCredit} onChange={setUseCredit}>
                    <span className="row-sm small"><Wallet size={14} />{t('bill.useCredit')} ({formatMoney(creditMinor, currency)})</span>
                  </Checkbox>
                </div>
              )}
            </div>

            {selectedMethodObj?.description && !free && (
              <p className="small muted" style={{ marginTop: 10 }}>{selectedMethodObj.description}</p>
            )}

            <button
              type="button"
              className="pay-submit-btn"
              disabled={busy || !quote || (!free && !method)}
              onClick={pay}
            >
              {busy ? <Spinner /> : free ? t('bill.completeOrder') : quote ? `${t('bill.pay')} ${formatMoney(quote.totalMinor, currency)}` : t('bill.pay')}
            </button>

            {config.paymentsSandbox && (
              <p className="small muted row-sm" style={{ marginTop: 12, justifyContent: 'center' }}>
                <FlaskConical size={13} />{t('bill.testMode')}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const TEST_CARDS = {
  visa: { label: 'Visa', holder: 'Alex Morgan', number: '4242 4242 4242 4242', exp: '12 / 29', cvc: '424', outcome: 'success' as const },
  mastercard: { label: 'Mastercard', holder: 'Alex Morgan', number: '5555 5555 5555 4444', exp: '08 / 28', cvc: '888', outcome: 'success' as const },
  amex: { label: 'Amex', holder: 'Alex Morgan', number: '3782 822463 10005', exp: '05 / 29', cvc: '1005', outcome: 'success' as const },
  declined: { label: 'Declined', holder: 'Alex Morgan', number: '4000 0000 0000 0002', exp: '01 / 28', cvc: '000', outcome: 'failure' as const },
};

export function SandboxPayPage() {
  const { ref = '' } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { t } = useI18n();
  const { data, error, loading } = useAsync(() => api.sandboxSession(ref), [ref]);
  const [busy, setBusy] = useState<'success' | 'failure' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [holder, setHolder] = useState(user?.name ?? 'Alex Morgan');
  const [cardNum, setCardNum] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [cvcFocused, setCvcFocused] = useState(false);
  const [preset, setPreset] = useState<keyof typeof TEST_CARDS | null>(null);

  if (loading) return <div className="container page"><PageLoading /></div>;
  if (error || !data) return <div className="container page"><ErrorState error={error ?? new Error('Session not found')} /></div>;

  const done = async (outcome: 'success' | 'failure') => {
    setBusy(outcome);
    setErr(null);
    try {
      const r = await api.sandboxComplete(ref, outcome);
      nav(`/billing?order=${r.orderId || sp.get('order') || ''}`);
    } catch (e) {
      setErr(errMsg(e));
      setBusy(null);
    }
  };

  const applyPreset = (k: keyof typeof TEST_CARDS) => {
    const p = TEST_CARDS[k];
    setPreset(k);
    setHolder(p.holder);
    setCardNum(p.number);
    setExpiry(p.exp);
    setCvc(p.cvc);
  };

  const isDeclinedPreset = preset === 'declined';

  return (
    <div className="pay-stage">
      <div className="container">
        <div className="pay-steps" aria-label="Checkout progress">
          <span className="done">{t('bill.stepOrder')}</span>
          <span className="done">{t('bill.stepSummary')}</span>
          <span className="active">{t('bill.stepPayment')}</span>
        </div>

        <div className="pay-v6-grid">
          <div>
            <PaymentCardVisual
              holder={holder || 'Cardholder'}
              number={cardNum}
              expiry={expiry.replace(/\s+/g, '') || '00/00'}
              cvc={cvc}
              flipped={cvcFocused}
              variant={isDeclinedPreset ? 'crimson' : data.method === 'mobile_money' ? 'emerald' : 'obsidian'}
            />
            <div className="pay-summary">
              <div className="pay-sum-line"><span>{t('bill.method')}</span><span>{titleCase(data.method)}</span></div>
              <div className="pay-sum-line"><span>Mode</span><span>Sandbox simulation</span></div>
              <div className="pay-sum-total">
                <span>{t('bill.total')}</span>
                <strong>{formatMoney(data.amountMinor, data.currency)}</strong>
              </div>
            </div>
          </div>

          <div>
            <h1 className="pay-form-title">{t('bill.payBy')} {titleCase(data.method).toLowerCase()}</h1>
            {err && <div style={{ marginBottom: 14 }}><Alert tone="danger">{err}</Alert></div>}

            {data.status !== 'pending' ? (
              <Alert tone="info" title={`This payment is already ${data.status}`} action={<Link className="btn btn-secondary btn-sm" to="/billing">{t('bill.title')}</Link>} />
            ) : (
              <>
                <div className="pay-sheet">
                  <div className="pay-field-row">
                    <label htmlFor="sb-name">{t('bill.cardName')}</label>
                    <input id="sb-name" value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Alex Morgan" autoComplete="off" />
                  </div>
                  <div className="pay-field-row">
                    <label htmlFor="sb-num">{t('bill.cardNumber')}</label>
                    <input id="sb-num" inputMode="numeric" value={cardNum} onChange={(e) => setCardNum(formatCardInput(e.target.value))} placeholder="0000 0000 0000 0000" autoComplete="off" />
                  </div>
                  <div className="pay-field-split">
                    <div>
                      <label htmlFor="sb-exp">{t('bill.expires')}</label>
                      <input id="sb-exp" value={expiry} maxLength={7} onChange={(e) => {
                        const d = e.target.value.replace(/\D/g, '').slice(0, 4);
                        setExpiry(d.length > 2 ? `${d.slice(0, 2)} / ${d.slice(2)}` : d);
                      }} placeholder="MM / YY" autoComplete="off" />
                    </div>
                    <div>
                      <label htmlFor="sb-cvc">{t('bill.cvc')}</label>
                      <input
                        id="sb-cvc"
                        inputMode="numeric"
                        maxLength={4}
                        value={cvc}
                        onFocus={() => setCvcFocused(true)}
                        onBlur={() => setCvcFocused(false)}
                        onChange={(e) => setCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="000"
                        autoComplete="off"
                      />
                    </div>
                  </div>
                </div>

                <p className="small muted row-sm" style={{ marginTop: 10 }}>
                  <FlaskConical size={13} />{t('bill.simNote')}
                </p>

                <button type="button" className="pay-submit-btn" disabled={!!busy} onClick={() => done('success')}>
                  {busy === 'success' ? <Spinner /> : <><CheckCircle2 size={16} />{t('bill.simSuccess')}</>}
                </button>
                <button type="button" className="pay-alt-btn" disabled={!!busy} onClick={() => done('failure')}>
                  {busy === 'failure' ? <Spinner /> : <><XCircle size={15} />{t('bill.simDeclined')}</>}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="pay-try-row">
          <span>{t('bill.tryWith')}</span>
          {(Object.keys(TEST_CARDS) as Array<keyof typeof TEST_CARDS>).map((k) => (
            <button key={k} type="button" aria-pressed={preset === k} onClick={() => applyPreset(k)}>{TEST_CARDS[k].label}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ReceiptPage() {
  const { orderId = '' } = useParams();
  const { t } = useI18n();
  const { data: r, error, loading } = useAsync(() => api.receipt(orderId), [orderId]);
  if (loading) return <div className="container page"><PageLoading /></div>;
  if (error) return <div className="container page"><ErrorState error={error} /></div>;
  if (!r) return null;
  const row = (l: string, v: number, sign = '') => (v ? <div className="sum-row"><span>{l}</span><span>{sign}{formatMoney(v, r.currency)}</span></div> : null);
  return (
    <div className="container page">
      <div className="no-print row-between" style={{ maxWidth: 720, margin: '0 auto 16px' }}><Link to="/billing" className="small">← {t('bill.title')}</Link><Button onClick={() => window.print()}><Printer size={14} />{t('bill.print')}</Button></div>
      <div className="receipt stack-lg">
        <div className="row-between"><div><h2>{t('bill.receipt')}</h2><div className="muted small">{r.number}</div></div><div className="right small"><div className="strong">{COMPANY_INFO.legalName}</div><div className="muted">Reg. {COMPANY_INFO.registrationNumber}</div><div className="muted">{COMPANY_INFO.addressLines[0]}, Pretoria, 0181</div><div className="muted">{COMPANY_INFO.email} · {COMPANY_INFO.phone}</div></div></div>
        <div className="grid grid-2 small"><div><div className="muted">{t('bill.billedTo')}</div><div className="strong">{r.customer.name}</div><div>{r.customer.email}</div></div><div><div className="muted">{t('bill.issued')}</div><div className="strong">{formatDate(r.issuedAt, true)}</div><div className="muted">{r.method ? titleCase(r.method) : 'balance'}</div></div></div>
        <div className="stack-sm">{r.lines.map((l, i) => <div className="sum-row" key={i}><span>{l.label}</span><span>{formatMoney(l.amountMinor * l.quantity, r.currency)}</span></div>)}<hr className="divider" />{row(t('bill.subtotal'), r.subtotalMinor)}{row(t('bill.discount'), r.discountMinor, '−')}{row(t('bill.fee'), r.feeMinor)}{row(t('bill.tax'), r.taxMinor)}{row(t('bill.voucherCredit'), r.voucherMinor, '−')}<div className="sum-row total"><span>{t('bill.totalPaid')}</span><span>{formatMoney(r.totalMinor, r.currency)}</span></div></div>
      </div>
    </div>
  );
}
