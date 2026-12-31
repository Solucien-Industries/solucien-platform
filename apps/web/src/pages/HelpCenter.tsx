import { useState } from 'react';
import { BookOpen, LifeBuoy, Plus, Send } from 'lucide-react';
import { formatDate } from '@solucien/utils';
import { useAuth } from '@solucien/auth/react';
import type { SupportTicketDto } from '@solucien/types';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Modal, PageHeader, SelectField, StatusBadge, Tabs, TextAreaField, TextField, useAsync, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';

export function HelpCenterPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<'articles' | 'tickets'>('articles');
  const articles = useAsync(() => api.helpArticles(), []);
  const tickets = useAsync(() => (user ? api.myTickets() : Promise.resolve([])), [user?.id]);
  const [creating, setCreating] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('general');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high'>('normal');
  const [message, setMessage] = useState('');
  const [activeTicket, setActiveTicket] = useState<SupportTicketDto | null>(null);
  const [reply, setReply] = useState('');

  const openTicket = async (id: string) => {
    try { setActiveTicket(await api.ticket(id)); } catch (e) { toast.error('Could not load ticket', errMsg(e)); }
  };

  return (
    <div className="container page"><div className="stack-lg">
      <PageHeader title="Help centre & support" description="Documentation, answers, and direct support tickets."
        actions={user && <Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} />New ticket</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'articles', label: 'Guides & FAQ' }, { id: 'tickets', label: `Support tickets${user && tickets.data?.length ? ` (${tickets.data.length})` : ''}` }]} />

      {tab === 'articles' && (
        <div className="stack">
          {(articles.data ?? []).map((a) => (
            <Card key={a.id} pad><div className="stack-sm">
              <div className="row-sm"><BookOpen size={15} className="muted" /><Badge plain>{a.category}</Badge></div>
              <h3>{a.title}</h3>
              <p className="prose small">{a.body}</p>
            </div></Card>
          ))}
          {!articles.loading && (articles.data?.length ?? 0) === 0 && <EmptyState icon={<BookOpen size={20} />} title="No articles yet" description="Check back soon for documentation." />}
        </div>
      )}

      {tab === 'tickets' && (!user ? <Alert tone="info">Sign in to open or track support tickets.</Alert> : (
        <Card><CardHeader title="Your tickets" /><div className="card-body stack-sm">
          {(tickets.data?.length ?? 0) === 0 ? <EmptyState icon={<LifeBuoy size={20} />} title="No support tickets" description="Need help with provisioning or billing? Open a ticket and our team will respond." /> :
            tickets.data!.map((t) => (
              <button key={t.id} type="button" className="row-between" style={{ width: '100%', padding: '12px 14px', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--surface)', cursor: 'pointer', textAlign: 'left', font: 'inherit' }} onClick={() => openTicket(t.id)}>
                <div><div className="strong">{t.subject}</div><div className="small muted">{t.category} · updated {formatDate(t.updatedAt, true)}</div></div>
                <div className="row-sm"><Badge plain>{t.priority}</Badge><StatusBadge status={t.status} /></div>
              </button>
            ))}
        </div></Card>
      ))}

      {creating && (
        <Modal open onClose={() => setCreating(false)} title="Open a support ticket" footer={<><Button onClick={() => setCreating(false)}>Cancel</Button><Button variant="primary" disabled={subject.trim().length < 3 || message.trim().length < 5} onClick={async () => {
          try { await api.createTicket({ subject, category, priority, message }); setCreating(false); setSubject(''); setMessage(''); setTab('tickets'); tickets.reload(); toast.success('Ticket submitted'); } catch (e) { toast.error('Could not submit ticket', errMsg(e)); }
        }}>Submit ticket</Button></>}>
          <div className="stack">
            <TextField label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Brief summary of your issue" autoFocus />
            <div className="grid grid-2">
              <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="general">General</option><option value="provisioning">Provisioning</option><option value="billing">Billing</option><option value="security">Security</option></SelectField>
              <SelectField label="Priority" value={priority} onChange={(e) => setPriority(e.target.value as 'low' | 'normal' | 'high')}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></SelectField>
            </div>
            <TextAreaField label="Details" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Include any error messages or project names." />
          </div>
        </Modal>
      )}

      {activeTicket && (
        <Modal open onClose={() => setActiveTicket(null)} title={activeTicket.subject} size="lg" footer={<Button onClick={() => setActiveTicket(null)}>Close</Button>}>
          <div className="stack">
            <div className="row-sm"><StatusBadge status={activeTicket.status} /><Badge plain>{activeTicket.category}</Badge><Badge plain>{activeTicket.priority}</Badge></div>
            <div className="stack-sm" style={{ maxHeight: 300, overflowY: 'auto' }}>
              {(activeTicket.messages ?? []).map((m) => (
                <div key={m.id} style={{ padding: '10px 12px', borderRadius: 'var(--radius)', background: m.isStaff ? 'var(--primary-soft)' : 'var(--surface-2)', border: '1px solid var(--border)' }}>
                  <div className="row-between small muted" style={{ marginBottom: 4 }}><strong>{m.authorName ?? 'User'}{m.isStaff ? ' · Staff' : ''}</strong><span>{formatDate(m.createdAt, true)}</span></div>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{m.body}</div>
                </div>
              ))}
            </div>
            <div className="row">
              <div className="grow"><TextField placeholder="Write a reply…" value={reply} onChange={(e) => setReply(e.target.value)} /></div>
              <Button variant="primary" disabled={!reply.trim()} onClick={async () => {
                try { await api.replyTicket(activeTicket.id, reply.trim()); setReply(''); setActiveTicket(await api.ticket(activeTicket.id)); tickets.reload(); } catch (e) { toast.error('Could not send reply', errMsg(e)); }
              }}><Send size={14} />Send</Button>
            </div>
          </div>
        </Modal>
      )}
    </div></div>
  );
}
