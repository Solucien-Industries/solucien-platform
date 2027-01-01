import { useState } from 'react';
import { BellRing, Copy, Download, KeyRound, Monitor, ShieldCheck, Trash2, Webhook } from 'lucide-react';
import { passwordProblem } from '@solucien/auth';
import { useAuth } from '@solucien/auth/react';
import { formatMoney, relativeTime } from '@solucien/utils';
import type { MfaSetupResult, WebhookDeliveryDto } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, ConfirmDialog, ErrorState, Modal, PageHeader, Tabs, TextField, useAsync, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';

export function AccountPage() {
  const { user, refresh, logout } = useAuth();
  const { locale, setLocale, t } = useI18n();
  const toast = useToast();
  const [tab, setTab] = useState<'security' | 'privacy' | 'developer' | 'push'>('security');
  const [name, setName] = useState(user?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const sessions = useAsync(() => api.sessions(), []);
  const mfa = useAsync(() => api.mfaStatus(), []);
  const referrals = useAsync(() => api.referralsMe(), []);
  const keys = useAsync(() => api.apiKeys(), []);
  const hooks = useAsync(() => api.webhooks(), []);
  const vapid = useAsync(() => api.vapidKey(), []);

  const [mfaSetup, setMfaSetup] = useState<MfaSetupResult | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePw, setDisablePw] = useState('');
  const [delOpen, setDelOpen] = useState(false);
  const [delPw, setDelPw] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(['projects:read', 'catalogue:read']);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [newHookUrl, setNewHookUrl] = useState('');
  const [createdHookSecret, setCreatedHookSecret] = useState<string | null>(null);
  const [logHookId, setLogHookId] = useState<string | null>(null);
  const [logRows, setLogRows] = useState<WebhookDeliveryDto[] | null>(null);
  const problem = pw.next ? passwordProblem(pw.next) : null;

  if (!user) return null;

  const saveName = async () => { setBusy(true); try { await api.updateProfile({ name }); await refresh(); toast.success('Profile updated'); } catch (e) { toast.error('Could not save', errMsg(e)); } finally { setBusy(false); } };
  const changePw = async () => { setPwBusy(true); try { await api.changePassword(pw.current, pw.next); setPw({ current: '', next: '' }); toast.success('Password changed', 'Your other devices were signed out.'); sessions.reload(); } catch (e) { toast.error('Could not change password', errMsg(e)); } finally { setPwBusy(false); } };

  const exportData = async () => {
    try {
      const data = await api.exportAccountData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `solucien-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click(); URL.revokeObjectURL(url);
      toast.success('Export downloaded');
    } catch (e) { toast.error('Could not export data', errMsg(e)); }
  };

  const enablePush = async () => {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) { toast.warn('Not supported', 'This browser does not support push notifications.'); return; }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast.warn('Permission denied', 'Allow notifications in your browser settings.'); return; }
    if (!vapid.data?.publicKey) { toast.info('Push server key not set', 'Permission granted locally; configure VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY on the API for server pushes.'); return; }
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapid.data.publicKey });
      const json = sub.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        await api.pushSubscribe({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
        toast.success('Push notifications enabled');
      }
    } catch (e) { toast.error('Could not enable push', errMsg(e)); }
  };

  return (
    <div className="container page"><div style={{ maxWidth: 820, margin: '0 auto' }} className="stack-lg">
      <PageHeader title={t('account.title')} />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'security', label: t('account.tabSecurity') },
        { id: 'privacy', label: t('account.tabPrivacy') },
        { id: 'developer', label: t('account.tabDeveloper') },
        { id: 'push', label: t('account.tabPush') },
      ]} />

      {tab === 'security' && <>
        <Card><CardHeader title="Profile" /><div className="card-body stack">
          <TextField label="Full name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField label="Email" value={user.email} disabled help={user.emailVerified ? 'Verified' : 'Not verified yet. Check your inbox.'} />
          <div className="row wrap"><Button variant="primary" loading={busy} disabled={!name.trim() || name === user.name} onClick={saveName}>Save</Button>
            <select className="select" style={{ width: 150 }} aria-label="Language" value={locale} onChange={async (e) => {
              const next = e.target.value as 'en' | 'af' | 'fr';
              setLocale(next);
              await api.setLocale(next).catch(() => undefined);
              toast.success(`Language: ${next === 'af' ? 'Afrikaans' : next === 'fr' ? 'Français' : 'English'}`);
            }}><option value="en">English</option><option value="af">Afrikaans</option><option value="fr">Français</option></select></div>
        </div></Card>

        <Card><CardHeader title="Two-factor sign-in (TOTP)" description="Protect your account with an authenticator app and one-time recovery codes." /><div className="card-body stack">
          {mfa.data?.enabled ? <>
            <Alert tone="success" title="Two-factor sign-in is enabled">Recovery codes remaining: <strong className="tabular">{mfa.data.recoveryCodesRemaining}</strong></Alert>
            <div className="row wrap"><TextField label="Password to disable" type="password" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} />
              <Button variant="danger-outline" style={{ alignSelf: 'end' }} disabled={!disablePw} onClick={async () => {
                try { await api.mfaDisable({ password: disablePw }); setDisablePw(''); mfa.reload(); toast.success('Two-factor disabled'); } catch (e) { toast.error('Could not disable', errMsg(e)); }
              }}>Disable 2FA</Button></div>
          </> : <>
            {!mfaSetup ? <Button variant="primary" onClick={async () => { try { setMfaSetup(await api.mfaSetup()); setRecoveryCodes(null); } catch (e) { toast.error('Could not start setup', errMsg(e)); } }}><ShieldCheck size={16} />Set up authenticator app</Button> : (
              <div className="stack">
                <Alert tone="info" title="Add this account to your authenticator app">Manual key: <code>{mfaSetup.secret}</code></Alert>
                <div className="small muted mono" style={{ wordBreak: 'break-all' }}>{mfaSetup.otpauthUri}</div>
                <div className="row wrap"><TextField label="6-digit code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" />
                  <Button variant="primary" style={{ alignSelf: 'end' }} disabled={mfaCode.trim().length < 6} onClick={async () => {
                    try { const r = await api.mfaEnable(mfaCode.trim()); setRecoveryCodes(r.recoveryCodes); setMfaSetup(null); setMfaCode(''); mfa.reload(); toast.success('Two-factor enabled'); } catch (e) { toast.error('Invalid code', errMsg(e)); }
                  }}>Confirm & enable</Button></div>
              </div>
            )}
          </>}
          {recoveryCodes && <Alert tone="warning" title="Save these recovery codes now — they are only shown once"><div className="grid grid-2 mono small" style={{ marginTop: 8 }}>{recoveryCodes.map((c) => <code key={c}>{c}</code>)}</div></Alert>}
        </div></Card>

        <Card><CardHeader title="Change password" description="You stay signed in here; all other devices are signed out." /><div className="card-body stack">
          <TextField label="Current password" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <TextField label="New password" type="password" autoComplete="new-password" value={pw.next} error={problem} help="At least 10 characters with a letter and a number." onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <div><Button variant="primary" loading={pwBusy} disabled={!pw.current || !pw.next || !!problem} onClick={changePw}><ShieldCheck size={16} />Update password</Button></div>
        </div></Card>

        <Card><CardHeader title="Active sessions" description="Devices currently signed in to your account." />{sessions.error ? <div className="card-body"><ErrorState error={sessions.error} onRetry={sessions.reload} /></div> : <div className="card-body stack-sm">{sessions.data?.map((s) => <div key={s.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><div className="row"><Monitor size={18} className="muted" /><div><div className="strong truncate" style={{ maxWidth: 380 }}>{s.userAgent?.slice(0, 70) ?? 'Unknown device'} {s.current && <Badge tone="success" plain>This device</Badge>}</div><div className="small muted">Active {relativeTime(s.lastSeenAt)} · {s.ip ?? 'unknown IP'}</div></div></div>{!s.current && <Button size="sm" onClick={async () => { try { await api.revokeSession(s.id); sessions.reload(); } catch (e) { toast.error('Could not revoke session', errMsg(e)); } }}>Sign out</Button>}</div>)}</div>}</Card>
      </>}

      {tab === 'privacy' && <>
        <Card><CardHeader title="Export your data (POPIA)" description="Download a machine-readable JSON copy of your profile, projects, orders, reviews, and support history." /><div className="card-body">
          <Button variant="secondary" onClick={exportData}><Download size={16} />Download JSON export</Button>
        </div></Card>
        <Card><CardHeader title="Delete account" description="Anonymises personal details, revokes active sessions and API keys, and removes private memberships. Financial ledger records are retained as required by law." /><div className="card-body">
          <Button variant="danger-outline" onClick={() => setDelOpen(true)}><Trash2 size={16} />Delete my account</Button>
        </div></Card>
        <ConfirmDialog open={delOpen} danger title="Permanently delete account?" confirmLabel="Delete account" requireText="DELETE" onClose={() => setDelOpen(false)} onConfirm={async () => {
          await api.deleteAccount({ confirm: 'DELETE', password: delPw || undefined });
          await logout();
        }}>
          <div className="stack-sm"><p>This cannot be undone.</p><TextField label="Confirm password" type="password" value={delPw} onChange={(e) => setDelPw(e.target.value)} /></div>
        </ConfirmDialog>
      </>}

      {tab === 'developer' && <>
        <Card><CardHeader title="Referral code" description="Share your link. Earn store credit when referred customers complete their first paid order." /><div className="card-body stack">
          {referrals.data && <>
            <div className="row wrap"><code>{referrals.data.code}</code><Button size="sm" onClick={() => { void navigator.clipboard?.writeText(`${location.origin}/register?ref=${referrals.data!.code}`); toast.success('Referral link copied'); }}><Copy size={14} />Copy invite link</Button></div>
            <div className="grid grid-3 small"><div className="card card-pad"><div className="muted">Invited</div><div className="strong tabular" style={{ fontSize: 20 }}>{referrals.data.totalInvited}</div></div><div className="card card-pad"><div className="muted">Rewarded</div><div className="strong tabular" style={{ fontSize: 20 }}>{referrals.data.rewardedCount}</div></div><div className="card card-pad"><div className="muted">Earned</div><div className="strong tabular" style={{ fontSize: 20 }}>{formatMoney(referrals.data.earnedMinor, referrals.data.currency)}</div></div></div>
          </>}
        </div></Card>

        <Card><CardHeader title="API keys" description="Scoped personal tokens for automating project queries. Plaintext keys are shown once." /><div className="card-body stack">
          <div className="row wrap"><div className="grow"><TextField placeholder="Key label, e.g. CI script" value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} /></div>
            <Button variant="primary" disabled={newKeyName.trim().length < 2 || newKeyScopes.length === 0} onClick={async () => {
              try { const k = await api.createApiKey({ name: newKeyName.trim(), scopes: newKeyScopes }); setCreatedKey(k.key); setNewKeyName(''); keys.reload(); } catch (e) { toast.error('Could not create key', errMsg(e)); }
            }}><KeyRound size={15} />Create key</Button></div>
          <div className="row wrap small" style={{ gap: 16 }}>
            <span className="muted">{t('account.scopes')}:</span>
            {(['projects:read', 'projects:write', 'catalogue:read'] as const).map((sc) => (
              <Checkbox key={sc} checked={newKeyScopes.includes(sc)} onChange={(on) => setNewKeyScopes((cur) => (on ? [...new Set([...cur, sc])] : cur.filter((x) => x !== sc)))}><code>{sc}</code></Checkbox>
            ))}
          </div>
          {createdKey && <Alert tone="warning" title="Copy this API key now — it will not be shown again"><code style={{ wordBreak: 'break-all' }}>{createdKey}</code></Alert>}
          <div className="stack-sm">{(keys.data ?? []).map((k) => (
            <div key={k.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div><div className="strong">{k.name} <code>{k.keyPrefix}…</code></div><div className="small muted">{k.scopes.join(', ')}{k.revokedAt ? ' · revoked' : k.lastUsedAt ? ` · used ${relativeTime(k.lastUsedAt)}` : ' · never used'}</div></div>
              {!k.revokedAt && <Button size="sm" variant="danger-outline" onClick={async () => { await api.revokeApiKey(k.id); keys.reload(); }}>Revoke</Button>}
            </div>
          ))}</div>
        </div></Card>

        <Card><CardHeader title="Outbound webhooks" description="Receive HMAC-SHA256 signed POST notifications for project lifecycle events." /><div className="card-body stack">
          <div className="row"><TextField placeholder="https://example.com/webhooks/solucien" value={newHookUrl} onChange={(e) => setNewHookUrl(e.target.value)} />
            <Button variant="primary" disabled={!newHookUrl.startsWith('http')} onClick={async () => {
              try { const w = await api.createWebhook({ url: newHookUrl.trim(), events: ['project.ready', 'project.failed'] }); setCreatedHookSecret(w.secret); setNewHookUrl(''); hooks.reload(); } catch (e) { toast.error('Could not add webhook', errMsg(e)); }
            }}><Webhook size={15} />Add</Button></div>
          {createdHookSecret && <Alert tone="warning" title="Save this signing secret now"><code>{createdHookSecret}</code></Alert>}
          <div className="stack-sm">{(hooks.data ?? []).map((w) => (
            <div key={w.id} className="row-between wrap" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div><div className="strong mono small">{w.url}</div><div className="small muted">{w.events.join(', ')} · {w.failureCount} failures</div></div>
              <div className="row-sm">
                <Button size="sm" variant="ghost" onClick={async () => { setLogHookId(w.id); setLogRows(null); try { setLogRows(await api.webhookDeliveries(w.id)); } catch (e) { toast.error('Could not load logs', errMsg(e)); setLogRows([]); } }}>{t('account.logs')}</Button>
                <Button size="sm" onClick={async () => { try { await api.testWebhook(w.id); toast.success('Test webhook dispatched'); hooks.reload(); } catch (e) { toast.error('Failed', errMsg(e)); } }}>Test</Button>
                <Button size="sm" variant="danger-outline" onClick={async () => { await api.deleteWebhook(w.id); hooks.reload(); }}>Delete</Button>
              </div>
            </div>
          ))}</div>
        </div></Card>
        {logHookId && (
          <Modal open onClose={() => { setLogHookId(null); setLogRows(null); }} title={t('account.logs')} size="lg" footer={<Button onClick={() => { setLogHookId(null); setLogRows(null); }}>{t('common.close')}</Button>}>
            {!logRows ? <p className="muted small">{t('common.loading')}</p> : logRows.length === 0 ? <p className="muted small">{t('account.noDeliveries')}</p> : (
              <div className="stack-sm">
                {logRows.map((d) => (
                  <div key={d.id} className="row-between wrap" style={{ padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                    <div><div className="strong small mono">{d.eventType}</div><div className="small muted">{new Date(d.attemptedAt).toLocaleString()}{d.error ? ` · ${d.error}` : ''}</div></div>
                    <Badge tone={d.ok ? 'success' : 'danger'}>{d.statusCode ?? (d.ok ? 'OK' : 'ERR')}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Modal>
        )}
      </>}

      {tab === 'push' && (
        <Card><CardHeader title="Mobile app & push notifications" description="Install Solucien on your phone home screen and receive real-time provisioning alerts." /><div className="card-body stack">
          <Alert tone="info" title="Installable web app">Open the browser menu and select “Add to Home Screen” or “Install app” for standalone mobile access.</Alert>
          <div className="row-sm"><Button variant="primary" onClick={enablePush}><BellRing size={16} />Enable push notifications</Button>
            <span className="small muted">{vapid.data?.configured ? 'Server VAPID keys configured.' : 'Add VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY for live background pushes.'}</span></div>
        </div></Card>
      )}
    </div></div>
  );
}
