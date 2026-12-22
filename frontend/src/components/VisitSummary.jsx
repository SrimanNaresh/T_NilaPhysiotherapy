import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ClipboardList, FileText, Pencil, Printer, Stethoscope, Wallet } from 'lucide-react';
import api from '../lib/api';
import { useAuth } from '../lib/auth';
import { fDate, money, today } from '../lib/fmt';
import { Button } from './ui';
import { AssessmentSummary, assessmentCount } from './AssessmentForm';
import { SkeletonIcon, splitBodyChart } from './BodyChart';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fDay = (ymd) => `${WEEKDAYS[new Date(`${ymd}T00:00:00`).getDay()]}, ${fDate(ymd)}`;
const tidy = (v) => String(v || '').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');

// The clinic's details as on its printed letterhead; Clinic Profile values are used when filled in.
const LETTERHEAD = {
  ClinicName: 'Nila Physiotherapy Clinic',
  DoctorName: 'S. Soundar',
  Qualification: 'MPT.',
  Designation: 'Consultant Physiotherapist',
  RegdNo: '011901/08',
  ContactNo: '99526 97541',
  Address: '95/A, Krishanapuram\nKarumathampatti Road\n(Near Dr. Ranganathan Clinic)\nSomanur, Coimbatore-641 668',
};
const pick = (clinic, k) => (String(clinic?.[k] || '').trim() || LETTERHEAD[k]);

// Small line icons drawn inline so they stay sharp on paper.
const Ico = ({ d }) => (
  <svg viewBox="0 0 24 24" className="mt-px h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const PHONE = <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />;
const PIN = <><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z" /><circle cx="12" cy="10" r="3" /></>;
const MAIL = <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>;

// Clinic letterhead for printed sheets: a logo mark and the clinic name with the doctor's details on the
// left, phone and address on the right, between two thin blue-to-teal rules. Vector throughout, so it
// prints crisp in colour or black and white.
export function Letterhead({ clinic }) {
  const address = pick(clinic, 'Address').split('\n').map((l) => l.trim()).filter(Boolean);
  const email = String(clinic?.EmailId || '').trim();
  return (
    <div className="letterhead">
      <div className="h-1.5 rounded-full bg-gradient-to-r from-[#1e3a8a] via-[#2563eb] to-[#0d9488]" />
      <div className="flex items-stretch justify-between gap-6 px-1 py-3">
        <div className="flex min-w-0 items-center gap-3">
          {clinic?.Logo
            ? <img src={clinic.Logo} alt="" className="h-16 w-16 shrink-0 object-contain" />
            : <img src="/favicon.svg" alt="" className="h-16 w-16 shrink-0" />}
          <div className="min-w-0">
            <div className="whitespace-nowrap font-display text-[20px] font-bold uppercase leading-none tracking-[0.02em] text-[#1e3a8a]">{pick(clinic, 'ClinicName')}</div>
            <div className="mt-1.5">
              <span className="text-[13px] font-bold text-ink-900">
                {pick(clinic, 'DoctorName')}<span className="ml-1 text-[10px] font-semibold text-[#0d9488]">{pick(clinic, 'Qualification')}</span>
              </span>
            </div>
            <div className="mt-0.5 text-[10.5px] leading-snug text-ink-600">
              {pick(clinic, 'Designation')}<span className="mx-1.5 text-ink-300">|</span>Regd. No. {pick(clinic, 'RegdNo')}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-col justify-center gap-1 border-l-2 border-[#0d9488]/60 pl-4 text-[10.5px] leading-snug text-ink-700">
          <div className="flex items-center gap-1.5 text-[14px] font-bold tracking-wide text-[#1e3a8a]"><Ico d={PHONE} /> {pick(clinic, 'ContactNo')}</div>
          <div className="flex gap-1.5"><span className="text-[#0d9488]"><Ico d={PIN} /></span><div>{address.map((l) => <div key={l}>{l}</div>)}</div></div>
          {email && <div className="flex items-center gap-1.5"><span className="text-[#0d9488]"><Ico d={MAIL} /></span>{email}</div>}
        </div>
      </div>
      <div className="h-px bg-gradient-to-r from-[#1e3a8a] via-[#2563eb] to-[#0d9488]" />
    </div>
  );
}

// Printed copy (A4): clinic letterhead, patient details, body chart, assessment, notes and follow-up (no fees).
// Rendered into <body> and shown only while printing (see .visit-print in index.css).
function VisitPrint({ clinic, booking, findings, rest, assessment, dates }) {
  const H = ({ children }) => <h3 className="mb-1.5 mt-4 border-b border-ink-300 pb-0.5 text-[11px] font-bold uppercase tracking-wider text-ink-800">{children}</h3>;
  return (
    <div className="visit-print bg-white text-[12px] leading-snug text-ink-900">
      <Letterhead clinic={clinic} />
      <div className="mt-2 flex items-center justify-between text-[11px] text-ink-600">
        <span>Patient ID: <b className="text-ink-900">{booking.PatientCode}</b></span>
        <span>Date: <b className="text-ink-900">{fDate(today())}</b></span>
      </div>
      <div className="my-3 text-center text-sm font-bold tracking-[0.2em]">PATIENT ASSESSMENT SUMMARY</div>
      <table className="w-full border border-ink-300 text-[12px]">
        <tbody>
          {[
            [['Patient ID', booking.PatientCode], ['Name', booking.PatientName]],
            [['Age / Gender', `${booking.Age ?? '—'}${booking.Gender ? ` / ${booking.Gender}` : ''}`], ['Mobile', booking.MobileNo || '—']],
            [['Doctor', booking.DoctorName || '—'], ['Reason for visit', booking.Notes || '—']],
          ].map((row, i) => (
            <tr key={i} className="border-b border-ink-200 last:border-0">
              {row.map(([l, v]) => (
                <td key={l} className="w-1/2 px-2 py-1"><span className="inline-block w-28 text-ink-500">{l}</span><b className="font-semibold">{v}</b></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {findings.length > 0 && (<>
        <H>Body Chart Findings</H>
        <table className="w-full text-[12px]"><tbody>
          {findings.map((l) => { const i = l.indexOf(': '); return (
            <tr key={l} className="border-b border-ink-100 align-top"><td className="w-2/5 py-0.5 pr-2 font-medium">{l.slice(0, i)}</td><td className="py-0.5">{l.slice(i + 2)}</td></tr>
          ); })}
        </tbody></table>
      </>)}

      {assessmentCount(assessment) > 0 && (<><H>Clinical Assessment</H><AssessmentSummary data={assessment} /></>)}
      {rest && (<><H>Other Notes</H><div className="whitespace-pre-wrap">{tidy(rest)}</div></>)}

      {dates.length > 0 && (<>
        <H>Follow-up</H>
        <div>Next visit: <b>{fDay(dates[0])}</b>{dates.length > 1 && <span className="text-ink-600"> · All dates: {dates.map(fDay).join(', ')}</span>}</div>
      </>)}

      <div className="mt-12 flex justify-between text-[11px]">
        <span className="text-ink-500">Printed on {fDate(today())}</span>
        <span className="border-t border-ink-500 px-6 pt-1">Physiotherapist&apos;s Signature</span>
      </div>
    </div>
  );
}

// One block of the summary: a heading, an Edit link to the tab it came from, and its content
// (or a quiet "Nothing recorded" when it is empty).
function Block({ icon: Icon, title, count, onEdit, empty, children, className = '' }) {
  return (
    <section className={`min-w-0 rounded-lg border border-ink-200 bg-white ${className}`}>
      <h4 className="flex items-center gap-1.5 rounded-t-lg border-b border-ink-200 bg-brand-50 px-3 py-1.5 text-sm font-semibold text-brand-800">
        <Icon size={15} className="shrink-0" /> {title}
        {count > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[10px] leading-4 text-white">{count}</span>}
        {onEdit && (
          <button type="button" onClick={onEdit} title={`Edit ${title}`}
            className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-brand-700 hover:bg-white">
            <Pencil size={12} /> Edit
          </button>
        )}
      </h4>
      <div className="p-3 text-13 text-ink-700">
        {empty ? <span className="text-ink-400">Nothing recorded yet</span> : children}
      </div>
    </section>
  );
}

// Patient Summary tab of the assessment: everything entered for this visit, read-only, in one place,
// so it can be checked before saving. onEdit(tab) opens the tab a block came from.
export default function VisitSummary({ booking, notes, assessment, items, doctorFee, dates, onEdit }) {
  const { findings, rest } = splitBodyChart(notes);
  const tFee = items.reduce((s, x) => s + Number(x.Fee || 0), 0);
  const total = Number(doctorFee || 0) + tFee;
  const nAssess = assessmentCount(assessment);
  const { clinic: baseClinic } = useAuth();
  const [clinic, setClinic] = useState(baseClinic);
  useEffect(() => { api.get('/clinic').then((r) => setClinic(r.data)).catch(() => {}); }, []);
  // Print only the summary: the page is hidden while body has .printing-visit.
  const print = () => {
    document.body.classList.add('printing-visit');
    const done = () => { document.body.classList.remove('printing-visit'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-ink-500">Everything recorded for this visit</span>
        <Button variant="secondary" icon={Printer} onClick={print}>Print</Button>
      </div>
      {createPortal(
        <VisitPrint clinic={clinic} booking={booking} findings={findings} rest={rest} assessment={assessment} dates={dates} />,
        document.body,
      )}
      {/* Patient at a glance */}
      <div className="grid gap-x-6 gap-y-2 rounded-lg border border-brand-200 bg-gradient-to-r from-brand-50 to-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Patient', <><span className="font-semibold text-ink-900">{booking.PatientName}</span> <span className="font-mono text-xs text-brand-700">{booking.PatientCode}</span></>],
          ['Age / Gender', `${booking.Age ?? '—'}${booking.Gender ? ` / ${booking.Gender}` : ''}`],
          ['Doctor', booking.DoctorName || '—'],
          ['Reason for visit', booking.Notes || '—'],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <div className="text-11 font-semibold uppercase tracking-wide text-ink-500">{label}</div>
            <div className="truncate text-sm text-ink-800">{value}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Block icon={SkeletonIcon} title="Body Chart" count={findings.length} empty={!findings.length} onEdit={() => onEdit('chart')}>
          <ul className="space-y-0.5">
            {findings.map((l) => {
              const i = l.indexOf(': ');
              return (
                <li key={l} className="flex gap-1.5">
                  <span className="text-brand-600">•</span>
                  <span><b className="font-semibold text-ink-800">{l.slice(0, i)}:</b> {l.slice(i + 2)}</span>
                </li>
              );
            })}
          </ul>
        </Block>

        <Block icon={Wallet} title="Treatment & Fees" count={items.length} onEdit={() => onEdit('treatment')}>
          {items.length > 0 && (
            <table className="mb-2 w-full text-13">
              <tbody>
                {items.map((x, i) => (
                  <tr key={x.TreatmentId ?? i} className="border-b border-ink-100 align-top">
                    <td className="py-1 pr-2">
                      <div className="font-semibold text-ink-800">{x.TreatmentName}</div>
                      {x.Exercise?.trim() && <div className="text-xs text-ink-500">{x.Exercise}</div>}
                    </td>
                    <td className="whitespace-nowrap py-1 text-right">{money(x.Fee)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!items.length && <div className="mb-2 text-ink-400">No treatments selected</div>}
          <div className="space-y-0.5 rounded-md bg-teal-50 px-2.5 py-1.5 text-teal-900">
            <div className="flex justify-between"><span className="text-teal-700">Consultation fee</span><span>{money(doctorFee)}</span></div>
            <div className="flex justify-between"><span className="text-teal-700">Treatment</span><span>{money(tFee)}</span></div>
            <div className="flex justify-between border-t border-teal-200 pt-0.5 text-sm font-semibold text-teal-800"><span>Total</span><span>{money(total)}</span></div>
          </div>
        </Block>
      </div>

      <Block icon={ClipboardList} title="Assessment Notes" count={nAssess} empty={!nAssess && !rest} onEdit={() => onEdit('notes')}>
        <AssessmentSummary data={assessment} />
        {rest && (
          <div className={nAssess ? 'mt-2 border-t border-ink-100 pt-2' : ''}>
            <div className="mb-0.5 flex items-center gap-1 text-11 font-bold uppercase tracking-wide text-brand-700"><FileText size={12} /> Other Notes</div>
            <div className="whitespace-pre-wrap">{tidy(rest)}</div>
          </div>
        )}
      </Block>

      <Block icon={CalendarDays} title="Follow-up" count={dates.length} empty={!dates.length} onEdit={() => onEdit('treatment')}>
        <div className="flex flex-wrap gap-1.5">
          {dates.map((d) => (
            <span key={d} className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-800">{fDay(d)}</span>
          ))}
        </div>
        {dates.length > 0 && <div className="mt-1.5 text-xs text-ink-500">Next visit: <b className="text-ink-700">{fDay(dates[0])}</b></div>}
      </Block>

      <p className="flex items-center gap-1.5 text-xs text-ink-500">
        <Stethoscope size={13} /> Check the summary, then save the assessment below.
      </p>
    </div>
  );
}
