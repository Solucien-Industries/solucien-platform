import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail, Palette, ShieldCheck } from 'lucide-react';
import { MfaRequiredError, useAuth } from '@solucien/auth/react';
import { Alert, Button, LocaleToggle, Logo, TextField, useI18n, useToast } from '@solucien/ui';
import { COMPANY_INFO } from '@solucien/config';
import { usePlatform } from '../platform';
import { errMsg } from '../api';

type GlassStyle = 'ocean' | 'solucien' | 'midnight';
const GLASS_ORDER: GlassStyle[] = ['ocean', 'solucien', 'midnight'];
const GLASS_LABELS: Record<GlassStyle, string> = { ocean: 'Ocean Glass', solucien: 'Solucien Glass', midnight: 'Midnight Glass' };

export function LoginPage() {
  const { user, login, completeMfa } = useAuth();
  const { config } = usePlatform();
  const { t } = useI18n();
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
    toast.info(t('adm.themeUpdated'), GLASS_LABELS[next]);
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
          <div className="sidebar-sub">{t('adm.controlCenter')} · {config.environment}</div>
        </div>
        <div className="login-aside-body">
          <div className="login-eyebrow">{config.sourceOrg} · {t('adm.loginAdmin')}</div>
          <h2>{t('adm.loginHeadline')}</h2>
          <p>{t('adm.loginLead')}</p>
        </div>
        <div className="stack-sm" style={{ position: 'relative', zIndex: 1 }}>
          <div className="row-sm small" style={{ color: 'rgba(240, 249, 255, 0.82)' }}><ShieldCheck size={15} />{t('adm.loginAuditNote')}</div>
          <div className="small mono" style={{ color: 'rgba(224, 242, 254, 0.62)', fontSize: 11 }}>{COMPANY_INFO.legalName} · Reg. {COMPANY_INFO.registrationNumber} · Pretoria, South Africa</div>
        </div>
      </div>
      <div className="login-main">
        <div className="login-card stack-lg">
          <div>
            <div className="row-between" style={{ gap: 10 }}>
              <h1 style={{ fontSize: 24, color: 'var(--v2-ink)' }}>{t('adm.loginTitle')}</h1>
              <div className="row-sm">
                <LocaleToggle />
                <button type="button" className="v2-icon-pill login-palette-btn" aria-label={`Switch theme (${GLASS_LABELS[glass]})`} title={`Theme: ${GLASS_LABELS[glass]}`} onClick={cycleGlass}>
                  <Palette size={16} />
                </button>
              </div>
            </div>
            <p style={{ marginTop: 4, color: 'var(--v2-ink-2)', fontSize: 13.5 }}>{t('adm.loginSub')}</p>
          </div>
          {mfaChallenge ? (
            <form className="stack" onSubmit={submitMfa} noValidate>
              {error && <Alert tone="danger">{error}</Alert>}
              <TextField label={t('mfa.title')} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" autoFocus required />
              <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={mfaCode.trim().length < 6}><Lock size={16} />{t('mfa.verify')}</Button>
              <Button variant="ghost" block onClick={() => { setMfaChallenge(null); setMfaCode(''); setError(null); }}>{t('adm.back')}</Button>
            </form>
          ) : (
            <form className="stack" onSubmit={submit} noValidate>
              {error && <Alert tone="danger">{error}</Alert>}
              <TextField label={t('adm.email')} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required autoFocus />
              <TextField label={t('adm.password')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!email || !password}><Lock size={16} />{t('adm.loginTitle')}</Button>
            </form>
          )}
          <p className="small row-sm" style={{ color: 'var(--v2-ink-3)', alignItems: 'flex-start' }}><Mail size={14} style={{ flexShrink: 0, marginTop: 2 }} /><span>{t('adm.loginForgot')}</span></p>
        </div>
      </div>
    </div>
  );
}
