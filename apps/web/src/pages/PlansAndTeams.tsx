import { useState } from 'react';
import { Check, Plus, Trash2, Users } from 'lucide-react';
import { formatDate, formatMoney } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { TeamDto } from '@solucien/types';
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

  if (plans.loading && !plans.data) return <div className="container page"><PageLoading /></div>;
  if (plans.error) return <div className="container page"><ErrorState error={plans.error} onRetry={plans.reload} /></div>;

  const subscribe = async (planId: string, seats: number) => {
    if (!user) { toast.info('Sign in first', 'Create or sign in to an account to subscribe.'); return; }
    setBusy(planId);
    try {
      await api.subscribe({ planId, seatCount: seats, teamId: selectedTeam?.id });
      toast.success('Subscription active');
      subs.reload();
      teams.reload();
    } catch (e) { toast.error('Could not subscribe', errMsg(e)); } finally { setBusy(null); }
  };

  const openTeam = async (id: string) => {
    try { setSelectedTeam(await api.team(id)); } catch (e) { toast.error('Could not load team', errMsg(e)); }
  };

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
              <Button variant={popular ? 'primary' : 'secondary'} loading={busy === p.id} disabled={!user} onClick={() => subscribe(p.id, p.includedSeats)}>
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
                <Button size="sm" variant="ghost" onClick={async () => { try { await api.cancelSubscription(s.id); toast.success('Scheduled to cancel at period end'); subs.reload(); } catch (e) { toast.error('Could not cancel', errMsg(e)); } }}>Cancel</Button>
              )}
            </div>
          ))}
        </div></Card>
      )}

      {user && (
        <Card><CardHeader title={t('plans.teamsTitle')} description={t('plans.teamsDesc')} />
          <div className="card-body stack">
            <div className="row">
              <TextField placeholder="New workspace name, e.g. Solucien Engineering" value={newTeam} onChange={(e) => setNewTeam(e.target.value)} />
              <Button variant="primary" disabled={newTeam.trim().length < 2} onClick={async () => {
                try { await api.createTeam(newTeam.trim()); setNewTeam(''); toast.success('Team created'); teams.reload(); } catch (e) { toast.error('Could not create team', errMsg(e)); }
              }}><Plus size={15} />Create</Button>
            </div>
            {(teams.data?.length ?? 0) === 0 ? (
              <EmptyState icon={<Users size={20} />} title="No teams yet" description="Create a workspace to invite colleagues and track seats." />
            ) : (
              <div className="stack-sm">
                {teams.data!.map((tm) => (
                  <div key={tm.id} className="row-between" style={{ padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                    <div><div className="strong">{tm.name}</div><div className="small muted tabular">{tm.memberCount} / {tm.maxSeats} seats · {tm.myRole}</div></div>
                    <Button size="sm" onClick={() => openTeam(tm.id)}>Manage</Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

      {!user && <Alert tone="info">Sign in to create a team workspace or activate a monthly subscription.</Alert>}

      {selectedTeam && (
        <Modal open onClose={() => setSelectedTeam(null)} title={selectedTeam.name} size="lg" footer={<Button onClick={() => setSelectedTeam(null)}>Close</Button>}>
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
                }}>Add</Button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div></div>
  );
}
