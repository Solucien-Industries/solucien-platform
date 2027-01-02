import { useMemo, useState } from 'react';
import { Download, Lock, Plus, Search, ShieldCheck } from 'lucide-react';
import { groupPermissions, PERMISSIONS } from '@solucien/permissions';
import { formatDate, relativeTime, titleCase } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { AdminUser, RoleDto } from '@solucien/types';
import { Alert, Avatar, Badge, Button, Card, CardHeader, Checkbox, DataTable, EmptyState, ErrorState, Modal, PageHeader, Pagination, SearchInput, SelectField, StatusBadge, TextField, useAsync, useDebounced, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { downloadCsv } from '../csv';

export function UsersPage() {
  const { can, user: me } = useAuth(); const { t } = useI18n(); const toast = useToast(); const [q, setQ] = useState(''); const [role, setRole] = useState(''); const [page, setPage] = useState(1); const dq = useDebounced(q);
  const list = useAsync(() => api.users({ q: dq, role, page }), [dq, role, page]); const roles = useAsync(() => (can('role.view') ? api.roles() : Promise.resolve(null)), []);
  const [edit, setEdit] = useState<AdminUser | null>(null); const [newRole, setNewRole] = useState(''); const [newStatus, setNewStatus] = useState(''); const [busy, setBusy] = useState(false);
  const roleList = roles.data?.roles ?? [{ id: 'user', label: 'Customer' }] as RoleDto[];
  const open = (u: AdminUser) => { setEdit(u); setNewRole(u.role); setNewStatus(u.status); };
  const save = async () => {
    if (!edit) return; setBusy(true);
    try { await api.updateUser(edit.id, { ...(newRole !== edit.role ? { role: newRole } : {}), ...(newStatus !== edit.status ? { status: newStatus } : {}) }); toast.success('User updated', 'Active sessions were signed out so changes apply immediately.'); setEdit(null); list.reload(); }
    catch (e) { toast.error('Could not update user', errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.usr.title')} description={t('adm.usr.desc')}
        actions={<Button size="sm" disabled={!list.data?.data?.length} onClick={() => downloadCsv('solucien-users.csv', ['ID', 'Name', 'Email', 'Role', 'Status', 'Verified', 'Projects', 'Created'], (list.data?.data ?? []).map((u) => [u.id, u.name, u.email, u.role, u.status, u.emailVerifiedAt ? 'yes' : 'no', u.projectCount ?? 0, u.createdAt]))}><Download size={14} />{t('adm.audit.export')}</Button>} />
      <Card>
        <div className="card-header" style={{ flexWrap: 'wrap' }}><div style={{ width: 300, maxWidth: '100%' }}><SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={t('adm.usr.search')} /></div>
          <div style={{ width: 200 }}><SelectField aria-label={t('adm.usr.role')} value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}><option value="">{t('adm.usr.allRoles')}</option>{roleList.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</SelectField></div></div>
        {list.error ? <div className="card-body"><ErrorState error={list.error} onRetry={list.reload} /></div> : <>
          <DataTable<AdminUser> rows={list.data?.data ?? []} rowKey={(u) => u.id} onRowClick={can('user.manage') || can('role.manage') ? open : undefined} empty={<EmptyState icon={<Search size={20} />} title={t('adm.usr.empty')} />}
            columns={[{ key: 'n', header: t('adm.usr.user'), render: (u) => <div className="row"><Avatar name={u.name} /><div><div className="strong">{u.name}{u.id === me?.id && <span className="muted"> (you)</span>}</div><div className="small muted">{u.email}</div></div></div> },
              { key: 'r', header: t('adm.usr.role'), render: (u) => <Badge tone={u.role === 'user' ? 'neutral' : 'primary'} plain>{titleCase(u.role)}</Badge> }, { key: 's', header: t('adm.pay.status'), render: (u) => <StatusBadge status={u.status} /> },
              { key: 'v', header: t('adm.usr.email'), render: (u) => u.emailVerifiedAt ? <Badge tone="success" plain>{t('adm.usr.verified')}</Badge> : <Badge tone="warning" plain>{t('adm.usr.unverified')}</Badge> }, { key: 'p', header: t('adm.usr.projects'), render: (u) => u.projectCount ?? 0 },
              { key: 'l', header: t('adm.usr.lastSignIn'), render: (u) => <span className="muted">{u.lastLoginAt ? relativeTime(u.lastLoginAt) : t('adm.usr.never')}</span> }]} />
          {list.data && <Pagination page={page} pageSize={list.data.meta.pageSize} total={list.data.meta.total} onChange={setPage} />}</>}
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.name ?? ''} footer={<><Button onClick={() => setEdit(null)}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!edit || (newRole === edit.role && newStatus === edit.status)} onClick={save}>{t('adm.usr.saveChanges')}</Button></>}>
        {edit && <div className="stack"><p className="small">{edit.email} · joined {formatDate(edit.createdAt)}</p>
          {edit.id === me?.id && <Alert tone="info">You cannot change your own role or status.</Alert>}
          <SelectField label="Role" value={newRole} disabled={!can('role.manage') || edit.id === me?.id} help={!can('role.manage') ? 'Changing roles requires the role.manage permission.' : undefined} onChange={(e) => setNewRole(e.target.value)}>{roleList.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</SelectField>
          <SelectField label="Account status" value={newStatus} disabled={!can('user.manage') || edit.id === me?.id} onChange={(e) => setNewStatus(e.target.value)}><option value="active">Active</option><option value="suspended">Suspended</option></SelectField></div>}
      </Modal>
    </div>
  );
}

export function RolesPage() {
  const { can } = useAuth(); const { t } = useI18n(); const toast = useToast(); const { data, error, reload } = useAsync(() => api.roles(), []); const [sel, setSel] = useState<string>('support'); const [draft, setDraft] = useState<string[] | null>(null); const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false); const [nr, setNr] = useState({ id: '', label: '', description: '' }); const [idTouched, setIdTouched] = useState(false); const groups = useMemo(() => groupPermissions(), []); const manage = can('role.manage');
  if (error) return <ErrorState error={error} onRetry={reload} />; if (!data) return null;
  const role = data.roles.find((r) => r.id === sel) ?? data.roles[0]!; const fixed = role.id === 'super_admin'; const perms = draft ?? role.permissions; const has = (p: string) => perms.includes('*') || perms.includes(p);
  const toggle = (p: string, on: boolean) => setDraft(on ? [...new Set([...perms, p])] : perms.filter((x) => x !== p));
  const save = async () => { setBusy(true); try { await api.saveRole(role.id, { label: role.label, description: role.description, permissions: perms }); toast.success('Permissions updated'); setDraft(null); reload(); } catch (e) { toast.error('Could not save', errMsg(e)); } finally { setBusy(false); } };
  const create = async () => { setBusy(true); try { await api.createRole({ ...nr, permissions: ['admin.access'] }); toast.success('Role created'); setCreating(false); setSel(nr.id); setNr({ id: '', label: '', description: '' }); setIdTouched(false); reload(); } catch (e) { toast.error('Could not create role', errMsg(e)); } finally { setBusy(false); } };
  return (
    <div className="stack-lg">
      <PageHeader title={t('adm.role.title')} description={t('adm.role.desc')} actions={manage && <Button variant="primary" onClick={() => setCreating(true)}><Plus size={16} />{t('adm.role.new')}</Button>} />
      <div className="roles-layout">
        <Card><div className="stack-sm" style={{ padding: 8 }}>{data.roles.map((r) => <button key={r.id} className={`nav-item ${r.id === role.id ? 'active' : ''}`} style={{ color: 'var(--text)', background: r.id === role.id ? 'var(--primary-soft)' : 'transparent', border: 0, font: 'inherit', cursor: 'pointer', justifyContent: 'space-between' }} onClick={() => { setSel(r.id); setDraft(null); }}><span className="row-sm"><ShieldCheck size={16} />{r.label}</span><span className="small muted">{r.userCount}</span></button>)}</div></Card>
        <Card><CardHeader title={role.label} description={role.description} actions={fixed ? <Badge plain><Lock size={12} style={{ marginRight: 4 }} />{t('adm.role.fixed')}</Badge> : role.isSystem ? <Badge plain>{t('adm.role.system')}</Badge> : <Badge tone="primary" plain>{t('adm.role.custom')}</Badge>} />
          <div className="card-body">
            {fixed && <Alert tone="info">The super admin role always holds every permission and cannot be edited.</Alert>}
            {Object.entries(groups).map(([g, ps]) => <div className="perm-group" key={g}><h4>{g.replace('_', ' ')}</h4><div className="perm-grid">{ps.map((p) => <Checkbox key={p} checked={has(p)} onChange={(v) => !fixed && manage && toggle(p, v)}><span title={p}>{PERMISSIONS[p]}</span></Checkbox>)}</div></div>)}</div>
          {manage && !fixed && <div className="card-footer row" style={{ justifyContent: 'flex-end' }}>{draft && <Button onClick={() => setDraft(null)}>{t('adm.pay.discard')}</Button>}<Button variant="primary" loading={busy} disabled={!draft} onClick={save}>{t('adm.role.save')}</Button></div>}</Card>
      </div>
      <Modal open={creating} onClose={() => { setCreating(false); setIdTouched(false); }} title={t('adm.role.new')} footer={<><Button onClick={() => { setCreating(false); setIdTouched(false); }}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!/^[a-z][a-z0-9_]{2,30}$/.test(nr.id) || nr.label.length < 2} onClick={create}>{t('adm.role.new')}</Button></>}>
        <div className="stack"><TextField label="Name" value={nr.label} onChange={(e) => { const label = e.target.value; setNr({ ...nr, label, id: idTouched ? nr.id : label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) }); }} /><TextField label="Identifier" help="Lowercase letters, numbers and underscores." value={nr.id} onChange={(e) => { setIdTouched(true); setNr({ ...nr, id: e.target.value }); }} /><TextField label="Description" value={nr.description} onChange={(e) => setNr({ ...nr, description: e.target.value })} /></div></Modal>
    </div>
  );
}
