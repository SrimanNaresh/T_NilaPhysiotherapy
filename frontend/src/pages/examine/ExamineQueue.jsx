import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Save, Trash2, ArrowLeft, History, ChevronDown, Check, X, Plus, CalendarDays, Layers, LayoutGrid, List, FileText, UserRound } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { fDate, fTime, today, addDays, money } from '../../lib/fmt';
import { BodyChartPanel, SkeletonIcon, mergeBodyChart, parseBodyChart } from '../../components/BodyChart';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, STATUS_COLOR, Table, Textarea, useToast } from '../../components/ui';
import { VisitTimeline } from './PatientHistory';
import CreatableSelect from '../../components/CreatableSelect';
import MasterDetailViewer from '../../components/MasterDetailViewer';
import PatientImageNotes from '../../components/PatientImageNotes';
import AssessmentForm, { assessmentCount, cleanAssessment } from '../../components/AssessmentForm';
import VisitSummary from '../../components/VisitSummary';

// Drop-down with a tick box per treatment: several can be chosen at once. selected = TreatmentIds.
function TreatmentMultiSelect({ masters, selected, onToggle, onClear }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const chosen = masters.filter((m) => selected.includes(m.TreatmentId));
  const sum = chosen.reduce((s, m) => s + Number(m.Fee || 0), 0);
  return (
    <div ref={box} className="relative">
      <button type="button" className="input flex items-center justify-between gap-2 text-left" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className={`truncate ${chosen.length ? '' : 'text-ink-400'}`}>
          {chosen.length ? chosen.map((m) => m.TreatmentName).join(', ') : 'Select treatments from master…'}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {chosen.length > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[10px] leading-4 text-white">{chosen.length}</span>}
          <ChevronDown size={15} className={`text-ink-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <div role="listbox" aria-multiselectable="true" className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-ink-200 bg-white py-1 shadow-elevated">
          {masters.length === 0 && <div className="px-3 py-2 text-xs text-ink-400">No treatments in master</div>}
          {masters.map((m) => {
            const on = selected.includes(m.TreatmentId);
            return (
              <button key={m.TreatmentId} type="button" role="option" aria-selected={on} onClick={() => onToggle(m)}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-brand-50 ${on ? 'text-brand-800' : 'text-ink-700'}`}>
                <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-300 bg-white'}`}>{on && <Check size={12} strokeWidth={3} />}</span>
                <span className="flex-1 truncate">{m.TreatmentName}</span>
                <span className="text-ink-500">{money(m.Fee)}</span>
              </button>
            );
          })}
          {chosen.length > 0 && (
            <div className="sticky bottom-0 flex items-center justify-between border-t border-ink-100 bg-white px-3 py-1.5 text-xs">
              <button type="button" className="text-ink-500 hover:text-red-600" onClick={onClear}>Clear all</button>
              <span>{chosen.length} selected · <b>{money(sum)}</b></span>
              <button type="button" className="font-semibold text-brand-700" onClick={() => setOpen(false)}>Done</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Follow-up schedule: how often and for how long, from a start date. Offsets 0..span-1 in steps.
const REPEATS = [['once', 'Single date', 0], ['daily', 'Daily', 1], ['alt', 'Alternate days', 2], ['3d', 'Every 3 days', 3], ['weekly', 'Weekly', 7]];
const SPANS = [[7, '1 week'], [14, '2 weeks'], [21, '3 weeks'], [30, '1 month']];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fDay = (ymd) => `${WEEKDAYS[new Date(`${ymd}T00:00:00`).getDay()]}, ${fDate(ymd)}`;
// Days in typed text: "4" / "4 days" / "every 4 days" -> 4, "6 weeks" -> 42, "2 months" -> 60. null if no number.
const parseDays = (text) => {
  const m = String(text).toLowerCase().match(/(\d+(?:\.\d+)?)\s*(days|day|d|weeks|week|wks|wk|w|months|month|mo|m)?\b/);
  if (!m) return null;
  const unit = (m[2] || 'd')[0];
  const days = Math.round(Number(m[1]) * (unit === 'w' ? 7 : unit === 'm' ? 30 : 1));
  return days >= 1 && days <= 365 ? days : null;
};
const planDates = ({ repeat, span, start }, repeats = REPEATS) => {
  const step = repeats.find((r) => r[0] === repeat)?.[2];
  if (!step) return [start];
  const out = [];
  for (let k = 0; k < span; k += step) out.push(addDays(start, k));
  return out;
};
const customPlan = (dates) => ({ repeat: 'custom', span: 7, start: dates[0] || today(), dates });

function FollowUpPlanner({ plan, setPlan }) {
  const toast = useToast();
  const [extra, setExtra] = useState('');
  // Entries the clinic added to the Visit / For lists (saved in the database, shared by everyone).
  const [added, setAdded] = useState([]);
  useEffect(() => { api.get('/follow-up-options').then((r) => setAdded(r.data)).catch(() => {}); }, []);
  const repeats = useMemo(() => [...REPEATS, ...added.filter((o) => o.Kind === 'repeat' && !REPEATS.some((r) => r[2] === o.Days))
    .map((o) => [`every${o.Days}`, o.Label, o.Days, o.OptionId])].sort((a, b) => a[2] - b[2]), [added]);
  const spans = useMemo(() => [...SPANS, ...added.filter((o) => o.Kind === 'span' && !SPANS.some((s) => s[0] === o.Days))
    .map((o) => [o.Days, o.Label, o.OptionId])].sort((a, b) => a[0] - b[0]), [added]);
  const regen = (p) => setPlan({ ...p, dates: planDates(p, repeats) });

  // Add typed text as a new entry. A number of days already in the list just selects that entry.
  const addOption = async (kind, text) => {
    const days = parseDays(text);
    const list = kind === 'repeat' ? repeats : spans;
    const same = kind === 'repeat' ? list.find((r) => r[2] === days) : list.find((s) => s[0] === days);
    if (!same) {
      try {
        const { data } = await api.post('/follow-up-options', { Kind: kind, Label: text, Days: days });
        setAdded((cur) => [...cur.filter((o) => o.OptionId !== data.OptionId), data]);
        toast(`Added "${data.Label}" to the ${kind === 'repeat' ? 'Visit' : 'For'} list`);
        const key = kind === 'repeat' ? `every${data.Days}` : data.Days;
        const next = kind === 'repeat' ? { ...plan, repeat: key } : { ...plan, span: key };
        const withNew = kind === 'repeat' ? [...repeats, [key, data.Label, data.Days]] : repeats;
        setPlan({ ...next, dates: planDates(next, withNew) });
        return;
      } catch (e) { throw new Error(errMsg(e)); }
    }
    regen(kind === 'repeat' ? { ...plan, repeat: same[0] } : { ...plan, span: same[0] });
  };
  const removeOption = async (kind, o) => {
    if (!window.confirm(`Remove "${o.label}" from the ${kind === 'repeat' ? 'Visit' : 'For'} list?`)) return;
    try {
      await api.delete(`/follow-up-options/${o.id}`);
      setAdded((cur) => cur.filter((x) => x.OptionId !== o.id));
      // If it was the chosen one, fall back to a built-in choice.
      if (kind === 'repeat' && plan.repeat === o.value) regen({ ...plan, repeat: 'once' });
      if (kind === 'span' && plan.span === o.value) regen({ ...plan, span: 7 });
    } catch (e) { toast(errMsg(e), 'error'); }
  };
  // Rename an entry. The name carries its days, so a rename can change how often / how long.
  const renameOption = async (kind, o, text) => {
    const days = parseDays(text);
    if (!days) throw new Error(kind === 'repeat' ? repeatHint(text) : spanHint(text));
    const list = kind === 'repeat' ? repeats : spans;
    const taken = list.find((x) => (kind === 'repeat' ? x[2] : x[0]) === days && x[kind === 'repeat' ? 3 : 2] !== o.id);
    if (taken) throw new Error(`"${taken[1]}" already has ${days} day${days === 1 ? '' : 's'}`);
    let data;
    try { ({ data } = await api.put(`/follow-up-options/${o.id}`, { Label: text, Days: days })); } catch (e) { throw new Error(errMsg(e)); }
    const nextAdded = added.map((x) => (x.OptionId === o.id ? data : x));
    setAdded(nextAdded);
    // If it was the chosen one, keep it chosen under its new days.
    if (kind === 'repeat' && plan.repeat === o.value) {
      const key = `every${data.Days}`;
      const withNew = [...repeats.filter((x) => x[3] !== o.id), [key, data.Label, data.Days, data.OptionId]];
      setPlan({ ...plan, repeat: key, dates: planDates({ ...plan, repeat: key }, withNew) });
    }
    if (kind === 'span' && plan.span === o.value) regen({ ...plan, span: data.Days });
  };
  const repeatHint = (t) => (parseDays(t) ? '' : 'Include a number of days, e.g. "Every 4 days"');
  const spanHint = (t) => (parseDays(t) ? '' : 'Include a length, e.g. "10 days", "6 weeks" or "2 months"');
  const setDates = (dates) => setPlan({ ...plan, repeat: 'custom', dates: [...new Set(dates)].sort() });
  const repeating = !['once', 'custom'].includes(plan.repeat);
  const n = plan.dates.length;
  return (
    <div>
      {/* From, repeat, duration and add-a-date on one line; the scheduled dates follow below. */}
      <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
        <Field label="Follow-up From" className="col-span-2 sm:w-[150px]">
          <Input type="date" min={today()} value={plan.start}
            onChange={(e) => e.target.value && regen({ ...plan, start: e.target.value, repeat: plan.repeat === 'custom' ? 'once' : plan.repeat })} />
        </Field>
        <Field label="Visit" className="min-w-0 sm:w-[170px]">
          <CreatableSelect aria-label="Visit" value={plan.repeat} placeholder="Type or pick…"
            options={[...repeats.map(([v, l, , id]) => ({ value: v, label: l, custom: !!id, id })),
              ...(plan.repeat === 'custom' ? [{ value: 'custom', label: 'Custom dates' }] : [])]}
            onChange={(v) => v !== 'custom' && regen({ ...plan, repeat: v })}
            onAdd={(t) => addOption('repeat', t)} canAdd={repeatHint} onDelete={(o) => removeOption('repeat', o)} onEdit={(o, t) => renameOption('repeat', o, t)} />
        </Field>
        <Field label="For" className="min-w-0 sm:w-[140px]">
          <CreatableSelect aria-label="For" value={plan.span} disabled={!repeating} placeholder="Type or pick…"
            options={spans.map(([v, l, id]) => ({ value: v, label: l, custom: !!id, id }))}
            onChange={(v) => regen({ ...plan, span: Number(v) })}
            onAdd={(t) => addOption('span', t)} canAdd={spanHint} onDelete={(o) => removeOption('span', o)} onEdit={(o, t) => renameOption('span', o, t)} />
        </Field>
        <Field label="Add Date" className="col-span-2 sm:col-span-1">
          <div className="flex items-center gap-1.5">
            <Input type="date" min={today()} value={extra} onChange={(e) => setExtra(e.target.value)} className="min-w-0 flex-1 sm:!w-[150px] sm:flex-none" aria-label="Add a follow-up date" />
            <Button type="button" variant="secondary" icon={Plus} disabled={!extra} onClick={() => { setDates([...plan.dates, extra]); setExtra(''); }}>Add</Button>
          </div>
        </Field>
        <div className="col-span-2 text-xs text-ink-500 sm:pb-2">
          {n === 0 ? 'No follow-up' : `${n} follow-up ${n === 1 ? 'date' : 'dates'}${n > 1 ? ` · ${fDate(plan.dates[0])} to ${fDate(plan.dates[n - 1])}` : ''}`}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {plan.dates.map((d) => (
          <span key={d} className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 py-0.5 pl-2.5 pr-1 text-xs font-medium text-brand-800">
            {fDay(d)}
            <button type="button" aria-label={`Remove ${fDate(d)}`} onClick={() => setDates(plan.dates.filter((x) => x !== d))}
              className="grid h-4 w-4 place-items-center rounded-full text-brand-600 hover:bg-brand-200"><X size={11} /></button>
          </span>
        ))}
      </div>
    </div>
  );
}

function ExamineForm({ booking, onBack, onSaved }) {
  const toast = useToast();
  const [masters, setMasters] = useState([]);
  const [history, setHistory] = useState([]); // earlier visits of this patient, newest first
  const [showHistory, setShowHistory] = useState(false);
  const [moreInfo, setMoreInfo] = useState(false);
  const [f, setF] = useState({ AssessmentNotes: '', DoctorFee: booking.DoctorFee ?? '' });
  const [ad, setAd] = useState({}); // structured Assessment Notes (Visit.AssessmentData)
  const [plan, setPlan] = useState(() => { const p = { repeat: 'once', span: 7, start: today() }; return { ...p, dates: planDates(p) }; });
  const planTouched = useRef(false);
  const changePlan = (p) => { planTouched.current = true; setPlan(p); };
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  // How the selected treatments are shown: 'card' (side by side) or 'list' (one row each). Remembered per browser.
  const [itemView, setItemViewState] = useState(() => {
    try { return localStorage.getItem('examine.itemView') === 'list' ? 'list' : 'card'; } catch { return 'card'; }
  });
  const setItemView = (v) => { setItemViewState(v); try { localStorage.setItem('examine.itemView', v); } catch { /* ignore */ } };
  const [tab, setTab] = useState('chart'); // 'chart' | 'notes' | 'master' | 'treatment' (fees + follow-up) | 'summary'
  const [bodyNotes, setBodyNotes] = useState({});
  // An examined patient opens their saved assessment for editing; a waiting patient starts a new one.
  const editing = booking.Status === 'Examined';
  const [visitId, setVisitId] = useState(null);
  const [loadingVisit, setLoadingVisit] = useState(editing);
  const chartCount = Object.values(bodyNotes).filter((v) => v.text?.trim()).length;

  // Body chart findings are kept as one block inside the assessment notes, updated as they change.
  useEffect(() => { setF((cur) => ({ ...cur, AssessmentNotes: mergeBodyChart(cur.AssessmentNotes, bodyNotes) })); }, [bodyNotes]);

  useEffect(() => {
    api.get('/treatments').then((r) => setMasters(r.data));
    api.get('/visits', { params: { patientId: booking.PatientId } })
      .then((r) => {
        const earlier = r.data.filter((v) => v.BookingId !== booking.BookingId);
        const prev = earlier[0] || null; // the visit before this one
        setHistory(earlier);
        // A new assessment carries forward the dates still to come from the last visit's schedule.
        const remaining = (prev?.FollowUpDates || []).filter((d) => d > today());
        if (!editing && remaining.length && !planTouched.current) setPlan(customPlan(remaining));
      });
    if (editing) {
      api.get(`/visits/by-booking/${booking.BookingId}`).then(({ data: v }) => {
        setVisitId(v.VisitId);
        setF({ AssessmentNotes: v.AssessmentNotes || '', DoctorFee: v.DoctorFee ?? '' });
        setAd(v.AssessmentData || {});
        if (v.FollowUpDates?.length) setPlan(customPlan(v.FollowUpDates));
        setItems(v.treatments.map((t) => ({ TreatmentId: t.TreatmentId, TreatmentName: t.TreatmentName, Exercise: t.Exercise || '', Fee: t.Fee })));
        setBodyNotes(parseBodyChart(v.AssessmentNotes));
      }).catch((e) => toast(errMsg(e), 'error')).finally(() => setLoadingVisit(false));
    }
  }, [booking.PatientId, booking.BookingId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ticking a treatment adds it to the list below (fee from master, editable); unticking removes it.
  const toggleTreatment = (t) => setItems((cur) => (cur.some((x) => x.TreatmentId === t.TreatmentId)
    ? cur.filter((x) => x.TreatmentId !== t.TreatmentId)
    : [...cur, { TreatmentId: t.TreatmentId, TreatmentName: t.TreatmentName, Exercise: t.Exercise || '', Fee: t.Fee }]));
  const upd = (i, k, v) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const tFee = useMemo(() => items.reduce((s, x) => s + Number(x.Fee || 0), 0), [items]);

  const save = async () => {
    setBusy(true);
    try {
      if (visitId) {
        await api.put(`/visits/${visitId}`, { ...f, AssessmentData: cleanAssessment(ad), FollowUpDates: plan.dates, treatments: items });
        toast(`Assessment updated for ${booking.PatientName}`);
      } else {
        await api.post('/visits', { ...f, AssessmentData: cleanAssessment(ad), FollowUpDates: plan.dates, BookingId: booking.BookingId, PatientId: booking.PatientId, DoctorId: booking.DoctorId, treatments: items });
        toast(`Assessment saved for ${booking.PatientName}`);
      }
      onSaved();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  // Patient details. Wider screens: one line under the header. Phones: inside the header card,
  // ID, Name and Mobile in one row with the rest behind a toggle.
  const patientStrip = (inHeader) => (
    <div className={inHeader
      ? 'mb-2 grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2 rounded-lg border border-brand-100 bg-brand-50 py-1.5 pl-3 pr-1.5 text-sm leading-tight sm:hidden'
      : 'mb-3 hidden flex-wrap items-baseline gap-x-5 gap-y-1 rounded-lg border border-brand-200 bg-brand-50 px-4 py-1.5 text-sm leading-tight sm:flex'}>
        {[
          ['Patient ID', <span className="font-mono font-semibold text-brand-800">{booking.PatientCode}</span>],
          ['Name', <span className="font-medium">{booking.PatientName}</span>],
          ['Age / Gender', `${booking.Age ?? '—'}${booking.Gender ? ` / ${booking.Gender}` : ''}`],
          ['Mobile No', booking.MobileNo || '—'],
          ['Doctor', booking.DoctorName || '—'],
          ['Status', <Badge color={STATUS_COLOR[booking.Status]}>{booking.Status === 'Confirmed' ? 'Waiting' : booking.Status}</Badge>],
          ...(booking.Notes ? [['Reason', booking.Notes]] : []),
        ].map(([label, value]) => {
          const extra = !['Patient ID', 'Name', 'Mobile No'].includes(label);
          return (
          <div key={label} className={`min-w-0 ${label === 'Reason' ? 'col-span-4' : label === 'Status' ? 'col-span-2 sm:whitespace-nowrap' : 'sm:whitespace-nowrap'} ${extra ? `order-1 sm:order-none ${moreInfo ? '' : 'hidden sm:block'}` : ''}`}>
            <span className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400 sm:inline sm:text-[11px] sm:font-normal sm:normal-case sm:tracking-normal sm:text-ink-500">{label}<span className="hidden sm:inline">: </span></span>
            <span className={`mt-0.5 block font-medium text-ink-900 sm:mt-0 sm:inline sm:font-normal ${label === 'Reason' ? '' : 'truncate'}`}>{value}</span>
          </div>
          );
        })}
        <button type="button" onClick={() => setMoreInfo((v) => !v)} aria-expanded={moreInfo}
          aria-label={moreInfo ? 'Hide patient details' : 'Show more patient details'}
          className="grid h-7 w-7 place-items-center rounded-full text-brand-700 hover:bg-brand-100 sm:hidden">
          <ChevronDown size={18} className={`transition-transform ${moreInfo ? 'rotate-180' : ''}`} />
        </button>
    </div>
  );

  return (
    <div className="form-compact w-full">
      <PageHeader inlineActions title={editing ? 'Edit Patient Assessment' : 'Patient Assessment'} actions={(
        // Phones: compact icon buttons beside the title. Wider screens: full labels.
        <div className="flex gap-1.5 sm:flex-wrap sm:gap-2">
          <Button variant="secondary" className="max-sm:!gap-1 max-sm:!px-2 [&>svg]:shrink-0" icon={History} disabled={history.length === 0} onClick={() => setShowHistory(true)}
            aria-label="Patient History" title={history.length ? 'Earlier visits of this patient' : 'First visit — no history yet'}>
            <span className="sm:hidden">{history.length > 0 && history.length}</span>
            <span className="hidden sm:inline">Patient History{history.length > 0 && ` (${history.length})`}</span>
          </Button>
          <Button variant="secondary" className="max-sm:!px-2 [&>svg]:shrink-0" icon={ArrowLeft} onClick={onBack} aria-label="Back to list" title="Back to list">
            <span className="hidden sm:inline">Back to list</span>
          </Button>
        </div>
      )}>
        {/* Phones: the patient strip sits inside this header card. */}
        {patientStrip(true)}
      </PageHeader>
      <Modal open={showHistory} width="max-w-4xl" onClose={() => setShowHistory(false)}
        title={`Patient History — ${booking.PatientName} (${booking.PatientCode}) · ${history.length} earlier ${history.length === 1 ? 'visit' : 'visits'}`}>
        <PatientImageNotes patientId={booking.PatientId} />
        <VisitTimeline visits={history} />
      </Modal>
      {patientStrip(false)}
      <Card>
        {loadingVisit && <div className="mb-3 text-xs text-ink-500">Loading the saved assessment…</div>}
        {/* One tab strip: body chart, notes, treatment & fees, follow-up. */}
        <div>
          {/* Tabs stay on one line; on a phone the strip scrolls sideways instead of stacking. */}
          {/* Phones: all five tabs visible as a grid of buttons, two per row. Wider screens: one underlined tab strip. */}
          <div role="tablist" aria-label="Assessment" className="mb-3 sm:border-b sm:border-ink-200">
            <div className="grid grid-cols-5 gap-1 rounded-xl bg-ink-100/70 p-1 sm:flex sm:gap-1 sm:rounded-none sm:bg-transparent sm:p-0">
              {[
                ['chart', 'Body Chart', 'Chart', SkeletonIcon, chartCount],
                ['notes', 'Assessment Notes', 'Notes', FileText, assessmentCount(ad)],
                ['master', 'Exercise / Modality', 'Exercise', Layers, 0],
                ['treatment', 'Fees & Follow-up', 'Fees', CalendarDays, plan.dates.length],
                ['summary', 'Patient Summary', 'Summary', UserRound, 0],
              ].map(([id, label, short, Icon, count]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} title={label}
                  className={`relative flex min-w-0 flex-col items-center gap-0.5 rounded-lg px-0.5 py-1.5 text-center font-semibold leading-tight transition-colors sm:-mb-px sm:shrink-0 sm:flex-row sm:gap-1.5 sm:whitespace-nowrap sm:rounded-none sm:border-b-2 sm:px-3 sm:py-1.5 sm:text-left sm:text-sm ${tab === id
                    ? 'bg-white text-brand-700 shadow-sm sm:border-brand-600 sm:bg-transparent sm:shadow-none'
                    : 'text-ink-500 hover:text-ink-800 sm:border-transparent'}`}>
                  {Icon && <Icon size={16} className="shrink-0" />}
                  <span className="w-full truncate text-[10px] sm:hidden">{short}</span>
                  <span className="hidden min-w-0 sm:inline">{label}</span>
                  {count > 0 && <span className="absolute right-1 top-1 shrink-0 rounded-full bg-brand-600 px-1 text-[9px] leading-[14px] text-white sm:static sm:px-1.5 sm:text-[10px] sm:leading-4">{count}</span>}
                </button>
              ))}
            </div>
          </div>

          {tab === 'summary' && (
            <VisitSummary booking={booking} notes={f.AssessmentNotes} assessment={ad} items={items} doctorFee={f.DoctorFee}
              dates={plan.dates} onEdit={setTab} />
          )}
          {tab === 'chart' && <BodyChartPanel notes={bodyNotes} setNotes={setBodyNotes} gender={booking.Gender} onDone={() => setTab('notes')} />}
          {tab === 'notes' && (
            <>
              <AssessmentForm data={ad} setData={setAd} />
              <label htmlFor="assessment-notes" className="label mt-3">Other Notes</label>
              <Textarea id="assessment-notes" rows={4} value={f.AssessmentNotes} onChange={(e) => setF({ ...f, AssessmentNotes: e.target.value })}
                placeholder="Pain scale, diagnosis, plan, anything else…" />
            </>
          )}
          {/* Kept mounted so the chosen type and title stay when switching tabs. */}
          <div className={tab === 'master' ? '' : 'hidden'}><MasterDetailViewer patientId={booking.PatientId} patientName={booking.PatientName} mobileNo={booking.MobileNo} /></div>
          {tab === 'treatment' && (
            <>
              <div className="grid items-end gap-x-4 gap-y-3 md:grid-cols-[minmax(0,1fr)_150px_auto]">
                <div><span className="label">Treatment / Exercise</span>
                  <TreatmentMultiSelect masters={masters} selected={items.map((x) => x.TreatmentId)} onToggle={toggleTreatment} onClear={() => setItems([])} />
                </div>
                <Field label="Consultation Fee (₹)" className="md:whitespace-nowrap"><Input type="number" min="0" value={f.DoctorFee} onChange={(e) => setF({ ...f, DoctorFee: e.target.value })} /></Field>
                {/* Phones: Doctor and Treatment side by side with the Total on its own line below; wider screens: one line. */}
                <div className="grid min-h-[30px] grid-cols-2 items-center gap-x-3 gap-y-1 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs text-teal-900 md:flex md:whitespace-nowrap md:py-1">
                  <span><span className="text-teal-700">Doctor </span>{money(f.DoctorFee)}</span>
                  <span className="text-right md:text-left"><span className="text-teal-700">Treatment </span>{money(tFee)}</span>
                  <span className="col-span-2 flex justify-between border-t border-teal-200 pt-1 text-sm font-semibold text-teal-800 md:block md:border-l md:border-t-0 md:pl-3 md:pt-0">
                    <span>Total</span> <span>{money(Number(f.DoctorFee || 0) + tFee)}</span>
                  </span>
                </div>
              </div>
              {items.length > 0 && (
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-500">Selected treatments ({items.length})</span>
                  <div className="inline-flex rounded-lg border border-ink-200 bg-white p-0.5" role="group" aria-label="Treatment view">
                    {[['card', 'Card view', LayoutGrid], ['list', 'List view', List]].map(([v, label, Icon]) => (
                      <button key={v} type="button" aria-pressed={itemView === v} title={label} onClick={() => setItemView(v)}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${itemView === v ? 'bg-brand-600 text-white' : 'text-ink-500 hover:bg-ink-50 hover:text-ink-800'}`}>
                        <Icon size={14} /> {v === 'card' ? 'Cards' : 'List'}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {items.length > 0 && itemView === 'list' && (
                // One row per treatment: name, exercise, fee, remove.
                <div className="mt-2 overflow-x-auto rounded-lg border border-ink-200 bg-white">
                  <table className="w-full text-sm">
                    <thead className="bg-ink-50 text-left text-xs text-ink-500">
                      <tr>
                        <th className="w-10 px-2 py-1.5 font-semibold">#</th>
                        <th className="px-2 py-1.5 font-semibold">Treatment</th>
                        <th className="px-2 py-1.5 font-semibold">Exercise / instructions</th>
                        <th className="w-[100px] px-2 py-1.5 font-semibold">Fee (₹)</th>
                        <th className="w-10 px-2 py-1.5"><span className="sr-only">Remove</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((x, i) => (
                        <tr key={x.TreatmentId ?? i} className="border-t border-ink-100">
                          <td className="px-2 py-1 text-ink-400">{i + 1}</td>
                          <td className="max-w-[220px] truncate px-2 py-1 font-semibold text-ink-800" title={x.TreatmentName}>{x.TreatmentName}</td>
                          <td className="min-w-[200px] px-2 py-1">
                            <Input value={x.Exercise} onChange={(e) => upd(i, 'Exercise', e.target.value)} placeholder="Exercise / instructions" aria-label={`${x.TreatmentName} exercise`} />
                          </td>
                          <td className="px-2 py-1">
                            <Input type="number" min="0" value={x.Fee} onChange={(e) => upd(i, 'Fee', e.target.value)} className="!w-[88px]" aria-label={`${x.TreatmentName} fee (₹)`} />
                          </td>
                          <td className="px-2 py-1">
                            <button type="button" aria-label={`Remove ${x.TreatmentName}`} onClick={() => setItems(items.filter((_, j) => j !== i))}
                              className="grid h-6 w-6 place-items-center rounded text-ink-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-ink-200 bg-ink-50 text-sm">
                        <td colSpan={3} className="px-2 py-1.5 text-right font-semibold text-ink-600">Treatment total</td>
                        <td colSpan={2} className="px-2 py-1.5 font-semibold text-ink-800">{money(tFee)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              {items.length > 0 && itemView === 'card' && (
                // Selected treatments side by side on one line: a small card each (name, exercise, fee, remove).
                // As many as fit go on a line; more wrap to the next.
                <div className="mt-2 grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(230px,1fr))]">
                  {items.map((x, i) => (
                    <div key={x.TreatmentId ?? i} className="rounded-lg border border-ink-200 bg-white p-2">
                      <div className="mb-1 flex items-center justify-between gap-1">
                        <span className="truncate text-sm font-semibold text-ink-800" title={x.TreatmentName}>{x.TreatmentName}</span>
                        <button type="button" aria-label={`Remove ${x.TreatmentName}`} onClick={() => setItems(items.filter((_, j) => j !== i))}
                          className="grid h-6 w-6 shrink-0 place-items-center rounded text-ink-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
                      </div>
                      <div className="flex gap-1.5">
                        <Input value={x.Exercise} onChange={(e) => upd(i, 'Exercise', e.target.value)} placeholder="Exercise / instructions" aria-label={`${x.TreatmentName} exercise`} />
                        <Input type="number" min="0" value={x.Fee} onChange={(e) => upd(i, 'Fee', e.target.value)} className="!w-[80px] shrink-0" aria-label={`${x.TreatmentName} fee (₹)`} title="Fee (₹)" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {/* Follow-up lives in the same tab as the fees. */}
              <div className="mt-4 border-t border-ink-100 pt-3">
                <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-ink-700">
                  <CalendarDays size={15} className="text-brand-600" /> Follow-up
                  {plan.dates.length > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[10px] leading-4 text-white">{plan.dates.length}</span>}
                </h4>
                <FollowUpPlanner plan={plan} setPlan={changePlan} />
              </div>
            </>
          )}
        </div>

      </Card>
      {/* One Save for the whole assessment, below the tabs, so it works from any tab. */}
      <div className="mt-4 flex justify-end">
        <Button icon={Save} loading={busy} disabled={loadingVisit} onClick={save}>{editing ? 'Update Assessment' : 'Save Assessment'}</Button>
      </div>
    </div>
  );
}

export default function ExamineQueue() {
  const [date, setDate] = useState(today());
  const [status, setStatus] = useState('open'); // 'open' = waiting + examined
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState(null);

  const load = () => {
    setLoading(true);
    api.get('/bookings', { params: { from: date, to: date, status: status === 'open' ? '' : status } })
      .then((r) => setRows(r.data.filter((b) => (status === 'open' ? ['Confirmed', 'Examined'].includes(b.Status) : b.Status !== 'Cancelled')).reverse()))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  if (sel) return <ExamineForm booking={sel} onBack={() => setSel(null)} onSaved={() => { setSel(null); load(); }} />;

  return (
    <div>
      <PageHeader title="Consultation Queue" subtitle="Select a waiting patient to record the assessment, or an examined patient to edit it" />
      <Card className="mb-4">
        <form onSubmit={(e) => { e.preventDefault(); load(); }} className="filter-form grid items-end gap-3 sm:grid-cols-[170px_170px_auto]">
          <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="open">Waiting + Examined</option><option value="Confirmed">Waiting</option><option value="Examined">Examined</option><option value="Billed">Billed</option><option value="">All</option>
            </Select>
          </Field>
          <Button type="submit" icon={Search}>Show</Button>
        </form>
      </Card>
      <Table keyField="BookingId" rows={rows} loading={loading} empty="No patients for this date"
        onRowClick={(r) => ['Confirmed', 'Examined'].includes(r.Status) && setSel(r)}
        columns={[
          { label: 'Token', render: (r, i) => <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-100 text-xs font-semibold text-brand-800">{i + 1}</span> },
          { label: 'Patient ID', render: (r) => <span className="font-mono text-brand-700">{r.PatientCode}</span> },
          { label: 'Patient Name', key: 'PatientName' },
          { label: 'Mobile No', key: 'MobileNo' },
          { label: 'Confirm Time', render: (r) => fTime(r.ConfirmTime) },
          { label: 'Type', key: 'BookingType' },
          { label: 'Doctor', key: 'DoctorName' },
          { label: 'Status', render: (r) => <Badge color={STATUS_COLOR[r.Status]}>{r.Status === 'Confirmed' ? 'Waiting' : r.Status}</Badge> },
          { label: '', className: 'text-right', render: (r) => (r.Status === 'Confirmed' ? <span className="text-xs font-medium text-brand-700">Examine →</span>
            : r.Status === 'Examined' ? <span className="text-xs font-medium text-teal-700">Edit →</span> : null) },
        ]} />
    </div>
  );
}
