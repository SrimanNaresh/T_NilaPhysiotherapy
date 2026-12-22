import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ticket, Search, Printer, XCircle, CalendarX2, RefreshCw, ArrowLeftRight, UserPlus, Save } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import ReferralSelect from '../../components/ReferralSelect';
import { useWhatsAppOption, waResult } from '../../components/WhatsAppOption';
import { fClock, fDate, today } from '../../lib/fmt';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, STATUS_COLOR, Table, Textarea, useToast } from '../../components/ui';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Small token slip for the patient, printed from its own window.
function printSlip(clinic, data, slot, bk) {
  const w = window.open('', '_blank', 'width=380,height=520');
  if (!w) return;
  w.document.write(`<!DOCTYPE html><html><head><title>Token ${slot.TokenNo}</title><style>
    body{font-family:Arial,sans-serif;margin:0;padding:16px;text-align:center;color:#111}
    .c{font-size:16px;font-weight:bold}.s{font-size:12px;color:#555}
    .t{font-size:64px;font-weight:bold;margin:8px 0;line-height:1}
    table{width:100%;font-size:13px;margin-top:10px;border-top:1px dashed #999;padding-top:8px;text-align:left}
    td:first-child{color:#555;width:40%}
    @page{size:80mm auto;margin:4mm}
  </style></head><body>
    <div class="c">${esc(clinic?.ClinicName || 'Nila Physiotherapy')}</div>
    ${clinic?.ContactNo ? `<div class="s">${esc(clinic.ContactNo)}</div>` : ''}
    <div class="s" style="margin-top:10px">${esc((slot.VisitType || 'Clinic').toUpperCase())} TOKEN NO</div>
    <div class="t">${slot.TokenNo}</div>
    <div style="font-size:15px;font-weight:bold">${esc(fClock(slot.Time))}</div>
    <table>
      <tr><td>Visit</td><td>${esc([slot.VisitType || 'Clinic', slot.Session].filter(Boolean).join(' · '))}</td></tr>
      <tr><td>Date</td><td>${esc(fDate(data.date))} (${esc(data.day)})</td></tr>
      ${bk.DoctorName ? `<tr><td>Doctor</td><td>${esc(bk.DoctorName)}</td></tr>` : ''}
      <tr><td>Patient</td><td>${esc(bk.PatientName)}</td></tr>
      <tr><td>Patient ID</td><td>${esc(bk.PatientCode)}</td></tr>
      ${bk.MobileNo ? `<tr><td>Mobile</td><td>${esc(bk.MobileNo)}</td></tr>` : ''}
    </table>
    <div class="s" style="margin-top:12px">${slot.VisitType === 'Home Visit' ? 'Our therapist will visit you at this time.' : 'Please arrive 10 minutes before your time.'}</div>
    <script>window.onload=function(){window.print();setTimeout(function(){window.close()},300)}</script>
  </body></html>`);
  w.document.close();
}

// Tokens split by session (Clinic: Morning, Evening), in order. Booked tokens outside today's timing go under "Other".
function sessionsOf(slots) {
  const out = [];
  for (const s of slots) {
    const name = s.Session ?? (slots.some((x) => x.Session) ? 'Other' : '');
    let grp = out.find(([n]) => n === name);
    if (!grp) out.push(grp = [name, []]);
    grp[1].push(s);
  }
  return out;
}

// The Booking columns: Clinic Morning, Clinic Evening, Home Visit (always shown, "Closed" when empty).
// Clinic tokens already booked outside today's timing get an extra "Clinic · Other" column.
function columnsOf(groups) {
  const g = Object.fromEntries(groups.map((x) => [x.VisitType, x]));
  const clinic = g.Clinic?.slots || [];
  const cols = [
    { key: 'cm', VisitType: 'Clinic', title: 'Clinic · Morning', slots: clinic.filter((s) => s.Session === 'Morning') },
    { key: 'ce', VisitType: 'Clinic', title: 'Clinic · Evening', slots: clinic.filter((s) => s.Session === 'Evening') },
    { key: 'hv', VisitType: 'Home Visit', title: 'Home Visit', slots: g['Home Visit']?.slots || [] },
  ];
  const other = clinic.filter((s) => s.Session !== 'Morning' && s.Session !== 'Evening');
  if (other.length) cols.splice(2, 0, { key: 'co', VisitType: 'Clinic', title: 'Clinic · Other', slots: other });
  return cols;
}

const GROUP_TONE = { Clinic: 'bg-brand-50 text-brand-800', 'Home Visit': 'bg-teal-50 text-teal-800' };

export default function Booking() {
  const toast = useToast();
  const { clinic } = useAuth();
  const [date, setDate] = useState(today());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [slot, setSlot] = useState(null); // token being booked or viewed

  const load = async () => {
    if (!date) return;
    setLoading(true);
    try { setData((await api.get('/tokens', { params: { date } })).data); } catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [date]);


  return (
    <div className="w-full">
      <PageHeader title="Booking" subtitle="Click a free token to book, or a booked one to print or cancel" />

      <div className="card !pt-3 !pb-4">
        <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-ink-100 pb-3">
          <Input type="date" className="!w-40" min={today()} value={date} onChange={(e) => setDate(e.target.value && e.target.value < today() ? today() : e.target.value)} />
          <Button variant="secondary" size="sm" onClick={() => setDate(today())}>Today</Button>
          <Button variant="secondary" size="sm" icon={RefreshCw} loading={loading} onClick={load}>Refresh</Button>
          {data && <span className="ml-2 section-title">{fDate(data.date)} ({data.day})</span>}
        </div>

        {loading && !data && <div className="py-6 text-center text-sm text-ink-400">Loading tokens…</div>}
        {data && !data.schedule && (
          <div className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <CalendarX2 size={16} /> No token schedule yet. Set one up in
            <Link to="/booking/tokens" className="font-medium underline">Appointment › Token Generation</Link> first.
          </div>
        )}
        {data?.schedule && !data.works && !data.groups.some((g) => g.slots.length) && (
          <div className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <CalendarX2 size={16} /> No tokens on {data.day}: it is not in the token schedule. Pick another date.
          </div>
        )}
        {data?.schedule && (data.works || data.groups.some((g) => g.slots.length)) && (
          <div className="grid gap-4 lg:grid-cols-3">
            {columnsOf(data.groups).map((c) => {
              const free = c.slots.filter((s) => !s.Booking).length;
              return (
                <section key={c.key} className="rounded-xl border border-ink-100 bg-ink-50/40 p-2.5">
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-md px-2 py-0.5 text-sm font-semibold ${GROUP_TONE[c.VisitType]}`}>{c.title}</span>
                    {c.slots.length > 0 && <><Badge color="green">{free} available</Badge><Badge color="blue">{c.slots.length - free} booked</Badge></>}
                  </div>
                  {c.slots.length === 0
                    ? <div className="py-6 text-center text-xs italic text-ink-400">Closed on {data.day}</div>
                    : (
                      <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 lg:grid-cols-3 2xl:grid-cols-4">
                        {c.slots.map((s) => (
                          <button key={s.TokenNo} type="button" onClick={() => setSlot({ ...s, VisitType: c.VisitType })}
                            title={s.Booking ? `${s.Booking.PatientName} · ${fClock(s.Time)}` : `Free · ${fClock(s.Time)}`}
                            className={`rounded-md border px-1.5 py-0.5 text-left transition-colors ${s.Booking
                              ? 'border-sky-700 bg-sky-600 shadow-sm hover:bg-sky-700'
                              : 'border-emerald-300 bg-white hover:border-emerald-500 hover:bg-emerald-50'}`}>
                            <div className="flex items-baseline justify-between gap-1">
                              <span className={`text-sm font-bold leading-tight tabular-nums ${s.Booking ? 'text-white' : 'text-emerald-700'}`}>{s.TokenNo}</span>
                              <span className={`text-10 leading-tight ${s.Booking ? 'text-sky-100' : 'text-ink-500'}`}>{fClock(s.Time)}</span>
                            </div>
                            <div className={`truncate text-10 leading-tight ${s.Booking ? 'font-semibold text-white' : 'text-emerald-600'}`}>
                              {s.Booking ? s.Booking.PatientName : 'Available'}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      <Modal open={!!slot} width="max-w-3xl" onClose={() => setSlot(null)}
        title={slot && `${[slot.VisitType, slot.Session].filter(Boolean).join(' ')} Token ${slot.TokenNo} · ${fClock(slot.Time)}${slot.Booking ? '' : ' · Book'}`}>
        {slot && (slot.Booking
          ? <TokenDetails data={data} slot={slot} clinic={clinic} onChanged={() => { setSlot(null); load(); }} />
          : <IssueToken data={data} slot={slot} clinic={clinic} onDone={() => { setSlot(null); load(); }} />)}
      </Modal>
    </div>
  );
}

function TokenDetails({ data, slot, clinic, onChanged }) {
  const toast = useToast();
  const bk = slot.Booking;
  const [moving, setMoving] = useState(false);
  if (moving) return <MoveToken data={data} slot={slot} clinic={clinic} onCancel={() => setMoving(false)} onDone={onChanged} />;
  const cancel = async () => {
    if (!confirm(`Cancel token ${slot.TokenNo} for ${bk.PatientName}?`)) return;
    try { await api.put(`/bookings/${bk.BookingId}/cancel`); toast('Token cancelled'); onChanged(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  return (
    <div className="space-y-4">
      <div className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div><span className="text-ink-500">Patient: </span><span className="font-medium">{bk.PatientName}</span> <span className="font-mono text-xs text-ink-400">{bk.PatientCode}</span></div>
        <div><span className="text-ink-500">Mobile: </span>{bk.MobileNo || '—'}</div>
        <div><span className="text-ink-500">Type: </span>{bk.BookingType} · {slot.VisitType}</div>
        <div><span className="text-ink-500">Status: </span><Badge color={STATUS_COLOR[bk.Status]}>{bk.Status}</Badge></div>
        {bk.Notes && <div className="sm:col-span-2"><span className="text-ink-500">Notes: </span>{bk.Notes}</div>}
      </div>
      <div className="flex justify-end gap-2">
        {bk.Status === 'Confirmed' && <Button variant="secondary" icon={XCircle} onClick={cancel}>Cancel Token</Button>}
        {bk.Status === 'Confirmed' && <Button variant="secondary" icon={ArrowLeftRight} onClick={() => setMoving(true)}>Change Date / Token</Button>}
        <Button icon={Printer} onClick={() => printSlip(clinic, data, slot, bk)}>Print Token</Button>
      </div>
    </div>
  );
}

// Moves a booked token to another date and/or free token (Clinic or Home Visit), today or later.
function MoveToken({ data, slot, clinic, onCancel, onDone }) {
  const toast = useToast();
  const bk = slot.Booking;
  const [date, setDate] = useState(data.date < today() ? today() : data.date);
  const [day, setDay] = useState(null);
  const [pick, setPick] = useState(null); // { ...slot, VisitType }
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setPick(null); setDay(null);
    if (date) api.get('/tokens', { params: { date } }).then((r) => setDay(r.data)).catch((e) => toast(errMsg(e), 'error'));
  }, [date]);

  const move = async (print) => {
    setBusy(true);
    try {
      const nb = (await api.put(`/bookings/${bk.BookingId}/move`, { Date: date, VisitType: pick.VisitType, TokenNo: pick.TokenNo })).data;
      toast(`${bk.PatientName} moved to ${pick.VisitType} token ${pick.TokenNo}, ${fDate(date)}`);
      if (print) printSlip(clinic, day, pick, nb);
      onDone();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  const isCurrent = (g, s) => date === data.date && g.VisitType === slot.VisitType && s.TokenNo === slot.TokenNo;
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-brand-50 px-4 py-2 text-sm">
        <span className="text-ink-500">Now: </span>
        <span className="font-medium">{bk.PatientName}</span> · {fDate(data.date)} · {[slot.VisitType, slot.Session].filter(Boolean).join(' ')} token {slot.TokenNo} ({fClock(slot.Time)})
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-ink-600">New date</span>
        <Input type="date" className="!w-40" min={today()} value={date} onChange={(e) => setDate(e.target.value && e.target.value < today() ? today() : e.target.value)} />
        {day && <span className="section-title">{day.day}</span>}
      </div>
      {!day && <div className="py-4 text-center text-sm text-ink-400">Loading tokens…</div>}
      {day && !day.works && <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">No tokens on {day.day}: pick another date.</div>}
      {day?.works && (
        <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
          {day.groups.filter((g) => g.works).map((g) => (
            <section key={g.VisitType}>
              <span className={`mb-1 inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${GROUP_TONE[g.VisitType]}`}>{g.VisitType}</span>
              {sessionsOf(g.slots).map(([session, slots]) => (
                <div key={session || '-'} className="mb-1.5">
                  {session && <div className="mb-1 text-11 font-semibold uppercase tracking-wide text-ink-500">{session}</div>}
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                    {slots.map((s) => {
                      const cur = isCurrent(g, s);
                      const sel = pick && pick.VisitType === g.VisitType && pick.TokenNo === s.TokenNo;
                      const taken = !!s.Booking;
                      return (
                        <button key={s.TokenNo} type="button" disabled={taken} onClick={() => setPick({ ...s, VisitType: g.VisitType })}
                          title={cur ? 'Current token' : taken ? `Booked: ${s.Booking.PatientName}` : 'Free'}
                          className={`rounded-md border px-2 py-1 text-left text-xs transition-colors ${sel
                            ? 'border-brand-600 bg-brand-600 text-white'
                            : cur ? 'border-amber-300 bg-amber-50 text-amber-800'
                              : taken ? 'cursor-not-allowed border-ink-200 bg-ink-50 text-ink-300'
                                : 'border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50'}`}>
                          <span className="font-bold tabular-nums">{s.TokenNo}</span> <span className={sel ? 'text-white/80' : 'text-ink-500'}>{fClock(s.Time)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-100 pt-3">
        {pick && <span className="mr-auto text-sm">Move to <b>{fDate(date)}</b> · {[pick.VisitType, pick.Session].filter(Boolean).join(' ')} token <b>{pick.TokenNo}</b> ({fClock(pick.Time)})</span>}
        <Button variant="secondary" onClick={onCancel}>Back</Button>
        <Button variant="secondary" icon={ArrowLeftRight} loading={busy} disabled={!pick} onClick={() => move(false)}>Move</Button>
        <Button icon={Printer} loading={busy} disabled={!pick} onClick={() => move(true)}>Move &amp; Print</Button>
      </div>
    </div>
  );
}

// Quick patient registration inside the booking popup; the saved patient is then picked for the token.
function NewPatient({ initial, onCancel, onSaved }) {
  const toast = useToast();
  const [p, setP] = useState({ Name: initial.name || '', MobileNo: initial.mobile || '', Age: '', Gender: '', Referral: '', Address: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setP({ ...p, [k]: e.target.value });
  const save = async (e) => {
    e?.preventDefault();
    if (!p.Name.trim()) return toast('Name is required', 'error');
    if (p.MobileNo && p.MobileNo.length !== 10) return toast('Mobile No must be 10 digits', 'error');
    setBusy(true);
    try {
      const row = (await api.post('/patients', p)).data;
      toast(`Patient ${row.PatientCode || ''} registered`);
      onSaved(row);
    } catch (err) { toast(errMsg(err), 'error'); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={save} className="space-y-3">
      <div className="text-sm font-semibold text-brand-800">Register New Patient</div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Name" required className="sm:col-span-2"><Input autoFocus value={p.Name} onChange={set('Name')} /></Field>
        <Field label="Mobile No" className="sm:col-span-2"><Input inputMode="numeric" maxLength={10} value={p.MobileNo} onChange={(e) => setP({ ...p, MobileNo: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Age"><Input type="number" min="0" max="120" value={p.Age} onChange={set('Age')} /></Field>
        <Field label="Gender">
          <Select value={p.Gender} onChange={set('Gender')}><option value="">—</option><option>Male</option><option>Female</option><option>Other</option></Select>
        </Field>
        <div className="sm:col-span-2"><span className="label">Referral</span><ReferralSelect value={p.Referral} onChange={(v) => setP({ ...p, Referral: v })} /></div>
        <Field label="Address" className="sm:col-span-4"><Textarea rows={2} value={p.Address} onChange={set('Address')} /></Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>Back to Search</Button>
        <Button type="submit" icon={Save} loading={busy}>Save &amp; Continue</Button>
      </div>
    </form>
  );
}

function IssueToken({ data, slot, clinic, onDone }) {
  const toast = useToast();
  const [q, setQ] = useState({ name: '', mobile: '' });
  const [rows, setRows] = useState(null);
  const [sel, setSel] = useState(null);
  const [f, setF] = useState({ BookingType: 'Booking', DoctorId: '', Notes: '' });
  const [busy, setBusy] = useState(false);
  const [doctors, setDoctors] = useState([]);
  const [adding, setAdding] = useState(false); // registering a new patient
  const wa = useWhatsAppOption(); // WhatsApp message on Book
  useEffect(() => { api.get('/employees', { params: { type: 'Doctor' } }).then((r) => setDoctors(r.data)); }, []);

  const search = async (e) => {
    e?.preventDefault();
    setRows((await api.get('/patients', { params: q })).data);
  };
  // One token per patient per day: the token this patient already holds on this date, if any.
  const heldToken = (pid) => {
    for (const g of data.groups || []) {
      const s = g.slots.find((x) => x.Booking && x.Booking.PatientId === pid && x.Booking.Status !== 'Cancelled');
      if (s) return { VisitType: g.VisitType, TokenNo: s.TokenNo, Time: s.Time };
    }
    return null;
  };
  const pick = (r) => {
    const held = heldToken(r.PatientId);
    if (held) toast(`${r.Name} already has ${held.VisitType} token ${held.TokenNo} (${fClock(held.Time)}) on this day. One token per patient per day.`, 'error');
    else setSel(r);
  };
  const issue = async (print) => {
    setBusy(true);
    try {
      const bk = (await api.post('/tokens', { Date: data.date, TokenNo: slot.TokenNo, VisitType: slot.VisitType, PatientId: sel.PatientId, ...f, ...wa.payload() })).data;
      toast(`${slot.VisitType} token ${slot.TokenNo} booked for ${sel.Name}`);
      waResult(toast, bk.whatsapp);
      if (print) printSlip(clinic, data, slot, bk);
      onDone();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  if (sel) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg bg-brand-50 px-4 py-2 text-sm">
          <span><span className="text-xs text-ink-500">Patient ID: </span><span className="font-mono font-semibold text-brand-800">{sel.PatientCode}</span></span>
          <span><span className="text-xs text-ink-500">Name: </span><span className="font-medium">{sel.Name}</span></span>
          <span><span className="text-xs text-ink-500">Mobile: </span>{sel.MobileNo || '—'}</span>
          <button type="button" className="ml-auto text-xs text-brand-700 underline" onClick={() => setSel(null)}>Change patient</button>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Type">
            <Select value={f.BookingType} onChange={(e) => setF({ ...f, BookingType: e.target.value })}>
              <option>Booking</option><option>Walk-in</option><option>Follow-up</option>
            </Select>
          </Field>
          <Field label="Doctor">
            <Select value={f.DoctorId} onChange={(e) => setF({ ...f, DoctorId: e.target.value })}>
              <option value="">— Any doctor —</option>
              {doctors.map((d) => <option key={d.EmployeeId} value={d.EmployeeId}>{d.Name}</option>)}
            </Select>
          </Field>
          <Field label="Notes" className="sm:col-span-3"><Textarea rows={1} value={f.Notes} onChange={(e) => setF({ ...f, Notes: e.target.value })} placeholder="Reason for visit (optional)" /></Field>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="mr-auto">{wa.element}</div>
          <Button variant="secondary" icon={Ticket} loading={busy} onClick={() => issue(false)}>Book</Button>
          <Button icon={Printer} loading={busy} onClick={() => issue(true)}>Book &amp; Print</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {adding && <NewPatient initial={q} onCancel={() => setAdding(false)} onSaved={(p) => { setAdding(false); pick(p); }} />}
      {!adding && <form onSubmit={search} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto_auto]">
        <Field label="Patient Name"><Input autoFocus value={q.name} onChange={(e) => setQ({ ...q, name: e.target.value })} /></Field>
        <Field label="Mobile No"><Input inputMode="numeric" value={q.mobile} onChange={(e) => setQ({ ...q, mobile: e.target.value.replace(/\D/g, '') })} /></Field>
        <Button type="submit" icon={Search}>Search</Button>
        <Button type="button" variant="secondary" icon={UserPlus} onClick={() => setAdding(true)}>New Patient</Button>
      </form>}
      {!adding && rows && (
        <Table keyField="PatientId" rows={rows} onRowClick={pick} empty={
          <span>No matching patient. <button type="button" className="font-medium text-brand-700 underline" onClick={() => setAdding(true)}>Register a new patient</button></span>
        } columns={[
          { label: 'Patient ID', render: (r) => <span className="font-mono text-brand-700">{r.PatientCode}</span> },
          { label: 'Name', key: 'Name' },
          { label: 'Mobile No', key: 'MobileNo' },
          { label: '', className: 'text-right', render: (r) => {
            const held = heldToken(r.PatientId);
            return held
              ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700" title="One token per patient per day">Already booked · {held.VisitType} #{held.TokenNo} · {fClock(held.Time)}</span>
              : <span className="text-xs font-medium text-brand-700">Select →</span>;
          } },
        ]} />
      )}
    </div>
  );
}
