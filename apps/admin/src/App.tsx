import { useState, type ReactNode } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Activity, BadgePercent, Boxes, CreditCard, FolderGit2, GitBranch, History, LayoutDashboard, LogOut, Menu, Settings2, ShieldCheck, Users as UsersIcon, Workflow } from 'lucide-react';
import { useAuth } from '@solucien/auth/react';
import type { ModuleId } from '@solucien/config';
import { Alert, Avatar, Button, Logo, PageLoading, ThemeToggle } from '@solucien/ui';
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

interface NavDef { to: string; label: string; icon: ReactNode; perm: string; module?: ModuleId }
const NAV: Array<{ section: string; items: NavDef[] }> = [
  { section: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: <LayoutDashboard size={18} />, perm: 'dashboard.view' }] },
  { section: 'Marketplace', items: [
    { to: '/templates', label: 'Templates', icon: <Boxes size={18} />, perm: 'template.view', module: 'marketplace' },
    { to: '/provisioning', label: 'Provisioning', icon: <Workflow size={18} />, perm: 'template.view_provisioning', module: 'marketplace' },
    { to: '/sources', label: 'Sources & GitHub', icon: <GitBranch size={18} />, perm: 'template.view', module: 'marketplace' },
    { to: '/projects', label: 'Customer projects', icon: <FolderGit2 size={18} />, perm: 'project.support_view', module: 'marketplace' },
  ] },
  { section: 'Commerce', items: [
    { to: '/payments', label: 'Payments', icon: <CreditCard size={18} />, perm: 'payment.view', module: 'payments' },
    { to: '/promotions', label: 'Promotions', icon: <BadgePercent size={18} />, perm: 'promotion.view', module: 'promotions' },
  ] },
  { section: 'Administration', items: [
    { to: '/users', label: 'Users', icon: <UsersIcon size={18} />, perm: 'user.view' },
    { to: '/roles', label: 'Roles & permissions', icon: <ShieldCheck size={18} />, perm: 'role.view' },
    { to: '/settings', label: 'Platform settings', icon: <Settings2 size={18} />, perm: 'config.view' },
    { to: '/audit', label: 'Audit log', icon: <History size={18} />, perm: 'audit.view' },
  ] },
];

function Shell() {
  const { user, can, logout, loading } = useAuth(); const { config } = usePlatform(); const loc = useLocation(); const nav = useNavigate(); const [open, setOpen] = useState(false);
  if (loading) return <div style={{ padding: 40 }}><PageLoading /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (!can('admin.access')) return <div style={{ padding: 40, maxWidth: 520, margin: '0 auto' }}><Alert tone="warning" title="Your account cannot access the admin panel" action={<Button size="sm" onClick={() => void logout()}>Sign out</Button>}>Ask a super admin to assign you an administrative role.</Alert></div>;
  const visible = NAV.map((s) => ({ ...s, items: s.items.filter((i) => can(i.perm) && (!i.module || config.modules[i.module])) })).filter((s) => s.items.length);
  const firstAllowed = visible[0]?.items[0]?.to ?? '/';
  return (
    <div className="shell">
      <div className={`scrim ${open ? 'open' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Primary">
        <Logo name={config.brand.name} />
        {visible.map((s) => <div key={s.section}><div className="nav-section">{s.section}</div>{s.items.map((i) => <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} onClick={() => setOpen(false)}>{i.icon}{i.label}</NavLink>)}</div>)}
        <div className="sidebar-footer"><div className="sidebar-user"><Avatar name={user.name} /><div className="grow truncate"><div className="truncate strong">{user.name}</div><small className="truncate">{user.role.replace('_', ' ')}</small></div></div></div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="row"><Button variant="ghost" icon className="menu-toggle" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu size={18} /></Button><span className="muted small row-sm"><Activity size={14} />{config.environment === 'production' ? 'Production' : config.environment}{config.provisioningMode === 'sandbox' && ' · GitHub sandbox'}</span></div>
          <div className="row-sm"><ThemeToggle /><Button variant="ghost" onClick={async () => { await logout(); nav('/login'); }}><LogOut size={16} />Sign out</Button></div>
        </header>
        <main className="content" id="main"><Outlet context={{ firstAllowed }} /></main>
      </div>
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
