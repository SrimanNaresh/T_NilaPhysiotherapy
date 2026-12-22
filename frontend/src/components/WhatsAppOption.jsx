import { useEffect, useState } from 'react';
import api from '../lib/api';
import { WhatsAppIcon } from '../lib/whatsapp';
import { Select } from './ui';

// "Send WhatsApp message" tick + template picker, used on Confirm Visit and token booking.
// On by default, with the default template. payload() gives the fields the server expects.
export function useWhatsAppOption() {
  const [templates, setTemplates] = useState(null);
  const [wa, setWa] = useState({ send: true, TemplateId: '' });
  useEffect(() => {
    api.get('/whatsapp/templates').then((r) => {
      setTemplates(r.data);
      const def = r.data.find((t) => t.IsDefault) || r.data[0];
      setWa((s) => ({ ...s, TemplateId: def ? String(def.TemplateId) : '' }));
    }).catch(() => setTemplates([]));
  }, []);
  const on = wa.send && !!wa.TemplateId;
  const payload = () => ({ SendWhatsApp: on, TemplateId: on ? Number(wa.TemplateId) : null });

  const element = templates === null ? null : templates.length > 0 ? (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#25D366]/30 bg-[#25D366]/5 px-3 py-1.5 text-13">
      <label className="flex items-center gap-2 font-medium text-ink-700">
        <input type="checkbox" checked={wa.send} onChange={(e) => setWa({ ...wa, send: e.target.checked })} />
        <span className="text-[#1DA851]"><WhatsAppIcon size={15} /></span> Send WhatsApp message
      </label>
      {wa.send && (
        <Select className="!w-auto !min-h-[28px] !py-0" aria-label="WhatsApp template" value={wa.TemplateId} onChange={(e) => setWa({ ...wa, TemplateId: e.target.value })}>
          {templates.map((t) => <option key={t.TemplateId} value={t.TemplateId}>{t.Name}</option>)}
        </Select>
      )}
    </div>
  ) : <span className="text-12 text-ink-400">Add a WhatsApp template in Clinic Master to message the patient.</span>;

  return { element, payload };
}

// Tell the staff whether the WhatsApp message went out (the booking is saved either way).
export function waResult(toast, w) {
  if (!w) return;
  if (w.sent) toast(`WhatsApp "${w.template}" sent to +${w.number}`);
  else toast(`Saved, but WhatsApp not sent: ${w.reason}`, 'error');
}
