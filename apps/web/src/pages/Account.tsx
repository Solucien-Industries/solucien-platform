import { useState } from 'react';
import { Monitor, ShieldCheck } from 'lucide-react';
import { passwordProblem } from '@solucien/auth';
import { useAuth } from '@solucien/auth/react';
import { relativeTime } from '@solucien/utils';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, PageHeader, TextField, useAsync, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';

export function AccountPage() {
  const { user, refresh } = useAuth(); const toast = useToast(); const [name, setName] = useState(user?.name ?? ''); const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '' }); const [pwBusy, setPwBusy] = useState(false); const sessions = useAsync(() => api.sessions(), []); const problem = pw.next ? passwordProblem(pw.next) : null;
  if (!user) return null;
  const saveName = async () => { setBusy(true); try { await api.updateProfile({ name }); await refresh(); toast.success('Profile updated'); } catch (e) { toast.error('Could not save', errMsg(e)); } finally { setBusy(false); } };
  const changePw = async () => { setPwBusy(true); try { await api.changePassword(pw.current, pw.next); setPw({ current: '', next: '' }); toast.success('Password changed', 'Your other devices were signed out.'); sessions.reload(); } catch (e) { toast.error('Could not change password', errMsg(e)); } finally { setPwBusy(false); } };
  return <div className="container page"><div style={{ maxWidth: 760, margin: '0 auto' }} className="stack-lg"><PageHeader title="Account & security" />
    <Card><CardHeader title="Profile" /><div className="card-body stack"><TextField label="Full name" value={name} onChange={(e) => setName(e.target.value)} /><TextField label="Email" value={user.email} disabled help={user.emailVerified ? 'Verified' : 'Not verified yet — check your inbox.'} /><div><Button variant="primary" loading={busy} disabled={!name.trim() || name === user.name} onClick={saveName}>Save</Button></div></div></Card>
    <Card><CardHeader title="Change password" description="You’ll stay signed in here; all other devices are signed out." /><div className="card-body stack"><TextField label="Current password" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /><TextField label="New password" type="password" autoComplete="new-password" value={pw.next} error={problem} help="At least 10 characters with a letter and a number." onChange={(e) => setPw({ ...pw, next: e.target.value })} /><div><Button variant="primary" loading={pwBusy} disabled={!pw.current || !pw.next || !!problem} onClick={changePw}><ShieldCheck size={16} />Update password</Button></div></div></Card>
    <Card><CardHeader title="Active sessions" description="Devices currently signed in to your account." />{sessions.error ? <div className="card-body"><ErrorState error={sessions.error} onRetry={sessions.reload} /></div> : <div className="card-body stack-sm">{sessions.data?.map((s) => <div key={s.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><div className="row"><Monitor size={18} className="muted" /><div><div className="strong truncate" style={{ maxWidth: 380 }}>{s.userAgent?.slice(0, 70) ?? 'Unknown device'} {s.current && <Badge tone="success" plain>This device</Badge>}</div><div className="small muted">Active {relativeTime(s.lastSeenAt)} · {s.ip ?? 'unknown IP'}</div></div></div>{!s.current && <Button size="sm" onClick={async () => { try { await api.revokeSession(s.id); sessions.reload(); } catch (e) { toast.error('Could not revoke session', errMsg(e)); } }}>Sign out</Button>}</div>)}</div>}</Card>
    <Alert tone="info">Need to delete your account or export your data? Contact support and we’ll help.</Alert></div></div>;
}
