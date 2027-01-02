import { useState, type FormEvent } from 'react';
import { ArrowUpRight, Mail, MapPin, Phone } from 'lucide-react';
import { COMPANY_INFO } from '@solucien/config';
import { Alert, Badge, Button, Card, CardHeader, SelectField, TextAreaField, TextField, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';

export function CompanyPage() {
  const { t } = useI18n();
  const toast = useToast();
  const [topic, setTopic] = useState('Custom software build');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.submitLead({
        name, email, company, phone,
        message: `[${topic}] ${brief}`.trim(),
      });
      setSent(true);
      setName(''); setEmail(''); setCompany(''); setPhone(''); setBrief('');
      toast.success('Enquiry received', COMPANY_INFO.responseTime);
    } catch (err) {
      toast.error('Could not send request', errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="company-hero">
        <div className="container">
          <div className="hero-eyebrow">{COMPANY_INFO.legalName} · Reg. {COMPANY_INFO.registrationNumber}</div>
          <div className="row-between wrap" style={{ alignItems: 'flex-end', gap: 16 }}>
            <div>
              <h1>{t('co.heroTitle')}</h1>
              <p>{COMPANY_INFO.summary}</p>
            </div>
            <a className="btn btn-secondary" href={COMPANY_INFO.websiteUrl} target="_blank" rel="noreferrer noopener">{t('co.visitSite')}<ArrowUpRight size={14} /></a>
          </div>
        </div>
      </section>
      <div className="container page" style={{ paddingTop: 36 }}><div className="stack-lg">

      <div className="grid grid-3">
        {COMPANY_INFO.services.map((s) => (
          <Card key={s.index} pad><div className="stack-sm">
            <span className="mono small" style={{ color: 'var(--primary-ink)', fontWeight: 600 }}>{s.index}</span>
            <h3>{s.title}</h3>
            <p className="small text-2">{s.description}</p>
          </div></Card>
        ))}
      </div>

      <section className="stack">
        <div><h2>{t('co.products')}</h2><p className="muted small" style={{ marginTop: 4 }}>{t('co.productsSub')}</p></div>
        <div className="grid grid-3">
          {COMPANY_INFO.products.map((p) => (
            <Card key={p.name} pad><div className="stack-sm">
              <div className="row-between"><h3>{p.name}</h3>{p.url && <a className="small row-sm" href={p.url} target="_blank" rel="noreferrer noopener">Learn more<ArrowUpRight size={13} /></a>}</div>
              <p className="small text-2">{p.description}</p>
            </div></Card>
          ))}
        </div>
      </section>

      <section className="stack">
        <div><h2>{t('co.operate')}</h2></div>
        <div className="grid grid-3">
          {COMPANY_INFO.principles.map((p) => (
            <div key={p.label} className="card card-pad"><div className="strong small">{p.label}</div><div className="small muted" style={{ marginTop: 3 }}>{p.detail}</div></div>
          ))}
        </div>
      </section>

      <div className="checkout-grid" id="contact">
        <Card><CardHeader title={t('co.workWithUs')} description={COMPANY_INFO.responseTime} /><div className="card-body">
          {sent ? <Alert tone="success" title={t('co.sentTitle')}>{t('co.sentBody')}</Alert> : (
            <form className="stack" onSubmit={submit}>
              <SelectField label={t('co.howHelp')} value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option>Custom software build</option>
                <option>Consulting and strategy</option>
                <option>Server or platform migration</option>
                <option>Product or partnership (TikkoTac, Nani, SolPay)</option>
                <option>Something else</option>
              </SelectField>
              <div className="grid grid-2">
                <TextField label={t('auth.fullName')} required value={name} onChange={(e) => setName(e.target.value)} />
                <TextField label={t('auth.email')} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="grid grid-2">
                <TextField label={t('co.companyLabel')} value={company} onChange={(e) => setCompany(e.target.value)} />
                <TextField label={t('co.phoneLabel')} value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <TextAreaField label={t('co.briefLabel')} required value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Tell us about your scope, timeline, or migration requirements." />
              <div><Button type="submit" variant="primary" loading={busy} disabled={!name.trim() || !email.trim() || !brief.trim()}>{t('co.sendEnquiry')}</Button></div>
            </form>
          )}
        </div></Card>

        <div className="stack">
          <Card pad><div className="stack">
            <div className="row-between"><h4>{t('co.office')}</h4><Badge plain>{t('co.reg')} {COMPANY_INFO.registrationNumber}</Badge></div>
            <div className="row-sm small text-2" style={{ alignItems: 'flex-start' }}><MapPin size={15} className="muted" style={{ marginTop: 2, flex: 'none' }} /><div>{COMPANY_INFO.addressLines.map((line) => <div key={line}>{line}</div>)}</div></div>
            <div className="row-sm small"><Phone size={15} className="muted" /><a href={COMPANY_INFO.phoneHref}>{COMPANY_INFO.phone}</a></div>
            <div className="row-sm small"><Mail size={15} className="muted" /><a href={`mailto:${COMPANY_INFO.email}`}>{COMPANY_INFO.email}</a></div>
          </div></Card>
          <Card pad><div className="stack-sm">
            <h4>{t('footer.connect')}</h4>
            <div className="row wrap">{COMPANY_INFO.socials.map((s) => <a key={s.label} className="btn btn-secondary btn-sm" href={s.url} target="_blank" rel="noreferrer noopener">{s.label}<ArrowUpRight size={12} /></a>)}</div>
          </div></Card>
        </div>
      </div>
    </div></div>
    </>
  );
}
