// Booking / Walk-in, Examine, Treatment master, Patient History, Billing, Dashboard
import { Router } from 'express';
import { query, h, bad, nz, num, withTransaction } from '../db/query.js';
import { loadBill } from '../services/billPdf.js';
import { ensureAssessmentSchema } from './assessmentOptions.js';
import { sendTemplateToPatient } from './whatsapp.js';

const router = Router();

const BOOKING_SELECT = `
  SELECT b.*, p.PatientCode, p.Name AS PatientName, p.MobileNo, p.Age, p.Gender,
         e.Name AS DoctorName, e.DoctorFee
  FROM Booking b
  JOIN Patient p ON p.PatientId = b.PatientId
  LEFT JOIN Employee e ON e.EmployeeId = b.DoctorId`;

/* ---------- Booking / Walk-in ---------- */
router.get('/bookings', h(async (req, res) => {
  const { from, to, status = '', search = '' } = req.query;
  res.json(await query(`${BOOKING_SELECT}
    WHERE (@f IS NULL OR CAST(b.ConfirmTime AS DATE) >= @f)
      AND (@t IS NULL OR CAST(b.ConfirmTime AS DATE) <= @t)
      AND (@st='' OR b.Status=@st)
      AND (@s='' OR p.Name LIKE '%'+@s+'%' OR p.MobileNo LIKE '%'+@s+'%' OR p.PatientCode LIKE '%'+@s+'%')
    ORDER BY b.ConfirmTime DESC`,
  { f: nz(from) || null, t: nz(to) || null, st: String(status), s: String(search).trim() }));
}));

router.post('/bookings', h(async (req, res) => {
  const b = req.body || {};
  if (!b.PatientId) throw bad('Select a patient');
  // Times are clinic wall-clock (IST) values, same as GETDATE() on the SQL server.
  // "YYYY-MM-DDTHH:mm" from the browser is passed through as text, never via a JS Date (that would shift it to UTC).
  const when = b.ConfirmTime ? String(b.ConfirmTime).replace('T', ' ') : null;
  if (when && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(when)) throw bad('Invalid confirm time');
  const dup = await query(`SELECT BookingId FROM Booking WHERE PatientId=@p AND Status='Confirmed'
      AND CAST(ConfirmTime AS DATE) = CAST(ISNULL(CAST(@w AS DATETIME), GETDATE()) AS DATE)`, { p: Number(b.PatientId), w: when });
  if (dup.length) throw bad('This patient is already confirmed for that day');
  await ensureCheckIn();
  // Confirmed at the desk: the patient is here, so a visit for today counts as checked in now.
  const [row] = await query(`INSERT INTO Booking (PatientId, DoctorId, BookingType, ConfirmTime, Notes, CreatedBy, CheckInTime)
    OUTPUT INSERTED.BookingId VALUES (@p, @d, @bt, ISNULL(CAST(@w AS DATETIME), GETDATE()), @n, @u,
      CASE WHEN CAST(ISNULL(CAST(@w AS DATETIME), GETDATE()) AS DATE) = CAST(GETDATE() AS DATE) THEN GETDATE() END)`, {
    p: Number(b.PatientId), d: b.DoctorId ? Number(b.DoctorId) : null, bt: b.BookingType || 'Walk-in',
    w: when, n: nz(b.Notes), u: req.user.userName,
  });
  // WhatsApp message to the patient (default template unless another was picked); the visit is saved either way.
  const whatsapp = b.SendWhatsApp ? await sendTemplateToPatient(b.PatientId, b.TemplateId, row.BookingId) : null;
  res.json({ ...row, whatsapp });
}));

/* ---------- Patient Check-in: appointments of a day, and "Confirm" = the patient has arrived ---------- */
// Booking.CheckInTime: when the patient arrived (NULL = not yet). Status (Confirmed → Examined → Billed) is unchanged.
let checkInReady = null;
const ensureCheckIn = () => {
  checkInReady ||= query(`
    IF COL_LENGTH('Booking', 'CheckInTime') IS NULL ALTER TABLE Booking ADD CheckInTime DATETIME NULL;
    IF COL_LENGTH('Booking', 'VisitType') IS NULL ALTER TABLE Booking ADD VisitType NVARCHAR(20) NULL;`)
    .catch((e) => { checkInReady = null; throw e; });
  return checkInReady;
};

// Patients with their appointment on `date` (or, when searching, the next one on or after it).
// No name / mobile: only patients who have an appointment that day. With name / mobile: every matching patient.
router.get('/checkin', h(async (req, res) => {
  await ensureCheckIn();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : null;
  const n = String(req.query.name || '').trim(); const m = String(req.query.mobile || '').trim();
  const searching = !!(n || m);
  res.json(await query(`
    SELECT TOP 500 p.*, a.BookingId, a.ConfirmTime AS ApptTime, a.TokenNo, ISNULL(a.VisitType, 'Clinic') AS VisitType,
           a.BookingType, a.Status AS BookingStatus, a.CheckInTime, e.Name AS DoctorName
    FROM Patient p
    OUTER APPLY (SELECT TOP 1 b.* FROM Booking b
                 WHERE b.PatientId = p.PatientId AND b.Status <> 'Cancelled'
                   AND CAST(b.ConfirmTime AS DATE) >= ISNULL(@d, CAST(GETDATE() AS DATE))
                   AND (@srch = 1 OR CAST(b.ConfirmTime AS DATE) = ISNULL(@d, CAST(GETDATE() AS DATE)))
                 ORDER BY b.ConfirmTime) a
    LEFT JOIN Employee e ON e.EmployeeId = a.DoctorId
    WHERE p.IsActive = 1
      AND (@srch = 1 OR a.BookingId IS NOT NULL)
      AND (@n = '' OR p.Name LIKE '%'+@n+'%')
      AND (@m = '' OR p.MobileNo LIKE '%'+@m+'%')
    ORDER BY CASE WHEN a.BookingId IS NULL THEN 1 ELSE 0 END, a.ConfirmTime, p.PatientId DESC`,
  { d: date, n, m, srch: searching ? 1 : 0 }));
}));

// Confirm: marks today's appointment as arrived (checked in).
router.put('/bookings/:id/checkin', h(async (req, res) => {
  await ensureCheckIn();
  const id = Number(req.params.id);
  const [bk] = await query(`SELECT PatientId, Status, CheckInTime, CASE WHEN CAST(ConfirmTime AS DATE) = CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END AS IsToday
    FROM Booking WHERE BookingId=@id`, { id });
  if (!bk) throw bad('Not found', 404);
  if (bk.Status === 'Cancelled') throw bad('This appointment was cancelled');
  if (bk.CheckInTime) throw bad('Already confirmed');
  if (!bk.IsToday) throw bad("Only today's appointments can be confirmed");
  const [row] = await query('UPDATE Booking SET CheckInTime=GETDATE() OUTPUT INSERTED.CheckInTime WHERE BookingId=@id', { id });
  const whatsapp = req.body?.SendWhatsApp ? await sendTemplateToPatient(bk.PatientId, req.body.TemplateId, id) : null;
  res.json({ ...row, whatsapp });
}));

router.put('/bookings/:id/cancel', h(async (req, res) => {
  const [bk] = await query('SELECT Status FROM Booking WHERE BookingId=@id', { id: Number(req.params.id) });
  if (!bk) throw bad('Not found', 404);
  if (bk.Status !== 'Confirmed') throw bad(`Cannot cancel a booking that is already ${bk.Status}`);
  await query(`UPDATE Booking SET Status='Cancelled' WHERE BookingId=@id`, { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- Token generation ---------- */
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const toMin = (hm) => { const m = /^(\d{1,2}):(\d{2})/.exec(hm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const toHm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

// Token times for one doctor: From..To in steps of TokenMinutes, skipping any token that overlaps the break.
function tokenSlots(doc) {
  const step = Number(doc.TokenMinutes) || 15;
  const from = toMin(doc.FromTime); const to = toMin(doc.ToTime);
  const bf = toMin(doc.BreakFrom); const bt = toMin(doc.BreakTo);
  const out = [];
  if (from == null || to == null) return out;
  for (let t = from; t + step <= to;) {
    // A token that would run into the break moves to the end of the break.
    if (bf != null && bt != null && t < bt && t + step > bf) { t = bt; continue; }
    out.push({ TokenNo: out.length + 1, Time: toHm(t) });
    t += step;
  }
  return out;
}

// Per-day token timing: one TokenDaySchedule row per working day. Created on first use; the
// first time, it is filled from the old single TokenSchedule row (same timing for each of its days).
const DAY_SCHEDULE_SQL = `
IF OBJECT_ID('TokenDaySchedule', 'U') IS NULL
BEGIN
  CREATE TABLE TokenDaySchedule (
    DayName      NVARCHAR(3)  NOT NULL,
    VisitType    NVARCHAR(20) NOT NULL DEFAULT 'Clinic',
    Session      NVARCHAR(10) NOT NULL DEFAULT '',
    FromTime     NVARCHAR(10) NOT NULL,
    ToTime       NVARCHAR(10) NOT NULL,
    BreakFrom    NVARCHAR(10) NULL,
    BreakTo      NVARCHAR(10) NULL,
    TokenMinutes INT NOT NULL DEFAULT 15,
    UpdatedAt    DATETIME NOT NULL DEFAULT GETDATE(),
    CONSTRAINT PK_TokenDaySchedule PRIMARY KEY (DayName, VisitType, Session)
  );
  SELECT 1 AS Created;
END
ELSE SELECT 0 AS Created;`;
// Upgrades a TokenDaySchedule made before Clinic / Home Visit (one row per day, all Clinic),
// and gives Booking its VisitType column. Dynamic SQL, so the batch compiles before the columns exist.
const VISIT_TYPE_SQL = `
IF COL_LENGTH('TokenDaySchedule', 'VisitType') IS NULL
BEGIN
  ALTER TABLE TokenDaySchedule ADD VisitType NVARCHAR(20) NOT NULL CONSTRAINT DF_TokenDaySchedule_VisitType DEFAULT 'Clinic';
  DECLARE @pk sysname = (SELECT name FROM sys.key_constraints WHERE parent_object_id = OBJECT_ID('TokenDaySchedule') AND type = 'PK');
  IF @pk IS NOT NULL EXEC('ALTER TABLE TokenDaySchedule DROP CONSTRAINT ' + @pk);
  EXEC('ALTER TABLE TokenDaySchedule ADD CONSTRAINT PK_TokenDaySchedule PRIMARY KEY (DayName, VisitType)');
END
IF COL_LENGTH('Booking', 'VisitType') IS NULL
  ALTER TABLE Booking ADD VisitType NVARCHAR(20) NULL;`;
// Adds Session (Clinic: Morning | Evening; Home Visit: ''). Clinic timings saved before it become Morning.
const SESSION_SQL = `
IF COL_LENGTH('TokenDaySchedule', 'Session') IS NULL
BEGIN
  ALTER TABLE TokenDaySchedule ADD Session NVARCHAR(10) NOT NULL CONSTRAINT DF_TokenDaySchedule_Session DEFAULT '';
  EXEC('UPDATE TokenDaySchedule SET Session = ''Morning'' WHERE VisitType = ''Clinic''');
  DECLARE @pk2 sysname = (SELECT name FROM sys.key_constraints WHERE parent_object_id = OBJECT_ID('TokenDaySchedule') AND type = 'PK');
  IF @pk2 IS NOT NULL EXEC('ALTER TABLE TokenDaySchedule DROP CONSTRAINT ' + @pk2);
  EXEC('ALTER TABLE TokenDaySchedule ADD CONSTRAINT PK_TokenDaySchedule PRIMARY KEY (DayName, VisitType, Session)');
END`;
async function createDaySchedule() {
  const [r] = await query(DAY_SCHEDULE_SQL);
  if (r?.Created) {
    const [old] = await query(`IF OBJECT_ID('TokenSchedule', 'U') IS NOT NULL
      EXEC('SELECT WorkDays, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes FROM TokenSchedule WHERE Id = 1')`);
    for (const d of (old?.WorkDays || '').split(',').filter(Boolean)) {
      await query(`INSERT INTO TokenDaySchedule (DayName, VisitType, Session, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes)
        VALUES (@d,'Clinic','Morning',@f,@t,@bf,@bt,@m)`, { d, f: old.FromTime, t: old.ToTime, bf: old.BreakFrom, bt: old.BreakTo, m: old.TokenMinutes });
    }
  }
  await query(VISIT_TYPE_SQL);
  await query(SESSION_SQL);
}
let dayScheduleReady = null;
const ensureDaySchedule = () => {
  dayScheduleReady ||= createDaySchedule().catch((e) => { dayScheduleReady = null; throw e; });
  return dayScheduleReady;
};

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const VISIT_TYPES = ['Clinic', 'Home Visit'];
// The sessions each visit type has in a day, in token order.
const SESSIONS = { Clinic: ['Morning', 'Evening'], 'Home Visit': [''] };
const sessionOrder = (r) => SESSIONS[r.VisitType]?.indexOf(r.Session) ?? 0;
async function loadDaySchedules() {
  await ensureDaySchedule();
  const rows = await query('SELECT DayName, VisitType, Session, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes FROM TokenDaySchedule');
  return rows.sort((x, y) => WEEK.indexOf(x.DayName) - WEEK.indexOf(y.DayName)
    || VISIT_TYPES.indexOf(x.VisitType) - VISIT_TYPES.indexOf(y.VisitType) || sessionOrder(x) - sessionOrder(y));
}
// One visit type's tokens on one weekday: each session's tokens in order, numbered on from 1 through the day.
function daySlots(all, day, vt) {
  const out = [];
  for (const r of all.filter((x) => x.DayName === day && x.VisitType === vt)) {
    for (const s of tokenSlots(r)) out.push({ TokenNo: out.length + 1, Time: s.Time, Session: r.Session });
  }
  return out;
}
const visitType = (v) => { const t = v || 'Clinic'; if (!VISIT_TYPES.includes(t)) throw bad('Visit type must be Clinic or Home Visit'); return t; };

function checkDay(b) {
  const day = String(b.DayName || '');
  if (!WEEK.includes(day)) throw bad('Unknown day');
  const vt = visitType(b.VisitType);
  const session = String(b.Session || '');
  if (!SESSIONS[vt].includes(session)) throw bad(`${vt} session must be ${SESSIONS[vt].filter(Boolean).join(' or ') || 'empty'}`);
  const who = [day, vt, session].filter(Boolean).join(' ');
  if (!b.FromTime || !b.ToTime) throw bad(`${who}: enter From Time and To Time`);
  const from = toMin(b.FromTime); const to = toMin(b.ToTime);
  if (from == null || to == null || from >= to) throw bad(`${who}: To Time must be after From Time`);
  const bf = toMin(b.BreakFrom); const bt = toMin(b.BreakTo);
  if ((bf == null) !== (bt == null)) throw bad(`${who}: enter both Break From and Break To, or neither`);
  if (bf != null && (bf >= bt || bf < from || bt > to)) throw bad(`${who}: the break must be inside From and To time, and Break To after Break From`);
  const m = Number(b.TokenMinutes);
  if (!Number.isInteger(m) || m < 5 || m > 240) throw bad(`${who}: minutes per token must be between 5 and 240`);
  const p = { d: day, v: vt, s: session, f: toHm(from), t: toHm(to), bf: bf == null ? null : toHm(bf), bt: bt == null ? null : toHm(bt), m };
  if (!tokenSlots({ FromTime: p.f, ToTime: p.t, BreakFrom: p.bf, BreakTo: p.bt, TokenMinutes: m }).length) throw bad(`${who}: this timing gives no tokens: widen the time or shorten the minutes`);
  return p;
}

router.get('/token-schedule', h(async (req, res) => {
  const days = (await loadDaySchedules()).map((d) => ({ ...d, Tokens: tokenSlots(d).length }));
  const sum = (vt) => days.filter((d) => d.VisitType === vt).reduce((n, d) => n + d.Tokens, 0);
  res.json({ days, totals: { Clinic: sum('Clinic'), 'Home Visit': sum('Home Visit'), All: sum('Clinic') + sum('Home Visit') } });
}));

// Body: { days: [{ DayName, VisitType, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes }] } — open timings only.
router.post('/token-schedule', h(async (req, res) => {
  const list = Array.isArray(req.body?.days) ? req.body.days : [];
  if (!list.length) throw bad('Add timing for at least one day');
  const ps = list.map(checkDay);
  if (new Set(ps.map((p) => `${p.d}|${p.v}|${p.s}`)).size !== ps.length) throw bad('A day is listed twice');
  // A day's Clinic Evening must start after its Morning ends.
  for (const e of ps.filter((p) => p.v === 'Clinic' && p.s === 'Evening')) {
    const m = ps.find((p) => p.d === e.d && p.v === 'Clinic' && p.s === 'Morning');
    if (m && toMin(e.f) < toMin(m.t)) throw bad(`${e.d}: Clinic Evening must start after Morning ends`);
  }
  await ensureDaySchedule();
  await withTransaction(async (tx) => {
    await query('DELETE FROM TokenDaySchedule', {}, tx);
    for (const p of ps) {
      await query(`INSERT INTO TokenDaySchedule (DayName, VisitType, Session, FromTime, ToTime, BreakFrom, BreakTo, TokenMinutes)
        VALUES (@d,@v,@s,@f,@t,@bf,@bt,@m)`, p, tx);
    }
  });
  res.json({ ok: true });
}));

const validDate = (d) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) throw bad('Select a date'); return String(d); };

// Tokens are numbered for the whole clinic per day; the doctor on a token is optional.
// Tokens are numbered per day and per visit type (Clinic, Home Visit); the doctor on a token is optional.
router.get('/tokens', h(async (req, res) => {
  const date = validDate(req.query.date);
  const day = DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const all = await loadDaySchedules();
  const booked = await query(`${BOOKING_SELECT.replace('SELECT', "SELECT CONVERT(VARCHAR(5), b.ConfirmTime, 108) AS TokenTime, ISNULL(b.VisitType, 'Clinic') AS TokenVisitType,")}
    WHERE CAST(b.ConfirmTime AS DATE)=@dt AND b.TokenNo IS NOT NULL AND b.Status<>'Cancelled'`, { dt: date });
  // Per visit type: that day's tokens. A type with no timing that day shows no free tokens; tokens already
  // booked always show (also any beyond the current timing), so they can still be printed or cancelled.
  const groups = VISIT_TYPES.map((vt) => {
    const open = daySlots(all, day, vt);
    const mine = booked.filter((b) => b.TokenVisitType === vt);
    const slots = open.map((s) => ({ ...s, Booking: mine.find((b) => b.TokenNo === s.TokenNo) || null }));
    for (const b of mine) if (!slots.some((s) => s.TokenNo === b.TokenNo)) slots.push({ TokenNo: b.TokenNo, Time: b.TokenTime, Booking: b });
    slots.sort((x, y) => x.TokenNo - y.TokenNo);
    return { VisitType: vt, works: open.length > 0, slots };
  });
  res.json({ schedule: all.length ? true : null, date, day, works: groups.some((g) => g.works), groups });
}));

// The token a booking asks for ({ Date, VisitType, TokenNo }): today or later, a working day for that
// visit type, and a token in that day's timing. Returns { date, vt, slot }.
async function wantedSlot(b) {
  const date = validDate(b.Date);
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (date < todayStr) throw bad('Appointments can be booked only for today or a future date');
  const day = DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const vt = visitType(b.VisitType);
  const open = daySlots(await loadDaySchedules(), day, vt);
  if (!open.length) throw bad(`${day} has no ${vt} timing in the token schedule`);
  const slot = open.find((s) => s.TokenNo === Number(b.TokenNo));
  if (!slot) throw bad('That token is not in the token schedule');
  return { date, vt, slot };
}

// Locks that day's token so two desks can't hand out the same one; fails if someone else holds it.
async function claimToken(tx, date, vt, slot, exceptBookingId = 0) {
  const taken = await query(`SELECT BookingId FROM Booking WITH (UPDLOCK, HOLDLOCK)
    WHERE CAST(ConfirmTime AS DATE)=@dt AND TokenNo=@tn AND ISNULL(VisitType, 'Clinic')=@vt AND Status<>'Cancelled' AND BookingId<>@x`,
  { dt: date, tn: slot.TokenNo, vt, x: exceptBookingId }, tx);
  if (taken.length) throw bad(`${vt} token ${slot.TokenNo} is already taken`);
}

// One token per patient per day: any booking that day that is not cancelled (Confirmed, Examined or Billed) blocks another.
async function oneTokenPerDay(tx, patientId, date, exceptId = 0) {
  const [d] = await query(`SELECT TOP 1 p.Name, b.TokenNo, ISNULL(b.VisitType, 'Clinic') AS VisitType, CONVERT(VARCHAR(5), b.ConfirmTime, 108) AS Tm
    FROM Booking b JOIN Patient p ON p.PatientId=b.PatientId
    WHERE b.PatientId=@p AND b.Status<>'Cancelled' AND CAST(b.ConfirmTime AS DATE)=@dt AND b.BookingId<>@id
    ORDER BY b.ConfirmTime`, { p: Number(patientId), dt: date, id: exceptId }, tx);
  if (!d) return;
  const [h, m] = d.Tm.split(':').map(Number);
  const at = `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  throw bad(d.TokenNo
    ? `${d.Name} already has ${d.VisitType} token ${d.TokenNo} (${at}) on that day. One token per patient per day.`
    : `${d.Name} already has a visit at ${at} on that day. One token per patient per day.`);
}

router.post('/tokens', h(async (req, res) => {
  const b = req.body || {};
  if (!b.PatientId) throw bad('Select a patient');
  const { date, vt, slot } = await wantedSlot(b);
  let doctorId = null;
  if (b.DoctorId) {
    const [d] = await query(`SELECT EmployeeId FROM Employee WHERE EmployeeId=@id AND EmpType='Doctor' AND IsActive=1`, { id: Number(b.DoctorId) });
    if (!d) throw bad('Doctor not found');
    doctorId = d.EmployeeId;
  }
  const row = await withTransaction(async (tx) => {
    await claimToken(tx, date, vt, slot);
    await oneTokenPerDay(tx, b.PatientId, date);
    const [r] = await query(`INSERT INTO Booking (PatientId, DoctorId, BookingType, ConfirmTime, Notes, CreatedBy, TokenNo, VisitType)
      OUTPUT INSERTED.BookingId VALUES (@p, @d, @bt, CAST(@w AS DATETIME), @n, @u, @tn, @vt)`, {
      p: Number(b.PatientId), d: doctorId, bt: b.BookingType || 'Booking', w: `${date} ${slot.Time}`, n: nz(b.Notes), u: req.user.userName, tn: slot.TokenNo, vt,
    }, tx);
    return r;
  });
  const [full] = await query(`${BOOKING_SELECT} WHERE b.BookingId=@id`, { id: row.BookingId });
  const whatsapp = b.SendWhatsApp ? await sendTemplateToPatient(b.PatientId, b.TemplateId, row.BookingId) : null;
  res.json({ ...full, whatsapp });
}));

// Moves a confirmed booking to another date and/or token (Clinic or Home Visit). Patient, doctor and notes stay.
router.put('/bookings/:id/move', h(async (req, res) => {
  const id = Number(req.params.id);
  const [bk] = await query('SELECT BookingId, PatientId, Status FROM Booking WHERE BookingId=@id', { id });
  if (!bk) throw bad('Not found', 404);
  if (bk.Status !== 'Confirmed') throw bad(`Cannot change a booking that is already ${bk.Status}`);
  const { date, vt, slot } = await wantedSlot(req.body || {});
  await withTransaction(async (tx) => {
    await claimToken(tx, date, vt, slot, id);
    await oneTokenPerDay(tx, bk.PatientId, date, id);
    await query(`UPDATE Booking SET ConfirmTime=CAST(@w AS DATETIME), TokenNo=@tn, VisitType=@vt WHERE BookingId=@id`,
      { w: `${date} ${slot.Time}`, tn: slot.TokenNo, vt, id }, tx);
  });
  const [full] = await query(`${BOOKING_SELECT} WHERE b.BookingId=@id`, { id });
  res.json(full);
}));

/* ---------- Follow-up patients ---------- */
// One row per scheduled follow-up date of each patient's latest visit.
// A date counts as Confirmed when the patient has a booking on it or before the next scheduled date.
router.get('/follow-ups', h(async (req, res) => {
  const { from, to } = req.query;
  res.json(await query(`
    WITH fu AS (
      SELECT VisitFollowUpId, VisitId, FollowUpDate,
             LEAD(FollowUpDate) OVER (PARTITION BY VisitId ORDER BY FollowUpDate) AS NextDate,
             ROW_NUMBER() OVER (PARTITION BY VisitId ORDER BY FollowUpDate) AS SessionNo,
             COUNT(*) OVER (PARTITION BY VisitId) AS Sessions
      FROM VisitFollowUp)
    SELECT fu.VisitFollowUpId, fu.FollowUpDate, fu.SessionNo, fu.Sessions,
           v.VisitId, v.VisitDate, v.AssessmentNotes, v.PatientId,
           p.PatientCode, p.Name AS PatientName, p.MobileNo, v.DoctorId, e.Name AS DoctorName,
           CASE WHEN EXISTS (SELECT 1 FROM Booking b WHERE b.PatientId=v.PatientId AND b.Status<>'Cancelled'
                              AND CAST(b.ConfirmTime AS DATE) >= fu.FollowUpDate
                              AND (fu.NextDate IS NULL OR CAST(b.ConfirmTime AS DATE) < fu.NextDate)) THEN 'Confirmed'
                WHEN fu.FollowUpDate < CAST(GETDATE() AS DATE) THEN 'Missed'
                ELSE 'Pending' END AS FollowUpStatus
    FROM fu
    JOIN Visit v ON v.VisitId=fu.VisitId
    JOIN Patient p ON p.PatientId=v.PatientId
    LEFT JOIN Employee e ON e.EmployeeId=v.DoctorId
    WHERE (@f IS NULL OR fu.FollowUpDate >= @f) AND (@t IS NULL OR fu.FollowUpDate <= @t)
      AND NOT EXISTS (SELECT 1 FROM Visit v2 WHERE v2.PatientId=v.PatientId AND v2.VisitId>v.VisitId)
    ORDER BY fu.FollowUpDate, p.Name`, { f: nz(from) || null, t: nz(to) || null }));
}));

// Move one follow-up date (Follow-up Patients screen). Visit.FollowUpDate keeps the earliest of the visit's dates.
router.put('/follow-ups/:id', h(async (req, res) => {
  const id = Number(req.params.id);
  const d = String(req.body?.FollowUpDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw bad('Enter a valid follow-up date');
  const [fu] = await query(`SELECT f.VisitFollowUpId, f.VisitId, CONVERT(char(10), v.VisitDate, 23) AS VisitDay
    FROM VisitFollowUp f JOIN Visit v ON v.VisitId=f.VisitId WHERE f.VisitFollowUpId=@id`, { id });
  if (!fu) throw bad('Follow-up not found', 404);
  if (d < fu.VisitDay) throw bad('Follow-up date cannot be before the visit date');
  const [dup] = await query('SELECT 1 AS x FROM VisitFollowUp WHERE VisitId=@v AND FollowUpDate=@d AND VisitFollowUpId<>@id',
    { v: fu.VisitId, d, id });
  if (dup) throw bad('This patient already has a follow-up on that date');
  await withTransaction(async (tx) => {
    await query('UPDATE VisitFollowUp SET FollowUpDate=@d WHERE VisitFollowUpId=@id', { d, id }, tx);
    await query('UPDATE Visit SET FollowUpDate=(SELECT MIN(FollowUpDate) FROM VisitFollowUp WHERE VisitId=@v) WHERE VisitId=@v',
      { v: fu.VisitId }, tx);
  });
  res.json({ ok: true });
}));

/* ---------- Treatment master ---------- */
router.get('/treatments', h(async (req, res) => {
  res.json(await query('SELECT * FROM Treatment WHERE IsActive=1 ORDER BY TreatmentName'));
}));

router.post('/treatments', h(async (req, res) => {
  const b = req.body || {};
  if (!b.TreatmentName?.trim()) throw bad('Treatment is required');
  const p = { n: b.TreatmentName.trim(), e: nz(b.Exercise), f: num(b.Fee) };
  if (b.TreatmentId) {
    await query('UPDATE Treatment SET TreatmentName=@n, Exercise=@e, Fee=@f WHERE TreatmentId=@id', { ...p, id: b.TreatmentId });
  } else {
    await query('INSERT INTO Treatment (TreatmentName, Exercise, Fee) VALUES (@n,@e,@f)', p);
  }
  res.json({ ok: true });
}));

router.delete('/treatments/:id', h(async (req, res) => {
  await query('UPDATE Treatment SET IsActive=0 WHERE TreatmentId=@id', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- Follow-up options ---------- */
// Entries the doctor adds to the Examine "Visit" (repeat every N days) and "For" (span of N days)
// drop-downs. The built-in choices live in the frontend; only added ones are stored here.
const FOLLOW_UP_KINDS = ['repeat', 'span'];
let followUpTableReady = null;
const ensureFollowUpOptionTable = () => {
  followUpTableReady ||= query(`
    IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='FollowUpOption' AND xtype='U')
    CREATE TABLE FollowUpOption (
        OptionId  INT IDENTITY(1,1) PRIMARY KEY,
        Kind      NVARCHAR(10) NOT NULL,
        Label     NVARCHAR(60) NOT NULL,
        Days      INT NOT NULL,
        CreatedBy NVARCHAR(100) NULL,
        CreatedAt DATETIME NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_FollowUpOption UNIQUE (Kind, Days)
    );`).catch((e) => { followUpTableReady = null; throw e; });
  return followUpTableReady;
};

router.get('/follow-up-options', h(async (req, res) => {
  await ensureFollowUpOptionTable();
  res.json(await query('SELECT OptionId, Kind, Label, Days FROM FollowUpOption ORDER BY Kind, Days'));
}));

router.post('/follow-up-options', h(async (req, res) => {
  const b = req.body || {};
  const label = String(b.Label || '').trim();
  const days = Math.round(Number(b.Days));
  if (!FOLLOW_UP_KINDS.includes(b.Kind)) throw bad('Invalid option type');
  if (!label) throw bad('Name is required');
  if (label.length > 60) throw bad('Name is too long');
  if (!Number.isFinite(days) || days < 1 || days > 365) throw bad('Days must be between 1 and 365');
  await ensureFollowUpOptionTable();
  const [dup] = await query('SELECT OptionId, Kind, Label, Days FROM FollowUpOption WHERE Kind=@k AND Days=@d', { k: b.Kind, d: days });
  if (dup) return res.json(dup); // same number of days already listed: reuse it
  const [row] = await query(`INSERT INTO FollowUpOption (Kind, Label, Days, CreatedBy)
    OUTPUT INSERTED.OptionId, INSERTED.Kind, INSERTED.Label, INSERTED.Days VALUES (@k, @l, @d, @u)`,
  { k: b.Kind, l: label, d: days, u: req.user.userName });
  res.json(row);
}));

// Rename an entry; the new name may change its number of days too.
router.put('/follow-up-options/:id', h(async (req, res) => {
  const b = req.body || {};
  const id = Number(req.params.id);
  const label = String(b.Label || '').trim();
  const days = Math.round(Number(b.Days));
  if (!label) throw bad('Name is required');
  if (label.length > 60) throw bad('Name is too long');
  if (!Number.isFinite(days) || days < 1 || days > 365) throw bad('Days must be between 1 and 365');
  await ensureFollowUpOptionTable();
  const [cur] = await query('SELECT OptionId, Kind FROM FollowUpOption WHERE OptionId=@id', { id });
  if (!cur) throw bad('Entry not found', 404);
  const [dup] = await query('SELECT 1 AS x FROM FollowUpOption WHERE Kind=@k AND Days=@d AND OptionId<>@id', { k: cur.Kind, d: days, id });
  if (dup) throw bad('That number of days is already in the list');
  const [row] = await query(`UPDATE FollowUpOption SET Label=@l, Days=@d
    OUTPUT INSERTED.OptionId, INSERTED.Kind, INSERTED.Label, INSERTED.Days WHERE OptionId=@id`, { l: label, d: days, id });
  res.json(row);
}));

router.delete('/follow-up-options/:id', h(async (req, res) => {
  await ensureFollowUpOptionTable();
  await query('DELETE FROM FollowUpOption WHERE OptionId=@id', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- Examine ---------- */
// The structured Assessment Notes form (histories, observation, palpation, examination, special tests)
// arrives as an object and is kept as JSON in Visit.AssessmentData.
function assessmentData(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('Invalid assessment details');
  const s = JSON.stringify(v);
  if (s.length > 100000) throw bad('Assessment details are too long');
  return s === '{}' ? null : s;
}
const withAssessment = (v) => {
  let data = null;
  try { data = v.AssessmentData ? JSON.parse(v.AssessmentData) : null; } catch { /* leave empty */ }
  return { ...v, AssessmentData: data };
};

// Follow-up dates from the form: FollowUpDates (list) or the older single FollowUpDate.
function followUpDates(b) {
  const list = Array.isArray(b.FollowUpDates) ? b.FollowUpDates : (b.FollowUpDate ? [b.FollowUpDate] : []);
  const out = [...new Set(list.filter(Boolean).map((d) => String(d).slice(0, 10)))].sort();
  if (out.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))) throw bad('Invalid follow-up date');
  if (out.length > 90) throw bad('Too many follow-up dates');
  return out;
}

async function saveFollowUps(visitId, dates, tx) {
  await query('DELETE FROM VisitFollowUp WHERE VisitId=@v', { v: visitId }, tx);
  for (const d of dates) await query('INSERT INTO VisitFollowUp (VisitId, FollowUpDate) VALUES (@v, @d)', { v: visitId, d }, tx);
}

const followUpsOf = async (visitIds) => (visitIds.length
  ? query(`SELECT VisitId, CONVERT(CHAR(10), FollowUpDate, 23) AS D FROM VisitFollowUp
      WHERE VisitId IN (SELECT value FROM STRING_SPLIT(@ids, ',')) ORDER BY FollowUpDate`, { ids: visitIds.join(',') })
  : []);

router.post('/visits', h(async (req, res) => {
  const b = req.body || {};
  if (!b.PatientId) throw bad('Select a patient');
  const treatments = Array.isArray(b.treatments) ? b.treatments : [];
  const treatmentFee = treatments.reduce((s, t) => s + num(t.Fee), 0);
  const dates = followUpDates(b);
  const ad = assessmentData(b.AssessmentData);
  await ensureAssessmentSchema();
  const out = await withTransaction(async (tx) => {
    if (b.BookingId) {
      const [bk] = await query('SELECT Status FROM Booking WITH (UPDLOCK) WHERE BookingId=@id', { id: Number(b.BookingId) }, tx);
      if (!bk) throw bad('Booking not found', 404);
      if (bk.Status !== 'Confirmed') throw bad(`This patient is already ${bk.Status}`);
    }
    const [v] = await query(`INSERT INTO Visit (BookingId, PatientId, DoctorId, AssessmentNotes, AssessmentData, FollowUpDate, DoctorFee, TreatmentFee, CreatedBy)
      OUTPUT INSERTED.VisitId VALUES (@b, @p, @d, @n, @ad, @fu, @df, @tf, @u)`, {
      ad,
      b: b.BookingId ? Number(b.BookingId) : null, p: Number(b.PatientId), d: b.DoctorId ? Number(b.DoctorId) : null,
      n: nz(b.AssessmentNotes), fu: dates[0] || null, df: num(b.DoctorFee), tf: treatmentFee, u: req.user.userName,
    }, tx);
    await saveFollowUps(v.VisitId, dates, tx);
    for (const t of treatments) {
      await query(`INSERT INTO VisitTreatment (VisitId, TreatmentId, TreatmentName, Exercise, Fee)
        VALUES (@v, @tid, @n, @e, @f)`, {
        v: v.VisitId, tid: t.TreatmentId ? Number(t.TreatmentId) : null, n: String(t.TreatmentName || ''),
        e: nz(t.Exercise), f: num(t.Fee),
      }, tx);
    }
    if (b.BookingId) await query(`UPDATE Booking SET Status='Examined' WHERE BookingId=@id`, { id: Number(b.BookingId) }, tx);
    return v;
  });
  res.json(out);
}));

// The assessment recorded for a booking (to edit it again from the Confirm Patient List).
router.get('/visits/by-booking/:bookingId', h(async (req, res) => {
  await ensureAssessmentSchema();
  const [v] = await query('SELECT TOP 1 * FROM Visit WHERE BookingId=@b ORDER BY VisitId DESC', { b: Number(req.params.bookingId) });
  if (!v) throw bad('No assessment recorded for this booking', 404);
  const treatments = await query('SELECT * FROM VisitTreatment WHERE VisitId=@v ORDER BY VisitTreatmentId', { v: v.VisitId });
  const fus = await followUpsOf([v.VisitId]);
  res.json({ ...withAssessment(v), treatments, FollowUpDates: fus.map((x) => x.D) });
}));

// Update an assessment: notes, follow-up, fee and the treatment list (replaced). Not once it is billed.
router.put('/visits/:id', h(async (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const treatments = Array.isArray(b.treatments) ? b.treatments : [];
  const treatmentFee = treatments.reduce((s, t) => s + num(t.Fee), 0);
  const dates = followUpDates(b);
  const ad = assessmentData(b.AssessmentData);
  await ensureAssessmentSchema();
  await withTransaction(async (tx) => {
    const [v] = await query('SELECT IsBilled, BookingId FROM Visit WITH (UPDLOCK) WHERE VisitId=@id', { id }, tx);
    if (!v) throw bad('Assessment not found', 404);
    if (v.IsBilled) throw bad('This visit is already billed and cannot be changed');
    await query(`UPDATE Visit SET AssessmentNotes=@n, AssessmentData=@ad, FollowUpDate=@fu, DoctorFee=@df, TreatmentFee=@tf WHERE VisitId=@id`, {
      id, ad, n: nz(b.AssessmentNotes), fu: dates[0] || null, df: num(b.DoctorFee), tf: treatmentFee,
    }, tx);
    await saveFollowUps(id, dates, tx);
    await query('DELETE FROM VisitTreatment WHERE VisitId=@id', { id }, tx);
    for (const t of treatments) {
      await query(`INSERT INTO VisitTreatment (VisitId, TreatmentId, TreatmentName, Exercise, Fee)
        VALUES (@v, @tid, @n, @e, @f)`, {
        v: id, tid: t.TreatmentId ? Number(t.TreatmentId) : null, n: String(t.TreatmentName || ''),
        e: nz(t.Exercise), f: num(t.Fee),
      }, tx);
    }
    if (v.BookingId) await query(`UPDATE Booking SET Status='Examined' WHERE BookingId=@b AND Status='Confirmed'`, { b: v.BookingId }, tx);
  });
  res.json({ ok: true });
}));

/* ---------- Patient History (visit-wise) ---------- */
router.get('/visits', h(async (req, res) => {
  const { patientId } = req.query;
  if (!patientId) throw bad('patientId is required');
  await ensureAssessmentSchema();
  const visits = await query(`
    SELECT v.*, e.Name AS DoctorName, bl.BillId, bl.BillNo, bl.NetAmount
    FROM Visit v
    LEFT JOIN Employee e ON e.EmployeeId=v.DoctorId
    LEFT JOIN Bill bl ON bl.VisitId=v.VisitId
    WHERE v.PatientId=@p ORDER BY v.VisitDate DESC`, { p: Number(patientId) });
  const items = visits.length ? await query(`SELECT vt.* FROM VisitTreatment vt
    JOIN Visit v ON v.VisitId=vt.VisitId WHERE v.PatientId=@p`, { p: Number(patientId) }) : [];
  const fus = await followUpsOf(visits.map((v) => v.VisitId));
  res.json(visits.map((v) => ({
    ...withAssessment(v),
    treatments: items.filter((i) => i.VisitId === v.VisitId),
    FollowUpDates: fus.filter((x) => x.VisitId === v.VisitId).map((x) => x.D),
  })));
}));

/* ---------- Billing ---------- */
// Unbilled visits. ?date=YYYY-MM-DD limits it to that day's visits (the Billing screen sends today).
router.get('/billing/pending', h(async (req, res) => {
  const date = nz(req.query.date) || null;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('Invalid date');
  res.json(await query(`
    SELECT v.VisitId, v.VisitDate, v.PatientId, v.DoctorFee, v.TreatmentFee, p.PatientCode, p.Name AS PatientName,
           p.MobileNo, e.Name AS DoctorName
    FROM Visit v JOIN Patient p ON p.PatientId=v.PatientId
    LEFT JOIN Employee e ON e.EmployeeId=v.DoctorId
    WHERE v.IsBilled=0 AND (@d IS NULL OR CAST(v.VisitDate AS DATE) = @d)
    ORDER BY v.VisitDate DESC`, { d: date }));
}));

router.post('/bills', h(async (req, res) => {
  const b = req.body || {};
  if (!b.PatientId) throw bad('Select a patient');
  const df = num(b.DoctorFee), tf = num(b.TreatmentFee), disc = num(b.Discount);
  const net = df + tf - disc;
  if (net < 0) throw bad('Discount cannot exceed the total');
  const out = await withTransaction(async (tx) => {
    if (b.VisitId) {
      const [v] = await query('SELECT IsBilled, BookingId FROM Visit WITH (UPDLOCK) WHERE VisitId=@id', { id: Number(b.VisitId) }, tx);
      if (!v) throw bad('Visit not found', 404);
      if (v.IsBilled) throw bad('This visit is already billed');
      await query('UPDATE Visit SET IsBilled=1 WHERE VisitId=@id', { id: Number(b.VisitId) }, tx);
      if (v.BookingId) await query(`UPDATE Booking SET Status='Billed' WHERE BookingId=@id`, { id: v.BookingId }, tx);
    }
    const [row] = await query(`INSERT INTO Bill (VisitId, PatientId, DoctorFee, TreatmentFee, Discount, NetAmount, PaymentMode, CreatedBy)
      OUTPUT INSERTED.BillId VALUES (@v, @p, @df, @tf, @d, @net, @pm, @u)`, {
      v: b.VisitId ? Number(b.VisitId) : null, p: Number(b.PatientId), df, tf, d: disc, net,
      pm: b.PaymentMode || 'Cash', u: req.user.userName,
    }, tx);
    return row;
  });
  res.json(out);
}));

router.get('/bills', h(async (req, res) => {
  const { from, to, search = '' } = req.query;
  res.json(await query(`
    SELECT bl.*, p.PatientCode, p.Name AS PatientName, p.MobileNo
    FROM Bill bl JOIN Patient p ON p.PatientId=bl.PatientId
    WHERE (@f IS NULL OR CAST(bl.BillDate AS DATE) >= @f) AND (@t IS NULL OR CAST(bl.BillDate AS DATE) <= @t)
      AND (@s='' OR p.Name LIKE '%'+@s+'%' OR p.MobileNo LIKE '%'+@s+'%' OR bl.BillNo LIKE '%'+@s+'%')
    ORDER BY bl.BillId DESC`, { f: nz(from) || null, t: nz(to) || null, s: String(search).trim() }));
}));

router.get('/bills/:id', h(async (req, res) => {
  const bill = await loadBill(req.params.id);
  if (!bill) throw bad('Bill not found', 404);
  res.json(bill);
}));

/* ---------- Dashboard ---------- */
router.get('/dashboard', h(async (req, res) => {
  const [r] = await query(`
    DECLARE @today DATE = CAST(GETDATE() AS DATE);
    SELECT
      (SELECT COUNT(*) FROM Patient WHERE IsActive=1) AS TotalPatients,
      (SELECT COUNT(*) FROM Patient WHERE IsActive=1 AND CAST(CreatedAt AS DATE)=@today) AS NewPatients,
      (SELECT COUNT(*) FROM Booking WHERE CAST(ConfirmTime AS DATE)=@today AND Status<>'Cancelled') AS TodayConfirmed,
      (SELECT COUNT(*) FROM Booking WHERE CAST(ConfirmTime AS DATE)=@today AND Status='Confirmed') AS Waiting,
      (SELECT COUNT(*) FROM Visit WHERE CAST(VisitDate AS DATE)=@today) AS Examined,
      (SELECT COUNT(*) FROM VisitFollowUp f JOIN Visit v ON v.VisitId=f.VisitId WHERE f.FollowUpDate=@today
         AND NOT EXISTS (SELECT 1 FROM Visit v2 WHERE v2.PatientId=v.PatientId AND v2.VisitId>v.VisitId)) AS FollowUpsToday,
      (SELECT ISNULL(SUM(NetAmount),0) FROM Bill WHERE CAST(BillDate AS DATE)=@today) AS TodayCollection,
      (SELECT COUNT(*) FROM Visit WHERE IsBilled=0) AS PendingBills`);
  res.json(r);
}));

export default router;
