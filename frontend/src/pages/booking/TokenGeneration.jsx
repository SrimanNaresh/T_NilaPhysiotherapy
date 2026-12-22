import { useEffect, useState } from 'react';
import { Save, RotateCcw, Copy } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { Button, PageHeader, TimeInput12, useToast } from '../../components/ui';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TYPES = ['Clinic', 'Home Visit'];
// The rows of each day: Clinic has a Morning and an Evening session, Home Visit one.
const ROWS = [
  { key: 'Clinic|Morning', vt: 'Clinic', session: 'Morning', def: { FromTime: '09:00', ToTime: '13:00', BreakFrom: '', BreakTo: '', TokenMinutes: '15' } },
  { key: 'Clinic|Evening', vt: 'Clinic', session: 'Evening', def: { FromTime: '16:00', ToTime: '20:00', BreakFrom: '', BreakTo: '', TokenMinutes: '15' } },
  { key: 'Home Visit|', vt: 'Home Visit', session: '', def: { FromTime: '14:00', ToTime: '16:00', BreakFrom: '', BreakTo: '', TokenMinutes: '30' } },
];
// Column-group colours: Clinic in brand blue, Home Visit in teal.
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
  const loadSchedule = () => api.get('/token-schedule').then((r) => { setSaved(r.data); setF(toForm(r.data)); });
  useEffect(() => { loadSchedule(); }, []);

  const set = (d, k, patch) => setF({ ...f, [d]: { ...f[d], [k]: { ...f[d][k], ...patch } } });
  // Copy the first open day's timing of a row (e.g. Clinic Morning) to every other open day of that row.
  const firstOn = (k) => DAYS.find((d) => f[d][k].on);
  const openCount = (k) => DAYS.filter((d) => f[d][k].on).length;
  const copyFirst = (k) => {
    const src = f[firstOn(k)][k];
    setF(Object.fromEntries(DAYS.map((d) => [d, f[d][k].on ? { ...f[d], [k]: { ...src } } : f[d]])));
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

  return (
    <div className="w-full">
      <PageHeader title="Token Generation" subtitle="Set each day's Clinic and Home Visit timing. Patients are booked in Appointment › Booking." />

      <div className="card !pt-3 !pb-4">
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-ink-100 pb-2">
          <h2 className="section-title mr-auto">Day-wise Token Schedule</h2>
          {ROWS.map((row) => openCount(row.key) > 1 && (
            <button key={row.key} type="button" className={`flex items-center gap-1 text-xs hover:underline ${TONE[row.vt].num}`} onClick={() => copyFirst(row.key)}>
              <Copy size={12} /> Copy {firstOn(row.key)} {[row.vt, row.session].filter(Boolean).join(' ')} to all days
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="text-left text-xs font-medium text-ink-500">
                <th className="w-14 pb-1.5">Day</th>
                <th className="w-24 pb-1.5 pr-2">Visit Type</th>
                <th className="w-20 pb-1.5 pr-2">Session</th>
                <th className="w-16 pb-1.5 pr-2">Open</th>
                <th className="pb-1.5 pr-2">From</th>
                <th className="pb-1.5 pr-2">To</th>
                <th className="pb-1.5 pr-2">Break From</th>
                <th className="pb-1.5 pr-2">Break To</th>
                <th className="w-20 pb-1.5 pr-2">Min / Token</th>
                <th className="w-16 pb-1.5 text-right">Tokens</th>
              </tr>
            </thead>
            <tbody>
              {DAYS.map((d) => ROWS.map((row, i) => {
                const r = f[d][row.key];
                const { vt } = row;
                const typeRows = ROWS.filter((x) => x.vt === vt);
                const firstOfType = typeRows[0] === row;
                // Clinic Evening may only start once that day's Morning (if open) has ended.
                const morning = f[d]['Clinic|Morning'];
                const eveMin = row.key === 'Clinic|Evening' && morning.on ? morning.ToTime : undefined;
                return (
                  <tr key={`${d}-${row.key}`} className={i === 0 ? 'border-t border-ink-200' : firstOfType ? 'border-t border-dashed border-ink-100' : ''}>
                    {i === 0 && <td rowSpan={ROWS.length} className="py-1 pr-1 align-middle font-semibold text-ink-700">{d}</td>}
                    {firstOfType && (
                      <td rowSpan={typeRows.length} className="py-1 pr-2 align-middle">
                        <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${TONE[vt].head}`}>{vt}</span>
                      </td>
                    )}
                    <td className="py-1 pr-2 text-xs text-ink-600">{row.session || '—'}</td>
                    <td className="py-1 pr-2">
                      <button type="button" title={`${r.on ? 'Close' : 'Open'} ${[vt, row.session].filter(Boolean).join(' ')} on ${d}`} onClick={() => set(d, row.key, { on: !r.on })}
                        className={`w-11 rounded-md border px-1 py-0.5 text-xs font-medium ${r.on ? TONE[vt].on : 'border-ink-300 bg-white text-ink-400 hover:border-ink-400'}`}>{r.on ? 'Yes' : 'No'}</button>
                    </td>
                    {r.on ? (
                      <>
                        <td className="py-1 pr-2">
                          <TimeInput12 invalid={toMin(r.FromTime) >= toMin(r.ToTime) || (eveMin && toMin(r.FromTime) < toMin(eveMin))} min={eveMin} max={eveMin && '23:50'} value={r.FromTime}
                            onChange={(v) => set(d, row.key, { FromTime: v, ...(eveMin && toMin(r.ToTime) <= toMin(v) ? { ToTime: addMin(v, 5) } : {}) })} />
                        </td>
                        <td className="py-1 pr-2">
                          <TimeInput12 invalid={toMin(r.FromTime) >= toMin(r.ToTime)} min={eveMin && addMin(r.FromTime, 5)} max={eveMin && '23:55'} value={r.ToTime}
                            onChange={(v) => set(d, row.key, { ToTime: v })} />
                        </td>
                        <td className="py-1 pr-2">
                          <TimeInput12 optional invalid={breakBad(r)} min={r.FromTime} max={addMin(r.ToTime, -5)} value={r.BreakFrom}
                            onChange={(v) => set(d, row.key, { BreakFrom: v, ...(r.BreakTo && toMin(r.BreakTo) <= toMin(v) ? { BreakTo: addMin(v, 5) } : {}) })} />
                        </td>
                        <td className="py-1 pr-2">
                          <TimeInput12 optional invalid={breakBad(r)} min={addMin(r.BreakFrom || r.FromTime, 5)} max={r.ToTime} value={r.BreakTo}
                            onChange={(v) => set(d, row.key, { BreakTo: v })} />
                        </td>
                        <td className="py-1 pr-2">
                          <input type="number" min="5" max="240" step="5" title="Minutes per token" value={r.TokenMinutes}
                            onChange={(e) => set(d, row.key, { TokenMinutes: e.target.value })} className="input !w-16 !px-1.5 text-center" />
                        </td>
                      </>
                    ) : (
                      <td colSpan={5} className="py-1 pr-2 text-xs italic text-ink-400">Closed</td>
                    )}
                    <td className={`py-1 text-right text-base font-semibold tabular-nums ${r.on ? TONE[vt].num : 'text-ink-300'}`}>{countTokens(r)}</td>
                  </tr>
                );
              }))}
            </tbody>
            <tfoot>
              {TYPES.map((vt, i) => (
                <tr key={vt} className={i === 0 ? 'border-t-2 border-ink-200' : ''}>
                  <td colSpan={9} className={`${i === 0 ? 'pt-2' : 'pt-0.5'} pr-2 text-right text-sm text-ink-600`}>{vt} tokens per week</td>
                  <td className={`${i === 0 ? 'pt-2' : 'pt-0.5'} text-right text-lg font-bold tabular-nums ${TONE[vt].num}`}>{total(vt)}</td>
                </tr>
              ))}
            </tfoot>
          </table>
        </div>

        {errors.length > 0 && (
          <ul className="mt-3 space-y-0.5 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {errors.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {!hasSaved && <span className="mr-auto text-xs text-amber-700">Not saved yet: save the schedule to start booking.</span>}
          <span className="mr-2 text-sm text-ink-600">Total tokens per week: <span className="text-lg font-bold tabular-nums text-ink-900">{total('Clinic') + total('Home Visit')}</span></span>
          {changed && <Button variant="secondary" icon={RotateCcw} onClick={() => setF(toForm(saved))}>Cancel</Button>}
          <Button icon={Save} loading={busy} onClick={save} disabled={(hasSaved && !changed) || errors.length > 0}>Save</Button>
        </div>
      </div>
    </div>
  );
}
