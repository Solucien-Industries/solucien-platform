import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail, Palette, ShieldCheck } from 'lucide-react';
import { MfaRequiredError, useAuth } from '@solucien/auth/react';
import { Alert, Button, Logo, TextField, useToast } from '@solucien/ui';
import { COMPANY_INFO } from '@solucien/config';
import { usePlatform } from '../platform';
import { errMsg } from '../api';

type GlassStyle = 'ocean' | 'solucien' | 'midnight';
const GLASS_ORDER: GlassStyle[] = ['ocean', 'solucien', 'midnight'];
const GLASS_LABELS: Record<GlassStyle, string> = { ocean: 'Ocean Glass', solucien: 'Solucien Glass', midnight: 'Midnight Glass' };

export function LoginPage() {
  const { user, login, completeMfa } = useAuth();
  const { config } = usePlatform();
  const toast = useToast();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [glass, setGlass] = useState<GlassStyle>(() => {
    try { const s = localStorage.getItem('sl-admin-glass'); if (s === 'ocean' || s === 'solucien' || s === 'midnight') return s; } catch { /* ignore */ }
    return 'ocean';
  });

  useEffect(() => {
    document.documentElement.dataset.adminGlass = glass;
    return () => { delete document.documentElement.dataset.adminGlass; };
  }, [glass]);

  const cycleGlass = () => {
    const next = GLASS_ORDER[(GLASS_ORDER.indexOf(glass) + 1) % GLASS_ORDER.length]!;
    setGlass(next);
    try { localStorage.setItem('sl-admin-glass', next); } catch { /* ignore */ }
    toast.info('Theme updated', GLASS_LABELS[next]);
  };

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
    <div className="login-wrap" data-admin-glass={glass}>
      <div className="login-aside">
        <div>
          <Logo name={config.brand.name} size={26} />
          <div className="sidebar-sub">Control center · {config.environment}</div>
        </div>
        <div className="login-aside-body">
          <div className="login-eyebrow">{config.sourceOrg} · Administration</div>
          <h2>Operate the platform with precision.</h2>
          <p>Manage the template catalogue, review and publish releases, monitor provisioning jobs, and maintain an immutable audit trail behind role-based access.</p>
        </div>
        <div className="stack-sm" style={{ position: 'relative', zIndex: 1 }}>
          <div className="row-sm small" style={{ color: 'rgba(240, 249, 255, 0.82)' }}><ShieldCheck size={15} />Every administrative action is recorded.</div>
          <div className="small mono" style={{ color: 'rgba(224, 242, 254, 0.62)', fontSize: 11 }}>{COMPANY_INFO.legalName} · Reg. {COMPANY_INFO.registrationNumber} · Pretoria, South Africa</div>
        </div>
      </div>
      <div className="login-main">
        <div className="login-card stack-lg">
          <div className="row-between">
            <div>
              <h1 style={{ fontSize: 24, color: 'var(--v2-ink)' }}>Sign in</h1>
              <p style={{ marginTop: 4, color: 'var(--v2-ink-2)', fontSize: 13.5 }}>Use your administrator account.</p>
            </div>
            <button type="button" className="v2-icon-pill login-palette-btn" aria-label={`Switch theme (${GLASS_LABELS[glass]})`} title={`Theme: ${GLASS_LABELS[glass]}`} onClick={cycleGlass}>
              <Palette size={16} />
            </button>
          </div>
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
          <p className="small row-sm" style={{ color: 'var(--v2-ink-3)' }}><Mail size={14} />Forgot your password? Use the password reset link on the customer site or contact a super admin.</p>
        </div>
      </div>
    </div>
  );
}
