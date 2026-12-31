import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '@solucien/auth/react';
import { Alert, Button, Logo, TextField, ThemeToggle } from '@solucien/ui';
import { usePlatform } from '../platform';
import { errMsg } from '../api';

export function LoginPage() {
  const { user, login } = useAuth(); const { config } = usePlatform(); const nav = useNavigate(); const loc = useLocation();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  if (user) return <Navigate to={(loc.state as { from?: string } | null)?.from ?? '/'} replace />;
  const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(null); try { await login(email, password); nav('/', { replace: true }); } catch (err) { setError(errMsg(err)); } finally { setBusy(false); } };
  return (
    <div className="login-wrap">
      <div className="login-aside">
        <Logo name={config.brand.name} />
        <div><h2>Operate the platform with confidence.</h2><p>Manage the template catalogue, review and publish releases, monitor provisioning and keep a complete audit trail — all behind role-based access.</p></div>
        <div className="row-sm small" style={{ color: '#7d89a6', position: 'relative', zIndex: 1 }}><ShieldCheck size={16} />Every administrative action is recorded.</div>
      </div>
      <div className="login-main">
        <div className="login-card stack-lg">
          <div className="row-between"><div><h1 style={{ fontSize: 24 }}>Sign in</h1><p className="muted" style={{ marginTop: 4 }}>Use your administrator account.</p></div><ThemeToggle /></div>
          <form className="stack" onSubmit={submit} noValidate>
            {error && <Alert tone="danger">{error}</Alert>}
            <TextField label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required autoFocus />
            <TextField label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!email || !password}><Lock size={16} />Sign in</Button>
          </form>
          <p className="small muted row-sm"><Mail size={14} />Forgot your password? Use the password reset link on the customer site or contact a super admin.</p>
        </div>
      </div>
    </div>
  );
}
