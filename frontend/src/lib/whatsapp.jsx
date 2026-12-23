import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import api, { errMsg } from './api';
import { Button, Select } from '../components/ui';

// WhatsApp helpers shared by Follow-up reminders and Examine › Exercise / Modality.

// WhatsApp glyph (lucide has no brand icons).
export function WhatsAppIcon({ size = 16 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

// wa.me needs the number in international form without "+". Local 10-digit numbers get India's 91.
export const waNumber = (mobile) => {
  let d = String(mobile || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d;
};

// Phones / tablets open the WhatsApp app; computers go straight to WhatsApp Web (wa.me on a computer
// shows the "download WhatsApp" page instead).
export const isMobileDevice = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

// Link that opens a chat with this number and the text typed in (text only — a link cannot attach images).
export const waLink = (mobile, text) => (isMobileDevice()
  ? `https://wa.me/${waNumber(mobile)}?text=${encodeURIComponent(text)}`
  : `https://web.whatsapp.com/send?phone=${waNumber(mobile)}&text=${encodeURIComponent(text)}`);

// Server's WhatsApp link-up for one of the two numbers (slot 1 or 2; none = the default number):
// status, and the QR code to scan while it is waiting. Polls while active.
export function useWhatsAppLink(active, slot) {
  const [st, setSt] = useState(null); // { state, qr, error, number }
  useEffect(() => {
    setSt(null);
    if (!active) return undefined;
    let live = true; // ignore a late answer for the number shown before
    const poll = async () => {
      let next;
      try { next = (await api.get('/whatsapp/status', { params: { slot } })).data; } catch (e) { next = { state: 'error', error: errMsg(e) }; }
      if (live) setSt(next);
    };
    poll();
    const t = setInterval(poll, 2500);
    return () => { live = false; clearInterval(t); };
  }, [active, slot]);
  const connect = async () => { try { setSt((await api.post('/whatsapp/connect', { Slot: slot })).data); } catch (e) { setSt({ state: 'error', error: errMsg(e) }); } };
  return { st, connect };
}

// Which of the clinic's numbers to send from. Opens on the default one; `picker` is null when there
// is only one number to choose.
export function useWhatsAppSender(open) {
  const [senders, setSenders] = useState([]);
  const [slot, setSlot] = useState(undefined);
  useEffect(() => {
    if (!open) return;
    setSlot(undefined);
    api.get('/whatsapp/senders').then((r) => {
      setSenders(r.data);
      setSlot(r.data.find((x) => x.isDefault)?.slot);
    }).catch(() => setSenders([]));
  }, [open]);
  const picker = senders.length > 1 ? (
    <div>
      <label htmlFor="wa-from" className="label">Send from</label>
      <Select id="wa-from" value={slot ?? ''} onChange={(e) => setSlot(Number(e.target.value))}>
        {senders.map((x) => <option key={x.slot} value={x.slot}>+{x.number} · {x.owner}{x.isDefault ? ' (default)' : ''}</option>)}
      </Select>
    </div>
  ) : null;
  return { slot, picker };
}

export function WhatsAppLinkPanel({ st, connect }) {
  if (!st || st.state === 'ready') return null;
  if (st.state === 'qr' && st.qr) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-[#25D366]/40 bg-[#25D366]/5 p-3 sm:flex-row sm:items-start">
        <img src={st.qr} alt="WhatsApp QR code" className="h-44 w-44 shrink-0 rounded bg-white p-1 ring-1 ring-ink-100" />
        <ol className="list-decimal space-y-1 pl-5 text-13 text-ink-700">
          <li>Open <b>WhatsApp</b> on the clinic phone.</li>
          <li>Tap <b>⋮ / Settings › Linked devices › Link a device</b>.</li>
          <li>Scan this code. It is needed only once; after that messages send by themselves.</li>
        </ol>
      </div>
    );
  }
  const starting = st.state === 'starting';
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-13 ${st.state === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-ink-200 bg-ink-50 text-ink-600'}`}>
      {starting
        ? <><Loader2 size={15} className="animate-spin" /> Connecting to WhatsApp…</>
        : <span className="flex-1">{st.state === 'error' ? st.error || 'WhatsApp could not start.' : 'WhatsApp is not connected yet. Connect it once with the clinic phone to send images and text directly.'}</span>}
      {!starting && <Button size="sm" onClick={connect}>{st.state === 'error' ? 'Try again' : 'Connect WhatsApp'}</Button>}
    </div>
  );
}
