import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '@solucien/auth/react';
import { useI18n } from '@solucien/ui';
import { api } from '../api';

export function AnnouncementBar() {
  const { user } = useAuth();
  const { t } = useI18n();
  const [items, setItems] = useState<Array<{ id: string; title: string; body: string }>>([]);
  const [hidden, setHidden] = useState<string[]>(() => {
    try { return JSON.parse(sessionStorage.getItem('sl-dismissed-ann') ?? '[]') as string[]; } catch { return []; }
  });
  useEffect(() => {
    api.announcements().then((d) => setItems(Array.isArray(d) ? d : [])).catch(() => setItems([]));
  }, [user?.id]);
  const top = items.find((i) => !hidden.includes(i.id));
  if (!top) return null;
  const dismiss = async () => {
    const next = [...hidden, top.id];
    setHidden(next);
    try { sessionStorage.setItem('sl-dismissed-ann', JSON.stringify(next)); } catch { /* ignore */ }
    if (user) await api.dismissAnnouncement(top.id).catch(() => undefined);
    setItems((x) => x.filter((i) => i.id !== top.id));
  };
  return (
    <div className="ann-inline" role="status" aria-live="polite">
      <div className="container">
        <div className="ann-inline-inner">
          <span className="banner-dot" aria-hidden />
          <p className="small"><strong>{top.title}:</strong> <span className="text-2">{top.body}</span></p>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label={t('common.dismiss')} onClick={() => void dismiss()}><X size={14} /></button>
        </div>
      </div>
    </div>
  );
}
