import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, Compass, CreditCard, FolderGit2, Heart, LifeBuoy, LogOut, Menu, Search, UserRound, X } from 'lucide-react';
import { useAuth } from '@solucien/auth/react';
import { relativeTime } from '@solucien/utils';
import type { NotificationDto } from '@solucien/types';
import { COMPANY_INFO } from '@solucien/config';
import { Alert, Avatar, Dropdown, LocaleToggle, Logo, PageLoading, ThemeToggle, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from './api';
import { usePlatform } from './platform';
import { ForgotPage, LoginPage, OAuthCallback, RegisterPage, ResetPage, VerifyEmailPage } from './pages/Auth';
import { Home, Catalogue } from './pages/Marketplace';
import { TemplateDetail } from './pages/TemplateDetail';
import { StartProject } from './pages/StartProject';
import { ProjectsList, ProjectWorkspace } from './pages/Projects';
import { BillingPage, CheckoutPage, ReceiptPage, SandboxPayPage } from './pages/Billing';
import { AccountPage } from './pages/Account';
import { PlansAndTeamsPage } from './pages/PlansAndTeams';
import { HelpCenterPage } from './pages/HelpCenter';
import { CompanyPage } from './pages/Company';
import { FavoritesPage } from './pages/Favorites';

function NotificationBell() {
  const nav = useNavigate(); const [data, setData] = useState<{ items: NotificationDto[]; unread: number } | null>(null);
  const load = () => api.notifications().then((d) => setData({ items: d?.items ?? [], unread: d?.unread ?? 0 })).catch(() => undefined);
  useEffect(() => { void load(); const t = setInterval(load, 30_000); return () => clearInterval(t); }, []);
  const open = async (n: NotificationDto) => { if (!n.readAt) { await api.markRead(n.id).catch(() => undefined); void load(); } if (n.link) nav(n.link); };
  return <div className="bell"><Dropdown label="Notifications" trigger={<><Bell size={18} />{data && data.unread > 0 && <span className="count">{data.unread > 9 ? '9+' : data.unread}</span>}</>}>
    <div className="notif-menu" style={{ margin: -6 }}><div className="row-between" style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)' }}><strong>Notifications</strong>{data && data.unread > 0 && <button className="btn btn-ghost btn-sm" onClick={async () => { try { await api.markAllRead(); void load(); } catch { /* ignore */ } }}>Mark all read</button>}</div>
      {!data || data.items.length === 0 ? <div className="empty" style={{ padding: 28 }}><p>You’re all caught up.</p></div> : data.items.map((n) => <button key={n.id} className={`n ${n.readAt ? '' : 'unread'}`} onClick={() => open(n)}><div className="strong small">{n.title}</div>{n.body && <div className="small muted">{n.body}</div>}<div className="small muted" style={{ marginTop: 2 }}>{relativeTime(n.createdAt)}</div></button>)}</div></Dropdown></div>;
}

function AnnouncementBar() {
  const { user } = useAuth();
  const [items, setItems] = useState<Array<{ id: string; title: string; body: string }>>([]);
  useEffect(() => {
    api.announcements().then((d) => setItems(Array.isArray(d) ? d : [])).catch(() => setItems([]));
  }, [user?.id]);
  const top = items[0];
  if (!top) return null;
  return (
    <div className="banner info"><div className="container">
      <span className="row-sm"><span className="banner-dot" aria-hidden /><strong>{top.title}:</strong> {top.body}</span>
      {user && <button className="btn btn-ghost btn-sm" onClick={async () => { await api.dismissAnnouncement(top.id).catch(() => undefined); setItems((x) => x.filter((i) => i.id !== top.id)); }}>Dismiss</button>}
    </div></div>
  );
}

function Layout() {
  const { user, logout } = useAuth(); const { config } = usePlatform(); const { t } = useI18n(); const nav = useNavigate(); const toast = useToast();
  const [sent, setSent] = useState(false); const [menuOpen, setMenuOpen] = useState(false);
  return (
    <>
      {user && !user.emailVerified && <div className="banner"><div className="container"><span>Please verify your email address to secure your account.</span>{sent ? <span>Verification email sent.</span> : <button className="btn btn-sm btn-secondary" onClick={async () => { try { await api.resendVerification(); setSent(true); } catch (e) { toast.error('Could not send', errMsg(e)); } }}>Resend email</button>}</div></div>}
      {config.provisioningMode === 'sandbox' && <div className="banner info"><div className="container"><span className="row-sm"><span className="banner-dot" aria-hidden />Demo environment: repositories are simulated and payments run in test mode.</span></div></div>}
      <AnnouncementBar />
      <header className="site-header"><div className="container">
        <Link to="/" aria-label={`${config.brand.name} home`} style={{ display: 'inline-flex', alignItems: 'center', flex: 'none' }}><Logo name={config.brand.name} size={22} /></Link>
        <nav className="site-nav" aria-label="Primary">{config.modules.marketplace && <><NavLink to="/" end>{t('nav.marketplace')}</NavLink><NavLink to="/templates" className="hide-sm">{t('nav.browseAll')}</NavLink>{user && <><NavLink to="/favorites" className="hide-sm">{t('nav.saved')}</NavLink><NavLink to="/projects">{t('nav.myProjects')}</NavLink></>}</>}<NavLink to="/plans" className="hide-sm">{t('nav.plans')}</NavLink><NavLink to="/help" className="hide-sm">{t('nav.help')}</NavLink><NavLink to="/about" className="hide-sm">{t('nav.about')}</NavLink>{user && config.modules.payments && <NavLink to="/billing" className="hide-sm">{t('nav.billing')}</NavLink>}</nav>
        <div className="header-actions"><LocaleToggle onSelect={(l) => { if (user) void api.setLocale(l).catch(() => undefined); }} /><ThemeToggle />
          {user ? <>{config.modules.notifications && <NotificationBell />}
            <Dropdown label="Account menu" trigger={<><Avatar name={user.name} /><ChevronDown size={14} /></>}><div style={{ padding: '8px 10px' }}><div className="strong">{user.name}</div><div className="small muted">{user.email}</div></div><hr />
              <Link to="/account"><UserRound size={16} />{t('nav.account')}</Link>{config.modules.marketplace && <><Link to="/favorites"><Heart size={16} />{t('nav.saved')}</Link><Link to="/projects"><FolderGit2 size={16} />{t('nav.myProjects')}</Link></>}{config.modules.payments && <Link to="/billing"><CreditCard size={16} />{t('nav.billing')}</Link>}<hr /><button onClick={async () => { await logout(); nav('/'); }}><LogOut size={16} />{t('nav.signOut')}</button></Dropdown></> :
            <><Link className="btn btn-ghost hide-sm-inline" to="/login">{t('nav.signIn')}</Link><Link className="btn btn-primary btn-sm" to="/register">{t('nav.getStarted')}</Link></>}
          <button type="button" className="btn btn-ghost btn-icon mobile-menu-btn" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>{menuOpen ? <X size={18} /> : <Menu size={18} />}</button>
        </div>
      </div>
      {menuOpen && (
        <nav className="mobile-drawer" aria-label="Mobile navigation" onClick={() => setMenuOpen(false)}>
          <NavLink to="/" end>{t('nav.marketplace')}</NavLink>
          <NavLink to="/templates">{t('nav.browseAll')}</NavLink>
          {user && <><NavLink to="/favorites">{t('nav.saved')}</NavLink><NavLink to="/projects">{t('nav.myProjects')}</NavLink>{config.modules.payments && <NavLink to="/billing">{t('nav.billing')}</NavLink>}</>}
          <NavLink to="/plans">{t('nav.plans')}</NavLink>
          <NavLink to="/help">{t('nav.help')}</NavLink>
          <NavLink to="/about">{t('nav.about')}</NavLink>
          {!user && <NavLink to="/login">{t('nav.signIn')}</NavLink>}
        </nav>
      )}
      </header>
      <main id="main"><Outlet /></main>
      <footer className="footer">
        <div className="container">
          <div className="footer-grid">
            <div className="stack-sm">
              <Logo name={config.brand.name} size={20} />
              <p className="small muted" style={{ maxWidth: 280 }}>{COMPANY_INFO.summary}</p>
              <div className="small muted" style={{ marginTop: 4 }}>
                {COMPANY_INFO.addressLines.map((line) => <div key={line}>{line}</div>)}
              </div>
              <div className="row-sm small"><a href={COMPANY_INFO.phoneHref}>{COMPANY_INFO.phone}</a><span>·</span><a href={`mailto:${COMPANY_INFO.email}`}>{COMPANY_INFO.email}</a></div>
            </div>
            <div className="footer-col"><h4>Company</h4><Link to="/about">About</Link><Link to="/about#contact">Contact us</Link><Link to="/plans">Plans & teams</Link><Link to="/help">Help centre</Link><a href={COMPANY_INFO.blogUrl} target="_blank" rel="noreferrer noopener">Blog</a></div>
            <div className="footer-col"><h4>Products</h4>{COMPANY_INFO.products.map((p) => p.url ? <a key={p.name} href={p.url} target="_blank" rel="noreferrer noopener">{p.name}</a> : <Link key={p.name} to="/about">{p.name}</Link>)}</div>
            <div className="footer-col"><h4>Legal</h4>{COMPANY_INFO.legal.map((l) => <a key={l.label} href={l.url} target="_blank" rel="noreferrer noopener">{l.label}</a>)}</div>
            <div className="footer-col"><h4>Connect</h4>{COMPANY_INFO.socials.map((s) => <a key={s.label} href={s.url} target="_blank" rel="noreferrer noopener">{s.label}</a>)}</div>
          </div>
          <div className="footer-bottom row-between wrap">
            <span>© {new Date().getFullYear()} {COMPANY_INFO.legalName} · Reg. {COMPANY_INFO.registrationNumber}</span>
            <a href={`mailto:${config.brand.supportEmail || COMPANY_INFO.email}`}>{config.brand.supportEmail || COMPANY_INFO.email}</a>
          </div>
        </div>
      </footer>
      <nav className="mobile-tabbar" aria-label="Bottom navigation">
        <NavLink to="/" end><Compass size={18} /><span>Explore</span></NavLink>
        <NavLink to={user ? '/favorites' : '/templates'}><Heart size={18} /><span>{user ? t('nav.saved') : 'Browse'}</span></NavLink>
        <NavLink to="/projects"><FolderGit2 size={18} /><span>Projects</span></NavLink>
        <NavLink to="/help"><LifeBuoy size={18} /><span>{t('nav.help')}</span></NavLink>
        <NavLink to={user ? '/account' : '/login'}><UserRound size={18} /><span>{user ? 'Account' : t('nav.signIn')}</span></NavLink>
      </nav>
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
        <Route path="favorites" element={<ModuleGate module="marketplace"><RequireAuth><FavoritesPage /></RequireAuth></ModuleGate>} />
        <Route path="templates/:slug" element={<ModuleGate module="marketplace"><TemplateDetail /></ModuleGate>} />
        <Route path="templates/:slug/start" element={<ModuleGate module="marketplace"><RequireAuth><StartProject /></RequireAuth></ModuleGate>} />
        <Route path="projects" element={<ModuleGate module="marketplace"><RequireAuth><ProjectsList /></RequireAuth></ModuleGate>} />
        <Route path="projects/:id" element={<ModuleGate module="marketplace"><RequireAuth><ProjectWorkspace /></RequireAuth></ModuleGate>} />
        <Route path="billing" element={<ModuleGate module="payments"><RequireAuth><BillingPage /></RequireAuth></ModuleGate>} />
        <Route path="checkout" element={<ModuleGate module="payments"><RequireAuth><CheckoutPage /></RequireAuth></ModuleGate>} />
        <Route path="pay/sandbox/:ref" element={<RequireAuth><SandboxPayPage /></RequireAuth>} />
        <Route path="receipts/:orderId" element={<RequireAuth><ReceiptPage /></RequireAuth>} />
        <Route path="account" element={<RequireAuth><AccountPage /></RequireAuth>} />
        <Route path="plans" element={<PlansAndTeamsPage />} />
        <Route path="help" element={<HelpCenterPage />} />
        <Route path="about" element={<CompanyPage />} />
        <Route path="login" element={<LoginPage />} /><Route path="register" element={<RegisterPage />} /><Route path="forgot-password" element={<ForgotPage />} /><Route path="reset-password" element={<ResetPage />} />
        <Route path="verify-email" element={<VerifyEmailPage />} /><Route path="auth/callback" element={<OAuthCallback />} />
        <Route path="*" element={<div className="container page"><Alert tone="info" title="Page not found">That page doesn’t exist. <Link to="/">Go to the marketplace</Link>.</Alert></div>} />
      </Route>
    </Routes>
  );
}
void Search;
