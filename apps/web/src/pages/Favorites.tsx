import { Link } from 'react-router-dom';
import { Heart, Trash2 } from 'lucide-react';
import { Button, EmptyState, ErrorState, PageHeader, PageLoading, useAsync, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { TemplateTile } from './Marketplace';

export function FavoritesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const favs = useAsync(() => api.favorites(), []);
  const all = useAsync(() => api.catalogue({ pageSize: 50 }), []);

  if ((favs.loading && !favs.data) || (all.loading && !all.data)) return <div className="container page"><PageLoading /></div>;
  if (favs.error) return <div className="container page"><ErrorState error={favs.error} onRetry={favs.reload} /></div>;
  if (all.error) return <div className="container page"><ErrorState error={all.error} onRetry={all.reload} /></div>;

  const savedSet = new Set(favs.data ?? []);
  const items = (all.data?.data ?? []).filter((tpl) => savedSet.has(tpl.id));

  const remove = async (slug: string) => {
    try {
      await api.toggleFavorite(slug);
      favs.reload();
      toast.success(t('saved.remove'));
    } catch (e) {
      toast.error('Could not update', errMsg(e));
    }
  };

  return (
    <div className="container page"><div className="stack-lg">
      <PageHeader title={t('saved.title')} description={t('saved.desc')} />
      {items.length === 0 ? (
        <div className="card"><EmptyState icon={<Heart size={20} />} title={t('saved.emptyTitle')} description={t('saved.emptyDesc')} action={<Link className="btn btn-primary" to="/templates">{t('saved.browse')}</Link>} /></div>
      ) : (
        <div className="tpl-grid">
          {items.map((tpl) => (
            <div key={tpl.id} className="stack-sm">
              <TemplateTile t={tpl} />
              <div className="right"><Button size="sm" variant="ghost" onClick={() => void remove(tpl.slug)}><Trash2 size={13} />{t('saved.remove')}</Button></div>
            </div>
          ))}
        </div>
      )}
    </div></div>
  );
}
