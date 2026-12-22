import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Star, Save, X, MessageSquareText } from 'lucide-react';
import api, { errMsg } from '../lib/api';
import { Button, Field, Input, Textarea, useToast } from './ui';
import { fDate, fTime, nowLocal } from '../lib/fmt';

// Placeholders a template may use; they are filled in when the template is picked in the send window.
// {date} {time} {token} {doctor} are the appointment's when sent on Confirm; otherwise today / now.
export const PLACEHOLDERS = [
  { key: '{name}', label: 'Patient name' },
  { key: '{date}', label: 'Appointment date, e.g. 22-Dec-2026' },
  { key: '{time}', label: 'Appointment time, e.g. 9:00 AM' },
  { key: '{token}', label: 'Token number' },
  { key: '{doctor}', label: 'Doctor name' },
  { key: '{clinic}', label: 'Clinic name' },
];
export const fillTemplate = (body, { name, clinic, date, time, token, doctor } = {}) => {
  const now = nowLocal();
  return String(body || '')
    .replaceAll('{name}', name || '')
    .replaceAll('{clinic}', clinic || 'Nila Physiotherapy')
    .replaceAll('{date}', date || fDate(now))
    .replaceAll('{time}', time || fTime(now))
    .replaceAll('{token}', token || '')
    .replaceAll('{doctor}', doctor || '');
};

const blank = { TemplateId: null, Name: '', Body: '', IsDefault: false };

// Clinic Master: add, edit, delete and pick the default WhatsApp message template.
export default function WhatsAppTemplates() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [form, setForm] = useState(null); // template being added / edited
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/whatsapp/templates').then((r) => setRows(r.data)).catch((e) => { setRows([]); toast(errMsg(e), 'error'); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (t = form) => {
    setBusy(true);
    try {
      const body = { Name: t.Name, Body: t.Body, IsDefault: !!t.IsDefault };
      const r = t.TemplateId ? await api.put(`/whatsapp/templates/${t.TemplateId}`, body) : await api.post('/whatsapp/templates', body);
      setRows(r.data); setForm(null);
      toast(t === form ? `Template "${t.Name}" saved` : `"${t.Name}" is now the default template`);
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const remove = async (t) => {
    if (!window.confirm(`Delete the template "${t.Name}"?`)) return;
    try { setRows((await api.delete(`/whatsapp/templates/${t.TemplateId}`)).data); if (form?.TemplateId === t.TemplateId) setForm(null); toast('Template deleted'); } catch (e) { toast(errMsg(e), 'error'); }
  };

  // Put a placeholder where the cursor is in the message (at the end if the box was never focused).
  const insert = (key) => {
    const el = document.getElementById('wa-tpl-body');
    const body = form.Body;
    const at = el && document.activeElement === el ? el.selectionStart : (el?.dataset.caret ? Number(el.dataset.caret) : body.length);
    const end = el && document.activeElement === el ? el.selectionEnd : at;
    const next = body.slice(0, at) + key + body.slice(end);
    setForm({ ...form, Body: next });
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(at + key.length, at + key.length); } });
  };

  const editor = form && (
    <div className="rounded-xl border border-brand-200 bg-brand-50/30 p-3">
      <div className="grid gap-3 md:grid-cols-[260px_1fr]">
        <Field label="Template Name">
          <Input autoFocus maxLength={100} placeholder="e.g. Thank you for contacting" value={form.Name} onChange={(e) => setForm({ ...form, Name: e.target.value })} />
        </Field>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="label !mb-0">Message</span>
            <span className="flex flex-wrap items-center gap-1 text-11 text-ink-500">
              Insert:
              {PLACEHOLDERS.map((p) => (
                <button key={p.key} type="button" title={p.label} onClick={() => insert(p.key)}
                  className="rounded-full border border-ink-200 bg-white px-2 py-0.5 font-mono text-brand-700 hover:border-brand-300">{p.key}</button>
              ))}
            </span>
          </div>
          <Textarea id="wa-tpl-body" className="mt-1" rows={6} onBlur={(e) => { e.target.dataset.caret = e.target.selectionStart; }} maxLength={4000} placeholder="Type the message. English and Tamil are both fine." value={form.Body} onChange={(e) => setForm({ ...form, Body: e.target.value })} />
          <div className="mt-0.5 flex justify-between gap-2 text-11 text-ink-400">
            <span>On Confirm, {'{date}'} {'{time}'} {'{token}'} {'{doctor}'} are the appointment&apos;s; elsewhere today&apos;s date and the current time.</span>
            <span>{form.Body.length}/4000</span>
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="mr-auto flex items-center gap-2 text-13 text-ink-700">
          <input type="checkbox" checked={!!form.IsDefault} onChange={(e) => setForm({ ...form, IsDefault: e.target.checked })} />
          Default: the send window opens with this message
        </label>
        <Button variant="secondary" icon={X} onClick={() => setForm(null)}>Cancel</Button>
        <Button icon={Save} loading={busy} disabled={!form.Name.trim() || !form.Body.trim()} onClick={() => save()}>Save Template</Button>
      </div>
    </div>
  );

  return (
    <div className="mt-5 border-t border-ink-100 pt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-50 text-brand-600"><MessageSquareText size={15} /></span>
        <div className="mr-auto">
          <h4 className="text-sm font-bold text-ink-900">Message Templates</h4>
          <p className="text-12 text-ink-500">Ready-made messages staff can pick when sending WhatsApp to a patient</p>
        </div>
        {!form && <Button size="sm" icon={Plus} onClick={() => setForm(blank)}>Add Template</Button>}
      </div>

      {form && !form.TemplateId && <div className="mb-3">{editor}</div>}

      {rows === null ? (
        <p className="text-13 text-ink-400">Loading templates…</p>
      ) : rows.length === 0 && !form ? (
        <p className="rounded-lg border border-dashed border-ink-200 px-3 py-4 text-center text-13 text-ink-500">No templates yet. Click <b>Add Template</b> to create one.</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {rows.map((t) => (form?.TemplateId === t.TemplateId ? (
            <div key={t.TemplateId} className="lg:col-span-2">{editor}</div>
          ) : (
            <article key={t.TemplateId} className={`group flex flex-col rounded-xl border bg-white p-3 transition-shadow hover:shadow-sm ${t.IsDefault ? 'border-[#25D366]/50' : 'border-ink-200'}`}>
              <header className="mb-2 flex items-center gap-2">
                <h5 className="truncate text-13 font-semibold text-ink-800" title={t.Name}>{t.Name}</h5>
                {t.IsDefault && <span className="inline-flex items-center gap-1 rounded-full bg-[#25D366]/10 px-2 py-0.5 text-10 font-semibold uppercase text-[#128C4A]"><Star size={10} fill="currentColor" /> Default</span>}
                <div className="ml-auto flex items-center gap-1">
                  {!t.IsDefault && (
                    <button type="button" title="Make default" onClick={() => save({ ...t, IsDefault: true })}
                      className="grid h-7 w-7 place-items-center rounded-md text-ink-400 hover:bg-amber-50 hover:text-amber-600"><Star size={14} /></button>
                  )}
                  <button type="button" title="Edit" onClick={() => setForm({ ...t, IsDefault: !!t.IsDefault })}
                    className="grid h-7 w-7 place-items-center rounded-md text-ink-500 hover:bg-brand-50 hover:text-brand-700"><Pencil size={14} /></button>
                  <button type="button" title="Delete" onClick={() => remove(t)}
                    className="grid h-7 w-7 place-items-center rounded-md text-ink-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
                </div>
              </header>
              {/* WhatsApp-style bubble preview */}
              <div className="flex-1 rounded-lg bg-[#efeae2] p-2">
                <p className="max-h-48 overflow-y-auto whitespace-pre-line rounded-lg rounded-tl-none bg-white px-3 py-2 text-13 leading-relaxed text-ink-800 shadow-sm">{t.Body}</p>
              </div>
            </article>
          )))}
        </div>
      )}
    </div>
  );
}
