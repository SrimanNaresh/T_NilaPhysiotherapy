// Re-runnable schema + seed script for Nila Physiotherapy.
// Creates the database itself (if missing), then every table with IF NOT EXISTS
// guards, so running it again on a live database is safe.
import crypto from 'crypto';
import sql from 'mssql';
import dotenv from 'dotenv';
import { hashPassword } from '../utils/password.js';
import { ASSESSMENT_SCHEMA_SQL } from '../routes/assessmentOptions.js';

dotenv.config();

const base = {
  server: process.env.DB_SERVER,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  port: Number(process.env.DB_PORT) || 1433,
  options: {
    encrypt: process.env.DB_ENCRYPT === 'true',
    trustServerCertificate: process.env.DB_TRUST_CERT === 'true',
    enableArithAbort: true,
  },
};
const DB = process.env.DB_NAME;

const schema = `
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='ClinicMaster' AND xtype='U')
CREATE TABLE ClinicMaster (
    ClinicId    INT IDENTITY(1,1) PRIMARY KEY,
    ClinicName  NVARCHAR(200) NOT NULL,
    DoctorName  NVARCHAR(200) NULL,
    EmailId     NVARCHAR(200) NULL,
    ContactNo   NVARCHAR(50)  NULL,
    Address     NVARCHAR(500) NULL,
    Logo        NVARCHAR(MAX) NULL,
    AppName     NVARCHAR(100) NULL,
    UpdatedAt   DATETIME NOT NULL DEFAULT GETDATE()
);

-- WhatsApp sender: the clinic's or the doctor's number. It is verified when the phone that scans
-- the WhatsApp QR code is this same number (WhatsAppVerifiedAt); changing the number clears it.
IF COL_LENGTH('ClinicMaster', 'WhatsAppNo') IS NULL
ALTER TABLE ClinicMaster ADD
    WhatsAppNo         NVARCHAR(20) NULL,
    WhatsAppOwner      NVARCHAR(10) NULL,
    WhatsAppVerifiedAt DATETIME     NULL;

-- Second WhatsApp number, and which one (1 or 2) sends when staff do not pick (NULL = the first).
IF COL_LENGTH('ClinicMaster', 'WhatsAppNo2') IS NULL
ALTER TABLE ClinicMaster ADD
    WhatsAppNo2         NVARCHAR(20) NULL,
    WhatsAppOwner2      NVARCHAR(10) NULL,
    WhatsAppVerifiedAt2 DATETIME     NULL,
    WhatsAppDefault     TINYINT      NULL;

-- WhatsApp message templates staff pick when sending ({name} = patient, {clinic} = clinic name).
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='WhatsAppTemplate' AND xtype='U')
BEGIN
CREATE TABLE WhatsAppTemplate (
    TemplateId INT IDENTITY(1,1) PRIMARY KEY,
    Name       NVARCHAR(100) NOT NULL,
    Body       NVARCHAR(MAX) NOT NULL,
    IsDefault  BIT NOT NULL DEFAULT 0,
    CreatedAt  DATETIME NOT NULL DEFAULT GETDATE(),
    UpdatedAt  DATETIME NOT NULL DEFAULT GETDATE()
);
INSERT INTO WhatsAppTemplate (Name, Body, IsDefault) VALUES (N'Thank you for contacting',
  N'Thank you for contacting Nila Physiotherapy! Please let us know how we can help you.' + CHAR(10) + CHAR(10)
  + N'நிலா பிசியோதெரபியை தொடர்பு கொண்டதற்கு நன்றி! உங்களுக்கு எப்படி உதவ முடியும் என்பதை எங்களுக்குத் தெரியப்படுத்தவும்.', 1);
END

-- Letterhead details for printed sheets.
IF COL_LENGTH('ClinicMaster', 'Qualification') IS NULL
ALTER TABLE ClinicMaster ADD
    Qualification NVARCHAR(100) NULL,
    Designation   NVARCHAR(150) NULL,
    RegdNo        NVARCHAR(50)  NULL;

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Validity' AND xtype='U')
CREATE TABLE Validity (
    ValidityId  INT IDENTITY(1,1) PRIMARY KEY,
    PlanName    NVARCHAR(100) NOT NULL,
    StartDate   DATE NOT NULL,
    EndDate     DATE NOT NULL,
    Notes       NVARCHAR(500) NULL,
    CreatedAt   DATETIME NOT NULL DEFAULT GETDATE()
);

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='AppUser' AND xtype='U')
CREATE TABLE AppUser (
    UserId       INT IDENTITY(1,1) PRIMARY KEY,
    UserName     NVARCHAR(100) NOT NULL UNIQUE,
    FullName     NVARCHAR(200) NULL,
    PasswordHash NVARCHAR(300) NOT NULL,
    Role         NVARCHAR(50)  NOT NULL DEFAULT 'Reception',
    IsActive     BIT NOT NULL DEFAULT 1,
    CreatedAt    DATETIME NOT NULL DEFAULT GETDATE()
);

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='MenuAccess' AND xtype='U')
CREATE TABLE MenuAccess (
    UserId     INT NOT NULL,
    ScreenKey  NVARCHAR(100) NOT NULL,
    CONSTRAINT PK_MenuAccess PRIMARY KEY (UserId, ScreenKey),
    CONSTRAINT FK_MenuAccess_User FOREIGN KEY (UserId) REFERENCES AppUser(UserId) ON DELETE CASCADE
);

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Patient' AND xtype='U')
CREATE TABLE Patient (
    PatientId    INT IDENTITY(1,1) PRIMARY KEY,
    PatientCode  AS ('LP' + RIGHT('00000' + CAST(PatientId AS VARCHAR(10)), 5)) PERSISTED,
    Name         NVARCHAR(200) NOT NULL,
    MobileNo     NVARCHAR(20)  NULL,
    Age          INT NULL,
    Gender       NVARCHAR(10)  NULL,
    Address      NVARCHAR(500) NULL,
    Referral     NVARCHAR(200) NULL,
    IsActive     BIT NOT NULL DEFAULT 1,
    CreatedAt    DATETIME NOT NULL DEFAULT GETDATE()
);

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Employee' AND xtype='U')
CREATE TABLE Employee (
    EmployeeId  INT IDENTITY(1,1) PRIMARY KEY,
    Name        NVARCHAR(200) NOT NULL,
    MobileNo    NVARCHAR(20)  NULL,
    EmpType     NVARCHAR(20)  NOT NULL,           -- Reception | Doctor
    Address     NVARCHAR(500) NULL,
    WorkDays    NVARCHAR(100) NULL,               -- CSV: Mon,Tue,...  (Doctor only)
    FromTime    NVARCHAR(10)  NULL,               -- HH:mm             (Doctor only)
    ToTime      NVARCHAR(10)  NULL,
    BreakFrom   NVARCHAR(10)  NULL,
    BreakTo     NVARCHAR(10)  NULL,
    DoctorFee   DECIMAL(10,2) NULL,
    IsActive    BIT NOT NULL DEFAULT 1,
    CreatedAt   DATETIME NOT NULL DEFAULT GETDATE()
);

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Treatment' AND xtype='U')
CREATE TABLE Treatment (
    TreatmentId   INT IDENTITY(1,1) PRIMARY KEY,
    TreatmentName NVARCHAR(200) NOT NULL,
    Exercise      NVARCHAR(1000) NULL,
    Fee           DECIMAL(10,2) NOT NULL DEFAULT 0,
    IsActive      BIT NOT NULL DEFAULT 1,
    CreatedAt     DATETIME NOT NULL DEFAULT GETDATE()
);

-- Booking / Walk-in confirmation. Status: Confirmed -> Examined -> Billed (or Cancelled)
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Booking' AND xtype='U')
CREATE TABLE Booking (
    BookingId    INT IDENTITY(1,1) PRIMARY KEY,
    PatientId    INT NOT NULL,
    DoctorId     INT NULL,
    BookingType  NVARCHAR(20) NOT NULL DEFAULT 'Walk-in',   -- Booking | Walk-in | Follow-up
    ConfirmTime  DATETIME NOT NULL DEFAULT GETDATE(),
    Status       NVARCHAR(20) NOT NULL DEFAULT 'Confirmed',
    Notes        NVARCHAR(500) NULL,
    CreatedBy    NVARCHAR(100) NULL,
    CreatedAt    DATETIME NOT NULL DEFAULT GETDATE(),
    CONSTRAINT FK_Booking_Patient FOREIGN KEY (PatientId) REFERENCES Patient(PatientId),
    CONSTRAINT FK_Booking_Doctor  FOREIGN KEY (DoctorId)  REFERENCES Employee(EmployeeId)
);

-- Token generation: each doctor's working hours are split into tokens of TokenMinutes each.
IF COL_LENGTH('Employee', 'TokenMinutes') IS NULL
ALTER TABLE Employee ADD TokenMinutes INT NULL;
IF COL_LENGTH('Booking', 'TokenNo') IS NULL
ALTER TABLE Booking ADD TokenNo INT NULL;
-- Clinic | Home Visit: which token grid the token belongs to (NULL = Clinic, for older bookings).
IF COL_LENGTH('Booking', 'VisitType') IS NULL
ALTER TABLE Booking ADD VisitType NVARCHAR(20) NULL;
-- When the patient arrived (Patient Check-in › Confirm); NULL = not yet.
IF COL_LENGTH('Booking', 'CheckInTime') IS NULL
ALTER TABLE Booking ADD CheckInTime DATETIME NULL;

-- The clinic's token schedule (one row, Id=1), set on the Token Generation page.
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='TokenSchedule' AND xtype='U')
CREATE TABLE TokenSchedule (
    Id           INT PRIMARY KEY CHECK (Id = 1),
    WorkDays     NVARCHAR(100) NOT NULL,              -- CSV: Mon,Tue,...
    FromTime     NVARCHAR(10)  NOT NULL,              -- HH:mm (24h)
    ToTime       NVARCHAR(10)  NOT NULL,
    BreakFrom    NVARCHAR(10)  NULL,
    BreakTo      NVARCHAR(10)  NULL,
    TokenMinutes INT NOT NULL DEFAULT 15,
    UpdatedAt    DATETIME NOT NULL DEFAULT GETDATE()
);
-- Per-day token timing (one row per working day), set on the Token Generation page.
-- Replaces TokenSchedule, whose timing is copied in by the backend the first time it runs.
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='TokenDaySchedule' AND xtype='U')
CREATE TABLE TokenDaySchedule (
    DayName      NVARCHAR(3)  NOT NULL,               -- Mon, Tue, ...
    VisitType    NVARCHAR(20) NOT NULL DEFAULT 'Clinic', -- Clinic | Home Visit
    Session      NVARCHAR(10) NOT NULL DEFAULT '',       -- Clinic: Morning | Evening; Home Visit: ''
    FromTime     NVARCHAR(10) NOT NULL,               -- HH:mm (24h)
    ToTime       NVARCHAR(10) NOT NULL,
    BreakFrom    NVARCHAR(10) NULL,
    BreakTo      NVARCHAR(10) NULL,
    TokenMinutes INT NOT NULL DEFAULT 15,
    UpdatedAt    DATETIME NOT NULL DEFAULT GETDATE(),
    CONSTRAINT PK_TokenDaySchedule PRIMARY KEY (DayName, VisitType, Session)
);
-- Replaced by TokenSchedule; it only ever existed empty.
-- (Dynamic SQL, so the batch still compiles once the table is gone.)
IF OBJECT_ID('TokenSetting', 'U') IS NOT NULL
EXEC('IF NOT EXISTS (SELECT 1 FROM TokenSetting) DROP TABLE TokenSetting');

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Visit' AND xtype='U')
CREATE TABLE Visit (
    VisitId         INT IDENTITY(1,1) PRIMARY KEY,
    BookingId       INT NULL,
    PatientId       INT NOT NULL,
    DoctorId        INT NULL,
    VisitDate       DATETIME NOT NULL DEFAULT GETDATE(),
    AssessmentNotes NVARCHAR(MAX) NULL,
    FollowUpDate    DATE NULL,
    DoctorFee       DECIMAL(10,2) NOT NULL DEFAULT 0,
    TreatmentFee    DECIMAL(10,2) NOT NULL DEFAULT 0,
    IsBilled        BIT NOT NULL DEFAULT 0,
    CreatedBy       NVARCHAR(100) NULL,
    CONSTRAINT FK_Visit_Patient FOREIGN KEY (PatientId) REFERENCES Patient(PatientId),
    CONSTRAINT FK_Visit_Booking FOREIGN KEY (BookingId) REFERENCES Booking(BookingId)
);

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='VisitTreatment' AND xtype='U')
CREATE TABLE VisitTreatment (
    VisitTreatmentId INT IDENTITY(1,1) PRIMARY KEY,
    VisitId          INT NOT NULL,
    TreatmentId      INT NULL,
    TreatmentName    NVARCHAR(200) NOT NULL,
    Exercise         NVARCHAR(1000) NULL,
    Fee              DECIMAL(10,2) NOT NULL DEFAULT 0,
    CONSTRAINT FK_VisitTreatment_Visit FOREIGN KEY (VisitId) REFERENCES Visit(VisitId) ON DELETE CASCADE
);

-- Follow-up schedule: one row per date the doctor asked the patient to come back
-- (e.g. alternate days for a week). Visit.FollowUpDate keeps the first of these.
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='VisitFollowUp' AND xtype='U')
BEGIN
CREATE TABLE VisitFollowUp (
    VisitFollowUpId INT IDENTITY(1,1) PRIMARY KEY,
    VisitId         INT NOT NULL,
    FollowUpDate    DATE NOT NULL,
    CONSTRAINT FK_VisitFollowUp_Visit FOREIGN KEY (VisitId) REFERENCES Visit(VisitId) ON DELETE CASCADE,
    CONSTRAINT UQ_VisitFollowUp UNIQUE (VisitId, FollowUpDate)
);
INSERT INTO VisitFollowUp (VisitId, FollowUpDate) SELECT VisitId, FollowUpDate FROM Visit WHERE FollowUpDate IS NOT NULL;
END

-- Entries added to the Examine follow-up drop-downs: Kind 'repeat' = every Days days, 'span' = for Days days.
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='FollowUpOption' AND xtype='U')
CREATE TABLE FollowUpOption (
    OptionId  INT IDENTITY(1,1) PRIMARY KEY,
    Kind      NVARCHAR(10) NOT NULL,
    Label     NVARCHAR(60) NOT NULL,
    Days      INT NOT NULL,
    CreatedBy NVARCHAR(100) NULL,
    CreatedAt DATETIME NOT NULL DEFAULT GETDATE(),
    CONSTRAINT UQ_FollowUpOption UNIQUE (Kind, Days)
);

-- Master Details (Examine): titles grouped by Category ('Exercise' | 'Modality'), each with
-- an optional image and a list of sub-titles that have their own image. Images are data URLs.
-- Delete is soft (IsActive = 0).
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='MasterTitle' AND xtype='U')
CREATE TABLE MasterTitle (
    MasterTitleId INT IDENTITY(1,1) PRIMARY KEY,
    Category      NVARCHAR(20)  NOT NULL,
    Title         NVARCHAR(200) NOT NULL,
    Image         NVARCHAR(MAX) NULL,
    IsActive      BIT NOT NULL DEFAULT 1,
    CreatedBy     NVARCHAR(100) NULL,
    CreatedAt     DATETIME NOT NULL DEFAULT GETDATE(),
    UpdatedAt     DATETIME NULL
);

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='MasterSubTitle' AND xtype='U')
CREATE TABLE MasterSubTitle (
    MasterSubTitleId INT IDENTITY(1,1) PRIMARY KEY,
    MasterTitleId    INT NOT NULL,
    SubTitle         NVARCHAR(200) NOT NULL,
    Image            NVARCHAR(MAX) NULL,
    IsActive         BIT NOT NULL DEFAULT 1,
    CreatedBy        NVARCHAR(100) NULL,
    CreatedAt        DATETIME NOT NULL DEFAULT GETDATE(),
    UpdatedAt        DATETIME NULL,
    CONSTRAINT FK_MasterSubTitle_Title FOREIGN KEY (MasterTitleId) REFERENCES MasterTitle(MasterTitleId)
);

-- Per-patient notes on a Master Details image: numbered pins (JSON [{n,x,y,text}], x/y are
-- 0..1 fractions of the image) plus one common note. RefType 'title' | 'sub', RefId is that row's id.
IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='PatientImageMark' AND xtype='U')
CREATE TABLE PatientImageMark (
    MarkId     INT IDENTITY(1,1) PRIMARY KEY,
    PatientId  INT NOT NULL,
    RefType    NVARCHAR(10) NOT NULL,
    RefId      INT NOT NULL,
    Pins       NVARCHAR(MAX) NULL,
    CommonNote NVARCHAR(MAX) NULL,
    IsActive   BIT NOT NULL DEFAULT 1,
    CreatedBy  NVARCHAR(100) NULL,
    CreatedAt  DATETIME NOT NULL DEFAULT GETDATE(),
    UpdatedBy  NVARCHAR(100) NULL,
    UpdatedAt  DATETIME NULL,
    CONSTRAINT FK_PatientImageMark_Patient FOREIGN KEY (PatientId) REFERENCES Patient(PatientId)
);

IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='Bill' AND xtype='U')
CREATE TABLE Bill (
    BillId        INT IDENTITY(1,1) PRIMARY KEY,
    BillNo        AS ('B' + RIGHT('000000' + CAST(BillId AS VARCHAR(10)), 6)) PERSISTED,
    VisitId       INT NULL,
    PatientId     INT NOT NULL,
    BillDate      DATETIME NOT NULL DEFAULT GETDATE(),
    DoctorFee     DECIMAL(10,2) NOT NULL DEFAULT 0,
    TreatmentFee  DECIMAL(10,2) NOT NULL DEFAULT 0,
    Discount      DECIMAL(10,2) NOT NULL DEFAULT 0,
    NetAmount     DECIMAL(10,2) NOT NULL DEFAULT 0,
    PaymentMode   NVARCHAR(30) NULL,
    CreatedBy     NVARCHAR(100) NULL,
    CONSTRAINT FK_Bill_Patient FOREIGN KEY (PatientId) REFERENCES Patient(PatientId),
    CONSTRAINT FK_Bill_Visit   FOREIGN KEY (VisitId)   REFERENCES Visit(VisitId)
);
`;

async function main() {
  const master = await new sql.ConnectionPool({ ...base, database: 'master' }).connect();
  await master.request().query(`IF DB_ID(N'${DB}') IS NULL CREATE DATABASE [${DB}]`);
  await master.close();
  console.log('Database ready:', DB);

  const pool = await new sql.ConnectionPool({ ...base, database: DB }).connect();
  await pool.request().batch(schema);
  await pool.request().batch(ASSESSMENT_SCHEMA_SQL);
  console.log('Tables ready');

  const users = await pool.request().query('SELECT COUNT(*) AS c FROM AppUser');
  if (users.recordset[0].c === 0) {
    // The first admin's password comes from .env (never committed). If it isn't set,
    // a random one is generated and printed once here.
    const pwd = process.env.ADMIN_INITIAL_PASSWORD || crypto.randomBytes(9).toString('base64url');
    await pool.request()
      .input('h', sql.NVarChar, hashPassword(pwd))
      .query(`INSERT INTO AppUser (UserName, FullName, PasswordHash, Role) VALUES ('Admin','Administrator',@h,'Admin')`);
    console.log(process.env.ADMIN_INITIAL_PASSWORD
      ? 'Seeded user Admin with ADMIN_INITIAL_PASSWORD from .env'
      : `Seeded user Admin with generated password: ${pwd}  (change it after first login)`);
  }
  const clinic = await pool.request().query('SELECT COUNT(*) AS c FROM ClinicMaster');
  if (clinic.recordset[0].c === 0) {
    await pool.request().query(`INSERT INTO ClinicMaster (ClinicName, AppName) VALUES ('Nila Physiotherapy','Nila Physiotherapy')`);
  }
  const validity = await pool.request().query('SELECT COUNT(*) AS c FROM Validity');
  if (validity.recordset[0].c === 0) {
    await pool.request().query(`INSERT INTO Validity (PlanName, StartDate, EndDate, Notes)
      VALUES ('Annual', CAST(GETDATE() AS DATE), DATEADD(YEAR, 1, CAST(GETDATE() AS DATE)), 'Initial plan')`);
  }
  await pool.close();
  console.log('Done');
}

main().catch((e) => { console.error(e); process.exit(1); });
