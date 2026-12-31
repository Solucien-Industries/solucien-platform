import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Info, TriangleAlert, XCircle } from 'lucide-react';
import { Button } from './components';

// ---------- Modal ----------
export function Modal({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: 'md' | 'lg' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && ref.current) { // keep focus inside the dialog
        const f = ref.current.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select,textarea,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return; const first = f[0]!, last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey); document.body.style.overflow = 'hidden';
    setTimeout(() => ref.current?.querySelector<HTMLElement>('input,select,textarea,button.btn-primary,button')?.focus(), 0);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(<div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div ref={ref} className={`modal ${size === 'lg' ? 'modal-lg' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
    <div className="modal-header"><h2 style={{ fontSize: 18 }}>{title}</h2></div><div className="modal-body">{children}</div>{footer && <div className="modal-footer">{footer}</div>}</div></div>, document.body);
}

export function ConfirmDialog({ open, title, children, confirmLabel = 'Confirm', danger, onConfirm, onClose, requireText }: { open: boolean; title: string; children: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => Promise<void> | void; onClose: () => void; requireText?: string }) {
  const [busy, setBusy] = useState(false); const [typed, setTyped] = useState(''); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!open) { setTyped(''); setErr(null); } }, [open]);
  const run = async () => { setBusy(true); setErr(null); try { await onConfirm(); onClose(); } catch (e) { setErr(e instanceof Error ? e.message : 'Action failed. Please try again.'); } finally { setBusy(false); } };
  return <Modal open={open} onClose={onClose} title={title} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={requireText !== undefined && typed !== requireText} onClick={run}>{confirmLabel}</Button></>}>
    <div className="stack-sm">{err && <div className="alert alert-danger" role="alert"><div className="alert-body">{err}</div></div>}{children}{requireText !== undefined && <label className="field"><span className="small muted">Type <strong>{requireText}</strong> to confirm</span><input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></label>}</div></Modal>;
}

// ---------- Toasts ----------
type ToastKind = 'info' | 'success' | 'warning' | 'danger';
interface ToastItem { id: number; kind: ToastKind; title: string; body?: string }
const ToastCtx = createContext<{ push: (t: Omit<ToastItem, 'id'>) => void } | null>(null);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((t: Omit<ToastItem, 'id'>) => { const id = Date.now() + Math.random(); setItems((x) => [...x, { ...t, id }]); setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 5000); }, []);
  const value = useMemo(() => ({ push }), [push]);
  const Icon = { info: Info, success: CheckCircle2, warning: TriangleAlert, danger: XCircle };
  return <ToastCtx.Provider value={value}>{children}<div className="toasts" aria-live="polite">{items.map((t) => { const I = Icon[t.kind]; return <div key={t.id} className={`toast toast-${t.kind}`}><I size={18} style={{ flex: 'none', marginTop: 2, color: `var(--${t.kind === 'danger' ? 'danger' : t.kind})` }} /><div><div className="strong">{t.title}</div>{t.body && <div className="muted small">{t.body}</div>}</div></div>; })}</div></ToastCtx.Provider>;
}
export function useToast() {
  const v = useContext(ToastCtx); if (!v) throw new Error('useToast needs <ToastProvider>');
  return { success: (title: string, body?: string) => v.push({ kind: 'success', title, body }), error: (title: string, body?: string) => v.push({ kind: 'danger', title, body }), info: (title: string, body?: string) => v.push({ kind: 'info', title, body }), warn: (title: string, body?: string) => v.push({ kind: 'warning', title, body }) };
}
