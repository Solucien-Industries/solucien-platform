import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, CreditCard, FolderGit2, LogOut, Search, UserRound } from 'lucide-react';
import { useAuth } from '@solucien/auth/react';
import { relativeTime } from '@solucien/utils';
import type { NotificationDto } from '@solucien/types';
import { Alert, Avatar, Dropdown, Logo, PageLoading, ThemeToggle, useToast } from '@solucien/ui';
import { api, errMsg } from './api';
import { usePlatform } from './platform';
import { ForgotPage, LoginPage, OAuthCallback, RegisterPage, ResetPage, VerifyEmailPage } from './pages/Auth';
import { Home, Catalogue } from './pages/Marketplace';
import { TemplateDetail } from './pages/TemplateDetail';
import { StartProject } from './pages/StartProject';
import { ProjectsList, ProjectWorkspace } from './pages/Projects';
import { BillingPage, CheckoutPage, ReceiptPage, SandboxPayPage } from './pages/Billing';
import { AccountPage } from './pages/Account';

function NotificationBell() {
  const nav = useNavigate(); const [data, setData] = useState<{ items: NotificationDto[]; unread: number } | null>(null);
  const load = () => api.notifications().then((d) => setData({ items: d?.items ?? [], unread: d?.unread ?? 0 })).catch(() => undefined);
  useEffect(() => { void load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, []);
  const open = async (n: NotificationDto) => { if (!n.readAt) { await api.markRead(n.id).catch(() => undefined); void load(); } if (n.link) nav(n.link); };
  return <div className="bell"><Dropdown label="Notifications" trigger={<><Bell size={18} />{data && data.unread > 0 && <span className="count">{data.unread > 9 ? '9+' : data.unread}</span>}</>}>
    <div className="notif-menu" style={{ margin: -6 }}><div className="row-between" style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)' }}><strong>Notifications</strong>{data && data.unread > 0 && <button className="btn btn-ghost btn-sm" onClick={async () => { try { await api.markAllRead(); void load(); } catch { /* ignore */ } }}>Mark all read</button>}</div>
      {!data || data.items.length === 0 ? <div className="empty" style={{ padding: 28 }}><p>You’re all caught up.</p></div> : data.items.map((n) => <button key={n.id} className={`n ${n.readAt ? '' : 'unread'}`} onClick={() => open(n)}><div className="strong small">{n.title}</div>{n.body && <div className="small muted">{n.body}</div>}<div className="small muted" style={{ marginTop: 2 }}>{relativeTime(n.createdAt)}</div></button>)}</div></Dropdown></div>;
}

function Layout() {
  const { user, logout } = useAuth(); const { config } = usePlatform(); const nav = useNavigate(); const toast = useToast(); const [sent, setSent] = useState(false);
  return (
    <>
      {user && !user.emailVerified && <div className="banner"><div className="container"><span>Please verify your email address to secure your account.</span>{sent ? <span>Verification email sent.</span> : <button className="btn btn-sm btn-secondary" onClick={async () => { try { await api.resendVerification(); setSent(true); } catch (e) { toast.error('Could not send', errMsg(e)); } }}>Resend email</button>}</div></div>}
      {config.provisioningMode === 'sandbox' && <div className="banner info"><div className="container"><span>Demo environment: repositories are simulated and payments run in test mode.</span></div></div>}
      <header className="site-header"><div className="container">
        <Link to="/" aria-label={`${config.brand.name} home`}><Logo name={config.brand.name} /></Link>
        <nav className="site-nav" aria-label="Primary">{config.modules.marketplace && <><NavLink to="/" end>Marketplace</NavLink><NavLink to="/templates" className="hide-sm">Browse all</NavLink>{user && <NavLink to="/projects">My projects</NavLink>}</>}{user && config.modules.payments && <NavLink to="/billing" className="hide-sm">Billing</NavLink>}</nav>
        <div className="header-actions"><ThemeToggle />
          {user ? <>{config.modules.notifications && <NotificationBell />}
            <Dropdown label="Account menu" trigger={<><Avatar name={user.name} /><ChevronDown size={14} /></>}><div style={{ padding: '8px 10px' }}><div className="strong">{user.name}</div><div className="small muted">{user.email}</div></div><hr />
              <Link to="/account"><UserRound size={16} />Account & security</Link>{config.modules.marketplace && <Link to="/projects"><FolderGit2 size={16} />My projects</Link>}{config.modules.payments && <Link to="/billing"><CreditCard size={16} />Billing</Link>}<hr /><button onClick={async () => { await logout(); nav('/'); }}><LogOut size={16} />Sign out</button></Dropdown></> :
            <><Link className="btn btn-ghost" to="/login">Sign in</Link><Link className="btn btn-primary" to="/register">Get started</Link></>}</div>
      </div></header>
      <main id="main"><Outlet /></main>
      <footer className="footer"><div className="container row-between wrap"><span>© {new Date().getFullYear()} {config.brand.name}. {config.brand.tagline}</span><a href={`mailto:${config.brand.supportEmail}`}>{config.brand.supportEmail}</a></div></footer>
    </>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth(); const loc = useLocation();
  if (loading) return <div className="container page"><PageLoading /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  return <>{children}</>;
}
function ModuleGate({ module, children }: { module: 'marketplace' | 'payments'; children: ReactNode }) {
  const { config } = usePlatform();
  if (!config.modules[module]) return <div className="container page"><Alert tone="info" title="This feature isn’t available">It has been turned off by the site administrator.</Alert></div>;
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<ModuleGate module="marketplace"><Home /></ModuleGate>} />
        <Route path="templates" element={<ModuleGate module="marketplace"><Catalogue /></ModuleGate>} />
        <Route path="templates/:slug" element={<ModuleGate module="marketplace"><TemplateDetail /></ModuleGate>} />
        <Route path="templates/:slug/start" element={<ModuleGate module="marketplace"><RequireAuth><StartProject /></RequireAuth></ModuleGate>} />
        <Route path="projects" element={<ModuleGate module="marketplace"><RequireAuth><ProjectsList /></RequireAuth></ModuleGate>} />
        <Route path="projects/:id" element={<ModuleGate module="marketplace"><RequireAuth><ProjectWorkspace /></RequireAuth></ModuleGate>} />
        <Route path="billing" element={<ModuleGate module="payments"><RequireAuth><BillingPage /></RequireAuth></ModuleGate>} />
        <Route path="checkout" element={<ModuleGate module="payments"><RequireAuth><CheckoutPage /></RequireAuth></ModuleGate>} />
        <Route path="pay/sandbox/:ref" element={<RequireAuth><SandboxPayPage /></RequireAuth>} />
        <Route path="receipts/:orderId" element={<RequireAuth><ReceiptPage /></RequireAuth>} />
        <Route path="account" element={<RequireAuth><AccountPage /></RequireAuth>} />
        <Route path="login" element={<LoginPage />} /><Route path="register" element={<RegisterPage />} /><Route path="forgot-password" element={<ForgotPage />} /><Route path="reset-password" element={<ResetPage />} />
        <Route path="verify-email" element={<VerifyEmailPage />} /><Route path="auth/callback" element={<OAuthCallback />} />
        <Route path="*" element={<div className="container page"><Alert tone="info" title="Page not found">That page doesn’t exist. <Link to="/">Go to the marketplace</Link>.</Alert></div>} />
      </Route>
    </Routes>
  );
}
void Search;
