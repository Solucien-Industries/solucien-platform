import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Activity, BadgePercent, Boxes, CreditCard, FolderGit2, GitBranch, History, Layers, LayoutDashboard, LifeBuoy, LogOut, Menu, MessageSquare, Search, Settings2, ShieldCheck, Users as UsersIcon, Workflow } from 'lucide-react';
import { useAuth } from '@solucien/auth/react';
import type { ModuleId } from '@solucien/config';
import type { MfaSetupResult } from '@solucien/types';
import { Alert, Avatar, Button, Logo, Modal, PageLoading, TextField, ThemeToggle, useAsync, useToast } from '@solucien/ui';
import { api, errMsg } from './api';
import { usePlatform } from './platform';
import { LoginPage } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { TemplatesPage } from './pages/Templates';
import { TemplateEditor } from './pages/TemplateEditor';
import { SourcesPage } from './pages/Sources';
import { ProvisioningPage } from './pages/Provisioning';
import { ProjectsPage } from './pages/Projects';
import { UsersPage, RolesPage } from './pages/Users';
import { PaymentsPage, PromotionsPage } from './pages/Commerce';
import { SettingsPage } from './pages/Settings';
import { AuditPage } from './pages/Audit';
import { LeadsPage, MonitoringPage, SubscriptionsAdminPage, SupportAdminPage } from './pages/Growth';

interface NavDef { to: string; label: string; icon: ReactNode; perm: string; module?: ModuleId; badgeKey?: 'review' | 'failed' | 'leads' | 'tickets' }
const NAV: Array<{ section: string; items: NavDef[] }> = [
  { section: 'Overview', items: [
    { to: '/', label: 'Dashboard', icon: <LayoutDashboard size={18} />, perm: 'dashboard.view' },
    { to: '/monitoring', label: 'Monitoring & funnel', icon: <Activity size={18} />, perm: 'dashboard.view' },
  ] },
  { section: 'Marketplace', items: [
    { to: '/templates', label: 'Templates', icon: <Boxes size={18} />, perm: 'template.view', module: 'marketplace', badgeKey: 'review' },
    { to: '/provisioning', label: 'Provisioning', icon: <Workflow size={18} />, perm: 'template.view_provisioning', module: 'marketplace', badgeKey: 'failed' },
    { to: '/sources', label: 'Sources & GitHub', icon: <GitBranch size={18} />, perm: 'template.view', module: 'marketplace' },
    { to: '/projects', label: 'Customer projects', icon: <FolderGit2 size={18} />, perm: 'project.support_view', module: 'marketplace' },
  ] },
  { section: 'Commerce', items: [
    { to: '/payments', label: 'Payments', icon: <CreditCard size={18} />, perm: 'payment.view', module: 'payments' },
    { to: '/subscriptions', label: 'Subscriptions', icon: <Layers size={18} />, perm: 'subscription.view' },
    { to: '/promotions', label: 'Promotions', icon: <BadgePercent size={18} />, perm: 'promotion.view', module: 'promotions' },
    { to: '/leads', label: 'Sales leads', icon: <MessageSquare size={18} />, perm: 'lead.view', badgeKey: 'leads' },
  ] },
  { section: 'Administration', items: [
    { to: '/support', label: 'Support & notices', icon: <LifeBuoy size={18} />, perm: 'support.view', badgeKey: 'tickets' },
    { to: '/users', label: 'Users', icon: <UsersIcon size={18} />, perm: 'user.view' },
    { to: '/roles', label: 'Roles & permissions', icon: <ShieldCheck size={18} />, perm: 'role.view' },
    { to: '/settings', label: 'Platform settings', icon: <Settings2 size={18} />, perm: 'config.view' },
    { to: '/audit', label: 'Audit log', icon: <History size={18} />, perm: 'audit.view' },
  ] },
];

function StaffMfaModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const mfa = useAsync(() => (open ? api.mfaStatus() : Promise.resolve(null)), [open]);
  const [setup, setSetup] = useState<MfaSetupResult | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disablePw, setDisablePw] = useState('');
  if (!open) return null;
  return (
    <Modal open onClose={() => { setSetup(null); setCode(''); setCodes(null); onClose(); }} title="My security & two-factor sign-in" footer={<Button onClick={onClose}>Close</Button>}>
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

function QuickJump({ open, onClose, items, onOpenMfa }: { open: boolean; onClose: () => void; items: NavDef[]; onOpenMfa: () => void }) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  useEffect(() => { if (open) setQ(''); }, [open]);
  if (!open) return null;
  const term = q.trim().toLowerCase();
  const filtered = items.filter((i) => !term || i.label.toLowerCase().includes(term) || i.to.toLowerCase().includes(term));
  return (
    <Modal open onClose={onClose} title="Quick jump" footer={<Button onClick={onClose}>Close</Button>}>
      <div className="stack">
        <TextField placeholder="Jump to a section…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <div className="stack-sm" style={{ maxHeight: 280, overflowY: 'auto' }}>
          {filtered.map((i) => (
            <button key={i.to} type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => { nav(i.to); onClose(); }}>{i.icon}{i.label}</button>
          ))}
          <button type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => { onClose(); onOpenMfa(); }}><ShieldCheck size={18} />My security & 2FA</button>
        </div>
      </div>
    </Modal>
  );
}

function Shell() {
  const { user, can, logout, loading } = useAuth(); const { config } = usePlatform(); const loc = useLocation(); const nav = useNavigate();
  const [open, setOpen] = useState(false); const [jumpOpen, setJumpOpen] = useState(false); const [mfaOpen, setMfaOpen] = useState(false);
  const [counts, setCounts] = useState<{ review: number; failed: number; leads: number; tickets: number }>({ review: 0, failed: 0, leads: 0, tickets: 0 });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setJumpOpen((v) => !v); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
      setCounts({
        review: dash?.templates?.in_review ?? 0,
        failed: prov?.failed ?? 0,
        leads: Array.isArray(lds) ? lds.length : 0,
        tickets: tkts?.meta?.total ?? 0,
      });
    });
    return () => { active = false; };
  }, [user, loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return <div style={{ padding: 40 }}><PageLoading /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (!can('admin.access')) return <div style={{ padding: 40, maxWidth: 520, margin: '0 auto' }}><Alert tone="warning" title="Your account cannot access the admin panel" action={<Button size="sm" onClick={() => void logout()}>Sign out</Button>}>Ask a super admin to assign you an administrative role.</Alert></div>;
  const visible = NAV.map((s) => ({ ...s, items: s.items.filter((i) => can(i.perm) && (!i.module || config.modules[i.module])) })).filter((s) => s.items.length);
  const flatItems = visible.flatMap((s) => s.items);
  const firstAllowed = flatItems[0]?.to ?? '/';
  return (
    <div className="shell">
      <div className={`scrim ${open ? 'open' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Primary">
        <Logo name={config.brand.name} />
        {visible.map((s) => <div key={s.section}><div className="nav-section">{s.section}</div>{s.items.map((i) => {
          const badge = i.badgeKey ? counts[i.badgeKey] : 0;
          return <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} onClick={() => setOpen(false)}>{i.icon}<span className="truncate">{i.label}</span>{badge > 0 && <span className="nav-count">{badge > 99 ? '99+' : badge}</span>}</NavLink>;
        })}</div>)}
        <div className="sidebar-footer">
          <button type="button" className="sidebar-user-btn" onClick={() => setMfaOpen(true)} title="Manage two-factor security">
            <Avatar name={user.name} />
            <div className="grow truncate"><div className="truncate strong">{user.name}</div><small className="truncate">{user.role.replace('_', ' ')} · 2FA</small></div>
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="row">
            <Button variant="ghost" icon className="menu-toggle" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu size={18} /></Button>
            <span className="muted small row-sm mono"><span className={`env-dot ${config.provisioningMode === 'sandbox' ? 'sandbox' : ''}`} aria-hidden />{config.environment === 'production' ? 'production' : config.environment}{config.provisioningMode === 'sandbox' && ' · sandbox'}</span>
          </div>
          <div className="row-sm">
            <button type="button" className="quick-jump-btn" onClick={() => setJumpOpen(true)}><Search size={13} /><span>Jump…</span><kbd>Ctrl K</kbd></button>
            <ThemeToggle />
            <Button variant="ghost" onClick={async () => { await logout(); nav('/login'); }}><LogOut size={16} />Sign out</Button>
          </div>
        </header>
        <main className="content" id="main"><Outlet context={{ firstAllowed }} /></main>
      </div>
      <QuickJump open={jumpOpen} onClose={() => setJumpOpen(false)} items={flatItems} onOpenMfa={() => setMfaOpen(true)} />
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
  );
}
