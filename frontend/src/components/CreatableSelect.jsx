import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Check, Plus, Trash2, Pencil, X } from 'lucide-react';
import { inputCls } from './ui';

// A drop-down you can type into. Typing filters the list; text that matches nothing offers
// `+ Add "<text>" to the list`, which calls onAdd(text). Added entries (custom: true) can be removed
// (onDelete) and renamed in place (onEdit(option, newText) -> Promise). The rename / remove icons stay hidden
// until Edit or Delete is clicked in the bar at the bottom of the list. allowClear shows an × to empty the choice.
//   options: [{ value, label, custom?, id? }]
//   onAdd(text) -> Promise; reject or throw with a message to show it under the list.
//   canAdd(text) -> '' when the text can be added, otherwise a hint explaining why not.
// multiple: value is an array; picking an entry ticks or unticks it and keeps the list open.
export default function CreatableSelect({ multiple, value, options, onChange, onAdd, onDelete, onEdit, allowClear, canAdd = () => '', disabled, placeholder, id, 'aria-label': ariaLabel }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // value of the entry being renamed
  const [editText, setEditText] = useState('');
  const [adding, setAdding] = useState(false); // the "+ Add new" box at the bottom is open
  const [newText, setNewText] = useState('');
  const [mode, setMode] = useState(''); // '' | 'edit' | 'delete': which row icons are showing
  const box = useRef(null);
  const input = useRef(null);

  const values = multiple ? (value || []).map(String) : [String(value)];
  const isOn = (o) => values.includes(String(o.value));
  const picked = options.filter(isOn);
  const selected = multiple ? (picked.length ? { label: picked.map((o) => o.label).join(', ') } : null) : picked[0];
  const q = text.trim().toLowerCase();
  const shown = useMemo(() => (q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options), [options, q]);
  const exact = q && options.some((o) => o.label.toLowerCase() === q);
  const addable = q && !exact && !!onAdd;
  const hint = addable ? canAdd(text.trim()) : '';
  const rows = shown.length + (addable ? 1 : 0); // the Add row is last

  const close = () => { setOpen(false); setText(''); setError(''); setEditing(null); setAdding(false); setNewText(''); setMode(''); };
  const toggleMode = (m) => { setMode((cur) => (cur === m ? '' : m)); setEditing(null); setAdding(false); setNewText(''); setError(''); };
  const canEdit = !!onEdit && options.some((o) => o.custom);
  const canDelete = !!onDelete && options.some((o) => o.custom);
  const newHint = newText.trim() ? canAdd(newText.trim()) : '';
  const saveNew = async () => {
    const t = newText.trim();
    if (!t || newHint || busy) return;
    const same = options.find((o) => o.label.toLowerCase() === t.toLowerCase());
    if (same) { if (!multiple || !isOn(same)) pick(same); close(); return; } // already listed: just choose it
    setBusy(true); setError('');
    try { await onAdd(t); close(); input.current?.blur(); } catch (e) { setError(e?.message || 'Could not add'); } finally { setBusy(false); }
  };
  const startEdit = (o) => { setEditing(o.value); setEditText(o.label); setError(''); };
  const saveEdit = async (o) => {
    const t = editText.trim();
    if (!t || t === o.label) { setEditing(null); return; }
    setBusy(true); setError('');
    try { await onEdit(o, t); setEditing(null); } catch (e) { setError(e?.message || 'Could not rename'); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (!box.current?.contains(e.target)) close(); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, [open]);
  useEffect(() => { setActive(0); }, [q]);

  const pick = (o) => {
    if (!multiple) { onChange(o.value); close(); input.current?.blur(); return; }
    onChange(isOn(o) ? (value || []).filter((v) => String(v) !== String(o.value)) : [...(value || []), o.value]);
    setText('');
  };
  const add = async () => {
    if (!addable || hint || busy) return;
    setBusy(true); setError('');
    try { await onAdd(text.trim()); close(); input.current?.blur(); } catch (e) { setError(e?.message || 'Could not add'); } finally { setBusy(false); }
  };

  const onKey = (e) => {
    if (e.key === 'Escape') { close(); input.current?.blur(); return; }
    if (e.key === 'Tab') { close(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, rows - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!open) return setOpen(true);
      if (active < shown.length) pick(shown[active]); else add();
    }
  };

  return (
    <div ref={box} className="relative">
      <input ref={input} id={id} aria-label={ariaLabel} role="combobox" aria-expanded={open} aria-autocomplete="list" autoComplete="off"
        disabled={disabled} className={`${inputCls} ${allowClear && selected ? 'pr-12' : 'pr-7'}`}
        value={open ? text : (selected?.label || '')} placeholder={open ? (selected?.label || placeholder) : placeholder}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={onKey}
        onChange={(e) => { setText(e.target.value); setOpen(true); setError(''); }} />
      {allowClear && selected && !disabled && (
        <button type="button" aria-label="Clear" title="Clear" onClick={() => { onChange(multiple ? [] : ''); close(); }}
          className="absolute right-6 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-ink-400 hover:bg-ink-100 hover:text-ink-700">
          <X size={13} />
        </button>
      )}
      <ChevronDown size={15} aria-hidden="true"
        className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-ink-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      {open && !disabled && (
        <div role="listbox" aria-multiselectable={multiple || undefined} className="absolute left-0 z-30 mt-1 max-h-64 min-w-full overflow-y-auto rounded-lg border border-ink-200 bg-white py-1 shadow-elevated">
          {shown.length === 0 && !addable && <div className="px-3 py-2 text-xs text-ink-400">No matches</div>}
          {shown.map((o, i) => {
            const on = isOn(o);
            if (editing === o.value) {
              return (
                <div key={o.value} className="flex items-center gap-1 px-2 py-1">
                  <input autoFocus aria-label={`New name for ${o.label}`} className={`${inputCls} !h-7 !py-0 text-sm`} value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') { e.preventDefault(); saveEdit(o); }
                      if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
                    }} />
                  <button type="button" aria-label="Save name" title="Save" disabled={busy} onClick={() => saveEdit(o)}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded text-brand-700 hover:bg-brand-50"><Check size={14} /></button>
                  <button type="button" aria-label="Cancel rename" title="Cancel" onClick={() => setEditing(null)}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded text-ink-400 hover:bg-ink-100"><X size={14} /></button>
                </div>
              );
            }
            return (
              <div key={o.value} role="option" aria-selected={on} onMouseEnter={() => setActive(i)}
                className={`group flex items-center gap-2 px-3 py-1.5 text-sm ${i === active ? 'bg-brand-50' : ''} ${on ? 'font-semibold text-brand-800' : 'text-ink-700'}`}>
                <button type="button" className="flex flex-1 items-center gap-2 whitespace-nowrap text-left" onClick={() => pick(o)}>
                  <span className="w-3.5 shrink-0">{on && <Check size={14} strokeWidth={3} />}</span>{o.label}
                </button>
                {o.custom && onEdit && mode === 'edit' && (
                  <button type="button" aria-label={`Rename ${o.label}`} title="Rename"
                    onClick={() => startEdit(o)} className="grid h-5 w-5 shrink-0 place-items-center rounded text-ink-300 hover:bg-brand-50 hover:text-brand-700">
                    <Pencil size={12} />
                  </button>
                )}
                {o.custom && onDelete && mode === 'delete' && (
                  <button type="button" aria-label={`Remove ${o.label} from the list`} title="Remove from the list"
                    onClick={() => onDelete(o)} className="grid h-5 w-5 shrink-0 place-items-center rounded text-ink-300 hover:bg-red-50 hover:text-red-600">
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            );
          })}
          {addable && (
            <div className={`border-t border-ink-100 ${shown.length ? 'mt-1 pt-1' : ''}`}>
              <button type="button" disabled={!!hint || busy} onMouseEnter={() => setActive(shown.length)} onClick={add}
                className={`flex w-full items-center gap-2 whitespace-nowrap px-3 py-1.5 text-left text-sm font-medium text-brand-700 disabled:cursor-not-allowed disabled:text-ink-400 ${active === shown.length ? 'bg-brand-50' : ''}`}>
                <Plus size={14} /> {busy ? 'Adding…' : <>Add &ldquo;{text.trim()}&rdquo; to the list</>}
              </button>
              {hint && <div className="px-3 pb-1.5 text-11 text-ink-400">{hint}</div>}
            </div>
          )}
          {(onAdd || canEdit || canDelete) && !q && (
            <div className={`border-t border-ink-100 ${shown.length ? 'mt-1 pt-1' : ''}`}>
              {adding && onAdd ? (
                <div className="px-2 py-1">
                  <div className="flex items-center gap-1">
                    <input autoFocus aria-label="New entry" placeholder="New entry…" className={`${inputCls} !h-7 !py-0 text-sm`} value={newText}
                      onChange={(e) => { setNewText(e.target.value); setError(''); }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') { e.preventDefault(); saveNew(); }
                        if (e.key === 'Escape') { e.preventDefault(); setAdding(false); setNewText(''); }
                      }} />
                    <button type="button" aria-label="Add to the list" title="Add" disabled={busy || !newText.trim() || !!newHint} onClick={saveNew}
                      className="grid h-6 w-6 shrink-0 place-items-center rounded text-brand-700 hover:bg-brand-50 disabled:text-ink-300"><Check size={14} /></button>
                    <button type="button" aria-label="Cancel adding" title="Cancel" onClick={() => { setAdding(false); setNewText(''); }}
                      className="grid h-6 w-6 shrink-0 place-items-center rounded text-ink-400 hover:bg-ink-100"><X size={14} /></button>
                  </div>
                  {newHint && <div className="pt-1 text-11 text-ink-400">{newHint}</div>}
                </div>
              ) : (
                <div className="flex items-center gap-1 px-1.5">
                  {onAdd && (
                    <button type="button" onClick={() => { setAdding(true); setEditing(null); setMode(''); setError(''); }}
                      className="flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50">
                      <Plus size={14} /> Add new…
                    </button>
                  )}
                  <span className="flex-1" />
                  {canEdit && (
                    <button type="button" aria-pressed={mode === 'edit'} onClick={() => toggleMode('edit')}
                      className={`flex items-center gap-1 whitespace-nowrap rounded px-2 py-1.5 text-sm font-medium ${mode === 'edit' ? 'bg-brand-600 text-white' : 'text-ink-600 hover:bg-ink-50'}`}>
                      <Pencil size={13} /> {mode === 'edit' ? 'Done' : 'Edit'}
                    </button>
                  )}
                  {canDelete && (
                    <button type="button" aria-pressed={mode === 'delete'} onClick={() => toggleMode('delete')}
                      className={`flex items-center gap-1 whitespace-nowrap rounded px-2 py-1.5 text-sm font-medium ${mode === 'delete' ? 'bg-red-600 text-white' : 'text-ink-600 hover:bg-red-50 hover:text-red-600'}`}>
                      <Trash2 size={13} /> {mode === 'delete' ? 'Done' : 'Delete'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {error && <div className="px-3 py-1.5 text-11 text-red-600">{error}</div>}
        </div>
      )}
    </div>
  );
}
