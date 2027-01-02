import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { passwordProblem } from '@solucien/auth';
import { MfaRequiredError, useAuth } from '@solucien/auth/react';
import { Alert, Button, Card, TextField, useI18n } from '@solucien/ui';
import { COMPANY_INFO } from '@solucien/config';
import { api, errMsg, fieldErrors } from '../api';
import { usePlatform } from '../platform';

function Shell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return <div className="auth-page"><Card className="auth-card"><div className="stack-lg"><div><h1 style={{ fontSize: 24 }}>{title}</h1>{subtitle && <p className="muted" style={{ marginTop: 6 }}>{subtitle}</p>}</div>{children}</div></Card></div>;
}
function SplitShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const { config } = usePlatform();
  const { t } = useI18n();
  return (
    <div className="auth-split">
      <aside className="auth-aside" aria-hidden>
        <div className="auth-aside-eyebrow">{config.sourceOrg} · {t('auth.asideEyebrow')}</div>
        <div className="auth-aside-body">
          <h2>{t('auth.asideTitle')}</h2>
          <p>{t('auth.asideDesc')}</p>
          <div className="auth-aside-shots">
            <img src={api.assetUrl('ast_prev_gods-eye-view')!} alt="" loading="lazy" />
            <img src={api.assetUrl('ast_prev_analytics-dashboard-kit')!} alt="" loading="lazy" />
          </div>
        </div>
        <div className="stack-sm" style={{ position: 'relative', zIndex: 1 }}>
          <div className="row-sm small" style={{ color: '#a1a1aa' }}><ShieldCheck size={14} />Pinned commits, audited access, POPIA export included.</div>
          <div className="mono" style={{ fontSize: 11, color: '#71717a' }}>{COMPANY_INFO.legalName} · Reg. {COMPANY_INFO.registrationNumber}</div>
        </div>
      </aside>
      <div className="auth-main">
        <Card className="auth-card"><div className="stack-lg"><div><h1 style={{ fontSize: 24 }}>{title}</h1>{subtitle && <p className="muted" style={{ marginTop: 6 }}>{subtitle}</p>}</div>{children}</div></Card>
      </div>
    </div>
  );
}
const Google = () => <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.5-4.1 7-10.2 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>;

function SocialButtons() {
  const { config } = usePlatform(); const methods = config.authMethods.filter((m) => m.id !== 'password' && m.enabled && ['google', 'mock'].includes(m.id));
  if (!methods.length) return null;
  return <><div className="stack-sm">{methods.map((m) => <a key={m.id} className="btn btn-secondary btn-lg btn-block social-btn" href={api.oauthStartUrl(m.id, `${location.origin}/auth/callback`)}>{m.id === 'google' ? <Google /> : null}Continue with {m.label}</a>)}</div><div className="or">or</div></>;
}

export function LoginPage() {
  const { user, login, completeMfa } = useAuth(); const { t } = useI18n(); const nav = useNavigate(); const loc = useLocation();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null); const [mfaCode, setMfaCode] = useState('');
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
    return <Shell title={t('mfa.title')} subtitle={t('mfa.subtitle')}><form className="stack" onSubmit={submitMfa}>{error && <Alert tone="danger">{error}</Alert>}
      <TextField label="Verification or recovery code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" autoFocus required />
      <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={mfaCode.trim().length < 6}>{t('mfa.verify')}</Button>
      <Button variant="ghost" block onClick={() => { setMfaChallenge(null); setMfaCode(''); setError(null); }}>Back</Button></form></Shell>;
  }
  return <SplitShell title={t('auth.welcome')} subtitle={t('auth.signInSub')}><SocialButtons /><form className="stack" onSubmit={submit}>{error && <Alert tone="danger">{error}</Alert>}
    <TextField label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /><TextField label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
    <div className="right small"><Link to="/forgot-password">Forgot password?</Link></div><Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!email || !password}>Sign in</Button></form>
    <p className="small muted center" style={{ textAlign: 'center' }}>New here? <Link to="/register" state={loc.state}>Create an account</Link></p></SplitShell>;
}

export function RegisterPage() {
  const { user, register } = useAuth(); const { t } = useI18n(); const nav = useNavigate(); const loc = useLocation(); const [sp] = useSearchParams();
  const [f, setF] = useState({ name: '', email: '', password: '', referralCode: sp.get('ref') ?? '' }); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [fe, setFe] = useState<Record<string, string>>({});
  const from = (loc.state as { from?: string } | null)?.from ?? '/';
  if (user) return <Navigate to={from} replace />;
  const pwProblem = f.password ? passwordProblem(f.password) : null;
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(null); setFe({}); try { await register({ name: f.name, email: f.email, password: f.password, referralCode: f.referralCode.trim() || undefined }); nav(from, { replace: true }); } catch (err) { setError(errMsg(err)); setFe(fieldErrors(err)); } finally { setBusy(false); } };
  return <SplitShell title={t('auth.createTitle')} subtitle={t('auth.createSub')}><SocialButtons /><form className="stack" onSubmit={submit}>{error && <Alert tone="danger">{error}</Alert>}
    <TextField label="Full name" autoComplete="name" value={f.name} error={fe.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /><TextField label="Work email" type="email" autoComplete="email" value={f.email} error={fe.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
    <TextField label="Password" type="password" autoComplete="new-password" value={f.password} error={fe.password ?? pwProblem} help="At least 10 characters with a letter and a number." onChange={(e) => setF({ ...f, password: e.target.value })} required />
    <TextField label="Referral code (optional)" value={f.referralCode} onChange={(e) => setF({ ...f, referralCode: e.target.value.toUpperCase() })} placeholder="SOL-XXXXXX" />
    <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!f.name || !f.email || !!pwProblem || !f.password}>Create account</Button></form>
    <p className="small muted" style={{ textAlign: 'center' }}>Already registered? <Link to="/login" state={loc.state}>Sign in</Link></p></SplitShell>;
}

export function ForgotPage() {
  const [email, setEmail] = useState(''); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(null); try { await api.forgotPassword(email); setDone(true); } catch (err) { setError(errMsg(err)); } finally { setBusy(false); } };
  return <Shell title="Reset your password" subtitle="We’ll email you a link that’s valid for one hour.">{done ? <Alert tone="success" title="Check your inbox">If an account exists for {email}, a reset link is on its way.</Alert> :
    <form className="stack" onSubmit={submit}>{error && <Alert tone="danger">{error}</Alert>}<TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /><Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!email}>Send reset link</Button></form>}<p className="small" style={{ textAlign: 'center' }}><Link to="/login">Back to sign in</Link></p></Shell>;
}

export function ResetPage() {
  const [sp] = useSearchParams(); const token = sp.get('token') ?? ''; const nav = useNavigate(); const [password, setPassword] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const problem = password ? passwordProblem(password) : null;
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(null); try { await api.resetPassword(token, password); nav('/login', { replace: true }); } catch (err) { setError(errMsg(err)); } finally { setBusy(false); } };
  if (!token) return <Shell title="Link not valid"><Alert tone="danger">This reset link is missing its token. <Link to="/forgot-password">Request a new one</Link>.</Alert></Shell>;
  return <Shell title="Choose a new password" subtitle="You’ll be signed out of all other devices."><form className="stack" onSubmit={submit}>{error && <Alert tone="danger">{error} <Link to="/forgot-password">Request a new link</Link></Alert>}
    <TextField label="New password" type="password" autoComplete="new-password" value={password} error={problem} help="At least 10 characters with a letter and a number." onChange={(e) => setPassword(e.target.value)} required autoFocus /><Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!password || !!problem}>Update password</Button></form></Shell>;
}

export function VerifyEmailPage() {
  const [sp] = useSearchParams(); const token = sp.get('token'); const { refresh } = useAuth(); const [state, setState] = useState<'working' | 'ok' | 'bad'>('working'); const ran = useRef(false);
  useEffect(() => { if (ran.current) return; ran.current = true; if (!token) return setState('bad'); api.verifyEmail(token).then(() => { setState('ok'); void refresh(); }).catch(() => setState('bad')); }, [token, refresh]);
  return <Shell title="Email verification">{state === 'working' ? <p className="muted">Verifying…</p> : state === 'ok' ? <Alert tone="success" title="Email verified">Thanks — your address is confirmed. <Link to="/">Continue</Link></Alert> : <Alert tone="danger" title="Link invalid or expired">Sign in and choose “Resend email” from the banner at the top of the page.</Alert>}</Shell>;
}

export function OAuthCallback() {
  const [sp] = useSearchParams(); const { completeSocial } = useAuth(); const nav = useNavigate(); const [error, setError] = useState<string | null>(null); const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; ran.current = true;
    const err = sp.get('error'); const code = sp.get('code');
    if (err || !code) return setError({ cancelled: 'Sign-in was cancelled.', unverified_email: 'Your provider has not verified that email address, so we could not link it to an existing account.', suspended: 'This account has been suspended.' }[err ?? ''] ?? 'We could not complete sign-in. Please try again.');
    completeSocial(code).then(() => nav('/', { replace: true })).catch((e) => setError(errMsg(e)));
  }, [sp, completeSocial, nav]);
  return <Shell title="Signing you in">{error ? <><Alert tone="danger">{error}</Alert><Link className="btn btn-secondary btn-block" to="/login">Back to sign in</Link></> : <p className="muted">One moment…</p>}</Shell>;
}
