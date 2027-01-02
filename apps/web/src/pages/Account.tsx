import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { BellOff, BellRing, Check, Copy, Download, KeyRound, Monitor, ShieldCheck, Trash2, Webhook } from 'lucide-react';
import { passwordProblem } from '@solucien/auth';
import { useAuth } from '@solucien/auth/react';
import { formatMoney, relativeTime } from '@solucien/utils';
import type { MfaSetupResult, WebhookDeliveryDto } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, ConfirmDialog, ErrorState, LocaleToggle, Modal, PageHeader, Tabs, TextField, useAsync, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { BrandKitCard } from '../components/BrandKitCard';

const WEBHOOK_EVENTS = ['project.ready', 'project.failed', 'webhook.test'] as const;

function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => {
        void navigator.clipboard?.writeText(value);
        setDone(true);
        toast.success('Copied to clipboard');
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? <Check size={13} /> : <Copy size={13} />}
      {done ? 'Copied' : label}
    </Button>
  );
}

export function AccountPage() {
  const { user, refresh, logout } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const [tab, setTab] = useState<'security' | 'brandkit' | 'privacy' | 'developer' | 'push'>('security');
  const teams = useAsync(() => api.teams().catch(() => []), []);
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
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePw, setDisablePw] = useState('');
  const [delOpen, setDelOpen] = useState(false);
  const [delPw, setDelPw] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(['projects:read', 'catalogue:read']);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [revokeKeyId, setRevokeKeyId] = useState<{ id: string; name: string } | null>(null);
  const [newHookUrl, setNewHookUrl] = useState('');
  const [newHookEvents, setNewHookEvents] = useState<string[]>(['project.ready', 'project.failed']);
  const [createdHookSecret, setCreatedHookSecret] = useState<string | null>(null);
  const [deleteHookId, setDeleteHookId] = useState<{ id: string; url: string } | null>(null);
  const [logHookId, setLogHookId] = useState<string | null>(null);
  const [logRows, setLogRows] = useState<WebhookDeliveryDto[] | null>(null);
  const [pushPerm, setPushPerm] = useState<string>(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const [pushEndpoint, setPushEndpoint] = useState<string | null>(null);
  const problem = pw.next ? passwordProblem(pw.next) : null;

  useEffect(() => {
    if (!mfaSetup?.otpauthUri) { setQrUrl(null); return; }
    let cancelled = false;
    QRCode.toDataURL(mfaSetup.otpauthUri, { width: 168, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => { if (!cancelled) setQrUrl(url); })
      .catch(() => { if (!cancelled) setQrUrl(null); });
    return () => { cancelled = true; };
  }, [mfaSetup?.otpauthUri]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.getRegistration()
      .then((reg) => reg?.pushManager?.getSubscription())
      .then((sub) => setPushEndpoint(sub?.endpoint ?? null))
      .catch(() => undefined);
  }, []);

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
    setPushPerm(perm);
    if (perm !== 'granted') { toast.warn('Permission denied', 'Allow notifications in your browser settings.'); return; }
    if (!vapid.data?.publicKey) { toast.info('Push server key not set', 'Permission granted locally; configure VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY on the API for server pushes.'); return; }
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapid.data.publicKey });
      const json = sub.toJSON();
      if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
        await api.pushSubscribe({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
        setPushEndpoint(json.endpoint);
        toast.success('Push notifications enabled');
      }
    } catch (e) { toast.error('Could not enable push', errMsg(e)); }
  };

  const disablePush = async () => {
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
      const sub = await reg?.pushManager?.getSubscription();
      const endpoint = sub?.endpoint ?? pushEndpoint;
      if (sub) await sub.unsubscribe();
      if (endpoint) await api.pushUnsubscribe(endpoint).catch(() => undefined);
      setPushEndpoint(null);
      toast.success('Push notifications disabled');
    } catch (e) { toast.error('Could not disable push', errMsg(e)); }
  };

  const permTone = pushPerm === 'granted' ? 'success' : pushPerm === 'denied' ? 'danger' : 'neutral';

  return (
    <div className="container page"><div style={{ maxWidth: 820, margin: '0 auto' }} className="stack-lg">
      <PageHeader title={t('account.title')} />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'security', label: t('account.tabSecurity') },
        { id: 'brandkit', label: 'Brand Kit' },
        { id: 'privacy', label: t('account.tabPrivacy') },
        { id: 'developer', label: t('account.tabDeveloper') },
        { id: 'push', label: t('account.tabPush') },
      ]} />

      {tab === 'brandkit' && <BrandKitCard teams={teams.data ?? []} />}

      {tab === 'security' && <>
        <Card><CardHeader title={t('acc.profile')} /><div className="card-body stack">
          <TextField label={t('auth.fullName')} value={name} onChange={(e) => setName(e.target.value)} />
          <TextField label={t('auth.email')} value={user.email} disabled help={user.emailVerified ? 'Verified' : 'Not verified yet. Check your inbox.'} />
          <div className="row wrap"><Button variant="primary" loading={busy} disabled={!name.trim() || name === user.name} onClick={saveName}>{t('common.save')}</Button>
            <LocaleToggle onSelect={async (next) => {
              await api.setLocale(next).catch(() => undefined);
              toast.success(`Language: ${next === 'af' ? 'Afrikaans' : next === 'fr' ? 'Français' : 'English'}`);
            }} /></div>
        </div></Card>

        <Card><CardHeader title={t('acc.twoFactor')} description={t('acc.twoFactorSub')} /><div className="card-body stack">
          {mfa.data?.enabled ? <>
            <Alert tone="success" title="Two-factor sign-in is enabled">Recovery codes remaining: <strong className="tabular">{mfa.data.recoveryCodesRemaining}</strong></Alert>
            <div className="row wrap"><TextField label="Password to disable" type="password" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} />
              <Button variant="danger-outline" style={{ alignSelf: 'end' }} disabled={!disablePw} onClick={async () => {
                try { await api.mfaDisable({ password: disablePw }); setDisablePw(''); mfa.reload(); toast.success('Two-factor disabled'); } catch (e) { toast.error('Could not disable', errMsg(e)); }
              }}>{t('acc.disable2fa')}</Button></div>
          </> : <>
            {!mfaSetup ? <Button variant="primary" onClick={async () => { try { setMfaSetup(await api.mfaSetup()); setRecoveryCodes(null); } catch (e) { toast.error('Could not start setup', errMsg(e)); } }}><ShieldCheck size={16} />{t('acc.setupApp')}</Button> : (
              <div className="stack">
                <p className="small text-2">{t('acc.scanQr')}</p>
                <div className="row wrap" style={{ alignItems: 'center', gap: 20 }}>
                  {qrUrl && <div className="qr-box"><img src={qrUrl} alt="Authenticator QR code" /></div>}
                  <div className="stack-sm grow" style={{ minWidth: 220 }}>
                    <div className="small muted">Manual setup key</div>
                    <div className="copy-secret-row"><code>{mfaSetup.secret}</code><CopyButton value={mfaSetup.secret} /></div>
                    <div className="small muted mono" style={{ wordBreak: 'break-all', fontSize: 11 }}>{mfaSetup.otpauthUri}</div>
                  </div>
                </div>
                <div className="row wrap"><TextField label="6-digit code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" />
                  <Button variant="primary" style={{ alignSelf: 'end' }} disabled={mfaCode.trim().length < 6} onClick={async () => {
                    try { const r = await api.mfaEnable(mfaCode.trim()); setRecoveryCodes(r.recoveryCodes); setMfaSetup(null); setMfaCode(''); mfa.reload(); toast.success('Two-factor enabled'); } catch (e) { toast.error('Invalid code', errMsg(e)); }
                  }}>{t('acc.confirmEnable')}</Button></div>
              </div>
            )}
          </>}
          {recoveryCodes && <Alert tone="warning" title="Save these recovery codes now — they are only shown once"><div className="grid grid-2 mono small" style={{ marginTop: 8 }}>{recoveryCodes.map((c) => <code key={c}>{c}</code>)}</div></Alert>}
        </div></Card>

        <Card><CardHeader title={t('acc.changePw')} description={t('acc.changePwSub')} /><div className="card-body stack">
          <TextField label="Current password" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <TextField label={t('auth.newPassword')} type="password" autoComplete="new-password" value={pw.next} error={problem} help={t('auth.pwHelp')} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <div><Button variant="primary" loading={pwBusy} disabled={!pw.current || !pw.next || !!problem} onClick={changePw}><ShieldCheck size={16} />{t('acc.updatePw')}</Button></div>
        </div></Card>

        <Card><CardHeader title={t('acc.sessions')} description={t('acc.sessionsSub')} />{sessions.error ? <div className="card-body"><ErrorState error={sessions.error} onRetry={sessions.reload} /></div> : <div className="card-body stack-sm">{sessions.data?.map((s) => <div key={s.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><div className="row"><Monitor size={18} className="muted" /><div><div className="strong truncate" style={{ maxWidth: 380 }}>{s.userAgent?.slice(0, 70) ?? 'Unknown device'} {s.current && <Badge tone="success" plain>This device</Badge>}</div><div className="small muted">Active {relativeTime(s.lastSeenAt)} · {s.ip ?? 'unknown IP'}</div></div></div>{!s.current && <Button size="sm" onClick={async () => { try { await api.revokeSession(s.id); sessions.reload(); } catch (e) { toast.error('Could not revoke session', errMsg(e)); } }}>{t('nav.signOut')}</Button>}</div>)}</div>}</Card>
      </>}

      {tab === 'privacy' && <>
        <Card><CardHeader title={t('acc.exportTitle')} description={t('acc.exportSub')} /><div className="card-body">
          <Button variant="secondary" onClick={exportData}><Download size={16} />{t('acc.exportBtn')}</Button>
        </div></Card>
        <Card><CardHeader title={t('acc.deleteTitle')} description={t('acc.deleteSub')} /><div className="card-body">
          <Button variant="danger-outline" onClick={() => setDelOpen(true)}><Trash2 size={16} />{t('acc.deleteBtn')}</Button>
        </div></Card>
        <ConfirmDialog open={delOpen} danger title="Permanently delete account?" confirmLabel={t('acc.deleteBtn')} requireText="DELETE" onClose={() => setDelOpen(false)} onConfirm={async () => {
          await api.deleteAccount({ confirm: 'DELETE', password: delPw || undefined });
          await logout();
        }}>
          <div className="stack-sm"><p>This cannot be undone.</p><TextField label="Confirm password" type="password" value={delPw} onChange={(e) => setDelPw(e.target.value)} /></div>
        </ConfirmDialog>
      </>}

      {tab === 'developer' && <>
        <Card><CardHeader title={t('acc.referralTitle')} description={t('acc.referralSub')} /><div className="card-body stack">
          {referrals.data && <>
            <div className="row wrap"><code>{referrals.data.code}</code><CopyButton value={`${location.origin}/register?ref=${referrals.data.code}`} label={t('acc.copyInvite')} /></div>
            <div className="grid grid-3 small"><div className="card card-pad"><div className="muted">Invited</div><div className="strong tabular" style={{ fontSize: 20 }}>{referrals.data.totalInvited}</div></div><div className="card card-pad"><div className="muted">Rewarded</div><div className="strong tabular" style={{ fontSize: 20 }}>{referrals.data.rewardedCount}</div></div><div className="card card-pad"><div className="muted">Earned</div><div className="strong tabular" style={{ fontSize: 20 }}>{formatMoney(referrals.data.earnedMinor, referrals.data.currency)}</div></div></div>
          </>}
        </div></Card>

        <Card><CardHeader title={t('acc.apiKeysTitle')} description={t('acc.apiKeysSub')} /><div className="card-body stack">
          <div className="row wrap"><div className="grow"><TextField placeholder="Key label, e.g. CI script" value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} /></div>
            <Button variant="primary" disabled={newKeyName.trim().length < 2 || newKeyScopes.length === 0} onClick={async () => {
              try { const k = await api.createApiKey({ name: newKeyName.trim(), scopes: newKeyScopes }); setCreatedKey(k.key); setNewKeyName(''); keys.reload(); } catch (e) { toast.error('Could not create key', errMsg(e)); }
            }}><KeyRound size={15} />{t('acc.createKey')}</Button></div>
          <div className="row wrap small" style={{ gap: 16 }}>
            <span className="muted">{t('account.scopes')}:</span>
            {(['projects:read', 'projects:write', 'catalogue:read'] as const).map((sc) => (
              <Checkbox key={sc} checked={newKeyScopes.includes(sc)} onChange={(on) => setNewKeyScopes((cur) => (on ? [...new Set([...cur, sc])] : cur.filter((x) => x !== sc)))}><code>{sc}</code></Checkbox>
            ))}
          </div>
          {createdKey && (
            <Alert tone="warning" title="Copy this API key now — it will not be shown again">
              <div className="copy-secret-row" style={{ marginTop: 6 }}>
                <code style={{ wordBreak: 'break-all' }}>{createdKey}</code>
                <CopyButton value={createdKey} />
              </div>
            </Alert>
          )}
          <div className="stack-sm">{(keys.data ?? []).map((k) => (
            <div key={k.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div><div className="strong">{k.name} <code>{k.keyPrefix}…</code></div><div className="small muted">{k.scopes.join(', ')}{k.revokedAt ? ' · revoked' : k.lastUsedAt ? ` · used ${relativeTime(k.lastUsedAt)}` : ' · never used'}</div></div>
              {!k.revokedAt && <Button size="sm" variant="danger-outline" onClick={() => setRevokeKeyId({ id: k.id, name: k.name })}>{t('acc.revoke')}</Button>}
            </div>
          ))}</div>
        </div></Card>

        <Card><CardHeader title={t('acc.webhooksTitle')} description={t('acc.webhooksSub')} /><div className="card-body stack">
          <div className="row"><div className="grow"><TextField placeholder="https://example.com/webhooks/solucien" value={newHookUrl} onChange={(e) => setNewHookUrl(e.target.value)} /></div>
            <Button variant="primary" disabled={!newHookUrl.startsWith('http') || newHookEvents.length === 0} onClick={async () => {
              try { const w = await api.createWebhook({ url: newHookUrl.trim(), events: newHookEvents }); setCreatedHookSecret(w.secret); setNewHookUrl(''); hooks.reload(); } catch (e) { toast.error('Could not add webhook', errMsg(e)); }
            }}><Webhook size={15} />{t('acc.add')}</Button></div>
          <div className="row wrap small" style={{ gap: 16 }}>
            <span className="muted">{t('acc.events')}:</span>
            {WEBHOOK_EVENTS.map((ev) => (
              <Checkbox key={ev} checked={newHookEvents.includes(ev)} onChange={(on) => setNewHookEvents((cur) => (on ? [...new Set([...cur, ev])] : cur.filter((x) => x !== ev)))}><code>{ev}</code></Checkbox>
            ))}
          </div>
          {createdHookSecret && (
            <Alert tone="warning" title="Save this signing secret now">
              <div className="copy-secret-row" style={{ marginTop: 6 }}>
                <code style={{ wordBreak: 'break-all' }}>{createdHookSecret}</code>
                <CopyButton value={createdHookSecret} />
              </div>
            </Alert>
          )}
          <div className="stack-sm">{(hooks.data ?? []).map((w) => (
            <div key={w.id} className="row-between wrap" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div><div className="strong mono small">{w.url}</div><div className="small muted">{w.events.join(', ')} · {w.failureCount} failures</div></div>
              <div className="row-sm">
                <Button size="sm" variant="ghost" onClick={async () => { setLogHookId(w.id); setLogRows(null); try { setLogRows(await api.webhookDeliveries(w.id)); } catch (e) { toast.error('Could not load logs', errMsg(e)); setLogRows([]); } }}>{t('account.logs')}</Button>
                <Button size="sm" onClick={async () => { try { await api.testWebhook(w.id); toast.success('Test webhook dispatched'); hooks.reload(); } catch (e) { toast.error('Failed', errMsg(e)); } }}>{t('acc.test')}</Button>
                <Button size="sm" variant="danger-outline" onClick={() => setDeleteHookId({ id: w.id, url: w.url })}>{t('common.delete')}</Button>
              </div>
            </div>
          ))}</div>
        </div></Card>

        <ConfirmDialog
          open={!!revokeKeyId}
          danger
          title="Revoke API key?"
          confirmLabel={t('acc.revoke')}
          onClose={() => setRevokeKeyId(null)}
          onConfirm={async () => {
            if (!revokeKeyId) return;
            await api.revokeApiKey(revokeKeyId.id);
            keys.reload();
            toast.success('API key revoked');
          }}
        >
          <p>Any scripts using <strong>{revokeKeyId?.name}</strong> will stop working immediately.</p>
        </ConfirmDialog>

        <ConfirmDialog
          open={!!deleteHookId}
          danger
          title="Delete webhook?"
          confirmLabel={t('common.delete')}
          onClose={() => setDeleteHookId(null)}
          onConfirm={async () => {
            if (!deleteHookId) return;
            await api.deleteWebhook(deleteHookId.id);
            hooks.reload();
            toast.success('Webhook deleted');
          }}
        >
          <p>Events will no longer be delivered to <code>{deleteHookId?.url}</code>.</p>
        </ConfirmDialog>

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
        <Card><CardHeader title={t('acc.pushTitle')} description={t('acc.pushSub')} /><div className="card-body stack">
          <div className="row wrap" style={{ gap: 10 }}>
            <span className="small muted">{t('acc.pushStatus')}:</span>
            <Badge tone={permTone}>{pushPerm}</Badge>
            {pushEndpoint && <Badge tone="success">{t('acc.pushActive')}</Badge>}
          </div>
          <Alert tone="info" title="Installable web app">Open the browser menu and select “Add to Home Screen” or “Install app” for standalone mobile access.</Alert>
          <div className="row wrap">
            {pushEndpoint ? (
              <Button variant="danger-outline" onClick={disablePush}><BellOff size={16} />{t('acc.pushDisable')}</Button>
            ) : (
              <Button variant="primary" onClick={enablePush}><BellRing size={16} />{t('acc.pushEnable')}</Button>
            )}
            <span className="small muted">{vapid.data?.configured ? 'Server VAPID keys configured.' : 'Add VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY for live background pushes.'}</span>
          </div>
        </div></Card>
      )}
    </div></div>
  );
}
