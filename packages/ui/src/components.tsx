import { Children, forwardRef, Fragment, isValidElement, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type ChangeEvent, type InputHTMLAttributes, type ReactElement, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertTriangle, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Info, Search, X, XCircle } from 'lucide-react';
import { initials, titleCase } from '@solucien/utils';
import { useOutsideClick } from './hooks';
import solucienWordmarkLight from './assets/solucien-wordmark-light.png';
import solucienWordmarkDark from './assets/solucien-wordmark-dark.png';

const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(' ');

// ---------- Buttons ----------
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-outline'; size?: 'sm' | 'md' | 'lg'; loading?: boolean; block?: boolean; icon?: boolean };
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = 'secondary', size = 'md', loading, block, icon, className, children, disabled, type = 'button', ...rest }, ref) {
  return <button ref={ref} type={type} disabled={disabled || loading} className={cx('btn', `btn-${variant}`, size !== 'md' && `btn-${size}`, block && 'btn-block', icon && 'btn-icon', className)} {...rest}>{loading && <span className="spinner" aria-hidden />}{children}</button>;
});

// ---------- Form fields ----------
export function Field({ label, help, error, required, children, htmlFor }: { label?: string; help?: string; error?: string | null; required?: boolean; children: ReactNode; htmlFor?: string }) {
  return <div className="field">{label && <label className="label" htmlFor={htmlFor}>{label}{required && <span className="req" aria-hidden>*</span>}</label>}{children}{error ? <div className="field-error" role="alert">{error}</div> : help ? <div className="help">{help}</div> : null}</div>;
}
type FieldProps = { label?: string; help?: string; error?: string | null };
export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & FieldProps>(function TextField({ label, help, error, required, id, className, ...rest }, ref) {
  const gen = useId(); const fid = id ?? gen;
  return <Field label={label} help={help} error={error} required={required} htmlFor={fid}><input ref={ref} id={fid} className={cx('input', className)} aria-invalid={!!error} required={required} {...rest} /></Field>;
});
export function TextAreaField({ label, help, error, required, id, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & FieldProps) {
  const gen = useId(); const fid = id ?? gen;
  return <Field label={label} help={help} error={error} required={required} htmlFor={fid}><textarea id={fid} className={cx('textarea', className)} aria-invalid={!!error} {...rest} /></Field>;
}
interface ParsedOption { value: string; label: string; disabled?: boolean }
function textFromNode(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textFromNode).join('');
  if (isValidElement(node)) return textFromNode((node.props as { children?: ReactNode }).children);
  return '';
}
function collectOptions(children: ReactNode, out: ParsedOption[] = []): ParsedOption[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      collectOptions((child.props as { children?: ReactNode }).children, out);
      return;
    }
    if (child.type === 'option') {
      const el = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
      const label = textFromNode(el.props.children).trim();
      const val = el.props.value !== undefined ? String(el.props.value) : label;
      out.push({ value: val, label, disabled: el.props.disabled });
    }
  });
  return out;
}

export function SelectField({ label, help, error, required, id, className, children, value, defaultValue, disabled, onChange, 'aria-label': ariaLabel, style }: SelectHTMLAttributes<HTMLSelectElement> & FieldProps) {
  const gen = useId();
  const fid = id ?? gen;
  const options = useMemo(() => collectOptions(children), [children]);
  const [innerVal, setInnerVal] = useState<string>(() => (defaultValue !== undefined ? String(defaultValue) : options[0]?.value ?? ''));
  const current = value !== undefined ? String(value) : innerVal;
  const selected = options.find((o) => o.value === current) ?? options[0];
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useOutsideClick(wrapRef, () => setOpen(false), open);

  useEffect(() => {
    if (!open) return;
    const idx = Math.max(0, options.findIndex((o) => o.value === current));
    setActiveIdx(idx);
  }, [open, current, options]);

  const choose = (opt: ParsedOption) => {
    if (opt.disabled) return;
    if (value === undefined) setInnerVal(opt.value);
    onChange?.({ target: { value: opt.value }, currentTarget: { value: opt.value } } as ChangeEvent<HTMLSelectElement>);
    setOpen(false);
    btnRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); btnRef.current?.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => (options.length ? (i + 1) % options.length : 0)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx((i) => (options.length ? (i - 1 + options.length) % options.length : 0)); }
    else if ((e.key === 'Enter' || e.key === ' ') && options[activeIdx]) { e.preventDefault(); choose(options[activeIdx]); }
  };

  return (
    <Field label={label} help={help} error={error} required={required} htmlFor={fid}>
      <div ref={wrapRef} className={cx('select-switch', open && 'open')} style={style}>
        <button
          ref={btnRef}
          id={fid}
          type="button"
          role="combobox"
          aria-controls={`${fid}-listbox`}
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={!!error}
          disabled={disabled}
          className={cx('select-trigger', className)}
          onClick={() => !disabled && setOpen((v) => !v)}
          onKeyDown={onKeyDown}
        >
          <span className={cx('truncate', !selected?.label && 'muted')}>{selected?.label || 'Select…'}</span>
          <ChevronDown size={15} className="select-chevron" aria-hidden />
        </button>
        {open && (
          <div id={`${fid}-listbox`} className="select-menu" role="listbox" aria-label={label ?? ariaLabel ?? 'Options'}>
            {options.map((opt, idx) => {
              const isSel = opt.value === current;
              const isActive = idx === activeIdx;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSel}
                  disabled={opt.disabled}
                  className={cx('select-opt', isSel && 'selected', isActive && 'active')}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => choose(opt)}
                >
                  <span className="select-opt-label truncate">{opt.label}</span>
                  {isSel && <Check size={14} className="select-opt-check" aria-hidden />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Field>
  );
}
export function SearchInput({ value, onChange, placeholder = 'Search…', ...rest }: { value: string; onChange: (v: string) => void; placeholder?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>) {
  return <div className="input-group"><Search size={16} /><input className="input" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} {...rest} /></div>;
}
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <span className="switch"><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} /><span aria-hidden /></span>;
}
export function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return <label className="checkbox"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{children}</label>;
}
/** Chip input for list fields: Enter or comma adds, Backspace removes the last. */
export function ChipInput({ label, help, value, onChange, placeholder }: { label?: string; help?: string; value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState(''); const id = useId();
  const add = () => { const v = draft.trim().replace(/,$/, ''); if (v && !value.includes(v)) onChange([...value, v]); setDraft(''); };
  return <Field label={label} help={help} htmlFor={id}><div className="chips">{value.map((c) => <span className="chip" key={c}>{c}<button type="button" aria-label={`Remove ${c}`} onClick={() => onChange(value.filter((x) => x !== c))}><X size={12} /></button></span>)}
    <input id={id} value={draft} placeholder={value.length ? '' : placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={add}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1)); }} /></div></Field>;
}

// ---------- Surfaces ----------
export function Card({ children, className, pad }: { children: ReactNode; className?: string; pad?: boolean }) { return <div className={cx('card', pad && 'card-pad', className)}>{children}</div>; }
export function CardHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return <div className="card-header"><div><h3>{title}</h3>{description && <p className="muted small" style={{ marginTop: 2 }}>{description}</p>}</div>{actions && <div className="row-sm">{actions}</div>}</div>;
}
export function PageHeader({ title, description, actions, breadcrumbs }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; breadcrumbs?: ReactNode }) {
  return <div>{breadcrumbs && <div className="breadcrumbs">{breadcrumbs}</div>}<div className="page-header"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions && <div className="row">{actions}</div>}</div></div>;
}
export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) { return <div className="card stat"><div className="stat-label">{label}</div><div className="stat-value">{value}</div>{sub && <div className="stat-sub">{sub}</div>}</div>; }

// ---------- Badges ----------
type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';
export function Badge({ tone = 'neutral', children, plain }: { tone?: Tone; children: ReactNode; plain?: boolean }) { return <span className={cx('badge', tone !== 'neutral' && `badge-${tone}`, plain && 'badge-plain')}>{children}</span>; }
const STATUS_TONE: Record<string, Tone> = {
  published: 'success', ready: 'success', succeeded: 'success', active: 'success', paid: 'success', approved: 'info', in_review: 'warning', provisioning: 'info', running: 'info', queued: 'neutral', pending: 'warning', created: 'neutral',
  draft: 'neutral', deprecated: 'warning', archived: 'neutral', failed: 'danger', cancelled: 'neutral', suspended: 'danger', refunded: 'neutral', partially_refunded: 'warning', depleted: 'neutral', expired: 'neutral', superseded: 'neutral',
};
export function StatusBadge({ status }: { status: string }) { return <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{titleCase(status)}</Badge>; }
export function Avatar({ name }: { name: string }) { return <span className="avatar" aria-hidden>{initials(name)}</span>; }
export function Logo({ name, size = 22, src }: { name: string; size?: number; src?: string | null }) {
  const trimmed = name.trim();
  if (src) {
    return <span className="logo logo-brand"><img className="logo-img" src={src} alt={trimmed || 'Solucien'} style={{ height: size }} /></span>;
  }
  if (!trimmed || /^solucien\b/i.test(trimmed)) {
    return (
      <span className="logo logo-brand">
        <img className="logo-img logo-img-light" src={solucienWordmarkLight} alt={trimmed || 'Solucien'} style={{ height: size }} />
        <img className="logo-img logo-img-dark" src={solucienWordmarkDark} alt={trimmed || 'Solucien'} style={{ height: size }} />
      </span>
    );
  }
  return <span className="logo"><span className="logo-mark" style={{ width: size + 6, height: size + 6, fontSize: (size + 6) * 0.54 }}>{trimmed.charAt(0).toUpperCase() || 'S'}</span><span>{name}</span></span>;
}

// ---------- Alerts & states ----------
export function Alert({ tone = 'info', title, children, action }: { tone?: 'info' | 'success' | 'warning' | 'danger'; title?: string; children?: ReactNode; action?: ReactNode }) {
  const Icon = { info: Info, success: CheckCircle2, warning: AlertTriangle, danger: XCircle }[tone];
  return <div className={cx('alert', `alert-${tone}`)} role={tone === 'danger' ? 'alert' : 'status'}><Icon size={18} /><div className="grow">{title && <div className="alert-title">{title}</div>}{children && <div className="alert-body">{children}</div>}</div>{action}</div>;
}
export function Spinner({ label = 'Loading' }: { label?: string }) { return <span className="spinner" role="status" aria-label={label} />; }
export function Skeleton({ h = 16, w = '100%', r }: { h?: number; w?: number | string; r?: number }) { return <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} aria-hidden />; }
export function PageLoading() { return <div className="stack" aria-busy="true" aria-label="Loading"><Skeleton h={32} w={260} /><Skeleton h={14} w={420} /><div className="grid grid-3" style={{ marginTop: 12 }}><Skeleton h={110} r={12} /><Skeleton h={110} r={12} /><Skeleton h={110} r={12} /></div><Skeleton h={240} r={12} /></div>; }
export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return <div className="empty">{icon && <div className="icon">{icon}</div>}<h3>{title}</h3>{description && <p>{description}</p>}{action && <div style={{ marginTop: 8 }}>{action}</div>}</div>;
}
export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return <Alert tone="danger" title="Something went wrong" action={onRetry && <Button size="sm" onClick={onRetry}>Retry</Button>}>{error.message}</Alert>;
}

// ---------- Tabs / segmented ----------
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: ReactNode }>; value: T; onChange: (v: T) => void }) {
  return <div className="tabs" role="tablist">{tabs.map((t) => <button key={t.id} role="tab" className="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>{t.label}</button>)}</div>;
}
export function Segmented<T extends string>({ options, value, onChange }: { options: Array<{ id: T; label: string }>; value: T; onChange: (v: T) => void }) {
  return <div className="segmented" role="group">{options.map((o) => <button key={o.id} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}</button>)}</div>;
}

// ---------- Table ----------
export interface Column<T> { key: string; header: ReactNode; render: (row: T) => ReactNode; width?: number | string; align?: 'right' }
export function DataTable<T>({ columns, rows, rowKey, onRowClick, empty }: { columns: Array<Column<T>>; rows: T[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void; empty?: ReactNode }) {
  if (!rows.length) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return <div className="table-wrap"><table className="table"><thead><tr>{columns.map((c) => <th key={c.key} style={{ width: c.width, textAlign: c.align }}>{c.header}</th>)}</tr></thead>
    <tbody>{rows.map((r) => <tr key={rowKey(r)} className={onRowClick ? 'clickable' : undefined} onClick={() => onRowClick?.(r)} tabIndex={onRowClick ? 0 : undefined} onKeyDown={(e) => { if (onRowClick && e.key === 'Enter') onRowClick(r); }}>{columns.map((c) => <td key={c.key} style={{ textAlign: c.align }}>{c.render(r)}</td>)}</tr>)}</tbody></table></div>;
}
export function Pagination({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize)); const from = total ? (page - 1) * pageSize + 1 : 0; const to = Math.min(total, page * pageSize);
  return <div className="pagination"><span>{from}–{to} of {total}</span><div className="row-sm"><Button size="sm" icon aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft size={16} /></Button><span>Page {page} of {pages}</span><Button size="sm" icon aria-label="Next page" disabled={page >= pages} onClick={() => onChange(page + 1)}><ChevronRight size={16} /></Button></div></div>;
}

// ---------- Dropdown ----------
export function Dropdown({ trigger, children, label }: { trigger: ReactNode; children: ReactNode; label: string }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useOutsideClick(ref, () => setOpen(false), open);
  return <div ref={ref} style={{ position: 'relative' }} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}><button className="btn btn-ghost" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen((o) => !o)}>{trigger}</button>{open && <div className="menu" role="menu" onClick={() => setOpen(false)}>{children}</div>}</div>;
}

// ---------- Definition list / steps ----------
export function KeyValue({ items }: { items: Array<[string, ReactNode]> }) { return <dl className="kv">{items.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>; }
export function ProgressSteps({ steps }: { steps: Array<{ key: string; label: string; status: 'pending' | 'running' | 'done' | 'failed' | 'skipped' }> }) {
  return <div className="steps" role="list">{steps.map((s, i) => <div role="listitem" key={s.key} className={cx('step', `step-${s.status}`)}><div className="step-dot">{s.status === 'done' ? <CheckCircle2 size={14} /> : s.status === 'failed' ? <X size={14} /> : s.status === 'running' ? <span className="spinner" /> : i + 1}</div>
    <div><div className="strong" style={{ color: s.status === 'pending' ? 'var(--text-3)' : undefined }}>{s.label}</div><div className="small muted">{{ pending: 'Waiting', running: 'In progress…', done: 'Complete', failed: 'Failed', skipped: 'Skipped' }[s.status]}</div></div></div>)}</div>;
}
