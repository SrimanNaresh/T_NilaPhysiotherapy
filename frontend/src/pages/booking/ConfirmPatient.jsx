import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, UserPlus, X, CheckCircle2, RefreshCw } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { fDate, fTime, isoDate, today } from '../../lib/fmt';
import { useAuth } from '../../lib/auth';
import { canSee } from '../../lib/menu';
import ConfirmForm, { waResult } from '../../components/ConfirmForm';
import { WhatsAppIcon } from '../../lib/whatsapp';
import { Badge, Button, Card, Field, Input, PageHeader, Table, useToast } from '../../components/ui';

export default function ConfirmPatient() {
  const nav = useNavigate();
  const toast = useToast();
  const { screens } = useAuth();
  const [params, setParams] = useSearchParams();
  const [date, setDate] = useState(today());
  const [q, setQ] = useState({ name: '', mobile: '' });
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [sendWa, setSendWa] = useState(true); // WhatsApp the default template on Confirm

  useEffect(() => {
    const id = params.get('patientId');
    if (id) api.get(`/patients/${id}`).then((r) => setSel(r.data));
  }, [params]);

  // The day's appointments; with a name / mobile, every matching patient (with their next appointment from that day).
  const load = async (query = q) => {
    setLoading(true);
    try { setRows((await api.get('/checkin', { params: { date, ...query } })).data); } catch (e) { toast(errMsg(e), 'error'); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  const search = (e) => { e?.preventDefault(); setSel(null); load(); };
  const clearSearch = () => { const blank = { name: '', mobile: '' }; setQ(blank); load(blank); };
  const reset = () => { setSel(null); setParams({}); load(); };

  const confirm = async (r) => {
    setBusyId(r.BookingId);
    try {
      const res = await api.put(`/bookings/${r.BookingId}/checkin`, { SendWhatsApp: sendWa });
      toast(`${r.Name} confirmed`);
      waResult(toast, res.data.whatsapp);
      load();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusyId(null); }
  };

  const searching = !!(q.name || q.mobile);
  const isToday = date === today();
  const apptOn = (r) => r.BookingId && isoDate(r.ApptTime) === date;
  const arrived = rows?.filter((r) => r.CheckInTime && apptOn(r)).length ?? 0;
  const appts = rows?.filter(apptOn).length ?? 0;

  // What the last column offers for a row.
  const action = (r) => {
    if (r.CheckInTime) return <Badge color="green">Confirmed {fTime(r.CheckInTime)}</Badge>;
    if (apptOn(r) && isoDate(r.ApptTime) === today() && r.BookingStatus === 'Confirmed') {
      return (
        <Button size="sm" icon={CheckCircle2} loading={busyId === r.BookingId} onClick={(e) => { e.stopPropagation(); confirm(r); }}>Confirm</Button>
      );
    }
    if (r.BookingId && r.BookingStatus !== 'Confirmed') return <Badge color="slate">{r.BookingStatus}</Badge>;
    if (r.BookingId) return <span className="text-xs text-ink-400">Upcoming</span>;
    return <span className="text-xs font-medium text-brand-700">Walk-in →</span>;
  };

  return (
    // form-compact: smaller text throughout this screen, same as the Patient Assessment form.
    <div className="form-compact w-full">
      <PageHeader title="Patient Check-in" subtitle="Today's appointments by default: Confirm when the patient arrives, or search to check in a walk-in" />
      <Card className="mb-4">
        <form onSubmit={search} className="grid items-end gap-3 sm:grid-cols-[170px_1fr_1fr_auto_auto]">
          <Field label="Appointment Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value || today())} /></Field>
          <Field label="Patient Name"><Input value={q.name} onChange={(e) => setQ({ ...q, name: e.target.value })} /></Field>
          <Field label="Mobile No"><Input inputMode="numeric" value={q.mobile} onChange={(e) => setQ({ ...q, mobile: e.target.value.replace(/\D/g, '') })} /></Field>
          <Button type="submit" icon={Search} loading={loading}>Search</Button>
          {searching
            ? <Button type="button" variant="secondary" icon={X} onClick={clearSearch}>Clear</Button>
            : <Button type="button" variant="secondary" icon={RefreshCw} onClick={() => load()}>Refresh</Button>}
        </form>
      </Card>

      {sel ? (
        <Card title="Confirm Visit" actions={<Button size="sm" variant="ghost" icon={X} onClick={reset}>Change patient</Button>}>
          {/* Patient details in one compact line (label: value), wrapping only on narrow screens. */}
          <div className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg bg-brand-50 px-4 py-1.5 text-sm leading-tight">
            <span><span className="text-xs text-ink-500">Patient ID: </span><span className="font-mono font-semibold text-brand-800">{sel.PatientCode}</span></span>
            <span><span className="text-xs text-ink-500">Name: </span><span className="font-medium">{sel.Name}</span></span>
            <span><span className="text-xs text-ink-500">Mobile No: </span>{sel.MobileNo || '—'}</span>
            <span><span className="text-xs text-ink-500">Age: </span>{sel.Age ?? '—'}</span>
          </div>
          <ConfirmForm patient={sel} onDone={() => (canSee(screens, 'confirmList') ? nav('/booking/list') : reset())} />
        </Card>
      ) : rows && (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <span className="section-title">{searching ? 'Search results' : `Appointments on ${fDate(date)}`}</span>
            {!searching && <><Badge color="blue">{appts} appointments</Badge>{isToday && <Badge color="green">{arrived} confirmed</Badge>}</>}
            <label className="ml-auto flex items-center gap-1.5 text-13 text-ink-600" title="Sends the default template from Clinic Master">
              <input type="checkbox" checked={sendWa} onChange={(e) => setSendWa(e.target.checked)} />
              <span className="text-[#1DA851]"><WhatsAppIcon size={14} /></span> WhatsApp the patient on Confirm
            </label>
          </div>
          <Table keyField="PatientId" rows={rows} loading={loading}
            onRowClick={(r) => { if (!apptOn(r)) setSel(r); }}
            empty={searching ? 'No matching patient in the Patient List' : `No appointments on ${fDate(date)}. Search by name or mobile to check in a walk-in.`}
            columns={[
              { label: 'Patient ID', render: (r) => <span className="font-mono text-brand-700">{r.PatientCode}</span> },
              { label: 'Name', key: 'Name' },
              { label: 'Mobile No', key: 'MobileNo' },
              { label: 'Age', key: 'Age' },
              { label: 'Appointment Date', render: (r) => (r.BookingId ? (
                <span>
                  <span className="font-medium">{fDate(r.ApptTime)}</span> <span className="text-ink-500">{fTime(r.ApptTime)}</span>
                  {r.TokenNo && <span className="ml-1.5 text-xs text-ink-500">· {r.VisitType} #{r.TokenNo}</span>}
                </span>
              ) : <span className="text-ink-300">—</span>) },
              { label: 'Create Date', render: (r) => fDate(r.CreatedAt) },
              { label: '', className: 'text-right', render: action },
            ]} />
          {canSee(screens, 'patientRegistration') && searching && (
            <div className="mt-3 flex items-center gap-3 text-sm text-ink-500">
              Not in the list?
              {/* No match → primary call to action; otherwise a quieter secondary button. */}
              <Button icon={UserPlus} variant={rows.length === 0 ? 'primary' : 'secondary'}
                onClick={() => nav(`/registration/patient?name=${encodeURIComponent(q.name)}&mobile=${encodeURIComponent(q.mobile)}`)}>
                Register new patient
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
