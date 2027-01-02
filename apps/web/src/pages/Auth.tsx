import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Eye, EyeOff, Palette, ShieldCheck } from 'lucide-react';
import { passwordProblem } from '@solucien/auth';
import { MfaRequiredError, useAuth } from '@solucien/auth/react';
import { Alert, Button, LocaleToggle, Logo, TextField, useI18n, useToast } from '@solucien/ui';
import { COMPANY_INFO } from '@solucien/config';
import { api, errMsg, fieldErrors } from '../api';
import { usePlatform } from '../platform';
import { GLASS_LABELS, useWebGlass } from '../glass';

function AuthControls() {
  const { glass, cycleGlass } = useWebGlass();
  const { t } = useI18n();
  const toast = useToast();
  return (
    <div className="row-sm">
      <span className="v2-top-locale"><LocaleToggle /></span>
      <button
        type="button"
        className="v2-icon-pill login-palette-btn"
        aria-label={`${t('web.switchTheme')} (${GLASS_LABELS[glass]})`}
        title={`${t('web.switchTheme')}: ${GLASS_LABELS[glass]}`}
        onClick={() => { const next = cycleGlass(); toast.info(t('web.themeUpdated'), GLASS_LABELS[next]); }}
      >
        <Palette size={16} />
      </button>
    </div>
  );
}

function PasswordInput({
  label,
  value,
  onChange,
  autoComplete,
  error,
  help,
  required,
  showChecklist,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  error?: string | null;
  help?: string;
  required?: boolean;
  showChecklist?: boolean;
}) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const hasLen = value.length >= 10;
  const hasLetter = /[A-Za-z]/.test(value);
  const hasNum = /\d/.test(value);
  return (
    <div className="stack-sm">
      <div className="pw-field-wrap">
        <TextField
          label={label}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          error={error}
          help={showChecklist ? undefined : help}
          onChange={(e) => onChange(e.target.value)}
          required={required}
        />
        <button
          type="button"
          className="pw-eye-btn"
          aria-label={visible ? t('auth.hidePassword') : t('auth.showPassword')}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
          style={error ? { bottom: 26 } : help && !showChecklist ? { bottom: 26 } : undefined}
        >
          {visible ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
      {showChecklist && (
        <div className="pw-checklist" aria-live="polite">
          <span className={hasLen ? 'ok' : undefined}><Check size={12} />{t('auth.pwLen')}</span>
          <span className={hasLetter ? 'ok' : undefined}><Check size={12} />{t('auth.pwLetter')}</span>
          <span className={hasNum ? 'ok' : undefined}><Check size={12} />{t('auth.pwNumber')}</span>
        </div>
      )}
    </div>
  );
}

function GlassAuthLayout({ title, subtitle, showShots = true, children }: { title: string; subtitle?: string; showShots?: boolean; children: ReactNode }) {
  const { config } = usePlatform();
  const { glass } = useWebGlass();
  const { t } = useI18n();
  return (
    <div className="web-login-wrap" data-web-glass={glass}>
      <aside className="web-login-aside">
        <div style={{ position: 'relative', zIndex: 1 }}>
          <Link to="/" aria-label={`${config.brand.name} home`} style={{ display: 'inline-flex', alignItems: 'center' }}>
            <Logo name={config.brand.name} size={26} />
          </Link>
          <div style={{ fontSize: 11, color: 'rgba(224, 242, 254, 0.65)', marginTop: 4, letterSpacing: '0.02em' }}>
            {t('web.marketplaceSub')} · {config.environment}
          </div>
          <div>
            <Link to="/" className="auth-back-link"><ArrowLeft size={13} />{t('auth.backHome')}</Link>
          </div>
        </div>
        <div className="auth-aside-body">
          <div className="auth-aside-eyebrow">{config.sourceOrg} · {t('auth.asideEyebrow')}</div>
          <h2>{t('auth.asideTitle')}</h2>
          <p>{t('auth.asideDesc')}</p>
          {showShots && (
            <div className="auth-aside-shots" aria-hidden>
              <img src={api.assetUrl('ast_prev_gods-eye-view')!} alt="" loading="lazy" />
              <img src={api.assetUrl('ast_prev_analytics-dashboard-kit')!} alt="" loading="lazy" />
            </div>
          )}
        </div>
        <div className="stack-sm" style={{ position: 'relative', zIndex: 1 }}>
          <div className="row-sm small" style={{ color: 'rgba(240, 249, 255, 0.82)' }}><ShieldCheck size={15} />{t('auth.legalNote')}</div>
          <div className="mono" style={{ fontSize: 11, color: 'rgba(224, 242, 254, 0.62)' }}>{COMPANY_INFO.legalName} · Reg. {COMPANY_INFO.registrationNumber} · Pretoria, South Africa</div>
        </div>
      </aside>
      <main className="web-login-main">
        <div className="web-login-card stack-lg">
          <Link to="/" className="auth-back-mobile"><ArrowLeft size={13} />{t('auth.backHome')}</Link>
          <div>
            <div className="row-between" style={{ gap: 10 }}>
              <h1 style={{ fontSize: 24, color: 'var(--v2-ink)' }}>{title}</h1>
              <AuthControls />
            </div>
            {subtitle && <p style={{ marginTop: 6, color: 'var(--v2-ink-2)', fontSize: 13.5 }}>{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}

const Google = () => <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.5-4.1 7-10.2 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>;

function SocialButtons() {
  const { config } = usePlatform();
  const { t } = useI18n();
  const methods = config.authMethods.filter((m) => m.id !== 'password' && m.enabled && ['google', 'mock'].includes(m.id));
  if (!methods.length) return null;
  return (
    <>
      <div className="stack-sm">
        {methods.map((m) => (
          <a key={m.id} className="btn btn-secondary btn-lg btn-block social-btn" href={api.oauthStartUrl(m.id, `${location.origin}/auth/callback`)}>
            {m.id === 'google' ? <Google /> : null}{t('auth.continueWith')} {m.label}
          </a>
        ))}
      </div>
      <div className="or">or</div>
    </>
  );
}

export function LoginPage() {
  const { user, login, completeMfa } = useAuth();
  const { t } = useI18n();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const from = (loc.state as { from?: string } | null)?.from ?? '/';
  if (user) return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await login(email, password); nav(from, { replace: true }); }
    catch (err) { if (err instanceof MfaRequiredError) setMfaChallenge(err.challengeToken); else setError(errMsg(err)); }
    finally { setBusy(false); }
  };
  const submitMfa = async (e: FormEvent) => {
    e.preventDefault(); if (!mfaChallenge) return; setBusy(true); setError(null);
    try { await completeMfa(mfaChallenge, mfaCode); nav(from, { replace: true }); } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  };

  if (mfaChallenge) {
    return (
      <GlassAuthLayout title={t('mfa.title')} subtitle={t('mfa.subtitle')} showShots={false}>
        <form className="stack" onSubmit={submitMfa}>
          {error && <Alert tone="danger">{error}</Alert>}
          <TextField label="Verification or recovery code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" autoFocus required />
          <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={mfaCode.trim().length < 6}>{t('mfa.verify')}</Button>
          <Button variant="ghost" block onClick={() => { setMfaChallenge(null); setMfaCode(''); setError(null); }}>{t('web.back')}</Button>
        </form>
      </GlassAuthLayout>
    );
  }
  return (
    <GlassAuthLayout title={t('auth.welcome')} subtitle={t('auth.signInSub')}>
      <SocialButtons />
      <form className="stack" onSubmit={submit}>
        {error && <Alert tone="danger">{error}</Alert>}
        <TextField label={t('auth.email')} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        <PasswordInput label={t('auth.password')} autoComplete="current-password" value={password} onChange={setPassword} required />
        <div className="right small"><Link to="/forgot-password">{t('auth.forgot')}</Link></div>
        <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!email || !password}>{t('auth.signInBtn')}</Button>
      </form>
      <p className="small muted" style={{ textAlign: 'center' }}>{t('auth.newHere')} <Link to="/register" state={loc.state}>{t('auth.createLink')}</Link></p>
    </GlassAuthLayout>
  );
}

export function RegisterPage() {
  const { user, register } = useAuth();
  const { t } = useI18n();
  const nav = useNavigate();
  const loc = useLocation();
  const [sp] = useSearchParams();
  const [f, setF] = useState({ name: '', email: '', password: '', referralCode: sp.get('ref') ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const from = (loc.state as { from?: string } | null)?.from ?? '/';
  if (user) return <Navigate to={from} replace />;
  const pwProblem = f.password ? passwordProblem(f.password) : null;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null); setFe({});
    try { await register({ name: f.name, email: f.email, password: f.password, referralCode: f.referralCode.trim() || undefined }); nav(from, { replace: true }); }
    catch (err) { setError(errMsg(err)); setFe(fieldErrors(err)); }
    finally { setBusy(false); }
  };
  return (
    <GlassAuthLayout title={t('auth.createTitle')} subtitle={t('auth.createSub')}>
      <SocialButtons />
      <form className="stack" onSubmit={submit}>
        {error && <Alert tone="danger">{error}</Alert>}
        <TextField label={t('auth.fullName')} autoComplete="name" value={f.name} error={fe.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        <TextField label={t('auth.workEmail')} type="email" autoComplete="email" value={f.email} error={fe.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
        <PasswordInput label={t('auth.password')} autoComplete="new-password" value={f.password} error={fe.password ?? pwProblem} showChecklist onChange={(v) => setF({ ...f, password: v })} required />
        <TextField label={t('auth.referralOptional')} value={f.referralCode} onChange={(e) => setF({ ...f, referralCode: e.target.value.toUpperCase() })} placeholder="SOL-XXXXXX" />
        <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!f.name || !f.email || !!pwProblem || !f.password}>{t('auth.createBtn')}</Button>
      </form>
      <p className="small muted" style={{ textAlign: 'center' }}>{t('auth.haveAccount')} <Link to="/login" state={loc.state}>{t('auth.signInBtn')}</Link></p>
    </GlassAuthLayout>
  );
}

export function ForgotPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await api.forgotPassword(email); setDone(true); } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <GlassAuthLayout title={t('auth.resetTitle')} subtitle={t('auth.resetSub')} showShots={false}>
      {done ? <Alert tone="success" title={t('auth.resetSentTitle')}>If an account exists for {email}, a reset link is on its way.</Alert> : (
        <form className="stack" onSubmit={submit}>
          {error && <Alert tone="danger">{error}</Alert>}
          <TextField label={t('auth.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!email}>{t('auth.resetBtn')}</Button>
        </form>
      )}
      <p className="small" style={{ textAlign: 'center' }}><Link to="/login">{t('auth.backToSignIn')}</Link></p>
    </GlassAuthLayout>
  );
}

export function ResetPage() {
  const { t } = useI18n();
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const nav = useNavigate();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = password ? passwordProblem(password) : null;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await api.resetPassword(token, password); nav('/login', { replace: true }); } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  };
  if (!token) {
    return (
      <GlassAuthLayout title={t('auth.invalidLink')} showShots={false}>
        <Alert tone="danger">This reset link is missing its token. <Link to="/forgot-password">Request a new one</Link>.</Alert>
      </GlassAuthLayout>
    );
  }
  return (
    <GlassAuthLayout title={t('auth.newPwTitle')} subtitle={t('auth.newPwSub')} showShots={false}>
      <form className="stack" onSubmit={submit}>
        {error && <Alert tone="danger">{error} <Link to="/forgot-password">Request a new link</Link></Alert>}
        <PasswordInput label={t('auth.newPassword')} autoComplete="new-password" value={password} error={problem} showChecklist onChange={setPassword} required />
        <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!password || !!problem}>{t('auth.updatePwBtn')}</Button>
      </form>
    </GlassAuthLayout>
  );
}

export function VerifyEmailPage() {
  const { t } = useI18n();
  const [sp] = useSearchParams();
  const token = sp.get('token');
  const { refresh } = useAuth();
  const [state, setState] = useState<'working' | 'ok' | 'bad'>('working');
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    if (!token) return setState('bad');
    api.verifyEmail(token).then(() => { setState('ok'); void refresh(); }).catch(() => setState('bad'));
  }, [token, refresh]);
  return (
    <GlassAuthLayout title={t('auth.verifyTitle')} showShots={false}>
      {state === 'working' ? <p className="muted">{t('auth.verifying')}</p>
        : state === 'ok' ? <Alert tone="success" title={t('auth.verifiedTitle')}>Thanks — your address is confirmed. <Link to="/">Continue</Link></Alert>
        : <Alert tone="danger" title={t('auth.invalidLink')}>{t('auth.invalidLinkBody')}</Alert>}
    </GlassAuthLayout>
  );
}

export function OAuthCallback() {
  const { t } = useI18n();
  const [sp] = useSearchParams();
  const { completeSocial } = useAuth();
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const err = sp.get('error');
    const code = sp.get('code');
    if (err || !code) {
      return setError({
        cancelled: 'Sign-in was cancelled.',
        unverified_email: 'Your provider has not verified that email address, so we could not link it to an existing account.',
        suspended: 'This account has been suspended.',
      }[err ?? ''] ?? 'We could not complete sign-in. Please try again.');
    }
    completeSocial(code).then(() => nav('/', { replace: true })).catch((e) => setError(errMsg(e)));
  }, [sp, completeSocial, nav]);
  return (
    <GlassAuthLayout title={t('auth.signingIn')} showShots={false}>
      {error ? <><Alert tone="danger">{error}</Alert><Link className="btn btn-secondary btn-block" to="/login">{t('auth.backToSignIn')}</Link></> : <p className="muted">{t('auth.oneMoment')}</p>}
    </GlassAuthLayout>
  );
}
