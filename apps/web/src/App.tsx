import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Boxes,
  Building2,
  ChevronDown,
  Compass,
  CornerDownLeft,
  CreditCard,
  FolderGit2,
  Heart,
  Layers,
  LifeBuoy,
  LogIn,
  LogOut,
  Menu,
  Palette,
  Rocket,
  Search,
  UserRound,
} from 'lucide-react';
import { useAuth } from '@solucien/auth/react';
import { relativeTime } from '@solucien/utils';
import type { HelpArticleDto, NotificationDto, Project, TemplateCard } from '@solucien/types';
import { COMPANY_INFO } from '@solucien/config';
import { Alert, Avatar, Dropdown, LocaleToggle, Logo, PageLoading, useDebounced, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from './api';
import { usePlatform } from './platform';
import { GLASS_LABELS, WebGlassProvider, useWebGlass } from './glass';
import { Home, Catalogue } from './pages/Marketplace';
import { ForgotPage, LoginPage, OAuthCallback, RegisterPage, ResetPage, VerifyEmailPage } from './pages/Auth';
const TemplateDetail = lazy(() => import('./pages/TemplateDetail').then((m) => ({ default: m.TemplateDetail })));
const StartProject = lazy(() => import('./pages/StartProject').then((m) => ({ default: m.StartProject })));
const ProjectsList = lazy(() => import('./pages/Projects').then((m) => ({ default: m.ProjectsList })));
const ProjectWorkspace = lazy(() => import('./pages/Projects').then((m) => ({ default: m.ProjectWorkspace })));
const BillingPage = lazy(() => import('./pages/Billing').then((m) => ({ default: m.BillingPage })));
const CheckoutPage = lazy(() => import('./pages/Billing').then((m) => ({ default: m.CheckoutPage })));
const ReceiptPage = lazy(() => import('./pages/Billing').then((m) => ({ default: m.ReceiptPage })));
const SandboxPayPage = lazy(() => import('./pages/Billing').then((m) => ({ default: m.SandboxPayPage })));
const AccountPage = lazy(() => import('./pages/Account').then((m) => ({ default: m.AccountPage })));
const PlansAndTeamsPage = lazy(() => import('./pages/PlansAndTeams').then((m) => ({ default: m.PlansAndTeamsPage })));
const HelpCenterPage = lazy(() => import('./pages/HelpCenter').then((m) => ({ default: m.HelpCenterPage })));
const CompanyPage = lazy(() => import('./pages/Company').then((m) => ({ default: m.CompanyPage })));
const FavoritesPage = lazy(() => import('./pages/Favorites').then((m) => ({ default: m.FavoritesPage })));
const SharedPreviewPage = lazy(() => import('./pages/SharedPreview').then((m) => ({ default: m.SharedPreviewPage })));

function NotificationBell() {
  const nav = useNavigate();
  const [data, setData] = useState<{ items: NotificationDto[]; unread: number } | null>(null);
  const load = () => api.notifications().then((d) => setData({ items: d?.items ?? [], unread: d?.unread ?? 0 })).catch(() => undefined);
  useEffect(() => {
    void load();
    const tick = () => { if (!document.hidden) void load(); };
    const t = setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, []);
  const open = async (n: NotificationDto) => {
    if (!n.readAt) { await api.markRead(n.id).catch(() => undefined); void load(); }
    if (n.link) nav(n.link);
  };
  return (
    <div className="bell">
      <Dropdown
        label="Notifications"
        trigger={<><Bell size={16} />{data && data.unread > 0 && <span className="count">{data.unread > 9 ? '9+' : data.unread}</span>}</>}
      >
        <div className="notif-menu" style={{ margin: -6 }}>
          <div className="row-between" style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
            <strong>Notifications</strong>
            {data && data.unread > 0 && (
              <button className="btn btn-ghost btn-sm" onClick={async () => { try { await api.markAllRead(); void load(); } catch { /* ignore */ } }}>
                Mark all read
              </button>
            )}
          </div>
          {!data || data.items.length === 0 ? (
            <div className="empty" style={{ padding: 28 }}><p>You’re all caught up.</p></div>
          ) : data.items.map((n) => (
            <button key={n.id} className={`n ${n.readAt ? '' : 'unread'}`} onClick={() => open(n)}>
              <div className="strong small">{n.title}</div>
              {n.body && <div className="small muted">{n.body}</div>}
              <div className="small muted" style={{ marginTop: 2 }}>{relativeTime(n.createdAt)}</div>
            </button>
          ))}
        </div>
      </Dropdown>
    </div>
  );
}

interface CmdItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  run: () => void;
}

function WebQuickJump({
  open,
  onClose,
  onCycleGlass,
  onLogout,
}: {
  open: boolean;
  onClose: () => void;
  onCycleGlass: () => void;
  onLogout: () => void;
}) {
  const nav = useNavigate();
  const { user } = useAuth();
  const { config } = usePlatform();
  const { glass } = useWebGlass();
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 200);
  const [active, setActive] = useState(0);
  const [templates, setTemplates] = useState<TemplateCard[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [articles, setArticles] = useState<HelpArticleDto[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = dq.trim();
    if (!open || term.length < 2) {
      setTemplates([]);
      setProjects([]);
      setArticles([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    const lc = term.toLowerCase();
    setSearching(true);
    Promise.all([
      config.modules.marketplace ? api.catalogue({ q: term, page: 1, pageSize: 5 }).catch(() => null) : Promise.resolve(null),
      user && config.modules.marketplace ? api.projects({ q: term }).catch(() => []) : Promise.resolve([]),
      api.helpArticles().catch(() => []),
    ]).then(([tplRes, prjRes, artRes]) => {
      if (cancelled) return;
      setTemplates(tplRes?.data ?? []);
      setProjects(Array.isArray(prjRes) ? prjRes.slice(0, 4) : []);
      setArticles(
        (Array.isArray(artRes) ? artRes : [])
          .filter((a) => `${a.title} ${a.category} ${a.body}`.toLowerCase().includes(lc))
          .slice(0, 3),
      );
      setSearching(false);
    });
    return () => { cancelled = true; };
  }, [open, dq, config.modules.marketplace, user]);

  const commands = useMemo<CmdItem[]>(() => {
    const navItems: CmdItem[] = [];
    if (config.modules.marketplace) {
      navItems.push({ id: 'nav:/', group: t('web.secExplore'), label: t('nav.marketplace'), hint: '/', icon: <Compass size={16} />, run: () => { nav('/'); onClose(); } });
      navItems.push({ id: 'nav:/templates', group: t('web.secExplore'), label: t('nav.browseAll'), hint: '/templates', icon: <Boxes size={16} />, run: () => { nav('/templates'); onClose(); } });
      if (user) navItems.push({ id: 'nav:/favorites', group: t('web.secExplore'), label: t('nav.saved'), hint: '/favorites', icon: <Heart size={16} />, run: () => { nav('/favorites'); onClose(); } });
      navItems.push({ id: 'nav:/projects', group: t('web.secWorkspace'), label: t('nav.myProjects'), hint: '/projects', icon: <FolderGit2 size={16} />, run: () => { nav('/projects'); onClose(); } });
    }
    if (user && config.modules.payments) {
      navItems.push({ id: 'nav:/billing', group: t('web.secWorkspace'), label: t('nav.billing'), hint: '/billing', icon: <CreditCard size={16} />, run: () => { nav('/billing'); onClose(); } });
    }
    navItems.push({ id: 'nav:/plans', group: t('web.secWorkspace'), label: t('nav.plans'), hint: '/plans', icon: <Layers size={16} />, run: () => { nav('/plans'); onClose(); } });
    navItems.push({ id: 'nav:/help', group: t('web.secCompany'), label: t('nav.help'), hint: '/help', icon: <LifeBuoy size={16} />, run: () => { nav('/help'); onClose(); } });
    navItems.push({ id: 'nav:/about', group: t('web.secCompany'), label: t('nav.about'), hint: '/about', icon: <Building2 size={16} />, run: () => { nav('/about'); onClose(); } });
    if (user) {
      navItems.push({ id: 'nav:/account', group: t('web.secWorkspace'), label: t('nav.account'), hint: '/account', icon: <UserRound size={16} />, run: () => { nav('/account'); onClose(); } });
    }
    const actions: CmdItem[] = [
      { id: 'act:theme', group: t('web.quickActions'), label: t('web.switchTheme'), hint: GLASS_LABELS[glass], icon: <Palette size={16} />, run: () => { onCycleGlass(); } },
    ];
    if (user) {
      actions.push({ id: 'act:logout', group: t('web.quickActions'), label: t('nav.signOut'), hint: t('web.endSession'), icon: <LogOut size={16} />, run: () => { onClose(); onLogout(); } });
    } else {
      actions.push({ id: 'act:login', group: t('web.quickActions'), label: t('nav.signIn'), hint: '/login', icon: <LogIn size={16} />, run: () => { nav('/login'); onClose(); } });
    }
    return [...navItems, ...actions];
  }, [config.modules.marketplace, config.modules.payments, glass, nav, onClose, onCycleGlass, onLogout, t, user]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const base = term ? commands.filter((c) => `${c.label} ${c.group} ${c.hint ?? ''}`.toLowerCase().includes(term)) : commands;
    if (term.length < 2) return base;
    const liveTpl: CmdItem[] = templates.map((tpl) => ({
      id: `tpl:${tpl.id}`,
      group: t('nav.marketplace'),
      label: tpl.name,
      hint: tpl.category,
      icon: <Boxes size={16} />,
      run: () => { nav(`/templates/${tpl.slug}`); onClose(); },
    }));
    const livePrj: CmdItem[] = projects.map((p) => ({
      id: `prj:${p.id}`,
      group: t('web.quickProjects'),
      label: p.name,
      hint: p.status,
      icon: <FolderGit2 size={16} />,
      run: () => { nav(`/projects/${p.id}`); onClose(); },
    }));
    const liveArt: CmdItem[] = articles.map((a) => ({
      id: `art:${a.id}`,
      group: t('web.quickHelp'),
      label: a.title,
      hint: a.category,
      icon: <LifeBuoy size={16} />,
      run: () => { nav('/help'); onClose(); },
    }));
    return [...base, ...liveTpl, ...livePrj, ...liveArt];
  }, [commands, q, templates, projects, articles, nav, onClose, t]);

  const grouped = useMemo(() => {
    const map = new Map<string, CmdItem[]>();
    for (const item of filtered) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setActive(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { cancelAnimationFrame(id); document.body.style.overflow = prevOverflow; };
  }, [open]);

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLButtonElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  if (!open) return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (filtered.length ? (i + 1) % filtered.length : 0)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0)); }
    else if (e.key === 'Enter' && filtered[active]) { e.preventDefault(); filtered[active].run(); }
  };

  let cursor = -1;
  return createPortal(
    <div className="v2-cmd-overlay" role="dialog" aria-modal="true" aria-label={t('web.searchPlaceholder')} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="v2-cmd-panel" onKeyDown={onKeyDown}>
        <div className="v2-cmd-search">
          <Search size={17} className="v2-cmd-search-icon" aria-hidden />
          <input
            ref={inputRef}
            className="v2-cmd-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('web.cmdPlaceholder')}
            aria-label={t('web.cmdPlaceholder')}
          />
          <button type="button" className="v2-cmd-esc" onClick={onClose}>Esc</button>
        </div>
        <div className="v2-cmd-list" ref={listRef}>
          {filtered.length === 0 ? (
            <div className="v2-cmd-empty">
              <Search size={20} />
              <span>{searching ? t('web.searching') : `${t('web.noResults')} “${q}”`}</span>
            </div>
          ) : grouped.map(([group, items]) => (
            <div key={group} className="v2-cmd-group">
              <div className="v2-cmd-group-label">{group}</div>
              {items.map((item) => {
                cursor += 1;
                const idx = cursor;
                const isActive = idx === active;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-idx={idx}
                    className={`v2-cmd-item${isActive ? ' active' : ''}`}
                    onMouseEnter={() => setActive(idx)}
                    onClick={item.run}
                  >
                    <span className="v2-cmd-icon">{item.icon}</span>
                    <span className="v2-cmd-label truncate">{item.label}</span>
                    {item.hint && <span className="v2-cmd-hint mono">{item.hint}</span>}
                    {isActive && <span className="v2-cmd-enter"><CornerDownLeft size={12} /></span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="v2-cmd-footer">
          <div className="v2-cmd-keys">
            <span><kbd>↑</kbd><kbd>↓</kbd> {t('web.navigate')}</span>
            <span><kbd>↵</kbd> {t('web.open')}</span>
            <span><kbd>Esc</kbd> {t('web.close')}</span>
          </div>
          <span className="mono">{searching ? t('web.searching') : `${filtered.length} ${filtered.length === 1 ? t('web.result') : t('web.results')}`}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Layout() {
  const { user, logout } = useAuth();
  const { config } = usePlatform();
  const { glass, cycleGlass } = useWebGlass();
  const { t, setLocale } = useI18n();
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const [sent, setSent] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [catalogCount, setCatalogCount] = useState<number>(0);
  const [userStats, setUserStats] = useState<{ projects: number; saved: number } | null>(null);

  useEffect(() => {
    if (user?.locale && (user.locale === 'en' || user.locale === 'af' || user.locale === 'fr')) {
      try { if (!localStorage.getItem('sl-locale')) setLocale(user.locale); } catch { /* ignore */ }
    }
  }, [user?.locale, setLocale]);

  useEffect(() => {
    if (!config.modules.marketplace) return;
    api.facets()
      .then((f) => {
        const sum = (f?.categories ?? []).reduce((a, c) => a + Number(c.count || 0), 0);
        setCatalogCount(sum);
      })
      .catch(() => undefined);
  }, [config.modules.marketplace]);

  useEffect(() => {
    if (!user || !config.modules.marketplace) { setUserStats(null); return; }
    Promise.all([
      api.projects().catch(() => []),
      api.favorites().catch(() => []),
    ]).then(([prjs, favs]) => {
      setUserStats({
        projects: Array.isArray(prjs) ? prjs.length : 0,
        saved: Array.isArray(favs) ? favs.length : 0,
      });
    });
  }, [user, config.modules.marketplace, loc.pathname]);

  useEffect(() => { setMenuOpen(false); }, [loc.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setJumpOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleCycleGlass = () => {
    const next = cycleGlass();
    toast.info(t('web.themeUpdated'), GLASS_LABELS[next]);
  };

  const handleLogout = async () => {
    await logout();
    nav('/');
  };

  return (
    <div className="web-shell" data-web-glass={glass}>
      <div className={`scrim ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)} />

      <aside className={`sidebar ${menuOpen ? 'open' : ''}`} aria-label="Primary">
        <div className="sidebar-head">
          <Link to="/" aria-label={`${config.brand.name} home`} style={{ display: 'inline-flex', alignItems: 'center' }}>
            <Logo name={config.brand.name} size={22} />
          </Link>
          <div className="sidebar-sub">{t('web.marketplaceSub')}</div>
        </div>

        {config.modules.marketplace && (
          <div>
            <div className="nav-section">{t('web.secExplore')}</div>
            <NavLink to="/" end className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Compass size={17} /><span className="truncate">{t('nav.marketplace')}</span></NavLink>
            <NavLink to="/templates" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Boxes size={17} /><span className="truncate">{t('nav.browseAll')}</span></NavLink>
            {user && <NavLink to="/favorites" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Heart size={17} /><span className="truncate">{t('nav.saved')}</span></NavLink>}
          </div>
        )}

        <div>
          <div className="nav-section">{t('web.secWorkspace')}</div>
          {config.modules.marketplace && user && <NavLink to="/projects" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><FolderGit2 size={17} /><span className="truncate">{t('nav.myProjects')}</span></NavLink>}
          {config.modules.payments && user && <NavLink to="/billing" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><CreditCard size={17} /><span className="truncate">{t('nav.billing')}</span></NavLink>}
          <NavLink to="/plans" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Layers size={17} /><span className="truncate">{t('nav.plans')}</span></NavLink>
          {user && <NavLink to="/account" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><UserRound size={17} /><span className="truncate">{t('nav.account')}</span></NavLink>}
        </div>

        <div>
          <div className="nav-section">{t('web.secCompany')}</div>
          <NavLink to="/help" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><LifeBuoy size={17} /><span className="truncate">{t('nav.help')}</span></NavLink>
          <NavLink to="/about" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Building2 size={17} /><span className="truncate">{t('nav.about')}</span></NavLink>
        </div>

        <div className="sidebar-footer">
          {user && userStats ? (
            <div className="sidebar-meter">
              <div className="sidebar-meter-row">
                <span>{t('web.projectsCount')}</span>
                <strong className="tabular">{userStats.projects}</strong>
              </div>
              <div className="sidebar-meter-row">
                <span>{t('web.savedCount')}</span>
                <strong className="tabular">{userStats.saved}{catalogCount > 0 ? ` / ${catalogCount}` : ''}</strong>
              </div>
              {catalogCount > 0 && (
                <div className="sidebar-meter-track">
                  <div className="sidebar-meter-fill" style={{ width: `${Math.min(100, Math.round((userStats.saved / catalogCount) * 100))}%` }} />
                </div>
              )}
            </div>
          ) : null}
          {user ? (
            <Link to="/account" className="sidebar-user-btn">
              <Avatar name={user.name} />
              <div className="grow truncate">
                <div className="truncate strong">{user.name}</div>
                <small className="truncate">{user.email}</small>
              </div>
            </Link>
          ) : (
            <div className="sidebar-cta-card">
              <div className="row-sm"><Rocket size={14} /><strong>{t('web.guestTitle')}</strong></div>
              <span>{t('web.guestSub')}</span>
              <Link className="btn btn-sm" to="/register">{t('nav.getStarted')}</Link>
            </div>
          )}
        </div>
      </aside>

      <div className="web-main">
        <header className="topbar">
          <div className="row" style={{ flex: 1, minWidth: 0, gap: 10 }}>
            <button
              type="button"
              className="btn btn-ghost btn-icon menu-toggle"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Menu size={18} />
            </button>
            <button type="button" className="v2-search-pill" onClick={() => setJumpOpen(true)}>
              <Search size={15} />
              <span>{t('web.searchPlaceholder')}</span>
              <kbd>Ctrl K</kbd>
            </button>
            {config.provisioningMode === 'sandbox' && (
              <span className="v2-env-chip"><span className="env-dot sandbox" aria-hidden />sandbox</span>
            )}
          </div>

          <div className="v2-top-actions">
            <span className="v2-top-locale"><LocaleToggle onSelect={(l) => { if (user) void api.setLocale(l).catch(() => undefined); }} /></span>
            <button
              type="button"
              className="v2-icon-pill"
              aria-label={`${t('web.switchTheme')} (${GLASS_LABELS[glass]})`}
              title={`${t('web.switchTheme')}: ${GLASS_LABELS[glass]}`}
              onClick={handleCycleGlass}
            >
              <Palette size={16} />
            </button>
            {user ? (
              <>
                {config.modules.notifications && <NotificationBell />}
                <div className="v2-top-user-dd">
                  <Dropdown
                    label="Account menu"
                    trigger={
                      <>
                        <Avatar name={user.name} />
                        <span className="v2-top-user-meta">
                          <strong>{user.name}</strong>
                          <small>{user.role === 'user' ? 'Customer' : user.role.replace('_', ' ')}</small>
                        </span>
                        <ChevronDown size={14} style={{ opacity: 0.78 }} />
                      </>
                    }
                  >
                    <div style={{ padding: '8px 10px' }}>
                      <div className="strong">{user.name}</div>
                      <div className="small muted">{user.email}</div>
                    </div>
                    <hr />
                    <Link to="/account"><UserRound size={16} />{t('nav.account')}</Link>
                    {config.modules.marketplace && (
                      <>
                        <Link to="/favorites"><Heart size={16} />{t('nav.saved')}</Link>
                        <Link to="/projects"><FolderGit2 size={16} />{t('nav.myProjects')}</Link>
                      </>
                    )}
                    {config.modules.payments && <Link to="/billing"><CreditCard size={16} />{t('nav.billing')}</Link>}
                    <hr />
                    <button onClick={() => void handleLogout()}><LogOut size={16} />{t('nav.signOut')}</button>
                  </Dropdown>
                </div>
              </>
            ) : (
              <>
                <Link className="v2-top-auth-link" to="/login">{t('nav.signIn')}</Link>
                <Link className="v2-top-auth-cta" to="/register">{t('nav.getStarted')}</Link>
              </>
            )}
          </div>
        </header>

        {user && !user.emailVerified && (
          <div className="glass-banner warning" role="status">
            <span>Please verify your email address to secure your account.</span>
            {sent ? <span>Verification email sent.</span> : (
              <button
                className="btn btn-sm btn-secondary"
                onClick={async () => { try { await api.resendVerification(); setSent(true); } catch (e) { toast.error('Could not send', errMsg(e)); } }}
              >
                Resend email
              </button>
            )}
          </div>
        )}
        {config.provisioningMode === 'sandbox' && (
          <div className="glass-banner info" role="status">
            <span className="row-sm"><span className="banner-dot" aria-hidden />{t('banner.demo')}</span>
          </div>
        )}

        <main id="main" className="web-content"><Outlet /></main>

        <footer className="web-footer">
          <div className="footer-grid">
            <div className="stack-sm">
              <Logo name={config.brand.name} size={20} />
              <p className="small muted" style={{ maxWidth: 280 }}>{COMPANY_INFO.summary}</p>
              <div className="small muted" style={{ marginTop: 4 }}>
                {COMPANY_INFO.addressLines.map((line) => <div key={line}>{line}</div>)}
              </div>
              <div className="row-sm small"><a href={COMPANY_INFO.phoneHref}>{COMPANY_INFO.phone}</a><span>·</span><a href={`mailto:${COMPANY_INFO.email}`}>{COMPANY_INFO.email}</a></div>
            </div>
            <div className="footer-col"><h4>{t('footer.company')}</h4><Link to="/about">{t('nav.about')}</Link><Link to="/about#contact">{t('footer.contact')}</Link><Link to="/plans">{t('nav.plans')}</Link><Link to="/help">{t('footer.help')}</Link><a href={COMPANY_INFO.blogUrl} target="_blank" rel="noreferrer noopener">{t('footer.blog')}</a></div>
            <div className="footer-col"><h4>{t('footer.products')}</h4>{COMPANY_INFO.products.map((p) => p.url ? <a key={p.name} href={p.url} target="_blank" rel="noreferrer noopener">{p.name}</a> : <Link key={p.name} to="/about">{p.name}</Link>)}</div>
            <div className="footer-col"><h4>{t('footer.legal')}</h4>{COMPANY_INFO.legal.map((l) => <a key={l.label} href={l.url} target="_blank" rel="noreferrer noopener">{l.label}</a>)}</div>
            <div className="footer-col"><h4>{t('footer.connect')}</h4>{COMPANY_INFO.socials.map((s) => <a key={s.label} href={s.url} target="_blank" rel="noreferrer noopener">{s.label}</a>)}</div>
          </div>
          <div className="footer-bottom row-between wrap">
            <span>© {new Date().getFullYear()} {COMPANY_INFO.legalName} · Reg. {COMPANY_INFO.registrationNumber}</span>
            <a href={`mailto:${config.brand.supportEmail || COMPANY_INFO.email}`}>{config.brand.supportEmail || COMPANY_INFO.email}</a>
          </div>
        </footer>
      </div>

      <nav className="mobile-tabbar" aria-label="Bottom navigation">
        <NavLink to="/" end><Compass size={18} /><span>{t('mobile.explore')}</span></NavLink>
        <NavLink to={user ? '/favorites' : '/templates'}><Heart size={18} /><span>{user ? t('nav.saved') : t('mobile.browse')}</span></NavLink>
        <NavLink to="/projects"><FolderGit2 size={18} /><span>{t('mobile.projects')}</span></NavLink>
        <NavLink to="/help"><LifeBuoy size={18} /><span>{t('nav.help')}</span></NavLink>
        <NavLink to={user ? '/account' : '/login'}><UserRound size={18} /><span>{user ? t('mobile.account') : t('nav.signIn')}</span></NavLink>
      </nav>

      <WebQuickJump open={jumpOpen} onClose={() => setJumpOpen(false)} onCycleGlass={handleCycleGlass} onLogout={() => void handleLogout()} />
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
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
    <WebGlassProvider>
      <Suspense fallback={<div className="container page"><PageLoading /></div>}>
        <Routes>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="forgot-password" element={<ForgotPage />} />
          <Route path="reset-password" element={<ResetPage />} />
          <Route path="verify-email" element={<VerifyEmailPage />} />
          <Route path="auth/callback" element={<OAuthCallback />} />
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
            <Route path="preview/:token" element={<SharedPreviewPage />} />
            <Route path="*" element={<div className="container page"><Alert tone="info" title="Page not found">That page doesn’t exist. <Link to="/">Go to the marketplace</Link>.</Alert></div>} />
          </Route>
        </Routes>
      </Suspense>
    </WebGlassProvider>
  );
}
