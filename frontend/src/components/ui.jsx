// UI kit in the tayush (Ayush All In One) design: .card / .input / .btn-* / .table classes
// from index.css, section-coloured card headers, gradient icon badges.
import { createContext, useCallback, useContext, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { X, CheckCircle2, AlertCircle, Inbox } from 'lucide-react';
import { sectionOf } from '../lib/menu';

/* ---------- Toasts ---------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const push = useCallback((message, type = 'success') => {
    const t = { message, type, id: Math.random() };
    setToast(t);
    setTimeout(() => setToast((cur) => (cur?.id === t.id ? null : cur)), 3500);
  }, []);
  const s = toast?.type === 'error'
    ? { box: 'border-red-200', icon: 'bg-red-500', Icon: AlertCircle }
    : { box: 'border-emerald-200', icon: 'bg-emerald-500', Icon: CheckCircle2 };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {toast && (
        <div className="no-print fixed inset-x-3 top-14 z-[60] flex justify-center sm:inset-x-auto sm:bottom-6 sm:right-6 sm:top-auto">
          <div key={toast.id} className={`toast-in flex max-w-md items-center gap-2.5 rounded-xl border bg-white py-2 pl-2 pr-4 text-sm font-medium text-ink-800 shadow-elevated ${s.box}`}>
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white ${s.icon}`}><s.Icon size={16} /></span>
            {toast.message}
          </div>
        </div>
      )}
    </ToastCtx.Provider>
  );
}

/* ---------- Headers ---------- */
// Section-coloured header: gradient icon badge, "Section › " path, title, subtitle, actions.
export function CardHeader({ icon, title, subtitle, actions, inlineActions, flush }) {
  const { pathname } = useLocation();
  const section = sectionOf(pathname);
  const { tone } = section;
  const Icon = icon || section.icon;
  const path = section.group !== title && section.group !== 'Dashboard' ? section.group : '';
  return (
    <div className={`relative flex gap-2 border-b border-ink-100 sm:flex-row ${flush ? 'pb-1.5' : 'mb-2.5 pb-2'} sm:flex-wrap sm:items-center sm:justify-between ${inlineActions ? 'flex-row items-center justify-between' : 'flex-col flex-wrap'}`}>
      <span className={`pointer-events-none absolute -bottom-px left-0 h-0.5 w-14 rounded-full ${tone.bar}`} />
      <div className="flex min-w-0 shrink-0 items-center gap-2.5">
        {Icon && (
          <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ring-4 ${tone.grad} ${tone.ring}`}>
            <Icon size={15} />
          </div>
        )}
        <div className="min-w-0">
          {path && <p className={`hidden text-10 font-bold uppercase leading-tight tracking-[0.12em] sm:block ${tone.text}`}>{path}</p>}
          <h3 className="text-15 font-bold leading-tight tracking-tight text-ink-900">{title}</h3>
          {subtitle && <p className="text-12 leading-snug text-ink-400">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className={`flex justify-end gap-2 ${inlineActions ? 'shrink-0' : 'flex-wrap'}`}>{actions}</div>}
    </div>
  );
}

// Top-of-screen header: a card holding the section header.
export function PageHeader({ title, subtitle, actions, icon, children, inlineActions }) {
  return (
    <div className="card no-print mb-3 !pb-0 !pt-2">
      <CardHeader flush icon={icon} title={title} subtitle={subtitle} actions={actions} inlineActions={inlineActions} />
      {children}
    </div>
  );
}

export function Card({ title, children, className = '', actions }) {
  return (
    <div className={`card ${title ? '' : '!pt-5'} ${className}`}>
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-ink-100 pb-2">
          <h2 className="section-title">{title}</h2>
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

/* ---------- Form controls ---------- */
export function Field({ label, required, children, className = '', hint }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}{required && <span className="text-red-500"> *</span>}</span>
      {children}
      {hint && <span className="mt-0.5 block text-11 text-ink-400">{hint}</span>}
    </label>
  );
}

export const inputCls = 'input disabled:bg-ink-50 disabled:text-ink-500';
export const Input = (p) => <input {...p} className={`${inputCls} ${p.className || ''}`} />;
export const Textarea = (p) => <textarea rows={4} {...p} className={`${inputCls} ${p.className || ''}`} />;
export const Select = ({ children, ...p }) => <select {...p} className={`${inputCls} ${p.className || ''}`}>{children}</select>;

/* ---------- 12-hour time picker ---------- */
// Shows hour / minute / AM-PM on every computer (the browser's own time box follows the PC's
// 24-hour setting). value and onChange use "HH:mm" (24h) text, or '' when `optional` and cleared.
const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const pad2 = (n) => String(n).padStart(2, '0');
const hmToMin = (hm) => { const x = /^(\d{1,2}):(\d{2})/.exec(hm || ''); return x ? Number(x[1]) * 60 + Number(x[2]) : null; };
// min / max ("HH:mm", optional): only times between them are listed, and a pick that lands outside is moved to the nearest allowed time.
// invalid: red border.
export function TimeInput12({ value, onChange, optional = false, step = 5, min: minHm, max: maxHm, invalid = false }) {
  const m = /^(\d{1,2}):(\d{2})/.exec(value || '');
  const h24 = m ? Number(m[1]) : null;
  const min = m ? Number(m[2]) : null;
  const h12 = h24 == null ? '' : ((h24 + 11) % 12) + 1;
  const ap = h24 == null ? '' : (h24 < 12 ? 'AM' : 'PM');
  const mins = Array.from({ length: 60 / step }, (_, i) => i * step);
  if (min != null && !mins.includes(min)) mins.push(min), mins.sort((x, y) => x - y);
  const lo = hmToMin(minHm) ?? 0; const hi = hmToMin(maxHm) ?? 24 * 60 - 1;
  const ok = (t) => t >= lo && t <= hi;
  const to24 = (h, a) => (Number(h) % 12) + (a === 'PM' ? 12 : 0);
  const emit = (h, mi, a) => {
    let t = to24(h, a) * 60 + Number(mi);
    if (lo <= hi) t = Math.min(Math.max(t, lo), hi);
    onChange(`${pad2(Math.floor(t / 60))}:${pad2(t % 60)}`);
  };
  // An hour (or AM/PM half) is allowed when any minute in it is. Only allowed choices are listed,
  // plus the current one so a value that has fallen out of range still shows (with the red border).
  const hourOk = (h, a) => mins.some((x) => ok(to24(h, a) * 60 + x));
  const halfOk = (a) => HOURS.some((h) => hourOk(h, a));
  // With no time yet, list every hour allowed in either half; picking one takes the half it is allowed in.
  const hourList = HOURS.filter((h) => h === h12 || (ap ? hourOk(h, ap) : hourOk(h, 'AM') || hourOk(h, 'PM')));
  const halfFor = (h) => ap || (hourOk(h, 'AM') ? 'AM' : 'PM');
  const minList = mins.filter((x) => x === min || h24 == null || ok(h24 * 60 + x));
  const halfList = ['AM', 'PM'].filter((a) => a === ap || halfOk(a));
  const sel = 'cursor-pointer appearance-none bg-transparent px-1 text-center tabular-nums focus:outline-none';
  return (
    <div className={`${inputCls} flex items-center gap-0.5 focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-100/70 ${invalid ? '!border-red-400 !bg-red-50/50' : ''}`}>
      <select aria-label="Hour" className={sel} value={h12} onChange={(e) => emit(e.target.value, min ?? 0, halfFor(Number(e.target.value)))}>
        {h24 == null && <option value="">--</option>}
        {hourList.map((h) => <option key={h} value={h}>{pad2(h)}</option>)}
      </select>
      <span className="text-ink-400">:</span>
      <select aria-label="Minute" className={sel} value={min ?? ''} onChange={(e) => emit(h12 || hourList[0] || 9, e.target.value, ap || halfFor(h12 || hourList[0] || 9))}>
        {min == null && <option value="">--</option>}
        {minList.map((x) => <option key={x} value={x}>{pad2(x)}</option>)}
      </select>
      <select aria-label="AM or PM" className={`${sel} ml-1 font-medium text-brand-700`} value={ap} onChange={(e) => emit(h12 || 9, min ?? 0, e.target.value)}>
        {h24 == null && <option value="">--</option>}
        {halfList.map((a) => <option key={a}>{a}</option>)}
      </select>
      {optional && value && (
        <button type="button" aria-label="Clear time" title="Clear" onClick={() => onChange('')}
          className="ml-auto rounded p-0.5 text-ink-300 hover:bg-ink-100 hover:text-ink-600"><X size={14} /></button>
      )}
    </div>
  );
}

const BTN = { primary: 'btn-primary', secondary: 'btn-secondary', danger: 'btn-danger', ghost: 'btn-ghost' };
export function Button({ variant = 'primary', loading, icon: Icon, children, className = '', size = 'md', ...p }) {
  const sz = size === 'sm' ? (children ? '!px-2.5 !py-1 !text-xs' : '!p-1.5') : '';
  return (
    <button type="button" {...p} disabled={p.disabled || loading} className={`${BTN[variant]} ${sz} whitespace-nowrap ${className}`}>
      {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current/30 border-t-current" /> : Icon && <Icon size={size === 'sm' ? 14 : 16} />}
      {children}
    </button>
  );
}

export function Badge({ children, color = 'slate' }) {
  const c = {
    slate: 'bg-ink-100 text-ink-600', green: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
    blue: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100', amber: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
    red: 'bg-red-50 text-red-600 ring-1 ring-red-100', teal: 'bg-teal-50 text-teal-700 ring-1 ring-teal-100',
  }[color];
  return <span className={`badge ${c}`}>{children}</span>;
}

export const STATUS_COLOR = { Confirmed: 'blue', Examined: 'amber', Billed: 'green', Cancelled: 'red', Pending: 'amber', Missed: 'red' };

export function Spinner({ label = 'Loading...' }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 py-10 text-ink-400">
      <div className="relative h-8 w-8">
        <div className="absolute inset-0 rounded-full border-[3px] border-brand-100" />
        <div className="absolute inset-0 animate-spin rounded-full border-[3px] border-transparent border-r-teal-400 border-t-brand-500" />
      </div>
      <span className="text-13 font-medium">{label}</span>
    </div>
  );
}

export function EmptyState({ message = 'No records found.' }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <span className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-ink-50 to-ink-100 text-ink-400 ring-1 ring-ink-100">
        <Inbox size={22} />
      </span>
      <p className="max-w-xs text-sm text-ink-500">{message}</p>
    </div>
  );
}

/* ---------- Table (list screens: inside a flush card) ---------- */
export function Table({ columns, rows, keyField, empty = 'No records found.', loading, onRowClick, rowClass }) {
  return (
    <div className="card-flush">
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>{columns.map((c) => <th key={c.key || c.label} className={c.className || ''}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {!loading && rows.map((r, i) => (
              <tr key={r[keyField] ?? i} onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={`${onRowClick ? 'cursor-pointer' : ''} ${rowClass ? rowClass(r) : ''}`}>
                {columns.map((c) => <td key={c.key || c.label} className={`!py-1.5 !align-middle text-ink-700 ${c.className || ''}`}>{c.render ? c.render(r, i) : r[c.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {loading ? <Spinner /> : rows.length === 0 && <EmptyState message={empty} />}
    </div>
  );
}

/* ---------- Modal ---------- */
export function Modal({ open, title, onClose, children, width = 'max-w-2xl' }) {
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-900/50 p-2 backdrop-blur-sm sm:p-4" onMouseDown={onClose}>
      <div className={`mt-4 w-full sm:mt-8 ${width} animate-fade-in overflow-hidden rounded-2xl bg-white shadow-elevated`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-ink-100 bg-gradient-to-r from-ink-50 to-white px-4 py-3 sm:items-center sm:px-6 sm:py-3.5">
          <h3 className="min-w-0 text-base font-bold leading-snug tracking-tight text-ink-800">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="shrink-0 rounded-lg p-1.5 text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-600"><X size={20} /></button>
        </div>
        <div className="max-h-[80vh] overflow-y-auto p-4 sm:max-h-[75vh] sm:p-6">{children}</div>
      </div>
    </div>
  );
}
