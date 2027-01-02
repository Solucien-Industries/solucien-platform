import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FolderPlus, Heart, Plus, Trash2 } from 'lucide-react';
import type { FavoriteCollectionDto, TemplateCard } from '@solucien/types';
import { Button, ConfirmDialog, EmptyState, ErrorState, Modal, PageHeader, PageLoading, TextField, useAsync, useI18n, useToast } from '@solucien/ui';
import { api, errMsg } from '../api';
import { FOLDER_COLORS } from '../components/StudioData';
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
  const cols = useAsync(() => api.collections().catch(() => []), []);
  const all = useAsync(() => fetchAllTemplates(), []);
  const [activeColId, setActiveColId] = useState<string>('all');
  const [creating, setCreating] = useState(false);
  const [colName, setColName] = useState('');
  const [colColor, setColColor] = useState(FOLDER_COLORS[0]!);
  const [busy, setBusy] = useState(false);
  const [deletingCol, setDeletingCol] = useState<FavoriteCollectionDto | null>(null);
  const [assignTpl, setAssignTpl] = useState<TemplateCard | null>(null);

  if ((favs.loading && !favs.data) || (all.loading && !all.data)) return <div className="container page"><PageLoading /></div>;
  if (favs.error) return <div className="container page"><ErrorState error={favs.error} onRetry={favs.reload} /></div>;
  if (all.error) return <div className="container page"><ErrorState error={all.error} onRetry={all.reload} /></div>;

  const savedSet = new Set(favs.data ?? []);
  const collections = cols.data ?? [];
  const activeCol = collections.find((c) => c.id === activeColId) ?? null;
  const baseSaved = (all.data ?? []).filter((tpl) => savedSet.has(tpl.id));
  const items = activeCol ? baseSaved.filter((tpl) => activeCol.templateIds.includes(tpl.id)) : baseSaved;

  const toggle = async (tpl: TemplateCard) => {
    try {
      await api.toggleFavorite(tpl.slug);
      favs.reload();
      cols.reload();
      toast.success(t('saved.remove'));
    } catch (e) {
      toast.error('Could not update', errMsg(e));
    }
  };

  const createCollection = async () => {
    setBusy(true);
    try {
      const created = await api.createCollection({ name: colName.trim(), color: colColor });
      setColName('');
      setCreating(false);
      cols.reload();
      setActiveColId(created.id);
      toast.success('Folder created');
    } catch (e) {
      toast.error('Could not create folder', errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleMembership = async (col: FavoriteCollectionDto, tpl: TemplateCard) => {
    const inside = col.templateIds.includes(tpl.id);
    try {
      if (inside) await api.removeFromCollection(col.id, tpl.id);
      else await api.addToCollection(col.id, tpl.id);
      cols.reload();
      favs.reload();
    } catch (e) {
      toast.error('Could not update folder', errMsg(e));
    }
  };

  return (
    <div className="container page"><div className="stack-lg">
      <PageHeader
        title={t('saved.title')}
        description={t('saved.desc')}
        actions={<Button variant="primary" size="sm" onClick={() => setCreating(true)}><FolderPlus size={15} />New folder</Button>}
      />

      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className={`folder-pill${activeColId === 'all' ? ' active' : ''}`} onClick={() => setActiveColId('all')}>
          <Heart size={13} />
          <span>All saved</span>
          <span className="mono muted">{baseSaved.length}</span>
        </button>
        {collections.map((c) => (
          <div key={c.id} className={`folder-pill${activeColId === c.id ? ' active' : ''}`}>
            <button type="button" className="folder-pill-btn" onClick={() => setActiveColId(c.id)}>
              <span className="folder-dot" style={{ background: c.color }} />
              <span>{c.name}</span>
              <span className="mono muted">{c.templateIds.length}</span>
            </button>
            <button type="button" className="folder-pill-del" aria-label={`Delete ${c.name}`} onClick={() => setDeletingCol(c)}>
              <Trash2 size={12} />
            </button>
          </div>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Heart size={20} />}
            title={activeCol ? `“${activeCol.name}” is empty` : t('saved.emptyTitle')}
            description={activeCol ? 'Organise saved templates into this folder using the Folder button below each card.' : t('saved.emptyDesc')}
            action={<Link className="btn btn-primary" to="/templates">{t('saved.browse')}</Link>}
          />
        </div>
      ) : (
        <div className="tpl-grid">
          {items.map((tpl, i) => (
            <div key={tpl.id} className="stack-sm">
              <TemplateTile t={tpl} index={i} favorited onToggleFavorite={toggle} />
              {collections.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAssignTpl(tpl)}>
                  <Plus size={13} />Organise in folders
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New collection folder"
        footer={<><Button onClick={() => setCreating(false)}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={!colName.trim()} onClick={createCollection}>Create folder</Button></>}
      >
        <div className="stack">
          <TextField label="Folder name" value={colName} onChange={(e) => setColName(e.target.value)} placeholder="e.g. Client Pitch Q2" maxLength={60} autoFocus />
          <div className="stack-sm">
            <span className="label">Folder color</span>
            <div className="row-sm wrap">
              {FOLDER_COLORS.map((hex) => (
                <button key={hex} type="button" aria-label={hex} aria-pressed={colColor === hex} className={`swatch-btn${colColor === hex ? ' active' : ''}`} style={{ background: hex }} onClick={() => setColColor(hex)} />
              ))}
            </div>
          </div>
        </div>
      </Modal>

      <Modal open={!!assignTpl} onClose={() => setAssignTpl(null)} title={assignTpl ? `Folders for “${assignTpl.name}”` : ''} footer={<Button onClick={() => setAssignTpl(null)}>Done</Button>}>
        {assignTpl && (
          <div className="stack-sm">
            {collections.map((c) => {
              const inside = c.templateIds.includes(assignTpl.id);
              return (
                <label key={c.id} className="checkbox" style={{ padding: '8px 10px', borderRadius: 10, border: '1px solid var(--border)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={inside} onChange={() => void toggleMembership(c, assignTpl)} />
                  <span className="folder-dot" style={{ background: c.color }} />
                  <span className="strong">{c.name}</span>
                </label>
              );
            })}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deletingCol}
        danger
        title="Delete folder?"
        confirmLabel="Delete"
        onClose={() => setDeletingCol(null)}
        onConfirm={async () => {
          if (!deletingCol) return;
          await api.deleteCollection(deletingCol.id);
          if (activeColId === deletingCol.id) setActiveColId('all');
          cols.reload();
          toast.success('Folder deleted');
        }}
      >
        <p>Templates inside <strong>{deletingCol?.name}</strong> stay in your Saved list.</p>
      </ConfirmDialog>
    </div></div>
  );
}
