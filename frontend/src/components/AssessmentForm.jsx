import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Eye, Hand, Stethoscope, FlaskConical, X, ChevronUp, ChevronDown } from 'lucide-react';
import api, { errMsg } from '../lib/api';
import CreatableSelect from './CreatableSelect';
import { Input, Textarea, useToast } from './ui';

// The structured Assessment Notes of one visit, saved as Visit.AssessmentData (a flat object of these keys).
// Field types: text = text area, list = the clinic's own drop-down (add / rename / delete entries),
// choice = radio buttons, power = Muscle Power per limb,
// tests = several entries of an editable list, each with its own result: [{ test, result }].
const NORMAL = ['Normal', 'Abnormal'];
const PRESENT = ['Present', 'Absent'];
const POSITIVE = ['Positive', 'Negative'];
export const LIMBS = [['mpRtUpper', '(Rt) Upper limb'], ['mpLtUpper', '(Lt) Upper limb'], ['mpRtLower', '(Rt) Lower limb'], ['mpLtLower', '(Lt) Lower limb']];

export const ASSESSMENT_SECTIONS = [
  { id: 'history', short: 'History', title: 'History & Complaints', icon: ClipboardList, cols: 'lg:grid-cols-3', fields: [
    { key: 'presentHistory', label: 'Present Medical History', type: 'text' },
    { key: 'pastHistory', label: 'Past Medical History', type: 'text' },
    { key: 'chiefComplaints', label: 'Chief Complaints', type: 'text' },
  ] },
  { id: 'observation', short: 'Observe', title: 'Observation', icon: Eye, cols: 'sm:grid-cols-2 xl:grid-cols-3', fields: [
    { key: 'build', label: 'Build', type: 'list' },
    { key: 'posture', label: 'Posture', type: 'choice', options: NORMAL },
    { key: 'gait', label: 'Gait', type: 'choice', options: NORMAL },
    { key: 'deformity', label: 'Deformity', type: 'list' },
    { key: 'swelling', label: 'Swelling', type: 'choice', options: PRESENT },
  ] },
  { id: 'palpation', short: 'Palpate', title: 'Palpation', icon: Hand, cols: 'sm:grid-cols-2 xl:grid-cols-3', fields: [
    { key: 'muscleTone', label: 'Muscle Tone', type: 'list' },
    { key: 'palpationSwelling', label: 'Swelling', type: 'list' },
    { key: 'tenderness', label: 'Tenderness', type: 'list' },
    { key: 'crepitus', label: 'Crepitus', type: 'list' },
    { key: 'endFeel', label: 'End Feel', type: 'list' },
  ] },
  { id: 'examination', short: 'Exam', title: 'Examination', icon: Stethoscope, cols: 'lg:grid-cols-[200px_minmax(0,1fr)]', fields: [
    { key: 'spasm', label: 'Spasm', type: 'choice', options: PRESENT },
    { key: 'rom', label: 'ROM (Range of Motion)', type: 'text' },
    { key: 'musclePower', label: 'Muscle Power', type: 'power', wide: true },
  ] },
  { id: 'special', short: 'Tests', title: 'Special Tests', icon: FlaskConical, cols: 'grid-cols-1', fields: [
    { key: 'specialTests', label: 'Tests', type: 'tests' },
  ] },
];

// SLR reads Positive / Negative; every other test (the clinic's own included) Present / Absent.
const testResults = (name) => (name === 'SLR' ? POSITIVE : PRESENT);
// Visits saved before the Tests list kept each test under its own key.
const OLD_TESTS = [['slr', 'SLR'], ['faber', "FABER's Test"], ['speed', 'Speed Test'], ['apprehension', 'Apprehension'], ['emptyCan', 'Empty Can Test']];
export const testsOf = (d) => {
  if (!d) return [];
  if (Array.isArray(d.specialTests)) return d.specialTests.filter((t) => t && filled(t.test));
  return OLD_TESTS.filter(([k]) => filled(d[k])).map(([k, test]) => ({ test, result: d[k] }));
};

const filled = (v) => v !== undefined && v !== null && String(v).trim() !== '';
const fieldCount = (f, d) => {
  if (f.type === 'power') return LIMBS.some(([k]) => filled(d[k])) ? 1 : 0;
  if (f.type === 'tests') return testsOf(d).length;
  return filled(d[f.key]) ? 1 : 0;
};
const sectionCount = (s, d) => s.fields.reduce((n, f) => n + fieldCount(f, d), 0);
export const assessmentCount = (d) => (d ? ASSESSMENT_SECTIONS.reduce((n, s) => n + sectionCount(s, d), 0) : 0);
// Drop empty values so an untouched form saves nothing.
export const cleanAssessment = (d) => {
  const out = {};
  Object.entries(d || {}).forEach(([k, v]) => {
    if (Array.isArray(v)) {
      const rows = v.filter((t) => t && filled(t.test)).map((t) => ({ test: String(t.test).trim(), result: filled(t.result) ? String(t.result).trim() : '' }));
      if (rows.length) out[k] = rows;
    } else if (filled(v)) out[k] = String(v).trim();
  });
  return out;
};

// Radio buttons drawn as a small segmented control. Clicking the chosen one again clears it.
function Choice({ label, value, options, onChange, hideLabel }) {
  return (
    <div>
      {!hideLabel && <span className="label">{label}</span>}
      <div role="radiogroup" aria-label={label} className="input flex items-stretch gap-0.5 !p-0.5">
        {options.map((o) => {
          const on = value === o;
          return (
            <button key={o} type="button" role="radio" aria-checked={on} onClick={() => onChange(on ? '' : o)}
              className={`flex min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md px-1 py-0 font-medium sm:gap-1.5 sm:px-2 transition-colors ${on ? 'bg-brand-600 text-white' : 'text-ink-600 hover:bg-ink-50'}`}>
              <span className={`grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${on ? 'border-white' : 'border-ink-300'}`}>
                {on && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
              </span>
              {o}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// The clinic's drop-down lists, shared by everyone: { field: [{ OptionId, Label }] }.
function useAssessmentOptions() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  useEffect(() => { api.get('/assessment-options').then((r) => setRows(r.data)).catch((e) => toast(errMsg(e), 'error')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const byField = useMemo(() => rows.reduce((m, o) => { (m[o.Field] ||= []).push(o); return m; }, {}), [rows]);
  const add = async (field, label) => {
    try {
      const { data } = await api.post('/assessment-options', { Field: field, Label: label });
      setRows((cur) => (cur.some((o) => o.OptionId === data.OptionId) ? cur : [...cur, data]));
      return data;
    } catch (e) { throw new Error(errMsg(e)); }
  };
  const rename = async (id, label) => {
    try {
      const { data } = await api.put(`/assessment-options/${id}`, { Label: label });
      setRows((cur) => cur.map((o) => (o.OptionId === id ? data : o)));
      return data;
    } catch (e) { throw new Error(errMsg(e)); }
  };
  const remove = async (id) => {
    await api.delete(`/assessment-options/${id}`);
    setRows((cur) => cur.filter((o) => o.OptionId !== id));
  };
  return { byField, add, rename, remove };
}

const NAV_BTN = 'grid h-8 w-8 place-items-center rounded-full bg-brand-600 text-white shadow-sm transition hover:bg-brand-700 hover:shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:bg-ink-100 disabled:text-ink-300 disabled:shadow-none';

export default function AssessmentForm({ data, setData }) {
  const toast = useToast();
  const opts = useAssessmentOptions();
  const [tab, setTab] = useState(ASSESSMENT_SECTIONS[0].id);
  const set = (k, v) => setData((cur) => ({ ...cur, [k]: v }));
  // Setting the tests also drops the older one-key-per-test values, now carried in the list.
  const setTests = (next) => setData((cur) => {
    const rest = { ...cur };
    OLD_TESTS.forEach(([k]) => delete rest[k]);
    return { ...rest, specialTests: typeof next === 'function' ? next(testsOf(cur)) : next };
  });

  const renderField = (f) => {
    if (f.type === 'text') {
      return (
        <label key={f.key} className="block">
          <span className="label">{f.label}</span>
          <Textarea rows={3} value={data[f.key] || ''} onChange={(e) => set(f.key, e.target.value)} />
        </label>
      );
    }
    if (f.type === 'choice') return <Choice key={f.key} label={f.label} value={data[f.key] || ''} options={f.options} onChange={(v) => set(f.key, v)} />;
    if (f.type === 'power') {
      return (
        <div key={f.key} className={f.wide ? 'lg:col-span-2' : ''}>
          <span className="label">{f.label}</span>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {LIMBS.map(([k, l]) => (
              <label key={k} className="block">
                <span className="mb-0.5 block text-11 text-ink-500">{l}</span>
                <Input value={data[k] || ''} onChange={(e) => set(k, e.target.value)} placeholder="e.g. 4/5" />
              </label>
            ))}
          </div>
        </div>
      );
    }
    if (f.type === 'tests') {
      const tests = testsOf(data);
      const names = tests.map((t) => t.test);
      const options = (opts.byField[f.key] || []).map((o) => ({ value: o.Label, label: o.Label, custom: true, id: o.OptionId }));
      names.forEach((n) => { if (!options.some((o) => o.value === n)) options.push({ value: n, label: n }); });
      return (
        <div key={f.key} className="grid items-start gap-x-4 gap-y-3 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
          <div className="min-w-0">
            <span className="label">{f.label}</span>
            <CreatableSelect multiple aria-label={f.label} value={names} options={options} placeholder="Pick one or more tests…" allowClear
              onChange={(next) => setTests((cur) => next.map((n) => cur.find((t) => t.test === n) || { test: n, result: '' }))}
              onAdd={async (t) => {
                const o = await opts.add(f.key, t);
                setTests((cur) => (cur.some((x) => x.test === o.Label) ? cur : [...cur, { test: o.Label, result: '' }]));
                toast(`Added "${o.Label}" to ${f.label}`);
              }}
              onEdit={async (o, t) => {
                const n = await opts.rename(o.id, t);
                if (names.includes(o.label)) setTests((cur) => cur.map((x) => (x.test === o.label ? { ...x, test: n.Label } : x)));
              }}
              onDelete={async (o) => {
                if (!window.confirm(`Remove "${o.label}" from the ${f.label} list?`)) return;
                try {
                  await opts.remove(o.id);
                  if (names.includes(o.label)) setTests((cur) => cur.filter((x) => x.test !== o.label));
                } catch (e) { toast(errMsg(e), 'error'); }
              }} />
          </div>
          {tests.length > 0 && (
            <div className="min-w-0">
              <span className="label">Results</span>
              {/* Two columns of tests; each: name, its result, then × to take it off. */}
              <div className="grid gap-x-6 gap-y-1.5 2xl:grid-cols-2">
                {tests.map((t) => (
                  <div key={t.test} className="grid grid-cols-[minmax(0,1fr)_minmax(0,10.5rem)_1.25rem] items-center gap-1.5 sm:grid-cols-[minmax(0,9rem)_minmax(0,14rem)_1.25rem] sm:gap-2">
                    <span className="truncate text-sm font-medium text-ink-800" title={t.test}>{t.test}</span>
                    <Choice hideLabel label={t.test} value={t.result || ''} options={testResults(t.test)}
                      onChange={(v) => setTests((cur) => cur.map((x) => (x.test === t.test ? { ...x, result: v } : x)))} />
                    <button type="button" aria-label={`Remove ${t.test}`} title="Remove this test"
                      onClick={() => setTests((cur) => cur.filter((x) => x.test !== t.test))}
                      className="grid h-5 w-5 place-items-center rounded text-ink-400 hover:bg-red-50 hover:text-red-600">
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }
    // list: the stored value is the chosen text, so a later rename / delete leaves saved visits as they were.
    const list = opts.byField[f.key] || [];
    const cur = data[f.key] || '';
    const options = list.map((o) => ({ value: o.Label, label: o.Label, custom: true, id: o.OptionId }));
    if (cur && !options.some((o) => o.value === cur)) options.unshift({ value: cur, label: cur });
    return (
      <div key={f.key}>
        <span className="label">{f.label}</span>
        <CreatableSelect aria-label={f.label} value={cur} options={options} placeholder="Type or pick…" allowClear
          onChange={(v) => set(f.key, v)}
          onAdd={async (t) => { const o = await opts.add(f.key, t); set(f.key, o.Label); toast(`Added "${o.Label}" to ${f.label}`); }}
          onEdit={async (o, t) => { const n = await opts.rename(o.id, t); if (cur === o.label) set(f.key, n.Label); }}
          onDelete={async (o) => {
            if (!window.confirm(`Remove "${o.label}" from the ${f.label} list?`)) return;
            try { await opts.remove(o.id); if (cur === o.label) set(f.key, ''); } catch (e) { toast(errMsg(e), 'error'); }
          }} />
      </div>
    );
  };

  // One section at a time: tabs down the left (across the top on phones), its fields on the right.
  const s = ASSESSMENT_SECTIONS.find((x) => x.id === tab) || ASSESSMENT_SECTIONS[0];
  const at = ASSESSMENT_SECTIONS.indexOf(s);
  const last = ASSESSMENT_SECTIONS.length - 1;
  const onTabKey = (e) => {
    const i = ASSESSMENT_SECTIONS.findIndex((x) => x.id === s.id);
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = ASSESSMENT_SECTIONS[(i + step + ASSESSMENT_SECTIONS.length) % ASSESSMENT_SECTIONS.length];
    setTab(next.id);
    e.currentTarget.parentElement.querySelector(`[data-tab="${next.id}"]`)?.focus();
  };
  return (
    <div className="flex flex-col rounded-lg border border-ink-200 md:flex-row">
      <div role="tablist" aria-label="Assessment sections" aria-orientation="vertical"
        className="grid shrink-0 grid-cols-5 gap-1 border-b border-ink-200 bg-ink-50/60 p-1 sm:flex sm:overflow-x-auto sm:p-1.5 md:w-52 md:flex-col md:overflow-visible md:border-b-0 md:border-r md:rounded-l-lg">
        {ASSESSMENT_SECTIONS.map((x) => {
          const n = sectionCount(x, data);
          const on = x.id === s.id;
          return (
            <button key={x.id} type="button" role="tab" data-tab={x.id} aria-selected={on} aria-controls={`assess-${x.id}`}
              tabIndex={on ? 0 : -1} onClick={() => setTab(x.id)} onKeyDown={onTabKey}
              title={x.title}
              className={`relative flex min-w-0 flex-col items-center gap-0.5 rounded-md px-0.5 py-1.5 text-center font-medium transition-colors sm:shrink-0 sm:flex-row sm:gap-2 sm:whitespace-nowrap sm:px-2.5 sm:py-2 sm:text-left sm:text-sm ${on ? 'bg-brand-600 text-white shadow-sm' : 'text-ink-700 hover:bg-brand-50 hover:text-brand-800'}`}>
              <x.icon size={15} className="shrink-0" />
              <span className="w-full truncate text-[10px] sm:hidden">{x.short}</span>
              <span className="hidden flex-1 sm:inline">{x.title}</span>
              {n > 0 && <span className={`absolute right-0.5 top-0.5 rounded-full px-1 text-[9px] leading-[14px] sm:static sm:px-1.5 sm:text-[10px] sm:leading-4 ${on ? 'bg-white text-brand-700' : 'bg-brand-600 text-white'}`}>{n}</span>}
            </button>
          );
        })}
      </div>
      <section id={`assess-${s.id}`} role="tabpanel" aria-label={s.title} className="min-w-0 flex-1">
        <h4 className="flex items-center gap-1.5 border-b border-ink-200 bg-brand-50 px-3 py-1.5 text-sm font-semibold text-brand-800">
          <s.icon size={15} /> {s.title}
        </h4>
        <div className={`grid items-start gap-x-4 gap-y-3 p-3 ${s.cols}`}>{s.fields.map(renderField)}</div>
      </section>
      {/* Previous / next section: round arrows with a dot per section between them, down the right edge. */}
      <div className="flex shrink-0 items-center justify-center gap-3 border-t border-ink-200 bg-gradient-to-b from-brand-50/70 to-white p-2 md:w-12 md:flex-col md:justify-between md:rounded-r-lg md:border-l md:border-t-0 md:py-3">
        <button type="button" aria-label="Previous section" title={at > 0 ? `Previous: ${ASSESSMENT_SECTIONS[at - 1].title}` : ''} disabled={at === 0}
          onClick={() => setTab(ASSESSMENT_SECTIONS[at - 1].id)} className={NAV_BTN}>
          <ChevronUp size={17} strokeWidth={2.5} />
        </button>
        <div className="flex items-center gap-2 md:flex-col">
          <div className="flex items-center gap-1.5 md:flex-col">
            {ASSESSMENT_SECTIONS.map((x, i) => (
              <button key={x.id} type="button" aria-label={`Go to ${x.title}`} title={x.title} onClick={() => setTab(x.id)}
                className={`rounded-full transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${i === at ? 'h-1.5 w-5 bg-brand-600 md:h-5 md:w-1.5' : 'h-1.5 w-1.5 bg-ink-300 hover:bg-brand-400'}`} />
            ))}
          </div>
          <span className="text-[10px] font-semibold tabular-nums text-brand-700">{at + 1}/{last + 1}</span>
        </div>
        <button type="button" aria-label="Next section" title={at < last ? `Next: ${ASSESSMENT_SECTIONS[at + 1].title}` : ''} disabled={at === last}
          onClick={() => setTab(ASSESSMENT_SECTIONS[at + 1].id)} className={NAV_BTN}>
          <ChevronDown size={17} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
}

// Typed text with its blank lines and stray spaces tidied, so it lines up under its label.
const tidy = (v) => String(v).split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const RESULT_TONE = { Positive: 'bg-red-50 text-red-700 ring-red-200', Present: 'bg-amber-50 text-amber-800 ring-amber-200', Negative: 'bg-emerald-50 text-emerald-700 ring-emerald-200', Absent: 'bg-emerald-50 text-emerald-700 ring-emerald-200' };
const Result = ({ v }) => (filled(v)
  ? <span className={`inline-block rounded-full px-2 py-px text-11 font-semibold ring-1 ring-inset ${RESULT_TONE[v] || 'bg-ink-50 text-ink-700 ring-ink-200'}`}>{v}</span>
  : <span className="text-ink-400">—</span>);

// Read-only view (Patient History, Patient Summary, the printed summary): only what was filled in,
// one card per section with labels in one column and values in the next, so everything lines up.
export function AssessmentSummary({ data }) {
  if (!data || assessmentCount(data) === 0) return null;
  const value = (f) => {
    if (f.type === 'power') {
      return (
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 print:grid-cols-2">
          {LIMBS.map(([k, l]) => (
            <div key={k} className="rounded-md border border-ink-200 px-2 py-1 text-center">
              <div className="text-[10px] uppercase tracking-wide text-ink-500">{l}</div>
              <div className="font-semibold text-ink-900">{filled(data[k]) ? data[k] : '—'}</div>
            </div>
          ))}
        </div>
      );
    }
    if (f.type === 'tests') {
      return (
        <table className="w-full text-13">
          <tbody>
            {testsOf(data).map((t) => (
              <tr key={t.test} className="border-b border-ink-100 last:border-0">
                <td className="py-1 pr-3 text-ink-800">{t.test}</td>
                <td className="w-24 py-1 text-right"><Result v={t.result} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    if (f.type === 'choice') return <Result v={data[f.key]} />;
    return <span className="whitespace-pre-wrap text-ink-900">{tidy(data[f.key])}</span>;
  };
  return (
    <div className="grid items-start gap-3 md:grid-cols-2 print:grid-cols-2 print:gap-2">
      {ASSESSMENT_SECTIONS.map((s) => {
        const rows = s.fields.filter((f) => fieldCount(f, data) > 0);
        if (!rows.length) return null;
        return (
          <div key={s.id} className="min-w-0 break-inside-avoid overflow-hidden rounded-lg border border-ink-200">
            <div className="flex items-center gap-1.5 border-b border-ink-200 bg-ink-50 px-3 py-1 text-11 font-bold uppercase tracking-wider text-brand-800">
              <s.icon size={13} className="shrink-0" /> {s.title}
            </div>
            <dl className="divide-y divide-ink-100 text-13">
              {rows.map((f) => (
                <div key={f.key} className={`grid gap-x-3 gap-y-1 px-3 py-1.5 ${f.type === 'power' || f.type === 'tests' ? '' : 'grid-cols-[minmax(7rem,38%)_minmax(0,1fr)]'}`}>
                  {f.type !== 'tests' && <dt className="font-medium text-ink-500">{f.label}</dt>}
                  <dd className="min-w-0">{value(f)}</dd>
                </div>
              ))}
            </dl>
          </div>
        );
      })}
    </div>
  );
}
