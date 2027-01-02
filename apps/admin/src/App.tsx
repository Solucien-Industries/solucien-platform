import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Activity, BadgePercent, Bell, Boxes, CornerDownLeft, CreditCard, FolderGit2, GitBranch, History, Layers, LayoutDashboard, LifeBuoy, LogOut, Menu, MessageSquare, Palette, Search, Settings2, ShieldCheck, Users as UsersIcon, Workflow } from 'lucide-react';
import { useAuth } from '@solucien/auth/react';
import type { ModuleId } from '@solucien/config';
import type { MfaSetupResult } from '@solucien/types';
import { Alert, Avatar, Button, LocaleToggle, Logo, Modal, PageLoading, TextField, useAsync, useDebounced, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from './api';
import { usePlatform } from './platform';
import { LoginPage } from './pages/Login';
import { Dashboard } from './pages/Dashboard';

const TemplatesPage = lazy(() => import('./pages/Templates').then((m) => ({ default: m.TemplatesPage })));
const TemplateEditor = lazy(() => import('./pages/TemplateEditor').then((m) => ({ default: m.TemplateEditor })));
const SourcesPage = lazy(() => import('./pages/Sources').then((m) => ({ default: m.SourcesPage })));
const ProvisioningPage = lazy(() => import('./pages/Provisioning').then((m) => ({ default: m.ProvisioningPage })));
const ProjectsPage = lazy(() => import('./pages/Projects').then((m) => ({ default: m.ProjectsPage })));
const UsersPage = lazy(() => import('./pages/Users').then((m) => ({ default: m.UsersPage })));
const RolesPage = lazy(() => import('./pages/Users').then((m) => ({ default: m.RolesPage })));
const PaymentsPage = lazy(() => import('./pages/Commerce').then((m) => ({ default: m.PaymentsPage })));
const PromotionsPage = lazy(() => import('./pages/Commerce').then((m) => ({ default: m.PromotionsPage })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const AuditPage = lazy(() => import('./pages/Audit').then((m) => ({ default: m.AuditPage })));
const LeadsPage = lazy(() => import('./pages/Growth').then((m) => ({ default: m.LeadsPage })));
const MonitoringPage = lazy(() => import('./pages/Growth').then((m) => ({ default: m.MonitoringPage })));
const SubscriptionsAdminPage = lazy(() => import('./pages/Growth').then((m) => ({ default: m.SubscriptionsAdminPage })));
const SupportAdminPage = lazy(() => import('./pages/Growth').then((m) => ({ default: m.SupportAdminPage })));

type GlassStyle = 'ocean' | 'solucien' | 'midnight';
const GLASS_ORDER: GlassStyle[] = ['ocean', 'solucien', 'midnight'];
const GLASS_LABELS: Record<GlassStyle, string> = { ocean: 'Ocean Glass', solucien: 'Solucien Glass', midnight: 'Midnight Glass' };

interface NavDef { to: string; labelKey: string; fallback: string; icon: ReactNode; perm: string; module?: ModuleId; badgeKey?: 'review' | 'failed' | 'leads' | 'tickets' }
const NAV: Array<{ sectionKey: string; items: NavDef[] }> = [
  { sectionKey: 'adm.secDashboard', items: [
    { to: '/', labelKey: 'adm.navDashboard', fallback: 'Dashboard', icon: <LayoutDashboard size={17} />, perm: 'dashboard.view' },
    { to: '/monitoring', labelKey: 'adm.navMonitoring', fallback: 'Monitoring & funnel', icon: <Activity size={17} />, perm: 'dashboard.view' },
  ] },
  { sectionKey: 'adm.secMarketplace', items: [
    { to: '/templates', labelKey: 'adm.navTemplates', fallback: 'Templates', icon: <Boxes size={17} />, perm: 'template.view', module: 'marketplace', badgeKey: 'review' },
    { to: '/provisioning', labelKey: 'adm.navProvisioning', fallback: 'Provisioning', icon: <Workflow size={17} />, perm: 'template.view_provisioning', module: 'marketplace', badgeKey: 'failed' },
    { to: '/sources', labelKey: 'adm.navSources', fallback: 'Sources & GitHub', icon: <GitBranch size={17} />, perm: 'template.view', module: 'marketplace' },
    { to: '/projects', labelKey: 'adm.navProjects', fallback: 'Customer projects', icon: <FolderGit2 size={17} />, perm: 'project.support_view', module: 'marketplace' },
  ] },
  { sectionKey: 'adm.secCommerce', items: [
    { to: '/payments', labelKey: 'adm.navPayments', fallback: 'Payments', icon: <CreditCard size={17} />, perm: 'payment.view', module: 'payments' },
    { to: '/subscriptions', labelKey: 'adm.navSubscriptions', fallback: 'Subscriptions', icon: <Layers size={17} />, perm: 'subscription.view' },
    { to: '/promotions', labelKey: 'adm.navPromotions', fallback: 'Promotions', icon: <BadgePercent size={17} />, perm: 'promotion.view', module: 'promotions' },
    { to: '/leads', labelKey: 'adm.navLeads', fallback: 'Sales leads', icon: <MessageSquare size={17} />, perm: 'lead.view', badgeKey: 'leads' },
  ] },
  { sectionKey: 'adm.secSystem', items: [
    { to: '/support', labelKey: 'adm.navSupport', fallback: 'Support & notices', icon: <LifeBuoy size={17} />, perm: 'support.view', badgeKey: 'tickets' },
    { to: '/users', labelKey: 'adm.navUsers', fallback: 'Users', icon: <UsersIcon size={17} />, perm: 'user.view' },
    { to: '/roles', labelKey: 'adm.navRoles', fallback: 'Roles & permissions', icon: <ShieldCheck size={17} />, perm: 'role.view' },
    { to: '/settings', labelKey: 'adm.navSettings', fallback: 'Platform settings', icon: <Settings2 size={17} />, perm: 'config.view' },
    { to: '/audit', labelKey: 'adm.navAudit', fallback: 'Audit log', icon: <History size={17} />, perm: 'audit.view' },
  ] },
];

function StaffMfaModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const { t } = useI18n();
  const mfa = useAsync(() => (open ? api.mfaStatus() : Promise.resolve(null)), [open]);
  const [setup, setSetup] = useState<MfaSetupResult | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disablePw, setDisablePw] = useState('');
  if (!open) return null;
  return (
    <Modal open onClose={() => { setSetup(null); setCode(''); setCodes(null); onClose(); }} title={t('adm.cmdSecurity')} footer={<Button onClick={onClose}>{t('common.close')}</Button>}>
      <div className="stack">
        {mfa.data?.enabled ? <>
          <Alert tone="success" title="Two-factor sign-in is active">Recovery codes remaining: <strong className="tabular">{mfa.data.recoveryCodesRemaining}</strong></Alert>
          <div className="row wrap"><TextField label="Password to disable" type="password" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} />
            <Button variant="danger-outline" style={{ alignSelf: 'end' }} disabled={!disablePw} onClick={async () => {
              try { await api.mfaDisable({ password: disablePw }); setDisablePw(''); mfa.reload(); toast.success('Two-factor disabled'); } catch (e) { toast.error('Could not disable', errMsg(e)); }
            }}>Disable 2FA</Button></div>
        </> : !setup ? (
          <div className="stack-sm">
            <p className="small text-2">Protect your administrator account with an authenticator app and single-use recovery codes.</p>
            <div><Button variant="primary" onClick={async () => { try { setSetup(await api.mfaSetup()); setCodes(null); } catch (e) { toast.error('Could not start setup', errMsg(e)); } }}><ShieldCheck size={15} />Set up authenticator app</Button></div>
          </div>
        ) : (
          <div className="stack">
            <Alert tone="info" title="Add to your authenticator app">Key: <code>{setup.secret}</code></Alert>
            <div className="small muted mono" style={{ wordBreak: 'break-all' }}>{setup.otpauthUri}</div>
            <div className="row wrap"><TextField label="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
              <Button variant="primary" style={{ alignSelf: 'end' }} disabled={code.trim().length < 6} onClick={async () => {
                try { const r = await api.mfaEnable(code.trim()); setCodes(r.recoveryCodes); setSetup(null); setCode(''); mfa.reload(); toast.success('Two-factor enabled'); } catch (e) { toast.error('Invalid code', errMsg(e)); }
              }}>Enable 2FA</Button></div>
          </div>
        )}
        {codes && <Alert tone="warning" title="Save these recovery codes — shown once"><div className="grid grid-2 mono small" style={{ marginTop: 8 }}>{codes.map((c) => <code key={c}>{c}</code>)}</div></Alert>}
      </div>
    </Modal>
  );
}

interface CmdItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  badge?: number;
  run: () => void;
}

function QuickJump({
  open,
  onClose,
  sections,
  counts,
  glassLabel,
  onCycleGlass,
  onOpenMfa,
  onLogout,
}: {
  open: boolean;
  onClose: () => void;
  sections: Array<{ sectionKey: string; items: NavDef[] }>;
  counts: { review: number; failed: number; leads: number; tickets: number };
  glassLabel: string;
  onCycleGlass: () => void;
  onOpenMfa: () => void;
  onLogout: () => void;
}) {
  const nav = useNavigate();
  const { can } = useAuth();
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 200);
  const [active, setActive] = useState(0);
  const [entities, setEntities] = useState<CmdItem[]>([]);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = dq.trim();
    if (!open || term.length < 2) { setEntities([]); setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    Promise.all([
      can('template.view') ? api.adminTemplates({ q: term, page: 1 }).catch(() => null) : Promise.resolve(null),
      can('user.view') ? api.users({ q: term, page: 1 }).catch(() => null) : Promise.resolve(null),
      can('project.support_view') ? api.adminProjects({ q: term, page: 1 }).catch(() => null) : Promise.resolve(null),
    ]).then(([tpls, usrs, prjs]) => {
      if (cancelled) return;
      const out: CmdItem[] = [];
      for (const tpl of (tpls?.data ?? []).slice(0, 4)) {
        out.push({ id: `tpl:${tpl.id}`, group: t('adm.navTemplates'), label: tpl.name, hint: tpl.status.replace('_', ' '), icon: <Boxes size={16} />, run: () => { nav(`/templates/${tpl.id}`); onClose(); } });
      }
      for (const u of (usrs?.data ?? []).slice(0, 4)) {
        out.push({ id: `usr:${u.id}`, group: t('adm.navUsers'), label: u.name || u.email, hint: u.email, icon: <UsersIcon size={16} />, run: () => { nav('/users'); onClose(); } });
      }
      for (const p of (prjs?.data ?? []).slice(0, 4)) {
        out.push({ id: `prj:${p.id}`, group: t('adm.tabProjects'), label: p.name, hint: p.status, icon: <FolderGit2 size={16} />, run: () => { nav('/projects'); onClose(); } });
      }
      setEntities(out);
      setSearching(false);
    });
    return () => { cancelled = true; };
  }, [open, dq]); // eslint-disable-line react-hooks/exhaustive-deps

  const allCommands = useMemo<CmdItem[]>(() => {
    const pageCmds: CmdItem[] = sections.flatMap((s) =>
      s.items.map((i) => ({
        id: `nav:${i.to}`,
        group: t(s.sectionKey),
        label: t(i.labelKey, i.fallback),
        hint: i.to,
        icon: i.icon,
        badge: i.badgeKey ? counts[i.badgeKey] : 0,
        run: () => { nav(i.to); onClose(); },
      })),
    );
    const actionCmds: CmdItem[] = [
      { id: 'act:theme', group: t('adm.cmdQuickActions'), label: t('adm.cmdSwitchTheme'), hint: glassLabel, icon: <Palette size={16} />, run: () => { onCycleGlass(); } },
      { id: 'act:mfa', group: t('adm.cmdQuickActions'), label: t('adm.cmdSecurity'), hint: '2FA', icon: <ShieldCheck size={16} />, run: () => { onClose(); onOpenMfa(); } },
      { id: 'act:logout', group: t('adm.cmdQuickActions'), label: t('adm.signOut'), hint: t('adm.cmdEndSession'), icon: <LogOut size={16} />, run: () => { onClose(); onLogout(); } },
    ];
    return [...pageCmds, ...actionCmds];
  }, [sections, counts, glassLabel, nav, onClose, onCycleGlass, onOpenMfa, onLogout, t]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return allCommands;
    const base = allCommands.filter(
      (c) => c.label.toLowerCase().includes(term) || c.group.toLowerCase().includes(term) || (c.hint ?? '').toLowerCase().includes(term),
    );
    return [...entities, ...base];
  }, [allCommands, entities, q]);

  const grouped = useMemo(() => {
    const groups: Array<{ name: string; items: Array<{ item: CmdItem; flatIdx: number }> }> = [];
    const map = new Map<string, Array<{ item: CmdItem; flatIdx: number }>>();
    filtered.forEach((item, flatIdx) => {
      let arr = map.get(item.group);
      if (!arr) { arr = []; map.set(item.group, arr); groups.push({ name: item.group, items: arr }); }
      arr.push({ item, flatIdx });
    });
    return groups;
  }, [filtered]);

  useEffect(() => {
    if (!open) return;
    setQ(''); setActive(0);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => { clearTimeout(focusTimer); document.body.style.overflow = prevOverflow; };
  }, [open]);

  useEffect(() => { if (open) setActive(0); }, [q, open]);
  useEffect(() => { if (open) listRef.current?.querySelector<HTMLElement>(`[data-cmd-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active, open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (filtered.length ? (i + 1) % filtered.length : 0)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0)); }
      else if (e.key === 'Enter' && filtered[active]) { e.preventDefault(); filtered[active]!.run(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, active, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="v2-cmd-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="v2-cmd-panel" role="dialog" aria-modal="true" aria-label="Quick jump">
        <div className="v2-cmd-search">
          <Search size={17} className="v2-cmd-search-icon" aria-hidden />
          <input ref={inputRef} type="text" className="v2-cmd-input" placeholder={t('adm.cmdPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search commands" autoComplete="off" spellCheck={false} />
          <button type="button" className="v2-cmd-esc" onClick={onClose} aria-label="Close quick jump">Esc</button>
        </div>
        <div className="v2-cmd-list" ref={listRef} role="listbox" aria-label="Commands">
          {grouped.length === 0 ? (
            <div className="v2-cmd-empty"><Search size={18} aria-hidden /><div>{t('adm.cmdNoResults')} “{q}”.</div></div>
          ) : grouped.map((g) => (
            <div key={g.name} className="v2-cmd-group">
              <div className="v2-cmd-group-label">{g.name}</div>
              {g.items.map(({ item, flatIdx }) => {
                const isActive = flatIdx === active;
                return (
                  <button key={item.id} type="button" role="option" aria-selected={isActive} data-cmd-idx={flatIdx} className={`v2-cmd-item${isActive ? ' active' : ''}`} onMouseEnter={() => setActive(flatIdx)} onClick={item.run}>
                    <span className="v2-cmd-icon">{item.icon}</span>
                    <span className="v2-cmd-label truncate">{item.label}</span>
                    {(item.badge ?? 0) > 0 && <span className="v2-cmd-badge">{item.badge! > 99 ? '99+' : item.badge}</span>}
                    {item.hint && <span className="v2-cmd-hint mono">{item.hint}</span>}
                    {isActive && <span className="v2-cmd-enter" aria-hidden><CornerDownLeft size={13} /></span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="v2-cmd-footer">
          <div className="v2-cmd-keys">
            <span><kbd>↑</kbd><kbd>↓</kbd> {t('adm.cmdNavigate')}</span>
            <span><kbd>↵</kbd> {t('adm.cmdOpen')}</span>
            <span><kbd>Esc</kbd> {t('adm.cmdClose')}</span>
          </div>
          <span className="mono">{searching ? t('adm.cmdSearching') : `${filtered.length} ${filtered.length === 1 ? t('adm.cmdResult') : t('adm.cmdResults')}`}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Shell() {
  const { user, can, logout, loading } = useAuth(); const { config } = usePlatform(); const loc = useLocation(); const nav = useNavigate();
  const { t, setLocale } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState(false); const [jumpOpen, setJumpOpen] = useState(false); const [mfaOpen, setMfaOpen] = useState(false); const [bellOpen, setBellOpen] = useState(false);
  const [glass, setGlass] = useState<GlassStyle>(() => {
    try { const s = localStorage.getItem('sl-admin-glass'); if (s === 'ocean' || s === 'solucien' || s === 'midnight') return s; } catch { /* ignore */ }
    return 'ocean';
  });
  const [counts, setCounts] = useState<{ review: number; failed: number; leads: number; tickets: number; pub: number; totalTpl: number }>({ review: 0, failed: 0, leads: 0, tickets: 0, pub: 0, totalTpl: 0 });

  // Respect persisted user locale preference on login when localStorage wasn't explicitly overridden in this session
  useEffect(() => {
    if (user?.locale && (user.locale === 'en' || user.locale === 'af' || user.locale === 'fr')) {
      try { if (!localStorage.getItem('sl-locale')) setLocale(user.locale); } catch { /* ignore */ }
    }
  }, [user?.locale, setLocale]);

  const cycleGlass = () => {
    const next = GLASS_ORDER[(GLASS_ORDER.indexOf(glass) + 1) % GLASS_ORDER.length]!;
    setGlass(next);
    try { localStorage.setItem('sl-admin-glass', next); } catch { /* ignore */ }
    toast.info(t('adm.themeUpdated'), GLASS_LABELS[next]);
  };

  useEffect(() => {
    document.documentElement.dataset.adminGlass = glass;
    return () => { delete document.documentElement.dataset.adminGlass; };
  }, [glass]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setJumpOpen((v) => !v); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { setBellOpen(false); }, [loc.pathname]);

  useEffect(() => {
    if (!user || !can('admin.access')) return;
    let active = true;
    Promise.all([
      can('dashboard.view') ? api.dashboard().catch(() => null) : Promise.resolve(null),
      can('template.view_provisioning') ? api.provisioningSummary().catch(() => null) : Promise.resolve(null),
      can('lead.view') ? api.adminLeads('new').catch(() => []) : Promise.resolve([]),
      can('support.view') ? api.adminTickets({ status: 'open' }).catch(() => null) : Promise.resolve(null),
    ]).then(([dash, prov, lds, tkts]) => {
      if (!active) return;
      const tplCounts = (dash?.templates ?? {}) as Record<string, number>;
      const totalTpl = Object.values(tplCounts).reduce((a, b) => a + Number(b || 0), 0);
      setCounts({
        review: tplCounts.in_review ?? 0,
        failed: prov?.failed ?? 0,
        leads: Array.isArray(lds) ? lds.length : 0,
        tickets: tkts?.meta?.total ?? 0,
        pub: tplCounts.published ?? 0,
        totalTpl,
      });
    });
    return () => { active = false; };
  }, [user, loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div style={{ padding: 40 }}><PageLoading /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (!can('admin.access')) return <div style={{ padding: 40, maxWidth: 520, margin: '0 auto' }}><Alert tone="warning" title="Your account cannot access the admin panel" action={<Button size="sm" onClick={() => void logout()}>{t('adm.signOut')}</Button>}>Ask a super admin to assign you an administrative role.</Alert></div>;

  const visible = NAV.map((s) => ({ ...s, items: s.items.filter((i) => can(i.perm) && (!i.module || config.modules[i.module])) })).filter((s) => s.items.length);
  const firstAllowed = visible.flatMap((s) => s.items)[0]?.to ?? '/';
  const totalAlerts = counts.review + counts.failed + counts.leads + counts.tickets;
  const pubPct = counts.totalTpl > 0 ? Math.round((counts.pub / counts.totalTpl) * 100) : 0;

  return (
    <div className="shell" data-admin-glass={glass}>
      <div className={`scrim ${open ? 'open' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Primary">
        <div className="sidebar-head">
          <Logo name={config.brand.name} />
          <div className="sidebar-sub">{t('adm.controlCenter')} · {config.environment}</div>
        </div>
        {visible.map((s) => (
          <div key={s.sectionKey}>
            <div className="nav-section">{t(s.sectionKey)}</div>
            {s.items.map((i) => {
              const badge = i.badgeKey ? counts[i.badgeKey] : 0;
              return (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} onClick={() => setOpen(false)}>
                  {i.icon}
                  <span className="truncate">{t(i.labelKey, i.fallback)}</span>
                  {badge > 0 && <span className="nav-count">{badge > 99 ? '99+' : badge}</span>}
                </NavLink>
              );
            })}
          </div>
        ))}
        <div className="sidebar-footer">
          {counts.totalTpl > 0 && (
            <div className="sidebar-meter">
              <div className="sidebar-meter-row"><span>{t('adm.published')}</span><strong className="tabular">{counts.pub} {t('adm.of')} {counts.totalTpl}</strong></div>
              <div className="sidebar-meter-track"><div className="sidebar-meter-fill" style={{ width: `${pubPct}%` }} /></div>
            </div>
          )}
          <button type="button" className="sidebar-user-btn" onClick={() => setMfaOpen(true)} title={t('adm.cmdSecurity')}>
            <Avatar name={user.name} />
            <div className="grow truncate"><div className="truncate strong">{user.name}</div><small className="truncate">{user.role.replace('_', ' ')} · 2FA</small></div>
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="row" style={{ flex: 1, minWidth: 0, gap: 10 }}>
            <Button variant="ghost" icon className="menu-toggle" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu size={18} /></Button>
            <button type="button" className="v2-search-pill" onClick={() => setJumpOpen(true)}>
              <Search size={15} />
              <span>{t('adm.searchPlaceholder')}</span>
              <kbd>Ctrl K</kbd>
            </button>
            <span className="v2-env-chip"><span className={`env-dot ${config.provisioningMode === 'sandbox' ? 'sandbox' : ''}`} aria-hidden />{config.provisioningMode}</span>
          </div>
          <div className="v2-top-actions">
            <div className="v2-top-locale"><LocaleToggle onSelect={(l) => { void api.setLocale(l).catch(() => undefined); }} /></div>
            <button type="button" className="v2-icon-pill" aria-label={`Switch theme (${GLASS_LABELS[glass]})`} title={`Theme: ${GLASS_LABELS[glass]}`} onClick={cycleGlass}>
              <Palette size={16} />
            </button>
            <div className="v2-bell-wrap">
              <button type="button" className="v2-icon-pill bright" aria-label={t('adm.needsAttention')} onClick={() => setBellOpen((v) => !v)}>
                <Bell size={16} />
                {totalAlerts > 0 && <span className="v2-bell-dot">{totalAlerts > 9 ? '9+' : totalAlerts}</span>}
              </button>
              {bellOpen && (
                <div className="v2-bell-pop stack-sm">
                  <div className="row-between" style={{ padding: '2px 4px 6px', borderBottom: '1px solid var(--border)' }}>
                    <strong className="small">{t('adm.needsAttention')}</strong>
                    <span className="small muted tabular">{totalAlerts} {t('adm.total')}</span>
                  </div>
                  {can('template.view') && <Link to="/templates?status=in_review" className="v2-bell-item"><span>{t('adm.awaitingReview')}</span><strong className="mono">{counts.review}</strong></Link>}
                  {can('template.view_provisioning') && <Link to="/provisioning?status=failed" className="v2-bell-item"><span>{t('adm.failedJobs')}</span><strong className="mono">{counts.failed}</strong></Link>}
                  {can('lead.view') && <Link to="/leads?status=new" className="v2-bell-item"><span>{t('adm.newLeads')}</span><strong className="mono">{counts.leads}</strong></Link>}
                  {can('support.view') && <Link to="/support?status=open" className="v2-bell-item"><span>{t('adm.openTickets')}</span><strong className="mono">{counts.tickets}</strong></Link>}
                </div>
              )}
            </div>
            <button type="button" className="v2-top-user" onClick={() => setMfaOpen(true)} title={t('adm.cmdSecurity')}>
              <Avatar name={user.name} />
              <div className="v2-top-user-meta"><strong>{user.name}</strong><small>{user.role.replace('_', ' ')}</small></div>
            </button>
            <button type="button" className="v2-icon-pill" aria-label={t('adm.signOut')} title={t('adm.signOut')} onClick={async () => { await logout(); nav('/login'); }}>
              <LogOut size={15} />
            </button>
          </div>
        </header>
        <main className="content" id="main"><Outlet context={{ firstAllowed }} /></main>
      </div>
      <QuickJump
        open={jumpOpen}
        onClose={() => setJumpOpen(false)}
        sections={visible}
        counts={counts}
        glassLabel={GLASS_LABELS[glass]}
        onCycleGlass={cycleGlass}
        onOpenMfa={() => setMfaOpen(true)}
        onLogout={() => { void logout().then(() => nav('/login')); }}
      />
      <StaffMfaModal open={mfaOpen} onClose={() => setMfaOpen(false)} />
    </div>
  );
}

function Home() { const { can } = useAuth(); return can('dashboard.view') ? <Dashboard /> : <Alert tone="info" title="Welcome">Use the navigation to open the areas your role allows.</Alert>; }
function Guard({ perm, module, children }: { perm: string; module?: ModuleId; children: ReactNode }) {
  const { can } = useAuth(); const { config } = usePlatform();
  if (module && !config.modules[module]) return <Alert tone="info" title="This module is turned off">An administrator can enable it under Platform settings.</Alert>;
  if (!can(perm)) return <Alert tone="warning" title="You do not have access to this area">Your role does not include the <code>{perm}</code> permission.</Alert>;
  return <>{children}</>;
}

export function App() {
  return (
    <Suspense fallback={<div style={{ padding: 40 }}><PageLoading /></div>}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<Shell />}>
          <Route index element={<Home />} />
          <Route path="monitoring" element={<Guard perm="dashboard.view"><MonitoringPage /></Guard>} />
          <Route path="leads" element={<Guard perm="lead.view"><LeadsPage /></Guard>} />
          <Route path="support" element={<Guard perm="support.view"><SupportAdminPage /></Guard>} />
          <Route path="subscriptions" element={<Guard perm="subscription.view"><SubscriptionsAdminPage /></Guard>} />
          <Route path="templates" element={<Guard perm="template.view" module="marketplace"><TemplatesPage /></Guard>} />
          <Route path="templates/:id" element={<Guard perm="template.view" module="marketplace"><TemplateEditor /></Guard>} />
          <Route path="provisioning" element={<Guard perm="template.view_provisioning" module="marketplace"><ProvisioningPage /></Guard>} />
          <Route path="sources" element={<Guard perm="template.view" module="marketplace"><SourcesPage /></Guard>} />
          <Route path="projects" element={<Guard perm="project.support_view" module="marketplace"><ProjectsPage /></Guard>} />
          <Route path="payments" element={<Guard perm="payment.view" module="payments"><PaymentsPage /></Guard>} />
          <Route path="promotions" element={<Guard perm="promotion.view" module="promotions"><PromotionsPage /></Guard>} />
          <Route path="users" element={<Guard perm="user.view"><UsersPage /></Guard>} />
          <Route path="roles" element={<Guard perm="role.view"><RolesPage /></Guard>} />
          <Route path="settings" element={<Guard perm="config.view"><SettingsPage /></Guard>} />
          <Route path="audit" element={<Guard perm="audit.view"><AuditPage /></Guard>} />
          <Route path="*" element={<Alert tone="info" title="Page not found">That page does not exist.</Alert>} />
        </Route>
      </Routes>
    </Suspense>
  );
}
