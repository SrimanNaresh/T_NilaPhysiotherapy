// Configuration: Clinic Master, Validity, User Master, Menu Access
import { Router } from 'express';
import { query, h, bad, nz, withTransaction } from '../db/query.js';
import { hashPassword } from '../utils/password.js';
import { waNumber, ensureSenderCols } from './whatsapp.js';
import { logout as unlinkWhatsApp } from '../services/whatsapp.js';

const router = Router();

function adminOnly(req) {
  if (req.user.role !== 'Admin') throw bad('Only an Admin can change this', 403);
}

/* ---------- Clinic Master (single row) ---------- */
// Letterhead details (qualification, designation, registration no.), added after the table was made.
export const CLINIC_LETTERHEAD_SQL = `
IF COL_LENGTH('ClinicMaster', 'Qualification') IS NULL
ALTER TABLE ClinicMaster ADD
    Qualification NVARCHAR(100) NULL,
    Designation   NVARCHAR(150) NULL,
    RegdNo        NVARCHAR(50)  NULL;`;
let clinicColsReady = null;
const ensureClinicCols = () => {
  clinicColsReady ||= query(CLINIC_LETTERHEAD_SQL).then(ensureSenderCols).catch((e) => { clinicColsReady = null; throw e; });
  return clinicColsReady;
};

router.get('/clinic', h(async (req, res) => {
  await ensureClinicCols();
  const [row] = await query('SELECT TOP 1 * FROM ClinicMaster ORDER BY ClinicId');
  res.json(row || {});
}));

router.put('/clinic', h(async (req, res) => {
  const b = req.body || {};
  if (!b.ClinicName?.trim()) throw bad('Clinic Name is required');
  const p = {
    n: b.ClinicName.trim(), d: nz(b.DoctorName), e: nz(b.EmailId), c: nz(b.ContactNo),
    a: nz(b.Address), l: nz(b.Logo), app: nz(b.AppName),
    q: nz(b.Qualification), dg: nz(b.Designation), rg: nz(b.RegdNo),
    wn: b.WhatsAppNo ? waNumber(b.WhatsAppNo) : null,
    wo: ['Clinic', 'Doctor'].includes(b.WhatsAppOwner) ? b.WhatsAppOwner : 'Clinic',
    wn2: b.WhatsAppNo2 ? waNumber(b.WhatsAppNo2) : null,
    wo2: ['Clinic', 'Doctor'].includes(b.WhatsAppOwner2) ? b.WhatsAppOwner2 : 'Clinic',
  };
  // Sends by default: the ticked number, or the only one there is.
  p.wd = p.wn2 && (Number(b.WhatsAppDefault) === 2 || !p.wn) ? 2 : 1;
  if ((p.wn && p.wn.length < 11) || (p.wn2 && p.wn2.length < 11)) throw bad('Enter a valid WhatsApp number (10-digit mobile, or with country code)');
  if (p.wn && p.wn === p.wn2) throw bad('The two WhatsApp numbers must be different');
  await ensureClinicCols();
  const [row] = await query('SELECT TOP 1 ClinicId, WhatsAppNo, WhatsAppNo2 FROM ClinicMaster ORDER BY ClinicId');
  if (row) {
    // A new number has to be verified again.
    await query(`UPDATE ClinicMaster SET ClinicName=@n, DoctorName=@d, EmailId=@e, ContactNo=@c,
      Address=@a, Logo=@l, AppName=@app, Qualification=@q, Designation=@dg, RegdNo=@rg, WhatsAppNo=@wn, WhatsAppOwner=@wo,
      WhatsAppVerifiedAt=CASE WHEN ISNULL(WhatsAppNo,'')=ISNULL(@wn,'') THEN WhatsAppVerifiedAt END,
      WhatsAppNo2=@wn2, WhatsAppOwner2=@wo2, WhatsAppDefault=@wd,
      WhatsAppVerifiedAt2=CASE WHEN ISNULL(WhatsAppNo2,'')=ISNULL(@wn2,'') THEN WhatsAppVerifiedAt2 END,
      UpdatedAt=GETDATE() WHERE ClinicId=@id`, { ...p, id: row.ClinicId });
    // Second number removed: its phone must not stay linked with nothing on screen to unlink it.
    if (row.WhatsAppNo2 && !p.wn2) unlinkWhatsApp(2).catch((e) => console.error('WhatsApp unlink failed:', e.message));
  } else {
    await query(`INSERT INTO ClinicMaster (ClinicName, DoctorName, EmailId, ContactNo, Address, Logo, AppName, Qualification, Designation, RegdNo, WhatsAppNo, WhatsAppOwner, WhatsAppNo2, WhatsAppOwner2, WhatsAppDefault)
      VALUES (@n,@d,@e,@c,@a,@l,@app,@q,@dg,@rg,@wn,@wo,@wn2,@wo2,@wd)`, p);
  }
  res.json({ ok: true });
}));

/* ---------- Validity ---------- */
router.get('/validity', h(async (req, res) => {
  res.json(await query(`SELECT *, DATEDIFF(DAY, CAST(GETDATE() AS DATE), EndDate) AS DaysLeft
    FROM Validity ORDER BY EndDate DESC`));
}));

router.post('/validity', h(async (req, res) => {
  adminOnly(req);
  const b = req.body || {};
  if (!b.PlanName || !b.StartDate || !b.EndDate) throw bad('Plan, Start Date and End Date are required');
  if (b.EndDate < b.StartDate) throw bad('End Date must be after Start Date');
  const p = { p: b.PlanName, s: b.StartDate, e: b.EndDate, n: nz(b.Notes) };
  if (b.ValidityId) {
    await query('UPDATE Validity SET PlanName=@p, StartDate=@s, EndDate=@e, Notes=@n WHERE ValidityId=@id', { ...p, id: b.ValidityId });
  } else {
    await query('INSERT INTO Validity (PlanName, StartDate, EndDate, Notes) VALUES (@p,@s,@e,@n)', p);
  }
  res.json({ ok: true });
}));

router.delete('/validity/:id', h(async (req, res) => {
  adminOnly(req);
  await query('DELETE FROM Validity WHERE ValidityId=@id', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

/* ---------- User Master ---------- */
router.get('/users', h(async (req, res) => {
  res.json(await query('SELECT UserId, UserName, FullName, Role, IsActive, CreatedAt FROM AppUser ORDER BY UserName'));
}));

router.post('/users', h(async (req, res) => {
  adminOnly(req);
  const b = req.body || {};
  if (!b.UserName?.trim()) throw bad('User Name is required');
  const p = { u: b.UserName.trim(), f: nz(b.FullName), r: b.Role || 'Reception', a: b.IsActive === false ? 0 : 1 };
  const dup = await query('SELECT UserId FROM AppUser WHERE UserName=@u AND UserId<>@id', { u: p.u, id: b.UserId || 0 });
  if (dup.length) throw bad('User Name already exists');
  if (b.UserId) {
    if (Number(b.UserId) === Number(req.user.id) && (p.a === 0 || p.r !== 'Admin')) {
      throw bad('You cannot deactivate or demote your own account');
    }
    await query('UPDATE AppUser SET UserName=@u, FullName=@f, Role=@r, IsActive=@a WHERE UserId=@id', { ...p, id: b.UserId });
    if (b.Password) {
      await query('UPDATE AppUser SET PasswordHash=@hsh WHERE UserId=@id', { hsh: hashPassword(b.Password), id: b.UserId });
    }
  } else {
    if (!b.Password) throw bad('Password is required');
    await query('INSERT INTO AppUser (UserName, FullName, PasswordHash, Role, IsActive) VALUES (@u,@f,@hsh,@r,@a)',
      { ...p, hsh: hashPassword(b.Password) });
  }
  res.json({ ok: true });
}));

/* ---------- Menu Access ---------- */
router.get('/menu-access/:userId', h(async (req, res) => {
  const rows = await query('SELECT ScreenKey FROM MenuAccess WHERE UserId=@id', { id: Number(req.params.userId) });
  res.json(rows.map((r) => r.ScreenKey));
}));

router.put('/menu-access/:userId', h(async (req, res) => {
  adminOnly(req);
  const id = Number(req.params.userId);
  const screens = Array.isArray(req.body?.screens) ? req.body.screens : [];
  await withTransaction(async (tx) => {
    await query('DELETE FROM MenuAccess WHERE UserId=@id', { id }, tx);
    for (const s of screens) {
      await query('INSERT INTO MenuAccess (UserId, ScreenKey) VALUES (@id, @s)', { id, s: String(s) }, tx);
    }
  });
  res.json({ ok: true });
}));

export default router;
