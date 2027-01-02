import { useState } from 'react';
import { Check, Plus, Trash2, Users } from 'lucide-react';
import { formatDate, formatMoney } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { SubscriptionPlanDto, TeamDto } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Modal, PageHeader, PageLoading, SelectField, StatusBadge, TextField, useAsync, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';

export function PlansAndTeamsPage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const toast = useToast();
  const plans = useAsync(() => api.plans(), []);
  const subs = useAsync(() => (user ? api.subscriptions() : Promise.resolve([])), [user?.id]);
  const teams = useAsync(() => (user ? api.teams() : Promise.resolve([])), [user?.id]);
  const [newTeam, setNewTeam] = useState('');
  const [selectedTeam, setSelectedTeam] = useState<TeamDto | null>(null);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'admin' | 'member'>('member');
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingPlan, setPendingPlan] = useState<SubscriptionPlanDto | null>(null);
  const [targetTeamId, setTargetTeamId] = useState('');
  const [seatCount, setSeatCount] = useState(1);

  if (plans.loading && !plans.data) return <div className="container page"><PageLoading /></div>;
  if (plans.error) return <div className="container page"><ErrorState error={plans.error} onRetry={plans.reload} /></div>;

  const openSubscribe = (plan: SubscriptionPlanDto) => {
    if (!user) { toast.info('Sign in first', 'Create or sign in to an account to subscribe.'); return; }
    setPendingPlan(plan);
    setSeatCount(plan.includedSeats);
    setTargetTeamId('');
  };

  const confirmSubscribe = async () => {
    if (!pendingPlan) return;
    setBusy(pendingPlan.id);
    try {
      await api.subscribe({ planId: pendingPlan.id, seatCount, teamId: targetTeamId || undefined });
      toast.success('Subscription active');
      setPendingPlan(null);
      subs.reload();
      teams.reload();
    } catch (e) { toast.error('Could not subscribe', errMsg(e)); } finally { setBusy(null); }
  };

  const openTeam = async (id: string) => {
    try { setSelectedTeam(await api.team(id)); } catch (e) { toast.error('Could not load team', errMsg(e)); }
  };

  const estMinor = pendingPlan
    ? pendingPlan.priceMinor + Math.max(0, seatCount - pendingPlan.includedSeats) * pendingPlan.seatPriceMinor
    : 0;

  return (
    <div className="container page"><div className="stack-lg">
      <PageHeader title={t('plans.title')} description={t('plans.desc')} />
      <div className="grid grid-2">
        {(plans.data ?? []).map((p) => {
          const popular = p.slug === 'team-workspace' || p.includedSeats > 1;
          return (
            <Card key={p.id} pad className={`plan-card${popular ? ' plan-featured' : ''}`}><div className="stack">
              <div className="row-between">
                <div className="row-sm"><h3>{p.name}</h3>{popular && <span className="pill-popular">{t('plans.popular')}</span>}</div>
                <Badge plain>{p.includedSeats} seat{p.includedSeats === 1 ? '' : 's'}</Badge>
              </div>
              <div className="price">{formatMoney(p.priceMinor, p.currency)}<span className="small muted" style={{ fontWeight: 400 }}> / {p.interval}</span></div>
              <p className="text-2 small">{p.description}</p>
              <ul className="stack-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                <li className="row-sm small"><Check size={14} color="var(--success)" />Full access to all paid and free templates</li>
                <li className="row-sm small"><Check size={14} color="var(--success)" />Version upgrade pull requests</li>
                {p.seatPriceMinor > 0 && <li className="row-sm small"><Check size={14} color="var(--success)" />Extra seats at {formatMoney(p.seatPriceMinor, p.currency)} / {p.interval}</li>}
              </ul>
              <Button variant={popular ? 'primary' : 'secondary'} loading={busy === p.id} disabled={!user} onClick={() => openSubscribe(p)}>
                {user ? `Start ${p.name}` : t('plans.signInSub')}
              </Button>
            </div></Card>
          );
        })}
      </div>

      {user && (subs.data?.length ?? 0) > 0 && (
        <Card><CardHeader title={t('plans.activeSubs')} /><div className="card-body stack-sm">
          {subs.data!.map((s) => (
            <div key={s.id} className="row-between wrap" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <div>
                <div className="row-sm"><strong>{s.planName ?? s.planId}</strong><StatusBadge status={s.status} />{s.cancelAtPeriodEnd && <Badge tone="warning" plain>Cancels at period end</Badge>}</div>
                <div className="small muted">{s.seatCount} seat{s.seatCount === 1 ? '' : 's'} · renews {formatDate(s.currentPeriodEnd)}</div>
              </div>
              {s.status === 'active' && !s.cancelAtPeriodEnd && (
                <Button size="sm" variant="ghost" onClick={async () => { try { await api.cancelSubscription(s.id); toast.success('Scheduled to cancel at period end'); subs.reload(); } catch (e) { toast.error('Could not cancel', errMsg(e)); } }}>{t('common.cancel')}</Button>
              )}
            </div>
          ))}
        </div></Card>
      )}

      {user && (
        <Card><CardHeader title={t('plans.teamsTitle')} description={t('plans.teamsDesc')} />
          <div className="card-body stack">
            <div className="row">
              <div className="grow"><TextField placeholder="New workspace name, e.g. Solucien Engineering" value={newTeam} onChange={(e) => setNewTeam(e.target.value)} /></div>
              <Button variant="primary" disabled={newTeam.trim().length < 2} onClick={async () => {
                try { await api.createTeam(newTeam.trim()); setNewTeam(''); toast.success('Team created'); teams.reload(); } catch (e) { toast.error('Could not create team', errMsg(e)); }
              }}><Plus size={15} />{t('plans.createTeam')}</Button>
            </div>
            {(teams.data?.length ?? 0) === 0 ? (
              <EmptyState icon={<Users size={20} />} title={t('plans.noTeams')} description={t('plans.noTeamsDesc')} />
            ) : (
              <div className="stack-sm">
                {teams.data!.map((tm) => (
                  <div key={tm.id} className="row-between" style={{ padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                    <div><div className="strong">{tm.name}</div><div className="small muted tabular">{tm.memberCount} / {tm.maxSeats} seats · {tm.myRole}</div></div>
                    <Button size="sm" onClick={() => openTeam(tm.id)}>{t('plans.manage')}</Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {!user && <Alert tone="info">{t('plans.signInNotice')}</Alert>}

      {pendingPlan && (
        <Modal
          open
          onClose={() => setPendingPlan(null)}
          title={t('plans.confirmTitle')}
          footer={<><Button onClick={() => setPendingPlan(null)}>{t('common.cancel')}</Button><Button variant="primary" loading={busy === pendingPlan.id} onClick={() => void confirmSubscribe()}>{t('plans.confirmBtn')}</Button></>}
        >
          <div className="stack">
            <div className="row-between">
              <div><div className="strong">{pendingPlan.name}</div><div className="small muted">{pendingPlan.description}</div></div>
              <div className="strong tabular">{formatMoney(estMinor, pendingPlan.currency)} / {pendingPlan.interval}</div>
            </div>
            <SelectField label={t('plans.selectWorkspace')} value={targetTeamId} onChange={(e) => setTargetTeamId(e.target.value)}>
              <option value="">{t('plans.personal')}</option>
              {(teams.data ?? []).map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
            </SelectField>
            <TextField
              label={t('plans.seatsLabel')}
              type="number"
              min={pendingPlan.includedSeats}
              max={100}
              value={String(seatCount)}
              onChange={(e) => setSeatCount(Math.max(pendingPlan.includedSeats, Number(e.target.value || pendingPlan.includedSeats)))}
              help={pendingPlan.seatPriceMinor > 0 ? `${pendingPlan.includedSeats} included · extra seats ${formatMoney(pendingPlan.seatPriceMinor, pendingPlan.currency)} / ${pendingPlan.interval}` : `${pendingPlan.includedSeats} included`}
            />
          </div>
        </Modal>
      )}

      {selectedTeam && (
        <Modal open onClose={() => setSelectedTeam(null)} title={selectedTeam.name} size="lg" footer={<Button onClick={() => setSelectedTeam(null)}>{t('common.close')}</Button>}>
          <div className="stack">
            <div className="small muted tabular">{selectedTeam.memberCount} / {selectedTeam.maxSeats} seats used</div>
            <div className="stack-sm">
              {(selectedTeam.members ?? []).map((m) => (
                <div key={m.userId} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                  <div><div className="strong">{m.name}</div><div className="small muted">{m.email}</div></div>
                  <div className="row-sm"><Badge plain>{m.role}</Badge>
                    {['owner', 'admin'].includes(selectedTeam.myRole) && m.role !== 'owner' && (
                      <Button size="sm" variant="ghost" icon aria-label={`Remove ${m.name}`} onClick={async () => {
                        try { await api.removeTeamMember(selectedTeam.id, m.userId); setSelectedTeam(await api.team(selectedTeam.id)); teams.reload(); } catch (e) { toast.error('Could not remove', errMsg(e)); }
                      }}><Trash2 size={14} /></Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {['owner', 'admin'].includes(selectedTeam.myRole) && (
              <div className="row wrap" style={{ alignItems: 'end' }}>
                <div className="grow"><TextField label="Invite by email" type="email" value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} placeholder="colleague@company.com" /></div>
                <SelectField label="Role" value={memberRole} onChange={(e) => setMemberRole(e.target.value as 'admin' | 'member')}><option value="member">Member</option><option value="admin">Admin</option></SelectField>
                <Button variant="primary" disabled={!memberEmail} onClick={async () => {
                  try { await api.addTeamMember(selectedTeam.id, memberEmail, memberRole); setMemberEmail(''); setSelectedTeam(await api.team(selectedTeam.id)); teams.reload(); toast.success('Member added'); } catch (e) { toast.error('Could not add member', errMsg(e)); }
                }}>{t('acc.add')}</Button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div></div>
  );
}
