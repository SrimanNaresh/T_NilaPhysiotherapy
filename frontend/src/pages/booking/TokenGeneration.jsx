import { useEffect, useState } from 'react';
import { Save, RotateCcw, Copy, Pencil, Trash2, Check, Sun, Sunset, House, Coffee, Ticket, CalendarDays, CalendarOff, Building2, Clock } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { Button, PageHeader, TimeInput12, useToast } from '../../components/ui';
import { fClock } from '../../lib/fmt';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TYPES = ['Clinic', 'Home Visit'];
// The rows of each day: Clinic has a Morning and an Evening session, Home Visit one.
const ROWS = [
  { key: 'Clinic|Morning', vt: 'Clinic', session: 'Morning', def: { FromTime: '09:00', ToTime: '13:00', BreakFrom: '', BreakTo: '', TokenMinutes: '15' } },
  { key: 'Clinic|Evening', vt: 'Clinic', session: 'Evening', def: { FromTime: '16:00', ToTime: '20:00', BreakFrom: '', BreakTo: '', TokenMinutes: '15' } },
  { key: 'Home Visit|', vt: 'Home Visit', session: '', def: { FromTime: '14:00', ToTime: '16:00', BreakFrom: '', BreakTo: '', TokenMinutes: '30' } },
];
// Column-group colours: Clinic in brand blue, Home Visit in teal.
const FULL_DAY = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
const TODAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
// Icon and label for each session row.
const ROW_LOOK = {
  'Clinic|Morning': { icon: Sun, label: 'Morning', sub: 'Clinic', dot: 'bg-amber-100 text-amber-600' },
  'Clinic|Evening': { icon: Sunset, label: 'Evening', sub: 'Clinic', dot: 'bg-indigo-100 text-indigo-600' },
  'Home Visit|': { icon: House, label: 'Home Visit', sub: 'At patient home', dot: 'bg-teal-100 text-teal-700' },
};
const TONE = {
  Clinic: { head: 'bg-brand-50 text-brand-800', on: 'border-brand-600 bg-brand-600 text-white', num: 'text-brand-700', cell: 'bg-brand-50/30' },
  'Home Visit': { head: 'bg-teal-50 text-teal-800', on: 'border-teal-600 bg-teal-600 text-white', num: 'text-teal-700', cell: 'bg-teal-50/30' },
};

const toMin = (hm) => { const m = /^(\d{1,2}):(\d{2})/.exec(hm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
// Same rule as the server: From..To in steps of the minutes, skipping tokens that overlap the break.
function countTokens(f) {
  if (!f.on) return 0;
  const step = Number(f.TokenMinutes); const from = toMin(f.FromTime); const to = toMin(f.ToTime);
  const bf = toMin(f.BreakFrom); const bt = toMin(f.BreakTo);
  if (!step || step < 5 || from == null || to == null) return 0;
  let n = 0;
  for (let t = from; t + step <= to;) {
    if (bf != null && bt != null && t < bt && t + step > bf) { t = bt; continue; }
    n += 1; t += step;
  }
  return n;
}

const addMin = (hm, n) => { const t = toMin(hm); if (t == null) return ''; const v = Math.min(Math.max(t + n, 0), 24 * 60 - 1); return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
// What is wrong with one open row's timing (same checks as the server), or ''.
function rowError(r) {
  const from = toMin(r.FromTime); const to = toMin(r.ToTime);
  if (from == null || to == null) return 'enter From and To';
  if (from >= to) return 'To must be after From';
  const bf = toMin(r.BreakFrom); const bt = toMin(r.BreakTo);
  if ((bf == null) !== (bt == null)) return 'enter both Break From and Break To, or neither';
  if (bf != null && (bf < from || bt > to)) return 'the break must be between From and To';
  if (bf != null && bf >= bt) return 'Break To must be after Break From';
  const m = Number(r.TokenMinutes);
  if (!Number.isInteger(m) || m < 5 || m > 240) return 'minutes per token must be 5 to 240';
  if (!countTokens(r)) return 'this timing gives no tokens';
  return '';
}
const breakBad = (r) => { const e = rowError(r); return e.includes('break') || e.includes('Break'); };

// Saved rows -> { Mon: { 'Clinic|Morning': {on, FromTime, ...}, ... }, ... }. Missing timings are off, with defaults.
const toForm = (saved) => Object.fromEntries(DAYS.map((d) => [d, Object.fromEntries(ROWS.map((row) => {
  const r = saved?.days?.find((x) => x.DayName === d && (x.VisitType || 'Clinic') === row.vt && (x.Session || '') === row.session);
  return [row.key, r
    ? { on: true, FromTime: r.FromTime, ToTime: r.ToTime, BreakFrom: r.BreakFrom || '', BreakTo: r.BreakTo || '', TokenMinutes: String(r.TokenMinutes) }
    : { on: false, ...row.def }];
}))]));

export default function TokenGeneration() {
  const toast = useToast();
  const [saved, setSaved] = useState(null);
  const [f, setF] = useState(toForm(null));
  const [busy, setBusy] = useState(false);
  // Days unlocked with Edit. Once a schedule is saved, the other days show their timing as text (locked).
  const [editing, setEditing] = useState([]);
  const loadSchedule = () => api.get('/token-schedule').then((r) => { setSaved(r.data); setF(toForm(r.data)); setEditing([]); });
  useEffect(() => { loadSchedule(); }, []);

  const set = (d, k, patch) => setF({ ...f, [d]: { ...f[d], [k]: { ...f[d][k], ...patch } } });
  // Copy the first open day's timing of a row (e.g. Clinic Morning) to every other open day of that row.
  const firstOn = (k) => DAYS.find((d) => f[d][k].on);
  const openCount = (k) => DAYS.filter((d) => f[d][k].on).length;
  const copyFirst = (k) => {
    const src = f[firstOn(k)][k];
    setF(Object.fromEntries(DAYS.map((d) => [d, f[d][k].on ? { ...f[d], [k]: { ...src } } : f[d]])));
  };

  // Day-wise copy: one day's whole timing (every row, open or closed) onto the days picked.
  const [copyFrom, setCopyFrom] = useState(null); // day whose Copy picker is open
  const [copyTo, setCopyTo] = useState([]);
  const openCopy = (d) => { setCopyFrom(copyFrom === d ? null : d); setCopyTo([]); };
  const applyCopy = () => {
    const src = f[copyFrom];
    setF(Object.fromEntries(DAYS.map((d) => [d, copyTo.includes(d)
      ? Object.fromEntries(ROWS.map((row) => [row.key, { ...src[row.key] }]))
      : f[d]])));
    setEditing((cur) => DAYS.filter((d) => cur.includes(d) || copyTo.includes(d)));
    toast(`${copyFrom} timing copied to ${copyTo.join(', ')}. Save to keep it.`);
    setCopyFrom(null); setCopyTo([]);
  };
  useEffect(() => {
    if (!copyFrom) return undefined;
    const close = (e) => { if (!e.target.closest?.('[data-copy-picker]')) setCopyFrom(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [copyFrom]);

  const toggleEdit = (d) => setEditing((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : DAYS.filter((x) => x === d || cur.includes(x))));
  // Delete: the day's every session becomes closed (a holiday); Save stores it.
  const deleteDay = (d) => {
    if (!window.confirm(`Delete ${d}'s timing? Clinic Morning, Clinic Evening and Home Visit on ${d} become closed. Click Save to keep this.`)) return;
    setF({ ...f, [d]: Object.fromEntries(ROWS.map((row) => [row.key, { on: false, ...row.def }])) });
    setEditing((cur) => cur.filter((x) => x !== d));
    toast(`${d} timing deleted. Save to keep it.`);
  };

  const save = async () => {
    setBusy(true);
    try {
      const days = DAYS.flatMap((d) => ROWS.filter((row) => f[d][row.key].on).map((row) => {
        const { on, ...r } = f[d][row.key];
        return { DayName: d, VisitType: row.vt, Session: row.session, ...r, TokenMinutes: Number(r.TokenMinutes) };
      }));
      await api.post('/token-schedule', { days });
      toast('Token schedule saved');
      loadSchedule();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  // Every problem in the form, in day order, e.g. "Mon Clinic Morning: the break must be between From and To".
  const errors = DAYS.flatMap((d) => {
    const out = ROWS.filter((row) => f[d][row.key].on).map((row) => {
      const e = rowError(f[d][row.key]);
      return e && `${d} ${[row.vt, row.session].filter(Boolean).join(' ')}: ${e}`;
    }).filter(Boolean);
    const mo = f[d]['Clinic|Morning']; const ev = f[d]['Clinic|Evening'];
    if (mo.on && ev.on && toMin(ev.FromTime) < toMin(mo.ToTime)) out.push(`${d} Clinic: Evening must start after Morning ends`);
    return out;
  });
  const total = (vt) => DAYS.reduce((n, d) => n + ROWS.filter((row) => row.vt === vt).reduce((m, row) => m + countTokens(f[d][row.key]), 0), 0);
  const changed = JSON.stringify(f) !== JSON.stringify(toForm(saved));
  const hasSaved = !!saved?.days?.length;
  const locked = (d) => hasSaved && !editing.includes(d);
  const dayOpen = (d) => ROWS.some((row) => f[d][row.key].on);

  const dayTokens = (d) => ROWS.reduce((n, row) => n + countTokens(f[d][row.key]), 0);
  const openDays = DAYS.filter(dayOpen).length;
  const iconBtn = 'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors';
  // Grid for one session row: session | open switch | From | To | Break From | Break To | Min | Tokens.
  const editCols = 'grid grid-cols-[150px_52px_repeat(4,minmax(112px,1fr))_76px_56px] items-center gap-2';

  const Switch = ({ on, tone, onClick, title }) => (
    <button type="button" role="switch" aria-checked={on} title={title} onClick={onClick}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? (tone === 'Clinic' ? 'bg-brand-600' : 'bg-teal-600') : 'bg-ink-200 hover:bg-ink-300'}`}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </button>
  );

  const SessionLabel = ({ row, on }) => {
    const L = ROW_LOOK[row.key]; const Icon = L.icon;
    return (
      <div className="flex items-center gap-2.5">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${on ? L.dot : 'bg-ink-100 text-ink-400'}`}><Icon size={15} /></span>
        <div className="leading-tight">
          <div className={`text-sm font-medium ${on ? 'text-ink-800' : 'text-ink-400'}`}>{L.label}</div>
          <div className="text-11 text-ink-400">{L.sub}</div>
        </div>
      </div>
    );
  };

  const TokenPill = ({ r, vt }) => (
    <span className={`inline-flex min-w-[44px] items-center justify-center gap-1 rounded-full px-2 py-0.5 text-sm font-semibold tabular-nums ${r.on ? (vt === 'Clinic' ? 'bg-brand-50 text-brand-700' : 'bg-teal-50 text-teal-700') : 'text-ink-300'}`}>
      {countTokens(r)}
    </span>
  );

  // Locked (saved) view of one session: readable sentence-like row.
  const viewRow = (d, row) => {
    const r = f[d][row.key];
    return (
      <div key={row.key} className="grid grid-cols-[150px_1fr_auto] items-center gap-3 px-4 py-1.5 md:grid-cols-[170px_220px_1fr_110px_64px]">
        <SessionLabel row={row} on={r.on} />
        {r.on ? (
          <>
            <div className="flex items-center gap-1.5 text-sm font-medium tabular-nums text-ink-800">
              <Clock size={13} className="text-ink-400" /> {fClock(r.FromTime)} <span className="text-ink-300">–</span> {fClock(r.ToTime)}
            </div>
            <div className="hidden text-xs md:block">
              {r.BreakFrom
                ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-amber-700"><Coffee size={11} /> Break {fClock(r.BreakFrom)} – {fClock(r.BreakTo)}</span>
                : <span className="text-ink-300">No break</span>}
            </div>
            <div className="hidden text-xs text-ink-500 md:block">{r.TokenMinutes} min / token</div>
          </>
        ) : (
          <div className="text-xs italic text-ink-400 md:col-span-3">Closed</div>
        )}
        <div className="text-right"><TokenPill r={r} vt={row.vt} /></div>
      </div>
    );
  };

  // Editable view of one session.
  const editRow = (d, row) => {
    const r = f[d][row.key]; const { vt } = row;
    // Clinic Evening may only start once that day's Morning (if open) has ended.
    const morning = f[d]['Clinic|Morning'];
    const eveMin = row.key === 'Clinic|Evening' && morning.on ? morning.ToTime : undefined;
    return (
      <div key={row.key} className={`${editCols} px-4 py-1.5`}>
        <SessionLabel row={row} on={r.on} />
        <Switch on={r.on} tone={vt} title={`${r.on ? 'Close' : 'Open'} ${[vt, row.session].filter(Boolean).join(' ')} on ${d}`} onClick={() => set(d, row.key, { on: !r.on })} />
        {r.on ? (
          <>
            <TimeInput12 invalid={toMin(r.FromTime) >= toMin(r.ToTime) || (eveMin && toMin(r.FromTime) < toMin(eveMin))} min={eveMin} max={eveMin && '23:50'} value={r.FromTime}
              onChange={(v) => set(d, row.key, { FromTime: v, ...(eveMin && toMin(r.ToTime) <= toMin(v) ? { ToTime: addMin(v, 5) } : {}) })} />
            <TimeInput12 invalid={toMin(r.FromTime) >= toMin(r.ToTime)} min={eveMin && addMin(r.FromTime, 5)} max={eveMin && '23:55'} value={r.ToTime}
              onChange={(v) => set(d, row.key, { ToTime: v })} />
            <TimeInput12 optional invalid={breakBad(r)} min={r.FromTime} max={addMin(r.ToTime, -5)} value={r.BreakFrom}
              onChange={(v) => set(d, row.key, { BreakFrom: v, ...(r.BreakTo && toMin(r.BreakTo) <= toMin(v) ? { BreakTo: addMin(v, 5) } : {}) })} />
            <TimeInput12 optional invalid={breakBad(r)} min={addMin(r.BreakFrom || r.FromTime, 5)} max={r.ToTime} value={r.BreakTo}
              onChange={(v) => set(d, row.key, { BreakTo: v })} />
            <input type="number" min="5" max="240" step="5" title="Minutes per token" value={r.TokenMinutes}
              onChange={(e) => set(d, row.key, { TokenMinutes: e.target.value })} className="input !px-1.5 text-center" />
          </>
        ) : (
          <div className="col-span-5 text-xs italic text-ink-400">Closed — switch on to set timing</div>
        )}
        <div className="text-right"><TokenPill r={r} vt={vt} /></div>
      </div>
    );
  };

  const Tile = ({ icon: Icon, label, value, sub, tone }) => (
    <div className="flex items-center gap-3 rounded-xl border border-ink-100 bg-white px-4 py-2.5 shadow-sm">
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}><Icon size={19} /></span>
      <div className="leading-tight">
        <div className="text-11 font-medium uppercase tracking-wide text-ink-500">{label}</div>
        <div className="text-xl font-bold tabular-nums text-ink-900">{value}<span className="ml-1 text-xs font-normal text-ink-400">{sub}</span></div>
      </div>
    </div>
  );

  return (
    <div className="w-full">
      <PageHeader title="Token Generation" subtitle="Set each day's Clinic and Home Visit timing. Patients are booked in Appointment › Booking." />

      {/* Weekly summary */}
      <div className="mb-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={CalendarDays} label="Open days" value={openDays} sub="of 7" tone="bg-ink-100 text-ink-600" />
        <Tile icon={Building2} label="Clinic tokens" value={total('Clinic')} sub="per week" tone="bg-brand-50 text-brand-600" />
        <Tile icon={House} label="Home visit tokens" value={total('Home Visit')} sub="per week" tone="bg-teal-50 text-teal-600" />
        <Tile icon={Ticket} label="Total tokens" value={total('Clinic') + total('Home Visit')} sub="per week" tone="bg-amber-50 text-amber-600" />
      </div>

      <div className="card !pt-3 !pb-0">
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2 className="section-title mr-auto">Day-wise Token Schedule</h2>
          {ROWS.map((row) => openCount(row.key) > 1 && (
            <button key={row.key} type="button" onClick={() => copyFirst(row.key)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-11 font-medium hover:shadow-sm ${row.vt === 'Clinic' ? 'border-brand-100 bg-brand-50/60 text-brand-700' : 'border-teal-100 bg-teal-50/60 text-teal-700'}`}>
              <Copy size={11} /> {firstOn(row.key)} {ROW_LOOK[row.key].label} → all days
            </button>
          ))}
        </div>

        <div className="space-y-2.5 form-compact [&_.input]:!min-h-[28px] [&_.input]:!py-0 [&_.input]:!leading-5">
          {DAYS.map((d) => {
            const isLocked = locked(d); const open = dayOpen(d); const isToday = d === TODAY;
            return (
              <section key={d} className={`rounded-xl border bg-white transition-shadow ${!isLocked ? 'border-amber-300 shadow-elevated ring-2 ring-amber-100' : open ? 'border-ink-200 hover:shadow-sm' : 'border-dashed border-ink-200 bg-ink-50/40'}`}>
                {/* Day header */}
                <header className={`flex flex-wrap items-center gap-2.5 rounded-t-xl px-4 py-2 ${open || !isLocked ? 'border-b border-ink-100 bg-gradient-to-r from-ink-50 to-white' : ''}`}>
                  <span className={`flex h-9 w-9 flex-col items-center justify-center rounded-lg text-xs font-bold leading-none ${open ? 'bg-brand-600 text-white shadow-sm' : 'bg-ink-200 text-ink-500'}`}>{d}</span>
                  <div className="leading-tight">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink-800">
                      {FULL_DAY[d]}
                      {isToday && <span className="rounded-full bg-sky-100 px-1.5 text-10 font-semibold uppercase text-sky-700">Today</span>}
                      {!isLocked && <span className="rounded-full bg-amber-100 px-1.5 text-10 font-semibold uppercase text-amber-700">Editing</span>}
                    </div>
                    <div className="text-11 text-ink-500">
                      {open ? `${ROWS.filter((row) => f[d][row.key].on).map((row) => ROW_LOOK[row.key].label).join(' · ')}` : 'Holiday · no sessions'}
                    </div>
                  </div>
                  <div className="ml-auto flex items-center gap-3">
                    <div className="text-right leading-tight">
                      <div className={`text-lg font-bold tabular-nums ${open ? 'text-ink-900' : 'text-ink-300'}`}>{dayTokens(d)}</div>
                      <div className="text-10 uppercase tracking-wide text-ink-400">tokens</div>
                    </div>
                    <div className="relative flex items-center gap-1.5" data-copy-picker>
                      {hasSaved && (
                        <button type="button" onClick={() => toggleEdit(d)} title={isLocked ? `Edit ${d}'s timing` : `Lock ${d} again`}
                          className={`${iconBtn} ${isLocked ? 'border-ink-200 bg-white text-ink-700 hover:border-ink-300 hover:bg-ink-50' : 'border-amber-500 bg-amber-500 text-white hover:bg-amber-600'}`}>
                          {isLocked ? <><Pencil size={12} /> Edit</> : <><Check size={12} /> Done</>}
                        </button>
                      )}
                      <button type="button" onClick={() => openCopy(d)} title={`Copy ${d}'s timing to other days`}
                        className={`${iconBtn} ${copyFrom === d ? 'border-brand-600 bg-brand-600 text-white' : 'border-brand-200 bg-white text-brand-700 hover:bg-brand-50'}`}>
                        <Copy size={12} /> Copy
                      </button>
                      {open && (
                        <button type="button" onClick={() => deleteDay(d)} title={`Delete ${d}'s timing (make it a holiday)`}
                          className={`${iconBtn} border-red-200 bg-white text-red-600 hover:bg-red-50`}>
                          <Trash2 size={12} /> Delete
                        </button>
                      )}
                      {copyFrom === d && (
                        <div className="absolute right-0 top-full z-30 mt-1.5 w-56 rounded-xl border border-ink-200 bg-white p-3 text-sm shadow-elevated">
                          <div className="mb-2 text-xs font-semibold text-ink-700">Copy {FULL_DAY[d]} timing to</div>
                          <label className="flex items-center gap-2 border-b border-ink-100 pb-2 text-xs font-medium">
                            <input type="checkbox" checked={copyTo.length === DAYS.length - 1}
                              onChange={(e) => setCopyTo(e.target.checked ? DAYS.filter((x) => x !== d) : [])} /> All other days
                          </label>
                          <div className="mt-2 grid grid-cols-3 gap-1.5">
                            {DAYS.filter((x) => x !== d).map((x) => (
                              <label key={x} className={`flex cursor-pointer items-center justify-center gap-1 rounded-md border py-1 text-xs ${copyTo.includes(x) ? 'border-brand-500 bg-brand-50 font-medium text-brand-700' : 'border-ink-200 text-ink-600 hover:border-ink-300'}`}>
                                <input type="checkbox" className="sr-only" checked={copyTo.includes(x)}
                                  onChange={(e) => setCopyTo(e.target.checked ? DAYS.filter((y) => y === x || copyTo.includes(y)) : copyTo.filter((y) => y !== x))} /> {x}
                              </label>
                            ))}
                          </div>
                          <div className="mt-3 flex justify-end gap-1.5">
                            <button type="button" className="rounded-md px-2.5 py-1 text-xs text-ink-500 hover:bg-ink-50" onClick={() => setCopyFrom(null)}>Cancel</button>
                            <button type="button" disabled={!copyTo.length} onClick={applyCopy}
                              className="rounded-md bg-brand-600 px-3 py-1 text-xs font-medium text-white hover:bg-brand-700 disabled:bg-ink-200">Apply</button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </header>

                {/* Sessions: hidden for a saved holiday, shown otherwise */}
                {isLocked ? (
                  open && <div className="divide-y divide-ink-100/70 py-0.5">{ROWS.map((row) => viewRow(d, row))}</div>
                ) : (
                  <div className="overflow-x-auto">
                    <div className="min-w-[860px] py-1">
                      <div className={`${editCols} px-4 pb-0.5 pt-1 text-10 font-semibold uppercase tracking-wide text-ink-400`}>
                        <span>Session</span><span>Open</span><span>From</span><span>To</span><span>Break from</span><span>Break to</span><span>Min/token</span><span className="text-right">Tokens</span>
                      </div>
                      {ROWS.map((row) => editRow(d, row))}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {errors.length > 0 && (
          <ul className="mt-3 space-y-0.5 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errors.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}

        {/* Save bar stays in view at the bottom of the screen */}
        <div className="sticky bottom-0 z-20 -mx-4 mt-3 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t border-ink-100 bg-white/95 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6">
          {!hasSaved && <span className="mr-auto inline-flex items-center gap-1.5 text-xs text-amber-700"><CalendarOff size={13} /> Not saved yet: save the schedule to start booking.</span>}
          {hasSaved && changed && <span className="mr-auto text-xs font-medium text-amber-700">You have unsaved changes</span>}
          <span className="mr-2 text-sm text-ink-600">Total per week <span className="ml-1 text-lg font-bold tabular-nums text-ink-900">{total('Clinic') + total('Home Visit')}</span> tokens</span>
          {(changed || editing.length > 0) && <Button variant="secondary" icon={RotateCcw} onClick={() => { setF(toForm(saved)); setEditing([]); }}>Cancel</Button>}
          <Button icon={Save} loading={busy} onClick={save} disabled={(hasSaved && !changed) || errors.length > 0}>Save</Button>
        </div>
      </div>
    </div>
  );
}
