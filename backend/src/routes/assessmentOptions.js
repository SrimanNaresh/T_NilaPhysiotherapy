// Assessment Notes (Examine): the clinic's own lists for the drop-downs (Build, Deformity, Muscle Tone…).
// Each entry belongs to one Field. Add, rename and (soft) delete from the drop-down itself.
// A visit stores the chosen text, so renaming or deleting an entry never changes saved assessments.
import { Router } from 'express';
import { query, h, bad } from '../db/query.js';

const router = Router();

// Field key -> starting entries (added once, when the list is first set up; the clinic can change them).
export const ASSESSMENT_FIELDS = {
  build: ['Average', 'Thin', 'Obese', 'Ectomorph', 'Mesomorph', 'Endomorph'],
  deformity: ['None', 'Kyphosis', 'Scoliosis', 'Lordosis', 'Genu varum', 'Genu valgum', 'Flat foot'],
  muscleTone: ['Normal', 'Hypotonia', 'Hypertonia', 'Spasticity', 'Rigidity'],
  palpationSwelling: ['Absent', 'Soft', 'Hard', 'Pitting', 'Non-pitting'],
  tenderness: ['Absent', 'Grade I', 'Grade II', 'Grade III', 'Grade IV'],
  crepitus: ['Absent', 'Present', 'Fine', 'Coarse'],
  endFeel: ['Normal', 'Hard', 'Soft', 'Firm', 'Empty', 'Springy block', 'Muscle spasm'],
  specialTests: ['SLR', "FABER's Test", 'Speed Test', 'Apprehension', 'Empty Can Test'],
  // Patient registration: who referred the patient.
  referral: ['Doctor', 'Hospital', 'Existing Patient', 'Friend / Relative', 'Google', 'Social Media', 'Walk-in'],
};

const q = (t) => `N'${t.replace(/'/g, "''")}'`;
// A list gets its starting entries only while it has never had any (so a list added later is filled in
// on an existing database too, and entries the clinic deleted never come back).
const seedSql = Object.entries(ASSESSMENT_FIELDS).map(([f, labels]) => `
    IF NOT EXISTS (SELECT 1 FROM AssessmentOption WHERE Field=${q(f)})
      INSERT INTO AssessmentOption (Field, Label, SortOrder) VALUES
      ${labels.map((l, i) => `(${q(f)}, ${q(l)}, ${i + 1})`).join(', ')};`).join('');

// Creates the option table, fills in the starting entries of each list and the Visit.AssessmentData column if missing.
// Runs once per server start; the server does not run initDb on its own.
// Also run by initDb, so a fresh database gets the same table and starting entries.
export const ASSESSMENT_SCHEMA_SQL = `
    IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='AssessmentOption' AND xtype='U')
    BEGIN
      CREATE TABLE AssessmentOption (
          OptionId  INT IDENTITY(1,1) PRIMARY KEY,
          Field     NVARCHAR(40)  NOT NULL,
          Label     NVARCHAR(100) NOT NULL,
          SortOrder INT NOT NULL DEFAULT 0,
          IsActive  BIT NOT NULL DEFAULT 1,
          CreatedBy NVARCHAR(100) NULL,
          CreatedAt DATETIME NOT NULL DEFAULT GETDATE(),
          UpdatedAt DATETIME NULL
      );
    END
    ${seedSql}
    IF COL_LENGTH('Visit', 'AssessmentData') IS NULL
      ALTER TABLE Visit ADD AssessmentData NVARCHAR(MAX) NULL;`;

let ready = null;
export const ensureAssessmentSchema = () => {
  ready ||= query(ASSESSMENT_SCHEMA_SQL)
    .catch((e) => { ready = null; throw e; });
  return ready;
};

const field = (v) => {
  if (!Object.hasOwn(ASSESSMENT_FIELDS, v)) throw bad('Unknown list');
  return v;
};
const label = (v) => {
  const s = String(v || '').trim();
  if (!s) throw bad('Name is required');
  if (s.length > 100) throw bad('Name is too long');
  return s;
};
const SELECT = 'SELECT OptionId, Field, Label FROM AssessmentOption';

router.get('/assessment-options', h(async (req, res) => {
  await ensureAssessmentSchema();
  res.json(await query(`${SELECT} WHERE IsActive=1 ORDER BY Field, SortOrder, Label`));
}));

router.post('/assessment-options', h(async (req, res) => {
  await ensureAssessmentSchema();
  const p = { f: field(req.body?.Field), l: label(req.body?.Label), u: req.user.userName };
  const [dup] = await query(`${SELECT} WHERE IsActive=1 AND Field=@f AND Label=@l`, p);
  if (dup) return res.json(dup); // already in the list: just use it
  const [row] = await query(`INSERT INTO AssessmentOption (Field, Label, SortOrder, CreatedBy)
    OUTPUT INSERTED.OptionId, INSERTED.Field, INSERTED.Label
    VALUES (@f, @l, (SELECT ISNULL(MAX(SortOrder), 0) + 1 FROM AssessmentOption WHERE Field=@f), @u)`, p);
  res.json(row);
}));

router.put('/assessment-options/:id', h(async (req, res) => {
  await ensureAssessmentSchema();
  const p = { id: Number(req.params.id), l: label(req.body?.Label) };
  const [cur] = await query(`${SELECT} WHERE OptionId=@id AND IsActive=1`, p);
  if (!cur) throw bad('Entry not found', 404);
  const [dup] = await query('SELECT 1 AS x FROM AssessmentOption WHERE IsActive=1 AND Field=@f AND Label=@l AND OptionId<>@id', { ...p, f: cur.Field });
  if (dup) throw bad(`"${p.l}" is already in the list`);
  const [row] = await query(`UPDATE AssessmentOption SET Label=@l, UpdatedAt=GETDATE()
    OUTPUT INSERTED.OptionId, INSERTED.Field, INSERTED.Label WHERE OptionId=@id`, p);
  res.json(row);
}));

router.delete('/assessment-options/:id', h(async (req, res) => {
  await ensureAssessmentSchema();
  await query('UPDATE AssessmentOption SET IsActive=0, UpdatedAt=GETDATE() WHERE OptionId=@id', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

export default router;
