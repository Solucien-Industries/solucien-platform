import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail, ShieldCheck } from 'lucide-react';
import { MfaRequiredError, useAuth } from '@solucien/auth/react';
import { Alert, Button, Logo, TextField, ThemeToggle } from '@solucien/ui';
import { COMPANY_INFO } from '@solucien/config';
import { usePlatform } from '../platform';
import { errMsg } from '../api';

export function LoginPage() {
  const { user, login, completeMfa } = useAuth(); const { config } = usePlatform(); const nav = useNavigate(); const loc = useLocation();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null); const [mfaCode, setMfaCode] = useState('');
  if (user) return <Navigate to={(loc.state as { from?: string } | null)?.from ?? '/'} replace />;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { await login(email, password); nav('/', { replace: true }); }
    catch (err) { if (err instanceof MfaRequiredError) setMfaChallenge(err.challengeToken); else setError(errMsg(err)); }
    finally { setBusy(false); }
  };
  const submitMfa = async (e: FormEvent) => {
    e.preventDefault(); if (!mfaChallenge) return; setBusy(true); setError(null);
    try { await completeMfa(mfaChallenge, mfaCode); nav('/', { replace: true }); } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <div className="login-wrap">
      <div className="login-aside">
        <Logo name={config.brand.name} size={26} />
        <div className="login-aside-body">
          <div className="login-eyebrow">{config.sourceOrg} · Administration</div>
          <h2>Operate the platform with precision.</h2>
          <p>Manage the template catalogue, review and publish releases, monitor provisioning jobs, and maintain an immutable audit trail behind role-based access.</p>
        </div>
        <div className="stack-sm" style={{ position: 'relative', zIndex: 1 }}>
          <div className="row-sm small" style={{ color: 'var(--sidebar-muted)' }}><ShieldCheck size={15} />Every administrative action is recorded.</div>
          <div className="small mono" style={{ color: 'var(--sidebar-muted)', fontSize: 11 }}>{COMPANY_INFO.legalName} · Reg. {COMPANY_INFO.registrationNumber} · Pretoria, South Africa</div>
        </div>
      </div>
      <div className="login-main">
        <div className="login-card stack-lg">
          <div className="row-between"><div><h1 style={{ fontSize: 24 }}>Sign in</h1><p className="muted" style={{ marginTop: 4 }}>Use your administrator account.</p></div><ThemeToggle /></div>
          {mfaChallenge ? (
            <form className="stack" onSubmit={submitMfa} noValidate>
              {error && <Alert tone="danger">{error}</Alert>}
              <TextField label="6-digit code or recovery code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" autoFocus required />
              <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={mfaCode.trim().length < 6}><Lock size={16} />Verify & sign in</Button>
              <Button variant="ghost" block onClick={() => { setMfaChallenge(null); setMfaCode(''); setError(null); }}>Back</Button>
            </form>
          ) : (
          <form className="stack" onSubmit={submit} noValidate>
            {error && <Alert tone="danger">{error}</Alert>}
            <TextField label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required autoFocus />
            <TextField label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!email || !password}><Lock size={16} />Sign in</Button>
          </form>
          )}
          <p className="small muted row-sm"><Mail size={14} />Forgot your password? Use the password reset link on the customer site or contact a super admin.</p>
        </div>
      </div>
    </div>
  );
}
