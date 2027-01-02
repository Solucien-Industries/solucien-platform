import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import type { TemplateCard } from '@solucien/types';
import { EmptyState, ErrorState, PageHeader, PageLoading, useAsync, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { TemplateTile } from './Marketplace';

async function fetchAllTemplates(): Promise<TemplateCard[]> {
  const pageSize = 50;
  const first = await api.catalogue({ page: 1, pageSize });
  const items = [...first.data];
  const totalPages = Math.min(20, Math.ceil(first.meta.total / pageSize));
  for (let p = 2; p <= totalPages; p += 1) {
    const next = await api.catalogue({ page: p, pageSize });
    items.push(...next.data);
  }
  return items;
}

export function FavoritesPage() {
  const { t } = useI18n();
  const toast = useToast();
  const favs = useAsync(() => api.favorites(), []);
  const all = useAsync(() => fetchAllTemplates(), []);

  if ((favs.loading && !favs.data) || (all.loading && !all.data)) return <div className="container page"><PageLoading /></div>;
  if (favs.error) return <div className="container page"><ErrorState error={favs.error} onRetry={favs.reload} /></div>;
  if (all.error) return <div className="container page"><ErrorState error={all.error} onRetry={all.reload} /></div>;

  const savedSet = new Set(favs.data ?? []);
  const items = (all.data ?? []).filter((tpl) => savedSet.has(tpl.id));

  const toggle = async (tpl: TemplateCard) => {
    try {
      await api.toggleFavorite(tpl.slug);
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
          {items.map((tpl, i) => (
            <TemplateTile key={tpl.id} t={tpl} index={i} favorited onToggleFavorite={toggle} />
          ))}
        </div>
      )}
    </div></div>
  );
}
