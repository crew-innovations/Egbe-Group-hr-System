import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { pool, query } from './db.js';
import { checkPassword, hashPassword, isBcrypt } from './passwords.js';
import {
  canSetHireType, canTickStep, currentAssignment, expiryBand, hireTypes, isExpiring, isScoped,
  onboardingState, readinessOf, readyAllowed, siteAllowed, stepLabel, isoDays,
} from './rules.js';
import {
  dubaiDate, evaluatePunch, mapPunch, mapTimesheet, rebuildTimesheetLine,
} from './attendance.js';
import { mapNotification, notifyOfficeCap, notifyWorkerUsers } from './notify.js';
import { publishVacancy, pullWebsiteCandidates, removeWebsiteVacancy } from './website.js';

const uploadDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const cvTypes = new Set(['.pdf', '.doc', '.docx', '.jpg', '.jpeg', '.png']);
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (_req, file, cb) => {
      cb(null, `${randomBytes(12).toString('hex')}${path.extname(file.originalname).toLowerCase()}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
});

function receiveCv(handler) {
  return (req, res, next) => new Promise((resolve, reject) => {
    upload.single('cv')(req, res, (error) => {
      if (error) {
        reject(new HttpError(400, 'The CV must be a PDF, Word, or image file under 8 MB.'));
        return;
      }
      resolve(handler(req, res, next));
    });
  });
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const officeRead = {
  candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false,
  clientRead: true, clientWrite: false, siteWrite: false, contractWrite: false, roster: false,
  attendance: false, timesheetApprove: false, timesheetLock: false,
};
const caps = {
  admin: {
    portal: true, workerRead: true, workerEditIdentity: true, workerEditImmigration: true,
    workerEditPay: true, workerEditPlacements: true, staffManage: true, siteScoped: false, me: true,
    workerLogin: true, candidateRead: true, candidateWrite: true, requestManage: true,
    clientRead: true, clientWrite: true, siteWrite: true, contractWrite: true, roster: true,
    attendance: true, timesheetApprove: true, timesheetLock: true,
  },
  hr: {
    portal: true, workerRead: true, workerEditIdentity: true, workerEditImmigration: true,
    workerEditPay: true, workerEditPlacements: true, staffManage: false, siteScoped: false, me: false,
    workerLogin: true, candidateRead: true, candidateWrite: true, requestManage: true,
    clientRead: true, clientWrite: true, siteWrite: true, contractWrite: true, roster: true,
    attendance: true, timesheetApprove: true, timesheetLock: true,
  },
  recruiter: {
    portal: true, workerRead: true, workerEditIdentity: true, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    workerLogin: false, candidateRead: true, candidateWrite: true, requestManage: false,
    clientRead: true, clientWrite: false, siteWrite: false, contractWrite: false, roster: false,
    attendance: false, timesheetApprove: false, timesheetLock: false,
  },
  pro: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: true,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    ...officeRead,
  },
  payroll: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: true, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    ...officeRead,
    attendance: true, timesheetApprove: true, timesheetLock: true,
  },
  finance: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false,
    clientRead: true, clientWrite: true, siteWrite: false, contractWrite: true, roster: false,
    attendance: false, timesheetApprove: false, timesheetLock: false,
  },
  operations: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: true, staffManage: false, siteScoped: false, me: false,
    candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false,
    clientRead: true, clientWrite: false, siteWrite: true, contractWrite: false, roster: true,
    attendance: true, timesheetApprove: true, timesheetLock: false,
  },
  supervisor: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: true, me: false,
    candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false,
    clientRead: true, clientWrite: false, siteWrite: false, contractWrite: false, roster: true,
    attendance: true, timesheetApprove: true, timesheetLock: false,
  },
  worker: {
    portal: false, workerRead: false, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: true,
    workerLogin: false, candidateRead: false, candidateWrite: false, requestManage: false,
    clientRead: false, clientWrite: false, siteWrite: false, contractWrite: false, roster: false,
    attendance: false, timesheetApprove: false, timesheetLock: false,
  },
};

const staffRoles = {
  hr: { role: 'hr', roleLabel: 'HR', caps: caps.hr },
  recruiter: { role: 'recruiter', roleLabel: 'Recruiter', caps: caps.recruiter },
  pro: { role: 'pro', roleLabel: 'PRO', caps: caps.pro },
  payroll: { role: 'payroll', roleLabel: 'Payroll', caps: caps.payroll },
  finance: { role: 'finance', roleLabel: 'Finance', caps: caps.finance },
  operations: { role: 'operations', roleLabel: 'Operations', caps: caps.operations },
  supervisor: { role: 'supervisor', roleLabel: 'Supervisor', caps: caps.supervisor },
};

const officeRoles = {
  ...staffRoles,
  administrator: { role: 'administrator', roleLabel: 'Administrator', caps: caps.admin },
};

function emailOf(value) {
  return String(value || '').trim().toLowerCase();
}

function assertAccount(name, email, password) {
  if (!String(name || '').trim()) throw new HttpError(400, 'Enter the person’s name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  if (String(password || '').length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');
}

function capsForRole(role) {
  if (role === 'administrator') return caps.admin;
  if (role === 'worker') return caps.worker;
  return staffRoles[role]?.caps || null;
}

function mapUser(row) {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    name: row.name,
    role: row.role,
    roleLabel: row.role_label,
    caps: capsForRole(row.role) || row.caps,
    sites: row.sites || [],
    workerId: row.worker_id,
  };
}

function publicUser(user, portal) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    roleLabel: user.roleLabel,
    portal,
    caps: user.caps,
  };
}

function blankPay() {
  return {
    basic: '', allowHousing: '', allowTransport: '', allowFood: '', allowOther: '',
    paidLeavePerMonth: '2',
    payBasis: 'monthly', overtime: false, iban: '', wpsId: '', gratuity: 'basic', emirati: false,
  };
}

function blankWorker(body) {
  return {
    identity: {
      nameAr: '', dob: '', gender: '', whatsapp: '', phone: body.phone || '', nationality: body.nationality || '',
      address: '', emergencyName: '', emergencyPhone: '', language: 'English', trade: body.trade || '',
      skills: '', experience: '', availability: 'available', relationship: body.relationship, notes: '',
    },
    immigration: {
      passportNo: '', passportExpiry: '', visaType: '', visaNo: '', visaExpiry: '', eidNo: '', eidExpiry: '',
      permitNo: '', permitExpiry: '', sponsor: '', medical: '', insuranceExpiry: '', iloe: '',
    },
    contract: {
      workModel: '', category: '', hoursWeek: '', mohreContract: '', contractStart: '', contractEnd: '',
      probationEnd: '', notice: '', rehire: false, division: '', supervisor: '', shift: '', accommodation: '', transport: '',
    },
    pay: blankPay(),
  };
}

async function openSession(userId, portal) {
  const token = randomBytes(24).toString('hex');
  await query('DELETE FROM sessions WHERE user_id = $1 AND portal = $2', [userId, portal]);
  await query('INSERT INTO sessions (token, user_id, portal) VALUES ($1, $2, $3)', [token, userId, portal]);
  return token;
}

export async function userFromToken(token) {
  if (!token) return null;
  const result = await query(
    `SELECT u.*, s.portal
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = $1`,
    [token],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { user: mapUser(row), portal: row.portal };
}

async function placementsOf(workerId) {
  const result = await query(
    `SELECT id, status, client, site, start_date AS start, end_date AS "end",
            client_id AS "clientId", site_id AS "siteId"
     FROM placements WHERE worker_id = $1 ORDER BY sort_order, id`,
    [workerId],
  );
  return result.rows;
}

function mapClient(row) {
  return {
    id: row.id,
    legalName: row.legal_name,
    tradeLicence: row.trade_licence || '',
    tradeLicenceExpiry: row.trade_licence_expiry || '',
    trn: row.trn || '',
    address: row.address || '',
    sector: row.sector || '',
    accountManager: row.account_manager || '',
    paymentTerms: row.payment_terms || '',
    creditLimit: row.credit_limit || '',
    invoiceEmail: row.invoice_email || '',
    poRequired: Boolean(row.po_required),
    status: row.status,
    internal: Boolean(row.internal),
  };
}

function mapSite(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.legal_name || row.client_name || '',
    name: row.name,
    address: row.address || '',
    lat: row.lat,
    lng: row.lng,
    radiusM: row.radius_m,
    indoorOutdoor: row.indoor_outdoor || 'outdoor',
    inductionNote: row.induction_note || '',
    supervisorName: row.supervisor_name || '',
    clientStatus: row.client_status || '',
    outsideFence: row.outside_fence === 'block' ? 'block' : 'flag',
  };
}

function mapContract(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.legal_name || '',
    type: row.type,
    startDate: row.start_date || '',
    endDate: row.end_date || '',
    timesheetApproval: Boolean(row.timesheet_approval),
  };
}

function mapRate(row) {
  return {
    id: row.id,
    contractId: row.contract_id,
    trade: row.trade,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to || '',
    billNormal: row.bill_normal || '',
    billOt: row.bill_ot || '',
    billNight: row.bill_night || '',
    billHoliday: row.bill_holiday || '',
    payNormal: row.pay_normal || '',
    payOt: row.pay_ot || '',
    payNight: row.pay_night || '',
    payHoliday: row.pay_holiday || '',
  };
}

async function resolvePlacementTarget(body, existing = {}) {
  let clientId = body.clientId !== undefined ? (body.clientId || null) : existing.client_id;
  let siteId = body.siteId !== undefined ? (body.siteId || null) : existing.site_id;
  let clientName = body.client !== undefined ? String(body.client || '').trim() : existing.client || '';
  let siteName = body.site !== undefined ? String(body.site || '').trim() : existing.site || '';
  let clientStatus = '';
  let internal = false;
  if (siteId) {
    const site = await query(
      `SELECT s.*, c.legal_name, c.status AS client_status, c.internal
       FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.id = $1`,
      [siteId],
    );
    if (!site.rowCount) throw new HttpError(400, 'That site was not found.');
    clientId = site.rows[0].client_id;
    clientName = site.rows[0].legal_name;
    siteName = site.rows[0].name;
    clientStatus = site.rows[0].client_status;
    internal = Boolean(site.rows[0].internal);
  } else if (clientId) {
    const client = await query('SELECT * FROM clients WHERE id = $1', [clientId]);
    if (!client.rowCount) throw new HttpError(400, 'That client was not found.');
    clientName = client.rows[0].legal_name;
    clientStatus = client.rows[0].status;
    internal = Boolean(client.rows[0].internal);
  }
  if (!clientName || !siteName) throw new HttpError(400, 'Enter the client and the site.');
  return { clientId, siteId, clientName, siteName, clientStatus, internal };
}

async function documentsOf(workerId) {
  const result = await query(
    `SELECT id, type, number, expiry, file_name AS "fileName", versions
     FROM documents WHERE worker_id = $1 ORDER BY id`,
    [workerId],
  );
  return result.rows;
}

async function loginName(workerId) {
  const result = await query('SELECT email FROM users WHERE worker_id = $1', [workerId]);
  return result.rows[0]?.email || '';
}

function summary(worker, placements, hasLogin = false) {
  const ready = readinessOf(worker);
  return {
    id: worker.id,
    name: worker.name,
    relationship: worker.identity.relationship,
    trade: worker.identity.trade,
    nationality: worker.identity.nationality,
    phone: worker.identity.phone,
    visaExpiry: worker.immigration.visaExpiry,
    assignment: currentAssignment(placements),
    hasLogin,
    readiness: { status: ready.status, reasons: ready.reasons },
  };
}

async function project(worker, user) {
  const placements = await placementsOf(worker.id);
  const scoped = isScoped(user);
  const visiblePlacements = scoped
    ? placements.filter((row) => siteAllowed(row.site, user.sites))
    : placements;
  const ready = readinessOf(worker);
  const loginEmail = await loginName(worker.id);
  const base = {
    ...summary(worker, placements, Boolean(loginEmail)),
    limited: scoped,
    warnings: scoped ? [] : ready.warnings,
    placements: visiblePlacements,
    documents: scoped ? [] : await documentsOf(worker.id),
    loginEmail,
    candidate: await candidateOf(worker.candidateId),
    hasFacePhoto: Boolean(worker.facePhoto),
    hasClockPin: Boolean(worker.clockPinHash),
    can: {
      identity: user.caps.workerEditIdentity,
      immigration: user.caps.workerEditImmigration,
      pay: user.caps.workerEditPay,
      placements: user.caps.workerEditPlacements,
      documents: user.caps.workerEditIdentity || user.caps.workerEditImmigration,
      login: Boolean(user.caps.workerLogin),
    },
  };
  if (scoped) {
    return {
      ...base,
      identity: {
        phone: worker.identity.phone,
        whatsapp: worker.identity.whatsapp,
        trade: worker.identity.trade,
        nationality: worker.identity.nationality,
        relationship: worker.identity.relationship,
      },
      immigration: null,
      contract: null,
      pay: null,
    };
  }
  return {
    ...base,
    identity: worker.identity,
    immigration: worker.immigration,
    contract: worker.contract,
    pay: user.caps.workerEditPay ? worker.pay : null,
  };
}

function mapWorker(row) {
  return {
    id: row.id,
    name: row.name,
    identity: row.identity,
    immigration: row.immigration,
    contract: row.contract,
    pay: row.pay,
    candidateId: row.candidate_id || null,
    hireType: row.hire_type || '',
    steps: row.steps || [],
    facePhoto: row.face_photo || '',
    faceDescriptor: row.face_descriptor || null,
    clockPinHash: row.clock_pin_hash || '',
    privacyAcceptedAt: row.privacy_accepted_at || null,
  };
}

async function attachSteps(workers) {
  if (!workers.length) return workers;
  const result = await query(
    `SELECT s.worker_id, s.step_key, s.done, s.note, s.done_at, u.name AS done_by_name
     FROM onboarding_steps s
     LEFT JOIN users u ON u.id = s.done_by
     WHERE s.worker_id = ANY($1::int[])
     ORDER BY s.id`,
    [workers.map((worker) => worker.id)],
  );
  const grouped = new Map();
  for (const row of result.rows) {
    const list = grouped.get(row.worker_id) || [];
    list.push({
      key: row.step_key,
      done: row.done,
      note: row.note || '',
      doneAt: row.done_at,
      doneBy: row.done_by_name || '',
    });
    grouped.set(row.worker_id, list);
  }
  return workers.map((worker) => ({ ...worker, steps: grouped.get(worker.id) || [] }));
}

function checklistPayload(worker, user) {
  const type = hireTypes[worker.hireType];
  const state = onboardingState(worker);
  const ready = readinessOf(worker);
  const saved = new Map((worker.steps || []).map((step) => [step.key, step]));
  return {
    id: worker.id,
    name: worker.name,
    hireType: worker.hireType || '',
    canSetType: canSetHireType(user.role),
    types: Object.entries(hireTypes).map(([key, value]) => ({ key, label: value.label })),
    steps: (type?.steps || []).map((key) => {
      const row = saved.get(key) || {};
      return {
        key,
        label: stepLabel(key),
        gate: Boolean(type.gate.includes(key)),
        done: Boolean(row.done),
        note: row.note || '',
        doneAt: row.doneAt || null,
        doneBy: row.doneBy || '',
        canTick: canTickStep(user.role, key),
      };
    }),
    progress: {
      done: state.done,
      total: state.total,
      open: state.open,
      nextStep: state.nextKey ? stepLabel(state.nextKey) : '',
    },
    readiness: { status: ready.status, reasons: ready.reasons, warnings: ready.warnings },
  };
}

async function candidateOf(candidateId) {
  if (!candidateId) return null;
  const result = await query('SELECT id, reference FROM candidates WHERE id = $1', [candidateId]);
  return result.rows[0] || null;
}

async function loginIds() {
  const result = await query('SELECT worker_id FROM users WHERE worker_id IS NOT NULL');
  return new Set(result.rows.map((row) => row.worker_id));
}

async function visibleWorkerRows(user) {
  const result = await query('SELECT * FROM workers ORDER BY name, id');
  let rows = await attachSteps(result.rows.map(mapWorker));
  if (!isScoped(user)) return rows;
  if (!user.sites?.length) return [];
  const current = await query(`SELECT worker_id, site FROM placements WHERE status = 'current'`);
  const allowed = new Set(
    current.rows.filter((row) => siteAllowed(row.site, user.sites)).map((row) => row.worker_id),
  );
  return rows.filter((worker) => allowed.has(worker.id));
}

async function findWorker(user, id) {
  const result = await query('SELECT * FROM workers WHERE id = $1', [id]);
  if (!result.rowCount) throw new HttpError(404, 'That worker was not found.');
  const [worker] = await attachSteps([mapWorker(result.rows[0])]);
  const visible = await visibleWorkerRows(user);
  if (!visible.some((item) => item.id === worker.id)) throw new HttpError(404, 'That worker was not found.');
  return worker;
}

function normal(value) {
  return String(value || '').replace(/\s+/g, '').toUpperCase();
}

async function assertUnique(workerId, field, value, label) {
  const needle = normal(value);
  if (!needle) return;
  const column = field === 'iban' ? 'pay' : 'immigration';
  const result = await query(`SELECT id, ${column} AS bag FROM workers WHERE id <> $1`, [workerId]);
  const taken = result.rows.some((row) => normal(row.bag?.[field]) === needle);
  if (taken) throw new HttpError(409, `This ${label} is already on another profile.`);
}

function requirePortal(user) {
  if (!user) throw new HttpError(401, 'Sign in required.');
  if (!user.caps.portal) throw new HttpError(403, 'You do not have access to this screen.');
}

function requireCandidateRead(user) {
  requirePortal(user);
  if (!user.caps.candidateRead) throw new HttpError(403, 'You do not have access to this screen.');
}

function requireCandidateWrite(user) {
  requireCandidateRead(user);
  if (!user.caps.candidateWrite) throw new HttpError(403, 'Only an administrator, HR, or a recruiter can change this.');
}

const changeFields = ['phone', 'address', 'emergencyName', 'emergencyPhone', 'skills'];
const letterTypes = {
  salary: 'Salary certificate',
  noc: 'No-objection certificate',
  experience: 'Experience letter',
};

function requireWorker(user) {
  if (!user) throw new HttpError(401, 'Sign in required.');
  if (!user.caps.me || !user.workerId) throw new HttpError(403, 'This page is for workers.');
}

function requireRequestManage(user) {
  requirePortal(user);
  if (!user.caps.requestManage) throw new HttpError(403, 'Only an administrator or HR can open this queue.');
}

async function ownWorker(user) {
  requireWorker(user);
  const result = await query('SELECT * FROM workers WHERE id = $1', [user.workerId]);
  if (!result.rowCount) throw new HttpError(404, 'Your profile was not found.');
  const [worker] = await attachSteps([mapWorker(result.rows[0])]);
  return worker;
}

function documentVault(worker, docs) {
  const immigration = worker.immigration || {};
  const rows = [
    { label: 'Passport', number: immigration.passportNo || '', date: immigration.passportExpiry || '' },
    { label: 'Visa', number: immigration.visaNo || '', date: immigration.visaExpiry || '' },
    { label: 'Emirates ID', number: immigration.eidNo || '', date: immigration.eidExpiry || '' },
    { label: 'Work permit', number: immigration.permitNo || '', date: immigration.permitExpiry || '' },
    { label: 'Health insurance', number: '', date: immigration.insuranceExpiry || '' },
    { label: 'Medical fitness', number: '', date: immigration.medical || '' },
    ...docs.map((doc) => ({ label: doc.type || 'Certificate', number: doc.number || '', date: doc.expiry || '' })),
  ];
  return rows.map((row) => ({ ...row, band: expiryBand(row.date) }));
}

function nextExpiry(rows) {
  const today = isoDays(0);
  const dated = rows.filter((row) => row.date);
  const upcoming = dated.filter((row) => row.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  if (upcoming[0]) return upcoming[0];
  return dated.sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}

async function profileView(worker) {
  const placements = await placementsOf(worker.id);
  const identity = worker.identity || {};
  const contract = worker.contract || {};
  const pay = worker.pay || {};
  return {
    name: worker.name,
    nameAr: identity.nameAr || '',
    phone: identity.phone || '',
    address: identity.address || '',
    nationality: identity.nationality || '',
    trade: identity.trade || '',
    skills: identity.skills || '',
    emergencyName: identity.emergencyName || '',
    emergencyPhone: identity.emergencyPhone || '',
    contractStart: contract.contractStart || '',
    contractEnd: contract.contractEnd || '',
    assignment: currentAssignment(placements),
    pay: {
      basic: pay.basic ?? '',
      allowHousing: pay.allowHousing ?? '',
      allowTransport: pay.allowTransport ?? '',
      allowFood: pay.allowFood ?? '',
      allowOther: pay.allowOther ?? '',
      paidLeavePerMonth: pay.paidLeavePerMonth ?? '2',
    },
  };
}

function publicChange(row) {
  return {
    id: row.id,
    workerId: row.worker_id,
    workerName: row.worker_name || '',
    fields: row.fields,
    status: row.status,
    reason: row.reason || '',
    createdAt: row.created_at,
  };
}

function publicLetter(row) {
  return {
    id: row.id,
    workerId: row.worker_id,
    workerName: row.worker_name || '',
    type: row.type,
    typeLabel: letterTypes[row.type] || row.type,
    note: row.note || '',
    status: row.status,
    reason: row.reason || '',
    createdAt: row.created_at,
  };
}

function money(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function moneyText(value) {
  return money(value).toFixed(2);
}

function inclusiveDays(start, end) {
  const a = new Date(`${start}T12:00:00`);
  const b = new Date(`${end}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return 0;
  return Math.floor((b - a) / 86400000) + 1;
}

function monthBounds(period) {
  const raw = String(period || '').trim();
  const now = new Date();
  const month = /^\d{4}-\d{2}$/.test(raw)
    ? raw
    : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();
  return {
    month,
    from: `${month}-01`,
    to: `${month}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
  };
}

function overlapDays(start, end, from, to) {
  const a = start > from ? start : from;
  const b = end < to ? end : to;
  return inclusiveDays(a, b);
}

function publicLeave(row) {
  return {
    id: row.id,
    workerId: row.worker_id,
    workerName: row.worker_name || '',
    kind: row.kind,
    startDate: row.start_date,
    endDate: row.end_date,
    days: Number(row.days || 0),
    note: row.note || '',
    status: row.status,
    reason: row.reason || '',
    createdAt: row.created_at,
    decidedAt: row.decided_at || null,
  };
}

function publicPayslip(row) {
  return {
    id: row.id,
    workerId: row.worker_id,
    workerName: row.worker_name || '',
    period: row.period,
    basic: row.basic,
    allowHousing: row.allow_housing,
    allowTransport: row.allow_transport,
    allowFood: row.allow_food,
    allowOther: row.allow_other,
    overtimePay: row.overtime_pay,
    unpaidDeduction: row.unpaid_deduction,
    gross: row.gross,
    net: row.net,
    currency: row.currency || 'AED',
    lines: row.lines || [],
    status: row.status,
    issuedAt: row.issued_at,
  };
}

async function leaveMonthSummary(workerId, period, pay) {
  const { month, from, to } = monthBounds(period);
  const approved = await query(
    `SELECT kind, start_date, end_date, days
     FROM leave_requests
     WHERE worker_id = $1 AND status = 'approved'
       AND start_date <= $3 AND end_date >= $2`,
    [workerId, from, to],
  );
  let paidTaken = 0;
  let unpaidTaken = 0;
  for (const row of approved.rows) {
    const days = overlapDays(row.start_date, row.end_date, from, to) || Number(row.days || 0);
    if (row.kind === 'unpaid') unpaidTaken += days;
    else paidTaken += days;
  }
  const paidAllowed = money(pay?.paidLeavePerMonth ?? '2');
  return {
    month,
    paidAllowed,
    paidTaken: Number(paidTaken.toFixed(2)),
    unpaidTaken: Number(unpaidTaken.toFixed(2)),
    paidRemaining: Number(Math.max(0, paidAllowed - paidTaken).toFixed(2)),
  };
}

const candidateSql = `
  SELECT c.*, v.title AS vacancy_title
  FROM candidates c
  LEFT JOIN vacancies v ON v.id = c.vacancy_id
`;

function publicVacancy(row, extra = {}) {
  return {
    id: row.id,
    title: row.title,
    trade: row.trade || '',
    location: row.location || '',
    description: row.description || '',
    employmentType: row.employment_type || '',
    salary: row.salary || '',
    openings: row.openings || '',
    status: row.status,
    ...extra,
  };
}

function vacancyValues(body, current = {}) {
  const title = body.title !== undefined ? String(body.title).trim() : (current.title || '');
  if (!title) throw new HttpError(400, 'Enter the job title.');
  const status = body.status === undefined
    ? (current.status || 'open')
    : (body.status === 'closed' ? 'closed' : 'open');
  return {
    title,
    trade: body.trade !== undefined ? String(body.trade).trim() : (current.trade || ''),
    location: body.location !== undefined ? String(body.location).trim() : (current.location || ''),
    description: body.description !== undefined ? String(body.description).trim() : (current.description || ''),
    employmentType: body.employmentType !== undefined ? String(body.employmentType).trim() : (current.employment_type || ''),
    salary: body.salary !== undefined ? String(body.salary).trim() : (current.salary || ''),
    openings: body.openings !== undefined ? String(body.openings).trim() : (current.openings || ''),
    status,
  };
}

async function saveVacancyResponse(row) {
  try {
    const published = await publishVacancy(row);
    return publicVacancy(published.row);
  } catch (error) {
    return publicVacancy(row, { websiteError: error.message });
  }
}

function publicCandidate(row) {
  return {
    id: row.id,
    reference: row.reference,
    vacancyId: row.vacancy_id,
    vacancyTitle: row.vacancy_title || '',
    name: row.name,
    email: row.email,
    phone: row.phone,
    nationality: row.nationality,
    trade: row.trade,
    visaNote: row.visa_note,
    cvName: row.cv_name,
    hasCv: Boolean(row.cv_stored),
    status: row.status,
    workerId: row.worker_id,
    wpId: row.wp_id || null,
  };
}

function timesheetSql(extra = '') {
  return `
    SELECT t.*, w.name AS worker_name, s.name AS site_name, c.legal_name AS client_name
    FROM timesheet_lines t
    JOIN workers w ON w.id = t.worker_id
    JOIN sites s ON s.id = t.site_id
    LEFT JOIN clients c ON c.id = t.client_id
    ${extra}
  `;
}

function punchSql(extra = '') {
  return `
    SELECT p.*, w.name AS worker_name, s.name AS site_name, c.legal_name AS client_name
    FROM punches p
    JOIN workers w ON w.id = p.worker_id
    JOIN sites s ON s.id = p.site_id
    JOIN clients c ON c.id = s.client_id
    ${extra}
  `;
}

async function loadSiteRow(siteId) {
  const found = await query(
    `SELECT s.*, c.legal_name, c.status AS client_status, c.internal
     FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.id = $1`,
    [siteId],
  );
  return found.rows[0] || null;
}

async function savePunchPhoto(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return '';
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!match) return '';
  const ext = match[1].toLowerCase() === 'png' ? '.png' : '.jpg';
  const stored = `${randomBytes(12).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(uploadDir, stored), Buffer.from(match[2], 'base64'));
  return stored;
}

export function registerRoutes(app) {
  app.get('/api/auth/setup', async (_req, res) => {
    const admins = await query(`SELECT id FROM users WHERE role = 'administrator' LIMIT 1`);
    res.json({ needsAdmin: admins.rowCount === 0 });
  });

  app.post('/api/auth/register', async (req, res) => {
    const admins = await query(`SELECT id FROM users WHERE role = 'administrator' LIMIT 1`);
    if (admins.rowCount) throw new HttpError(403, 'An administrator creates staff logins. Sign in as an administrator.');
    const email = emailOf(req.body.email);
    const role = officeRoles.administrator;
    assertAccount(req.body.name, email, req.body.password);
    const existing = await query('SELECT id FROM users WHERE lower(email) = $1', [email]);
    if (existing.rowCount) throw new HttpError(409, 'That email is already registered.');
    const created = await query(
      `INSERT INTO users (email, password_hash, name, role, role_label, caps, sites)
       VALUES ($1, $2, $3, $4, $5, $6, '[]') RETURNING *`,
      [email, await hashPassword(req.body.password), String(req.body.name).trim(), role.role, role.roleLabel, role.caps],
    );
    const user = mapUser(created.rows[0]);
    const token = await openSession(user.id, 'hr');
    res.cookie('egbe_session', token, { httpOnly: true, sameSite: 'lax', path: '/' });
    res.json(publicUser(user, 'hr'));
  });

  app.post('/api/auth/login', async (req, res) => {
    const email = emailOf(req.body.email);
    const found = await query('SELECT * FROM users WHERE lower(email) = $1', [email]);
    const row = found.rows[0];
    if (!row || !(await checkPassword(req.body.password || '', row.password_hash))) {
      throw new HttpError(401, 'Unknown email or password.');
    }
    if (!isBcrypt(row.password_hash)) {
      await query('UPDATE users SET password_hash = $2 WHERE id = $1', [row.id, await hashPassword(req.body.password)]);
    }
    const user = mapUser(row);
    if (req.body.portal === 'me' && !user.caps.me) throw new HttpError(403, 'This sign-in is for workers.');
    if (req.body.portal === 'hr' && !user.caps.portal) throw new HttpError(403, 'This sign-in is for office staff.');
    const portal = req.body.portal === 'me' ? 'me' : 'hr';
    const token = await openSession(user.id, portal);
    res.cookie('egbe_session', token, { httpOnly: true, sameSite: 'lax', path: '/' });
    res.json(publicUser(user, portal));
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = req.cookies?.egbe_session || '';
    if (token) await query('DELETE FROM sessions WHERE token = $1', [token]);
    res.clearCookie('egbe_session', { path: '/' });
    res.json({ ok: true });
  });

  app.get('/api/auth/me', async (req, res) => {
    const session = await userFromToken(req.cookies?.egbe_session);
    if (!session) throw new HttpError(401, 'Sign in required.');
    res.json(publicUser(session.user, session.portal));
  });

  app.use('/api', async (req, res, next) => {
    const session = await userFromToken(req.cookies?.egbe_session);
    req.user = session?.user || null;
    req.portal = session?.portal || '';
    next();
  });

  app.get('/api/stats', async (req, res) => {
    requirePortal(req.user);
    const workers = await visibleWorkerRows(req.user);
    const logins = await loginIds();
    let own = 0;
    let supplied = 0;
    let ready = 0;
    let blocked = 0;
    let expiring = 0;
    let noLogin = 0;
    for (const worker of workers) {
      if (worker.identity.relationship === 'own') own += 1;
      if (worker.identity.relationship === 'supplied') supplied += 1;
      if (readinessOf(worker).status === 'blocked') blocked += 1;
      else ready += 1;
      if (isExpiring(worker)) expiring += 1;
      if (!logins.has(worker.id)) noLogin += 1;
    }
    const ids = workers.map((worker) => worker.id);
    const placed = ids.length
      ? await query(
        `SELECT COUNT(*)::int AS count FROM placements WHERE status = 'current' AND worker_id = ANY($1::int[])`,
        [ids],
      )
      : { rows: [{ count: 0 }] };
    let openVacancies = 0;
    let newCandidates = 0;
    if (req.user.caps.candidateRead) {
      const vacancies = await query(`SELECT COUNT(*)::int AS count FROM vacancies WHERE status = 'open'`);
      const candidates = await query(`SELECT COUNT(*)::int AS count FROM candidates WHERE status = 'new'`);
      openVacancies = vacancies.rows[0].count;
      newCandidates = candidates.rows[0].count;
    }
    let pendingRequests = 0;
    let pendingLetters = 0;
    let pendingLeave = 0;
    if (req.user.caps.requestManage) {
      const requests = await query(`SELECT COUNT(*)::int AS count FROM profile_requests WHERE status = 'pending'`);
      const letters = await query(`SELECT COUNT(*)::int AS count FROM letter_requests WHERE status = 'pending'`);
      const leave = await query(`SELECT COUNT(*)::int AS count FROM leave_requests WHERE status = 'pending'`);
      pendingRequests = requests.rows[0].count;
      pendingLetters = letters.rows[0].count;
      pendingLeave = leave.rows[0].count;
    }
    const openOnboarding = req.user.caps.workerRead
      ? workers.filter((worker) => onboardingState(worker).open).length
      : 0;
    let clients = 0;
    let sites = 0;
    let weekShifts = 0;
    let unassignedShifts = 0;
    if (req.user.caps.clientRead) {
      clients = (await query(`SELECT COUNT(*)::int AS count FROM clients`)).rows[0].count;
      sites = (await query(`SELECT COUNT(*)::int AS count FROM sites`)).rows[0].count;
    }
    if (req.user.caps.roster) {
      const week = (() => {
        const date = new Date();
        date.setHours(12, 0, 0, 0);
        const day = date.getDay();
        date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${date.getFullYear()}-${month}-${d}`;
      })();
      const dates = [];
      const start = new Date(`${week}T12:00:00`);
      for (let i = 0; i < 7; i += 1) {
        const date = new Date(start);
        date.setDate(start.getDate() + i);
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        dates.push(`${date.getFullYear()}-${month}-${d}`);
      }
      const shifts = await query(
        `SELECT COUNT(*)::int AS count, COUNT(*) FILTER (WHERE worker_id IS NULL)::int AS open
         FROM roster_shifts WHERE work_date = ANY($1::text[])`,
        [dates],
      );
      weekShifts = shifts.rows[0].count;
      unassignedShifts = shifts.rows[0].open;
    }
    let openExceptions = 0;
    let draftTimesheets = 0;
    if (req.user.caps.attendance) {
      openExceptions = (await query(
        `SELECT COUNT(*)::int AS count FROM punches WHERE exception = true AND status = 'pending'`,
      )).rows[0].count;
    }
    if (req.user.caps.timesheetApprove || req.user.caps.timesheetLock) {
      draftTimesheets = (await query(
        `SELECT COUNT(*)::int AS count FROM timesheet_lines WHERE status = 'draft'`,
      )).rows[0].count;
    }
    res.json({
      workers: workers.length,
      own,
      supplied,
      ready,
      blocked,
      expiring,
      noLogin,
      placements: placed.rows[0].count,
      openVacancies,
      newCandidates,
      pendingRequests,
      pendingLetters,
      pendingLeave,
      openOnboarding,
      clients,
      sites,
      weekShifts,
      unassignedShifts,
      openExceptions,
      draftTimesheets,
    });
  });

  app.get('/api/staff', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.staffManage) throw new HttpError(403, 'You do not have access to this screen.');
    const result = await query(`SELECT * FROM users WHERE (caps->>'portal')::boolean ORDER BY name`);
    res.json({
      staff: result.rows.map((row) => {
        const person = mapUser(row);
        return { id: person.id, name: person.name, email: person.email, role: person.role, roleLabel: person.roleLabel, sites: person.sites };
      }),
    });
  });

  app.post('/api/staff', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.staffManage) throw new HttpError(403, 'Only an administrator can create a staff login.');
    const role = staffRoles[req.body.role];
    if (!role) throw new HttpError(400, 'Choose a staff role.');
    const email = emailOf(req.body.email);
    assertAccount(req.body.name, email, req.body.password);
    const existing = await query('SELECT id FROM users WHERE lower(email) = $1', [email]);
    if (existing.rowCount) throw new HttpError(409, 'That email is already registered.');
    const created = await query(
      `INSERT INTO users (email, password_hash, name, role, role_label, caps, sites)
       VALUES ($1, $2, $3, $4, $5, $6, '[]') RETURNING *`,
      [email, await hashPassword(req.body.password), String(req.body.name).trim(), role.role, role.roleLabel, role.caps],
    );
    const person = mapUser(created.rows[0]);
    res.status(201).json({ id: person.id, name: person.name, email: person.email, role: person.role, roleLabel: person.roleLabel, sites: person.sites });
  });

  app.patch('/api/staff/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.staffManage) throw new HttpError(403, 'You do not have access to this screen.');
    const current = await query('SELECT * FROM users WHERE id = $1', [req.params.id]);
    if (!current.rowCount) throw new HttpError(404, 'That person was not found.');
    const person = mapUser(current.rows[0]);
    if (person.role === 'worker') throw new HttpError(404, 'That person was not found.');
    let role = person.role;
    let roleLabel = person.roleLabel;
    let nextCaps = person.caps;
    if (req.body.role !== undefined) {
      const chosen = staffRoles[req.body.role];
      if (!chosen) throw new HttpError(400, 'Choose a staff role.');
      if (person.role === 'administrator') throw new HttpError(400, 'The administrator role stays with this account.');
      role = chosen.role;
      roleLabel = chosen.roleLabel;
      nextCaps = chosen.caps;
    }
    const name = req.body.name !== undefined ? String(req.body.name).trim() : person.name;
    if (!name) throw new HttpError(400, 'Enter the person’s name.');
    const sites = req.body.sites !== undefined
      ? (req.body.sites || []).map((site) => String(site).trim()).filter(Boolean)
      : person.sites;
    const result = await query(
      'UPDATE users SET name = $2, role = $3, role_label = $4, caps = $5, sites = $6 WHERE id = $1 RETURNING *',
      [person.id, name, role, roleLabel, nextCaps, JSON.stringify(sites)],
    );
    const saved = mapUser(result.rows[0]);
    res.json({ id: saved.id, name: saved.name, email: saved.email, role: saved.role, roleLabel: saved.roleLabel, sites: saved.sites });
  });

  app.delete('/api/staff/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.staffManage) throw new HttpError(403, 'Only an administrator can delete a staff login.');
    if (Number(req.params.id) === Number(req.user.id)) throw new HttpError(400, 'You cannot delete the account you are signed in with.');
    const current = await query('SELECT * FROM users WHERE id = $1', [req.params.id]);
    if (!current.rowCount || current.rows[0].role === 'worker') throw new HttpError(404, 'That person was not found.');
    if (current.rows[0].role === 'administrator') {
      const admins = await query(`SELECT COUNT(*)::int AS count FROM users WHERE role = 'administrator'`);
      if (admins.rows[0].count < 2) throw new HttpError(400, 'Keep at least one administrator.');
    }
    await query('DELETE FROM users WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  app.get('/api/workers', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerRead) throw new HttpError(403, 'You do not have access to this screen.');
    const search = String(req.query.search || '').toLowerCase();
    const relationship = String(req.query.relationship || '');
    const readiness = String(req.query.readiness || '');
    const login = String(req.query.login || '');
    const expiringOnly = req.query.expiring === '1';
    const placement = String(req.query.placement || '');
    const logins = await loginIds();
    const current = await query(`SELECT worker_id FROM placements WHERE status = 'current'`);
    const currentIds = new Set(current.rows.map((row) => row.worker_id));
    const workers = [];
    for (const worker of await visibleWorkerRows(req.user)) {
      if (relationship && worker.identity.relationship !== relationship) continue;
      const ready = readinessOf(worker);
      if (readiness && ready.status !== readiness) continue;
      if (login === 'missing' && logins.has(worker.id)) continue;
      if (expiringOnly && !isExpiring(worker)) continue;
      if (placement === 'current' && !currentIds.has(worker.id)) continue;
      const hay = `${worker.name} ${worker.identity.trade} ${worker.identity.phone} ${worker.identity.nationality}`.toLowerCase();
      if (search && !hay.includes(search)) continue;
      workers.push(summary(worker, await placementsOf(worker.id), logins.has(worker.id)));
    }
    res.json({ workers });
  });

  app.post('/api/workers', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditIdentity) throw new HttpError(403, 'You do not have access to this screen.');
    if (!req.body.name) throw new HttpError(400, 'Enter the worker’s name.');
    if (req.body.relationship !== 'own' && req.body.relationship !== 'supplied') {
      throw new HttpError(400, 'Choose own employee or supplied worker.');
    }
    const blank = blankWorker(req.body);
    const created = await query(
      `INSERT INTO workers (name, identity, immigration, contract, pay) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [req.body.name, blank.identity, blank.immigration, blank.contract, blank.pay],
    );
    res.json(await project(mapWorker(created.rows[0]), req.user));
  });

  app.post('/api/workers/:id/login', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerLogin) throw new HttpError(403, 'Only an administrator or HR can create a worker login.');
    const worker = await findWorker(req.user, req.params.id);
    const taken = await query('SELECT id FROM users WHERE worker_id = $1', [worker.id]);
    if (taken.rowCount) throw new HttpError(409, 'This worker already has a login.');
    const email = emailOf(req.body.email);
    assertAccount(worker.name, email, req.body.password);
    const duplicate = await query('SELECT id FROM users WHERE lower(email) = $1', [email]);
    if (duplicate.rowCount) throw new HttpError(409, 'That email is already registered.');
    await query(
      `INSERT INTO users (email, password_hash, name, role, role_label, caps, sites, worker_id)
       VALUES ($1, $2, $3, 'worker', 'Worker', $4, '[]', $5)`,
      [email, await hashPassword(req.body.password), worker.name, caps.worker, worker.id],
    );
    res.status(201).json(await project(worker, req.user));
  });

  app.patch('/api/workers/:id/login', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerLogin) throw new HttpError(403, 'Only an administrator or HR can change a worker login.');
    const worker = await findWorker(req.user, req.params.id);
    const found = await query('SELECT * FROM users WHERE worker_id = $1', [worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'This worker does not have a login.');
    const account = found.rows[0];
    let email = account.email;
    let passwordHash = account.password_hash;
    if (req.body.email !== undefined) {
      email = emailOf(req.body.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
      const duplicate = await query('SELECT id FROM users WHERE lower(email) = $1 AND id <> $2', [email, account.id]);
      if (duplicate.rowCount) throw new HttpError(409, 'That email is already registered.');
    }
    if (req.body.password !== undefined) {
      if (String(req.body.password || '').length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');
      passwordHash = await hashPassword(req.body.password);
    }
    if (req.body.email === undefined && req.body.password === undefined) {
      throw new HttpError(400, 'Enter a new email or a new password.');
    }
    await query('UPDATE users SET email = $2, password_hash = $3, name = $4 WHERE id = $1', [
      account.id, email, passwordHash, worker.name,
    ]);
    if (req.body.password !== undefined) {
      await query('DELETE FROM sessions WHERE user_id = $1', [account.id]);
    }
    res.json(await project(worker, req.user));
  });

  app.delete('/api/workers/:id/login', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerLogin) throw new HttpError(403, 'Only an administrator or HR can delete a worker login.');
    const worker = await findWorker(req.user, req.params.id);
    const found = await query('SELECT id FROM users WHERE worker_id = $1', [worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'This worker does not have a login.');
    await query('DELETE FROM users WHERE id = $1', [found.rows[0].id]);
    res.json(await project(worker, req.user));
  });

  app.get('/api/workers/:id', async (req, res) => {
    requirePortal(req.user);
    res.json(await project(await findWorker(req.user, req.params.id), req.user));
  });

  app.get('/api/onboarding', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerRead) throw new HttpError(403, 'You do not have access to this screen.');
    const typeFilter = String(req.query.type || '');
    const notStarted = req.query.started === '0';
    const rows = [];
    for (const worker of await visibleWorkerRows(req.user)) {
      const state = onboardingState(worker);
      if (!state.open) continue;
      if (notStarted && worker.hireType) continue;
      if (typeFilter && worker.hireType !== typeFilter) continue;
      rows.push({
        id: worker.id,
        name: worker.name,
        trade: worker.identity.trade || '',
        hireType: worker.hireType || '',
        hireLabel: hireTypes[worker.hireType]?.label || 'Not started',
        nextStep: state.nextKey ? stepLabel(state.nextKey) : 'Choose a hire type',
        done: state.done,
        total: state.total,
      });
    }
    rows.sort((a, b) => Number(Boolean(a.hireType)) - Number(Boolean(b.hireType)) || a.name.localeCompare(b.name));
    res.json({
      workers: rows,
      types: Object.entries(hireTypes).map(([key, value]) => ({ key, label: value.label })),
    });
  });

  app.get('/api/workers/:id/onboarding', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerRead) throw new HttpError(403, 'You do not have access to this screen.');
    res.json(checklistPayload(await findWorker(req.user, req.params.id), req.user));
  });

  app.patch('/api/workers/:id/onboarding', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerRead) throw new HttpError(403, 'You do not have access to this screen.');
    const worker = await findWorker(req.user, req.params.id);
    if (req.body.hireType !== undefined) {
      if (!canSetHireType(req.user.role)) throw new HttpError(403, 'Only an administrator or HR can choose the hire type.');
      const type = hireTypes[req.body.hireType];
      if (!type) throw new HttpError(400, 'Choose a hire type.');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('UPDATE workers SET hire_type = $2 WHERE id = $1', [worker.id, req.body.hireType]);
        await client.query(
          `DELETE FROM onboarding_steps WHERE worker_id = $1 AND NOT (step_key = ANY($2::text[]))`,
          [worker.id, type.steps],
        );
        await client.query(
          `INSERT INTO onboarding_steps (worker_id, step_key)
           SELECT $1, step_key FROM unnest($2::text[]) AS step_key
           ON CONFLICT (worker_id, step_key) DO NOTHING`,
          [worker.id, type.steps],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      const refreshed = await findWorker(req.user, worker.id);
      if (refreshed.steps.some((step) => step.key === 'ready' && step.done) && !readyAllowed(refreshed)) {
        await query(
          `UPDATE onboarding_steps SET done = false, done_at = NULL, done_by = NULL
           WHERE worker_id = $1 AND step_key = 'ready'`,
          [worker.id],
        );
      }
      res.json(checklistPayload(await findWorker(req.user, worker.id), req.user));
      return;
    }
    const key = String(req.body.step || '');
    const type = hireTypes[worker.hireType];
    if (!type) throw new HttpError(400, 'Choose a hire type first.');
    if (!type.steps.includes(key)) throw new HttpError(400, 'That step is not on this checklist.');
    if (!canTickStep(req.user.role, key)) throw new HttpError(403, 'You cannot tick this step.');
    const done = Boolean(req.body.done);
    if (done && key === 'ready' && !readyAllowed(worker)) {
      throw new HttpError(400, 'Finish the required steps before marking ready to deploy.');
    }
    const note = String(req.body.note || '').trim().slice(0, 500);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const saved = await client.query(
        `UPDATE onboarding_steps
         SET done = $3::boolean, note = $4,
             done_at = CASE WHEN $3::boolean THEN now() ELSE NULL END,
             done_by = CASE WHEN $3::boolean THEN $5::integer ELSE NULL END
         WHERE worker_id = $1 AND step_key = $2`,
        [worker.id, key, done, note, req.user.id],
      );
      if (!saved.rowCount) throw new HttpError(404, 'That step was not found.');
      if (!done && type.gate.includes(key) && key !== 'ready') {
        await client.query(
          `UPDATE onboarding_steps SET done = false, done_at = NULL, done_by = NULL
           WHERE worker_id = $1 AND step_key = 'ready'`,
          [worker.id],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    res.json(checklistPayload(await findWorker(req.user, worker.id), req.user));
  });

  app.patch('/api/workers/:id', async (req, res) => {
    requirePortal(req.user);
    const worker = await findWorker(req.user, req.params.id);
    if (req.body.name !== undefined) {
      if (!req.user.caps.workerEditIdentity) throw new HttpError(403, 'You do not have access to this screen.');
      if (!req.body.name) throw new HttpError(400, 'Enter the worker’s name.');
      worker.name = req.body.name;
    }
    const gates = { identity: 'workerEditIdentity', immigration: 'workerEditImmigration', contract: 'workerEditIdentity', pay: 'workerEditPay' };
    for (const [section, cap] of Object.entries(gates)) {
      if (!req.body[section]) continue;
      if (!req.user.caps[cap]) throw new HttpError(403, 'You do not have access to this screen.');
      if (section === 'pay') await assertUnique(worker.id, 'iban', req.body.pay.iban, 'IBAN');
      if (section === 'immigration') {
        await assertUnique(worker.id, 'passportNo', req.body.immigration.passportNo, 'passport number');
        await assertUnique(worker.id, 'eidNo', req.body.immigration.eidNo, 'Emirates ID');
      }
      worker[section] = { ...worker[section], ...req.body[section] };
      if (section === 'pay' && worker.pay.iban) worker.pay.iban = normal(worker.pay.iban);
    }
    const saved = await query(
      `UPDATE workers SET name = $2, identity = $3, immigration = $4, contract = $5, pay = $6 WHERE id = $1 RETURNING *`,
      [worker.id, worker.name, worker.identity, worker.immigration, worker.contract, worker.pay],
    );
    res.json(await project(mapWorker(saved.rows[0]), req.user));
  });

  app.delete('/api/workers/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditIdentity) throw new HttpError(403, 'You do not have access to this screen.');
    const worker = await findWorker(req.user, req.params.id);
    await query(`UPDATE candidates SET worker_id = NULL, status = 'screening' WHERE worker_id = $1 AND status = 'placed'`, [worker.id]);
    await query('DELETE FROM users WHERE worker_id = $1', [worker.id]);
    await query('DELETE FROM workers WHERE id = $1', [worker.id]);
    res.json({ ok: true });
  });

  app.post('/api/workers/:id/placements', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPlacements) throw new HttpError(403, 'You do not have access to this screen.');
    const worker = await findWorker(req.user, req.params.id);
    const target = await resolvePlacementTarget(req.body);
    if (req.body.status === 'current' && target.clientStatus === 'credit_stop' && req.user.role !== 'administrator') {
      throw new HttpError(400, 'This client is on credit stop. Only an administrator can place a worker there.');
    }
    await query('UPDATE placements SET sort_order = sort_order + 1 WHERE worker_id = $1', [worker.id]);
    const created = await query(
      `INSERT INTO placements (worker_id, status, client, site, start_date, end_date, sort_order, client_id, site_id)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8) RETURNING id`,
      [worker.id, req.body.status, target.clientName, target.siteName, req.body.start || '', req.body.end || '', target.clientId, target.siteId],
    );
    if (req.body.status === 'current') {
      await query(
        `UPDATE placements SET status = 'finished', end_date = CASE WHEN end_date = '' THEN $3 ELSE end_date END
         WHERE worker_id = $1 AND status = 'current' AND id <> $2`,
        [worker.id, created.rows[0].id, isoDays(0)],
      );
    }
    res.json(await project(worker, req.user));
  });

  app.patch('/api/workers/:id/placements/:placementId', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPlacements) throw new HttpError(403, 'You do not have access to this screen.');
    const worker = await findWorker(req.user, req.params.id);
    const current = await query('SELECT * FROM placements WHERE id = $1 AND worker_id = $2', [req.params.placementId, worker.id]);
    if (!current.rowCount) throw new HttpError(404, 'That placement was not found.');
    const row = current.rows[0];
    const status = req.body.status !== undefined ? req.body.status : row.status;
    const end = req.body.end !== undefined ? req.body.end : row.end_date;
    const finishedEnd = status === 'finished' && !end ? isoDays(0) : end;
    const target = await resolvePlacementTarget(req.body, row);
    if (status === 'current' && target.clientStatus === 'credit_stop' && req.user.role !== 'administrator') {
      throw new HttpError(400, 'This client is on credit stop. Only an administrator can place a worker there.');
    }
    await query(
      `UPDATE placements SET status = $2, client = $3, site = $4, start_date = $5, end_date = $6, client_id = $7, site_id = $8 WHERE id = $1`,
      [
        row.id,
        status,
        target.clientName,
        target.siteName,
        req.body.start !== undefined ? req.body.start : row.start_date,
        finishedEnd,
        target.clientId,
        target.siteId,
      ],
    );
    if (status === 'current') {
      await query(
        `UPDATE placements SET status = 'finished', end_date = CASE WHEN end_date = '' THEN $3 ELSE end_date END
         WHERE worker_id = $1 AND status = 'current' AND id <> $2`,
        [worker.id, row.id, isoDays(0)],
      );
    }
    res.json(await project(worker, req.user));
  });

  app.delete('/api/workers/:id/placements/:placementId', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPlacements) throw new HttpError(403, 'You do not have access to this screen.');
    const worker = await findWorker(req.user, req.params.id);
    const removed = await query('DELETE FROM placements WHERE id = $1 AND worker_id = $2', [req.params.placementId, worker.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That placement was not found.');
    res.json(await project(worker, req.user));
  });

  app.post('/api/workers/:id/documents', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditIdentity && !req.user.caps.workerEditImmigration) {
      throw new HttpError(403, 'You do not have access to this screen.');
    }
    const worker = await findWorker(req.user, req.params.id);
    const fields = req.body || {};
    if (fields.docId) {
      const existing = await query('SELECT * FROM documents WHERE id = $1 AND worker_id = $2', [fields.docId, worker.id]);
      if (!existing.rowCount) throw new HttpError(404, 'That document was not found.');
      const doc = existing.rows[0];
      const versions = doc.versions || [];
      if (fields.fileName) versions.push({ name: doc.file_name, replacedAt: isoDays(0) });
      await query(
        `UPDATE documents SET type = $2, number = $3, expiry = $4, file_name = $5, versions = $6 WHERE id = $1`,
        [doc.id, fields.type || doc.type, fields.number || '', fields.expiry || '', fields.fileName || doc.file_name, JSON.stringify(versions)],
      );
    } else {
      const id = `d${randomBytes(6).toString('hex')}`;
      await query(
        `INSERT INTO documents (id, worker_id, type, number, expiry, file_name, versions) VALUES ($1, $2, $3, $4, $5, $6, '[]')`,
        [id, worker.id, fields.type || '', fields.number || '', fields.expiry || '', fields.fileName || ''],
      );
    }
    res.json(await project(worker, req.user));
  });

  app.delete('/api/workers/:id/documents/:docId', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditIdentity && !req.user.caps.workerEditImmigration) {
      throw new HttpError(403, 'You do not have access to this screen.');
    }
    const worker = await findWorker(req.user, req.params.id);
    const removed = await query('DELETE FROM documents WHERE id = $1 AND worker_id = $2', [req.params.docId, worker.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That document was not found.');
    res.json(await project(worker, req.user));
  });

  app.get('/api/vacancies/open', async (_req, res) => {
    const result = await query(
      `SELECT * FROM vacancies WHERE status = 'open' ORDER BY created_at DESC, id DESC`,
    );
    res.json({ vacancies: result.rows.map((row) => publicVacancy(row)) });
  });

  app.post('/api/apply', receiveCv(async (req, res) => {
    const name = String(req.body.name || '').trim();
    if (!name) throw new HttpError(400, 'Enter the applicant’s name.');
    const email = emailOf(req.body.email);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    let stored = '';
    let original = '';
    if (req.file) {
      const ext = path.extname(req.file.originalname).toLowerCase();
      if (!cvTypes.has(ext)) {
        fs.unlinkSync(req.file.path);
        throw new HttpError(400, 'Upload a PDF, Word, or image file.');
      }
      stored = req.file.filename;
      original = path.basename(req.file.originalname);
    }
    const vacancyId = Number(req.body.vacancyId) || null;
    if (vacancyId) {
      const vacancy = await query(`SELECT id FROM vacancies WHERE id = $1 AND status = 'open'`, [vacancyId]);
      if (!vacancy.rowCount) throw new HttpError(400, 'Choose an open vacancy.');
    }
    const pending = `pending-${randomBytes(6).toString('hex')}`;
    const created = await query(
      `INSERT INTO candidates
        (reference, vacancy_id, name, email, phone, nationality, trade, visa_note, cv_stored, cv_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        pending,
        vacancyId,
        name,
        email,
        String(req.body.phone || '').trim(),
        String(req.body.nationality || '').trim(),
        String(req.body.trade || '').trim(),
        String(req.body.visaNote || '').trim(),
        stored,
        original,
      ],
    );
    const reference = `CN-${String(created.rows[0].id).padStart(4, '0')}`;
    await query('UPDATE candidates SET reference = $2 WHERE id = $1', [created.rows[0].id, reference]);
    res.status(201).json({ reference });
  }));

  app.get('/api/vacancies', async (req, res) => {
    requireCandidateRead(req.user);
    const result = await query('SELECT * FROM vacancies ORDER BY created_at DESC, id DESC');
    res.json({ vacancies: result.rows.map((row) => publicVacancy(row)) });
  });

  app.post('/api/vacancies', async (req, res) => {
    requireCandidateWrite(req.user);
    const fields = vacancyValues(req.body);
    const created = await query(
      `INSERT INTO vacancies (title, trade, location, description, employment_type, salary, openings, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [fields.title, fields.trade, fields.location, fields.description, fields.employmentType, fields.salary, fields.openings, fields.status],
    );
    res.status(201).json(await saveVacancyResponse(created.rows[0]));
  });

  app.patch('/api/vacancies/:id', async (req, res) => {
    requireCandidateWrite(req.user);
    const current = await query('SELECT * FROM vacancies WHERE id = $1', [req.params.id]);
    if (!current.rowCount) throw new HttpError(404, 'That vacancy was not found.');
    const fields = vacancyValues(req.body, current.rows[0]);
    const result = await query(
      `UPDATE vacancies
       SET title = $2, trade = $3, location = $4, description = $5, employment_type = $6, salary = $7, openings = $8, status = $9
       WHERE id = $1 RETURNING *`,
      [req.params.id, fields.title, fields.trade, fields.location, fields.description, fields.employmentType, fields.salary, fields.openings, fields.status],
    );
    res.json(await saveVacancyResponse(result.rows[0]));
  });

  app.delete('/api/vacancies/:id', async (req, res) => {
    requireCandidateWrite(req.user);
    const current = await query('SELECT * FROM vacancies WHERE id = $1', [req.params.id]);
    if (!current.rowCount) throw new HttpError(404, 'That vacancy was not found.');
    try {
      await removeWebsiteVacancy(current.rows[0].wp_id);
    } catch (error) {
      throw new HttpError(502, error.message);
    }
    await query('UPDATE candidates SET vacancy_id = NULL WHERE vacancy_id = $1', [req.params.id]);
    await query('DELETE FROM vacancies WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  app.post('/api/candidates/sync', async (req, res) => {
    requireCandidateWrite(req.user);
    const result = await pullWebsiteCandidates();
    res.json(result);
  });

  app.get('/api/candidates', async (req, res) => {
    requireCandidateRead(req.user);
    const status = String(req.query.status || '');
    const result = await query(
      `${candidateSql} ${status ? 'WHERE c.status = $1' : ''} ORDER BY c.created_at DESC, c.id DESC`,
      status ? [status] : [],
    );
    res.json({ candidates: result.rows.map(publicCandidate) });
  });

  app.post('/api/candidates/sync', async (req, res) => {
    requireCandidateWrite(req.user);
    const result = await pullWebsiteCandidates();
    res.json(result);
  });

  app.get('/api/candidates/:id/cv', async (req, res) => {
    requireCandidateRead(req.user);
    const result = await query('SELECT cv_stored, cv_name FROM candidates WHERE id = $1', [req.params.id]);
    const row = result.rows[0];
    if (!row?.cv_stored) throw new HttpError(404, 'This candidate has no CV.');
    const file = path.resolve(uploadDir, path.basename(row.cv_stored));
    if (!file.startsWith(`${uploadDir}${path.sep}`) || !fs.existsSync(file)) throw new HttpError(404, 'This candidate has no CV.');
    res.download(file, row.cv_name || 'cv');
  });

  app.get('/api/candidates/:id', async (req, res) => {
    requireCandidateRead(req.user);
    const result = await query(`${candidateSql} WHERE c.id = $1`, [req.params.id]);
    if (!result.rowCount) throw new HttpError(404, 'That candidate was not found.');
    res.json(publicCandidate(result.rows[0]));
  });

  app.patch('/api/candidates/:id', async (req, res) => {
    requireCandidateWrite(req.user);
    const current = await query('SELECT * FROM candidates WHERE id = $1', [req.params.id]);
    if (!current.rowCount) throw new HttpError(404, 'That candidate was not found.');
    const row = current.rows[0];
    let status = row.status;
    if (req.body.status !== undefined) {
      status = String(req.body.status);
      if (!['new', 'screening', 'hold', 'rejected'].includes(status)) throw new HttpError(400, 'Choose a candidate status.');
      if (row.status === 'placed') throw new HttpError(409, 'This candidate is already a worker.');
    }
    const name = req.body.name !== undefined ? String(req.body.name).trim() : row.name;
    if (!name) throw new HttpError(400, 'Enter the applicant’s name.');
    const email = req.body.email !== undefined ? emailOf(req.body.email) : row.email;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    await query(
      `UPDATE candidates
       SET name = $2, email = $3, phone = $4, nationality = $5, trade = $6, visa_note = $7, status = $8
       WHERE id = $1`,
      [
        row.id,
        name,
        email,
        req.body.phone !== undefined ? String(req.body.phone).trim() : row.phone,
        req.body.nationality !== undefined ? String(req.body.nationality).trim() : row.nationality,
        req.body.trade !== undefined ? String(req.body.trade).trim() : row.trade,
        req.body.visaNote !== undefined ? String(req.body.visaNote).trim() : row.visa_note,
        status,
      ],
    );
    const result = await query(`${candidateSql} WHERE c.id = $1`, [row.id]);
    res.json(publicCandidate(result.rows[0]));
  });

  app.delete('/api/candidates/:id', async (req, res) => {
    requireCandidateWrite(req.user);
    const current = await query('SELECT * FROM candidates WHERE id = $1', [req.params.id]);
    if (!current.rowCount) throw new HttpError(404, 'That candidate was not found.');
    if (current.rows[0].worker_id) {
      await query('UPDATE workers SET candidate_id = NULL WHERE id = $1', [current.rows[0].worker_id]);
    }
    if (current.rows[0].cv_stored) {
      const file = path.resolve(uploadDir, path.basename(current.rows[0].cv_stored));
      if (file.startsWith(`${uploadDir}${path.sep}`) && fs.existsSync(file)) fs.unlinkSync(file);
    }
    await query('DELETE FROM candidates WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  app.post('/api/candidates/:id/convert', async (req, res) => {
    requireCandidateWrite(req.user);
    const relationship = req.body.relationship === 'own' ? 'own' : 'supplied';
    const found = await query(`${candidateSql} WHERE c.id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That candidate was not found.');
    const candidate = found.rows[0];
    if (candidate.status === 'placed' || candidate.worker_id) {
      throw new HttpError(409, 'This candidate is already a worker.');
    }
    const blank = blankWorker({
      name: candidate.name,
      phone: candidate.phone,
      nationality: candidate.nationality,
      trade: candidate.trade,
      relationship,
    });
    const client = await pool.connect();
    let workerId;
    try {
      await client.query('BEGIN');
      const created = await client.query(
        `INSERT INTO workers (name, identity, immigration, contract, pay, candidate_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [candidate.name, blank.identity, blank.immigration, blank.contract, blank.pay, candidate.id],
      );
      workerId = created.rows[0].id;
      await client.query(
        `UPDATE candidates SET status = 'placed', worker_id = $2 WHERE id = $1`,
        [candidate.id, workerId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    res.status(201).json({ workerId });
  });

  app.get('/api/me/home', async (req, res) => {
    const worker = await ownWorker(req.user);
    const vault = documentVault(worker, await documentsOf(worker.id));
    const ready = readinessOf(worker);
    const state = onboardingState(worker);
    const leave = await leaveMonthSummary(worker.id, '', worker.pay);
    const payslip = await query(
      `SELECT * FROM payslips WHERE worker_id = $1 AND period = $2`,
      [worker.id, leave.month],
    );
    const latestPayslip = await query(
      `SELECT * FROM payslips WHERE worker_id = $1 ORDER BY period DESC LIMIT 1`,
      [worker.id],
    );
    const pay = worker.pay || {};
    res.json({
      name: worker.name,
      readiness: ready.status,
      assignment: currentAssignment(await placementsOf(worker.id)),
      nextExpiry: nextExpiry(vault),
      onboarding: {
        open: state.open,
        done: state.done,
        total: state.total,
        label: hireTypes[worker.hireType]?.label || '',
      },
      month: leave.month,
      leave,
      pay: {
        basic: pay.basic ?? '',
        allowHousing: pay.allowHousing ?? '',
        allowTransport: pay.allowTransport ?? '',
        allowFood: pay.allowFood ?? '',
        allowOther: pay.allowOther ?? '',
        paidLeavePerMonth: pay.paidLeavePerMonth ?? '2',
      },
      payslip: payslip.rowCount ? publicPayslip(payslip.rows[0]) : null,
      latestPayslip: latestPayslip.rowCount ? publicPayslip(latestPayslip.rows[0]) : null,
    });
  });

  app.get('/api/me/account', async (req, res) => {
    requireWorker(req.user);
    const found = await query('SELECT email FROM users WHERE id = $1', [req.user.id]);
    if (!found.rowCount) throw new HttpError(404, 'Your login was not found.');
    res.json({ email: found.rows[0].email, name: req.user.name });
  });

  app.patch('/api/me/account', async (req, res) => {
    requireWorker(req.user);
    const found = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
    if (!found.rowCount) throw new HttpError(404, 'Your login was not found.');
    const account = found.rows[0];
    if (!(await checkPassword(req.body.currentPassword || '', account.password_hash))) {
      throw new HttpError(401, 'Current password is wrong.');
    }
    let email = account.email;
    let passwordHash = account.password_hash;
    let changed = false;
    if (req.body.email !== undefined) {
      email = emailOf(req.body.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
      const duplicate = await query('SELECT id FROM users WHERE lower(email) = $1 AND id <> $2', [email, account.id]);
      if (duplicate.rowCount) throw new HttpError(409, 'That email is already registered.');
      if (email !== account.email) changed = true;
    }
    if (req.body.password !== undefined) {
      if (String(req.body.password || '').length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');
      passwordHash = await hashPassword(req.body.password);
      changed = true;
    }
    if (!changed) throw new HttpError(400, 'Enter a new email or a new password.');
    await query('UPDATE users SET email = $2, password_hash = $3 WHERE id = $1', [account.id, email, passwordHash]);
    if (req.body.password !== undefined) {
      await query('DELETE FROM sessions WHERE user_id = $1 AND token <> $2', [
        account.id,
        req.cookies?.egbe_session || '',
      ]);
    }
    res.json({ email, name: account.name });
  });

  app.get('/api/me/profile', async (req, res) => {
    const worker = await ownWorker(req.user);
    const pending = await query(
      `SELECT * FROM profile_requests WHERE worker_id = $1 AND status = 'pending' ORDER BY id DESC LIMIT 1`,
      [worker.id],
    );
    res.json({
      ...await profileView(worker),
      pending: pending.rowCount ? publicChange(pending.rows[0]) : null,
    });
  });

  app.post('/api/me/profile-requests', async (req, res) => {
    const worker = await ownWorker(req.user);
    const waiting = await query(
      `SELECT id FROM profile_requests WHERE worker_id = $1 AND status = 'pending'`,
      [worker.id],
    );
    if (waiting.rowCount) throw new HttpError(409, 'You already have a change waiting for HR.');
    const fields = {};
    for (const key of changeFields) {
      if (req.body[key] !== undefined) fields[key] = String(req.body[key]).trim();
    }
    if (!Object.keys(fields).length) throw new HttpError(400, 'Enter the detail you want changed.');
    const changed = Object.entries(fields).some(([key, value]) => String(worker.identity[key] || '') !== value);
    if (!changed) throw new HttpError(400, 'That already matches your profile.');
    const created = await query(
      `INSERT INTO profile_requests (worker_id, fields) VALUES ($1, $2) RETURNING *`,
      [worker.id, fields],
    );
    await notifyOfficeCap('requestManage', {
      title: 'Profile change waiting',
      body: `${worker.name} asked to update profile details.`,
      link: '/hr/requests',
      kind: 'request',
    });
    res.status(201).json(publicChange({ ...created.rows[0], worker_name: worker.name }));
  });

  app.get('/api/me/documents', async (req, res) => {
    const worker = await ownWorker(req.user);
    res.json({ documents: documentVault(worker, await documentsOf(worker.id)) });
  });

  app.get('/api/me/letters', async (req, res) => {
    const worker = await ownWorker(req.user);
    const result = await query(
      `SELECT * FROM letter_requests WHERE worker_id = $1 ORDER BY created_at DESC, id DESC`,
      [worker.id],
    );
    res.json({ letters: result.rows.map((row) => publicLetter({ ...row, worker_name: worker.name })) });
  });

  app.post('/api/me/letters', async (req, res) => {
    const worker = await ownWorker(req.user);
    const type = String(req.body.type || '');
    if (!letterTypes[type]) throw new HttpError(400, 'Choose a letter.');
    const created = await query(
      `INSERT INTO letter_requests (worker_id, type, note) VALUES ($1, $2, $3) RETURNING *`,
      [worker.id, type, String(req.body.note || '').trim()],
    );
    await notifyOfficeCap('requestManage', {
      title: 'Letter request waiting',
      body: `${worker.name} asked for a ${letterTypes[type] || type}.`,
      link: '/hr/letters',
      kind: 'letter',
    });
    res.status(201).json(publicLetter({ ...created.rows[0], worker_name: worker.name }));
  });

  app.get('/api/requests', async (req, res) => {
    requireRequestManage(req.user);
    const result = await query(
      `SELECT r.*, w.name AS worker_name
       FROM profile_requests r JOIN workers w ON w.id = r.worker_id
       ORDER BY r.created_at DESC, r.id DESC`,
    );
    res.json({ requests: result.rows.map(publicChange) });
  });

  app.post('/api/requests/:id', async (req, res) => {
    requireRequestManage(req.user);
    const status = req.body.status === 'approved' ? 'approved' : req.body.status === 'refused' ? 'refused' : '';
    if (!status) throw new HttpError(400, 'Approve or refuse this change.');
    const reason = String(req.body.reason || '').trim();
    if (status === 'refused' && !reason) throw new HttpError(400, 'Enter a reason.');
    const found = await query(
      `SELECT r.*, w.name AS worker_name FROM profile_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That request was not found.');
    const row = found.rows[0];
    if (row.status !== 'pending') throw new HttpError(409, 'This change has already been decided.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (status === 'approved') {
        const workerResult = await client.query('SELECT * FROM workers WHERE id = $1', [row.worker_id]);
        const worker = mapWorker(workerResult.rows[0]);
        for (const key of changeFields) {
          if (row.fields?.[key] !== undefined) worker.identity[key] = row.fields[key];
        }
        await client.query('UPDATE workers SET identity = $2 WHERE id = $1', [worker.id, worker.identity]);
      }
      const saved = await client.query(
        `UPDATE profile_requests
         SET status = $2, reason = $3, decided_by = $4, decided_at = now()
         WHERE id = $1 RETURNING *`,
        [row.id, status, reason, req.user.id],
      );
      await client.query('COMMIT');
      await notifyWorkerUsers(row.worker_id, {
        title: status === 'approved' ? 'Profile change approved' : 'Profile change refused',
        body: status === 'approved'
          ? 'HR updated your profile with the details you sent.'
          : (reason || 'HR refused your profile change.'),
        link: '/me/profile',
        kind: 'request',
      });
      res.json(publicChange({ ...saved.rows[0], worker_name: row.worker_name }));
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  app.delete('/api/requests/:id', async (req, res) => {
    requireRequestManage(req.user);
    const removed = await query('DELETE FROM profile_requests WHERE id = $1', [req.params.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That request was not found.');
    res.json({ ok: true });
  });

  app.get('/api/letters', async (req, res) => {
    requireRequestManage(req.user);
    const result = await query(
      `SELECT r.*, w.name AS worker_name
       FROM letter_requests r JOIN workers w ON w.id = r.worker_id
       ORDER BY r.created_at DESC, r.id DESC`,
    );
    res.json({ letters: result.rows.map(publicLetter) });
  });

  app.get('/api/letters/:id', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const found = await query(
      `SELECT r.*, w.name AS worker_name, w.identity, w.contract, w.pay
       FROM letter_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That letter was not found.');
    const row = found.rows[0];
    const own = req.user.caps.me && Number(req.user.workerId) === Number(row.worker_id);
    if (!own && !req.user.caps.requestManage) throw new HttpError(404, 'That letter was not found.');
    const letter = publicLetter(row);
    if (row.status === 'approved') {
      letter.certificate = {
        name: row.worker_name,
        trade: row.identity?.trade || '',
        basic: row.pay?.basic ?? '',
        contractStart: row.contract?.contractStart || '',
        contractEnd: row.contract?.contractEnd || '',
      };
    }
    res.json(letter);
  });

  app.post('/api/letters/:id', async (req, res) => {
    requireRequestManage(req.user);
    const status = req.body.status === 'approved' ? 'approved' : req.body.status === 'refused' ? 'refused' : '';
    if (!status) throw new HttpError(400, 'Mark this letter ready or refused.');
    const reason = String(req.body.reason || '').trim();
    if (status === 'refused' && !reason) throw new HttpError(400, 'Enter a reason.');
    const found = await query(
      `SELECT r.*, w.name AS worker_name FROM letter_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That letter was not found.');
    if (found.rows[0].status !== 'pending') throw new HttpError(409, 'This letter has already been decided.');
    const saved = await query(
      `UPDATE letter_requests
       SET status = $2, reason = $3, decided_by = $4, decided_at = now()
       WHERE id = $1 RETURNING *`,
      [req.params.id, status, reason, req.user.id],
    );
    await notifyWorkerUsers(found.rows[0].worker_id, {
      title: status === 'approved' ? 'Letter ready' : 'Letter refused',
      body: status === 'approved'
        ? `Your ${letterTypes[found.rows[0].type] || 'letter'} is ready.`
        : (reason || 'HR refused your letter request.'),
      link: status === 'approved' ? `/me/letters/${saved.rows[0].id}` : '/me/letters',
      kind: 'letter',
    });
    res.json(publicLetter({ ...saved.rows[0], worker_name: found.rows[0].worker_name }));
  });

  app.delete('/api/letters/:id', async (req, res) => {
    requireRequestManage(req.user);
    const removed = await query('DELETE FROM letter_requests WHERE id = $1', [req.params.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That letter was not found.');
    res.json({ ok: true });
  });

  app.get('/api/clients', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const result = await query('SELECT * FROM clients ORDER BY legal_name, id');
    res.json({ clients: result.rows.map(mapClient) });
  });

  app.post('/api/clients', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite) throw new HttpError(403, 'You cannot create a client.');
    const name = String(req.body.legalName || '').trim();
    if (!name) throw new HttpError(400, 'Enter the legal name.');
    const status = ['prospect', 'active', 'on_hold', 'credit_stop'].includes(req.body.status) ? req.body.status : 'active';
    const created = await query(
      `INSERT INTO clients (
         legal_name, trade_licence, trade_licence_expiry, trn, address, sector, account_manager,
         payment_terms, credit_limit, invoice_email, po_required, status, internal
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [
        name,
        String(req.body.tradeLicence || '').trim(),
        String(req.body.tradeLicenceExpiry || '').trim(),
        String(req.body.trn || '').trim(),
        String(req.body.address || '').trim(),
        String(req.body.sector || '').trim(),
        String(req.body.accountManager || '').trim(),
        String(req.body.paymentTerms || '').trim(),
        String(req.body.creditLimit || '').trim(),
        String(req.body.invoiceEmail || '').trim(),
        Boolean(req.body.poRequired),
        status,
        Boolean(req.body.internal),
      ],
    );
    res.status(201).json(mapClient(created.rows[0]));
  });

  app.get('/api/clients/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const found = await query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That client was not found.');
    const sites = await query('SELECT s.*, c.legal_name FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.client_id = $1 ORDER BY s.name', [req.params.id]);
    const contracts = await query('SELECT ct.*, c.legal_name FROM contracts ct JOIN clients c ON c.id = ct.client_id WHERE ct.client_id = $1 ORDER BY ct.id DESC', [req.params.id]);
    res.json({
      ...mapClient(found.rows[0]),
      sites: sites.rows.map(mapSite),
      contracts: contracts.rows.map(mapContract),
    });
  });

  app.patch('/api/clients/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite) throw new HttpError(403, 'You cannot edit this client.');
    const found = await query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That client was not found.');
    const row = found.rows[0];
    const name = req.body.legalName !== undefined ? String(req.body.legalName).trim() : row.legal_name;
    if (!name) throw new HttpError(400, 'Enter the legal name.');
    const status = req.body.status !== undefined
      ? (['prospect', 'active', 'on_hold', 'credit_stop'].includes(req.body.status) ? req.body.status : row.status)
      : row.status;
    const saved = await query(
      `UPDATE clients SET
         legal_name=$2, trade_licence=$3, trade_licence_expiry=$4, trn=$5, address=$6, sector=$7, account_manager=$8,
         payment_terms=$9, credit_limit=$10, invoice_email=$11, po_required=$12, status=$13, internal=$14
       WHERE id=$1 RETURNING *`,
      [
        row.id,
        name,
        req.body.tradeLicence !== undefined ? String(req.body.tradeLicence).trim() : row.trade_licence,
        req.body.tradeLicenceExpiry !== undefined ? String(req.body.tradeLicenceExpiry).trim() : row.trade_licence_expiry,
        req.body.trn !== undefined ? String(req.body.trn).trim() : row.trn,
        req.body.address !== undefined ? String(req.body.address).trim() : row.address,
        req.body.sector !== undefined ? String(req.body.sector).trim() : row.sector,
        req.body.accountManager !== undefined ? String(req.body.accountManager).trim() : row.account_manager,
        req.body.paymentTerms !== undefined ? String(req.body.paymentTerms).trim() : row.payment_terms,
        req.body.creditLimit !== undefined ? String(req.body.creditLimit).trim() : row.credit_limit,
        req.body.invoiceEmail !== undefined ? String(req.body.invoiceEmail).trim() : row.invoice_email,
        req.body.poRequired !== undefined ? Boolean(req.body.poRequired) : row.po_required,
        status,
        req.body.internal !== undefined ? Boolean(req.body.internal) : row.internal,
      ],
    );
    res.json(mapClient(saved.rows[0]));
  });

  app.delete('/api/clients/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite) throw new HttpError(403, 'You cannot delete this client.');
    const current = await query(
      `SELECT COUNT(*)::int AS count FROM placements WHERE client_id = $1 AND status = 'current'`,
      [req.params.id],
    );
    if (current.rows[0].count) throw new HttpError(400, 'A worker is currently placed with this client.');
    const removed = await query('DELETE FROM clients WHERE id = $1', [req.params.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That client was not found.');
    res.json({ ok: true });
  });

  app.get('/api/sites', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const params = [];
    let sql = `SELECT s.*, c.legal_name, c.status AS client_status FROM sites s JOIN clients c ON c.id = s.client_id`;
    if (req.query.clientId) {
      params.push(req.query.clientId);
      sql += ` WHERE s.client_id = $${params.length}`;
    }
    sql += ' ORDER BY c.legal_name, s.name, s.id';
    const result = await query(sql, params);
    let rows = result.rows.map(mapSite);
    if (isScoped(req.user)) {
      rows = rows.filter((site) => siteAllowed(site.name, req.user.sites));
    }
    res.json({ sites: rows });
  });

  app.post('/api/sites', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.siteWrite) throw new HttpError(403, 'You cannot create a site.');
    const name = String(req.body.name || '').trim();
    const clientId = Number(req.body.clientId);
    if (!clientId || !name) throw new HttpError(400, 'Choose a client and enter the site name.');
    const client = await query('SELECT id FROM clients WHERE id = $1', [clientId]);
    if (!client.rowCount) throw new HttpError(400, 'That client was not found.');
    const lat = req.body.lat === '' || req.body.lat === undefined || req.body.lat === null ? null : Number(req.body.lat);
    const lng = req.body.lng === '' || req.body.lng === undefined || req.body.lng === null ? null : Number(req.body.lng);
    if ((lat !== null && Number.isNaN(lat)) || (lng !== null && Number.isNaN(lng))) {
      throw new HttpError(400, 'Enter valid coordinates.');
    }
    const created = await query(
      `INSERT INTO sites (client_id, name, address, lat, lng, radius_m, indoor_outdoor, induction_note, supervisor_name, outside_fence)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        clientId,
        name,
        String(req.body.address || '').trim(),
        lat,
        lng,
        Number(req.body.radiusM) > 0 ? Number(req.body.radiusM) : 150,
        req.body.indoorOutdoor === 'indoor' ? 'indoor' : 'outdoor',
        String(req.body.inductionNote || '').trim(),
        String(req.body.supervisorName || '').trim(),
        req.body.outsideFence === 'block' ? 'block' : 'flag',
      ],
    );
    const full = await query(
      `SELECT s.*, c.legal_name, c.status AS client_status FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.id = $1`,
      [created.rows[0].id],
    );
    res.status(201).json(mapSite(full.rows[0]));
  });

  app.get('/api/sites/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const found = await query(
      `SELECT s.*, c.legal_name, c.status AS client_status FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That site was not found.');
    if (isScoped(req.user) && !siteAllowed(found.rows[0].name, req.user.sites)) {
      throw new HttpError(404, 'That site was not found.');
    }
    res.json(mapSite(found.rows[0]));
  });

  app.patch('/api/sites/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.siteWrite) throw new HttpError(403, 'You cannot edit this site.');
    const found = await query('SELECT * FROM sites WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That site was not found.');
    const row = found.rows[0];
    const name = req.body.name !== undefined ? String(req.body.name).trim() : row.name;
    if (!name) throw new HttpError(400, 'Enter the site name.');
    const lat = req.body.lat !== undefined
      ? (req.body.lat === '' || req.body.lat === null ? null : Number(req.body.lat))
      : row.lat;
    const lng = req.body.lng !== undefined
      ? (req.body.lng === '' || req.body.lng === null ? null : Number(req.body.lng))
      : row.lng;
    if ((lat !== null && Number.isNaN(lat)) || (lng !== null && Number.isNaN(lng))) {
      throw new HttpError(400, 'Enter valid coordinates.');
    }
    await query(
      `UPDATE sites SET name=$2, address=$3, lat=$4, lng=$5, radius_m=$6, indoor_outdoor=$7, induction_note=$8, supervisor_name=$9, outside_fence=$10
       WHERE id=$1`,
      [
        row.id,
        name,
        req.body.address !== undefined ? String(req.body.address).trim() : row.address,
        lat,
        lng,
        req.body.radiusM !== undefined ? (Number(req.body.radiusM) > 0 ? Number(req.body.radiusM) : 150) : row.radius_m,
        req.body.indoorOutdoor !== undefined ? (req.body.indoorOutdoor === 'indoor' ? 'indoor' : 'outdoor') : row.indoor_outdoor,
        req.body.inductionNote !== undefined ? String(req.body.inductionNote).trim() : row.induction_note,
        req.body.supervisorName !== undefined ? String(req.body.supervisorName).trim() : row.supervisor_name,
        req.body.outsideFence !== undefined
          ? (req.body.outsideFence === 'block' ? 'block' : 'flag')
          : (row.outside_fence || 'flag'),
      ],
    );
    const full = await query(
      `SELECT s.*, c.legal_name, c.status AS client_status FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.id = $1`,
      [row.id],
    );
    res.json(mapSite(full.rows[0]));
  });

  app.delete('/api/sites/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.siteWrite) throw new HttpError(403, 'You cannot delete this site.');
    const current = await query(
      `SELECT COUNT(*)::int AS count FROM placements WHERE site_id = $1 AND status = 'current'`,
      [req.params.id],
    );
    if (current.rows[0].count) throw new HttpError(400, 'A worker is currently placed at this site.');
    const removed = await query('DELETE FROM sites WHERE id = $1', [req.params.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That site was not found.');
    res.json({ ok: true });
  });

  app.get('/api/contracts', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const result = await query(
      `SELECT ct.*, c.legal_name FROM contracts ct JOIN clients c ON c.id = ct.client_id ORDER BY c.legal_name, ct.id DESC`,
    );
    res.json({ contracts: result.rows.map(mapContract) });
  });

  app.post('/api/contracts', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite) throw new HttpError(403, 'You cannot create a contract.');
    const clientId = Number(req.body.clientId);
    if (!clientId) throw new HttpError(400, 'Choose a client.');
    const type = ['hourly', 'fixed_monthly', 'project', 'recruitment', 'pro_fee'].includes(req.body.type) ? req.body.type : 'hourly';
    const created = await query(
      `INSERT INTO contracts (client_id, type, start_date, end_date, timesheet_approval)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [clientId, type, String(req.body.startDate || '').trim(), String(req.body.endDate || '').trim(), Boolean(req.body.timesheetApproval)],
    );
    const full = await query(
      `SELECT ct.*, c.legal_name FROM contracts ct JOIN clients c ON c.id = ct.client_id WHERE ct.id = $1`,
      [created.rows[0].id],
    );
    res.status(201).json(mapContract(full.rows[0]));
  });

  app.get('/api/contracts/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const found = await query(
      `SELECT ct.*, c.legal_name FROM contracts ct JOIN clients c ON c.id = ct.client_id WHERE ct.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That contract was not found.');
    const rates = await query('SELECT * FROM rate_cards WHERE contract_id = $1 ORDER BY effective_from DESC, id DESC', [req.params.id]);
    res.json({ ...mapContract(found.rows[0]), rates: rates.rows.map(mapRate) });
  });

  app.patch('/api/contracts/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite) throw new HttpError(403, 'You cannot edit this contract.');
    const found = await query('SELECT * FROM contracts WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That contract was not found.');
    const row = found.rows[0];
    const type = req.body.type !== undefined
      ? (['hourly', 'fixed_monthly', 'project', 'recruitment', 'pro_fee'].includes(req.body.type) ? req.body.type : row.type)
      : row.type;
    await query(
      `UPDATE contracts SET type=$2, start_date=$3, end_date=$4, timesheet_approval=$5 WHERE id=$1`,
      [
        row.id,
        type,
        req.body.startDate !== undefined ? String(req.body.startDate).trim() : row.start_date,
        req.body.endDate !== undefined ? String(req.body.endDate).trim() : row.end_date,
        req.body.timesheetApproval !== undefined ? Boolean(req.body.timesheetApproval) : row.timesheet_approval,
      ],
    );
    const full = await query(
      `SELECT ct.*, c.legal_name FROM contracts ct JOIN clients c ON c.id = ct.client_id WHERE ct.id = $1`,
      [row.id],
    );
    res.json(mapContract(full.rows[0]));
  });

  app.delete('/api/contracts/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite) throw new HttpError(403, 'You cannot delete this contract.');
    const removed = await query('DELETE FROM contracts WHERE id = $1', [req.params.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That contract was not found.');
    res.json({ ok: true });
  });

  app.post('/api/contracts/:id/rates', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite) throw new HttpError(403, 'You cannot add a rate card.');
    const contract = await query('SELECT id FROM contracts WHERE id = $1', [req.params.id]);
    if (!contract.rowCount) throw new HttpError(404, 'That contract was not found.');
    const trade = String(req.body.trade || '').trim();
    const effectiveFrom = String(req.body.effectiveFrom || '').trim();
    if (!trade || !effectiveFrom) throw new HttpError(400, 'Enter the trade and the effective-from date.');
    const created = await query(
      `INSERT INTO rate_cards (
         contract_id, trade, effective_from, effective_to,
         bill_normal, bill_ot, bill_night, bill_holiday,
         pay_normal, pay_ot, pay_night, pay_holiday
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [
        req.params.id,
        trade,
        effectiveFrom,
        String(req.body.effectiveTo || '').trim(),
        String(req.body.billNormal || '').trim(),
        String(req.body.billOt || '').trim(),
        String(req.body.billNight || '').trim(),
        String(req.body.billHoliday || '').trim(),
        String(req.body.payNormal || '').trim(),
        String(req.body.payOt || '').trim(),
        String(req.body.payNight || '').trim(),
        String(req.body.payHoliday || '').trim(),
      ],
    );
    res.status(201).json(mapRate(created.rows[0]));
  });

  app.delete('/api/contracts/:id/rates/:rateId', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite) throw new HttpError(403, 'You cannot delete this rate card.');
    const removed = await query('DELETE FROM rate_cards WHERE id = $1 AND contract_id = $2', [req.params.rateId, req.params.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That rate card was not found.');
    res.json({ ok: true });
  });

  function mondayOf(iso) {
    const date = new Date(`${iso || isoDays(0)}T12:00:00`);
    const day = date.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    date.setDate(date.getDate() + diff);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${d}`;
  }

  function weekDates(weekStart) {
    const dates = [];
    const start = new Date(`${weekStart}T12:00:00`);
    for (let i = 0; i < 7; i += 1) {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const d = String(date.getDate()).padStart(2, '0');
      dates.push(`${date.getFullYear()}-${month}-${d}`);
    }
    return dates;
  }

  async function assertRosterAssign(req, site, workerId, workDate) {
    if (!workerId) return { warnings: [] };
    const found = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (!found.rowCount) throw new HttpError(400, 'That worker was not found.');
    const [worker] = await attachSteps([mapWorker(found.rows[0])]);
    const ready = readinessOf(worker);
    if (ready.status === 'blocked') throw new HttpError(400, ready.reasons[0] || 'This worker is blocked.');
    const skip = new Set(hireTypes[worker.hireType]?.skipExpiry || []);
    const imm = worker.immigration || {};
    if (!skip.has('visa') && imm.visaExpiry && imm.visaExpiry < workDate) throw new HttpError(400, 'Visa does not cover this shift date.');
    if (!skip.has('eid') && imm.eidExpiry && imm.eidExpiry < workDate) throw new HttpError(400, 'Emirates ID does not cover this shift date.');
    if (!skip.has('permit') && imm.permitExpiry && imm.permitExpiry < workDate) throw new HttpError(400, 'Work permit does not cover this shift date.');
    if (worker.identity.relationship === 'supplied' && site.internal) {
      throw new HttpError(400, 'A supplied worker is rostered to a client site.');
    }
    if (site.clientStatus === 'credit_stop' && req.user.role !== 'administrator') {
      throw new HttpError(400, 'This client is on credit stop.');
    }
    const warnings = [];
    const sameDay = await query(
      `SELECT COUNT(*)::int AS count FROM roster_shifts WHERE worker_id = $1 AND work_date = $2`,
      [workerId, workDate],
    );
    if (sameDay.rows[0].count) warnings.push('This worker already has a shift on that day.');
    return { worker, warnings };
  }

  app.get('/api/roster', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.roster) throw new HttpError(403, 'You do not have access to this screen.');
    const week = mondayOf(req.query.week);
    const dates = weekDates(week);
    const sitesResult = await query(
      `SELECT s.*, c.legal_name, c.status AS client_status, c.internal
       FROM sites s JOIN clients c ON c.id = s.client_id ORDER BY c.legal_name, s.name`,
    );
    let sites = sitesResult.rows.map((row) => ({ ...mapSite(row), internal: Boolean(row.internal) }));
    if (isScoped(req.user)) sites = sites.filter((site) => siteAllowed(site.name, req.user.sites));
    const siteId = req.query.site ? Number(req.query.site) : (sites[0]?.id || null);
    if (siteId && !sites.some((site) => site.id === siteId)) throw new HttpError(404, 'That site was not found.');
    const shifts = siteId
      ? await query(
        `SELECT r.*, w.name AS worker_name
         FROM roster_shifts r LEFT JOIN workers w ON w.id = r.worker_id
         WHERE r.site_id = $1 AND r.work_date = ANY($2::text[])
         ORDER BY r.work_date, r.start_time, r.id`,
        [siteId, dates],
      )
      : { rows: [] };
    const workers = (await visibleWorkerRows(req.user)).map((worker) => ({
      id: worker.id,
      name: worker.name,
      readiness: readinessOf(worker).status,
      relationship: worker.identity.relationship,
    }));
    res.json({
      week,
      dates,
      sites,
      siteId,
      shifts: shifts.rows.map((row) => ({
        id: row.id,
        siteId: row.site_id,
        workDate: row.work_date,
        startTime: row.start_time,
        endTime: row.end_time,
        workerId: row.worker_id,
        workerName: row.worker_name || '',
        notes: row.notes || '',
      })),
      workers,
    });
  });

  app.post('/api/roster', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.roster) throw new HttpError(403, 'You cannot edit the roster.');
    const siteId = Number(req.body.siteId);
    const workDate = String(req.body.workDate || '').trim();
    if (!siteId || !workDate) throw new HttpError(400, 'Choose a site and a date.');
    const siteFound = await query(
      `SELECT s.*, c.legal_name, c.status AS client_status, c.internal
       FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.id = $1`,
      [siteId],
    );
    if (!siteFound.rowCount) throw new HttpError(404, 'That site was not found.');
    const site = { ...mapSite(siteFound.rows[0]), internal: Boolean(siteFound.rows[0].internal) };
    if (isScoped(req.user) && !siteAllowed(site.name, req.user.sites)) throw new HttpError(403, 'You cannot roster this site.');
    const workerId = req.body.workerId ? Number(req.body.workerId) : null;
    const check = await assertRosterAssign(req, site, workerId, workDate);
    const startTime = String(req.body.startTime || '08:00');
    const endTime = String(req.body.endTime || '17:00');
    const created = await query(
      `INSERT INTO roster_shifts (site_id, work_date, start_time, end_time, worker_id, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        siteId,
        workDate,
        startTime,
        endTime,
        workerId,
        String(req.body.notes || '').trim(),
        req.user.id,
      ],
    );
    if (workerId) {
      await notifyWorkerUsers(workerId, {
        title: 'Shift assigned',
        body: `${site.clientName || siteFound.rows[0].legal_name} · ${site.name} on ${workDate}, ${startTime}–${endTime}`,
        link: '/me/timesheets',
        kind: 'roster',
      });
    }
    res.status(201).json({
      id: created.rows[0].id,
      siteId,
      workDate,
      startTime: created.rows[0].start_time,
      endTime: created.rows[0].end_time,
      workerId,
      workerName: check.worker?.name || '',
      notes: created.rows[0].notes || '',
      warnings: check.warnings || [],
    });
  });

  app.patch('/api/roster/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.roster) throw new HttpError(403, 'You cannot edit the roster.');
    const found = await query('SELECT * FROM roster_shifts WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That shift was not found.');
    const row = found.rows[0];
    const siteFound = await query(
      `SELECT s.*, c.legal_name, c.status AS client_status, c.internal
       FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.id = $1`,
      [row.site_id],
    );
    const site = { ...mapSite(siteFound.rows[0]), internal: Boolean(siteFound.rows[0].internal) };
    if (isScoped(req.user) && !siteAllowed(site.name, req.user.sites)) throw new HttpError(403, 'You cannot roster this site.');
    const workDate = req.body.workDate !== undefined ? String(req.body.workDate).trim() : row.work_date;
    const workerId = req.body.workerId !== undefined
      ? (req.body.workerId ? Number(req.body.workerId) : null)
      : row.worker_id;
    const check = await assertRosterAssign(req, site, workerId, workDate);
    const startTime = req.body.startTime !== undefined ? String(req.body.startTime) : row.start_time;
    const endTime = req.body.endTime !== undefined ? String(req.body.endTime) : row.end_time;
    await query(
      `UPDATE roster_shifts SET work_date=$2, start_time=$3, end_time=$4, worker_id=$5, notes=$6 WHERE id=$1`,
      [
        row.id,
        workDate,
        startTime,
        endTime,
        workerId,
        req.body.notes !== undefined ? String(req.body.notes).trim() : row.notes,
      ],
    );
    if (workerId && workerId !== row.worker_id) {
      await notifyWorkerUsers(workerId, {
        title: 'Shift assigned',
        body: `${site.clientName || siteFound.rows[0].legal_name} · ${site.name} on ${workDate}, ${startTime}–${endTime}`,
        link: '/me/timesheets',
        kind: 'roster',
      });
    }
    res.json({
      id: row.id,
      siteId: row.site_id,
      workDate,
      startTime,
      endTime,
      workerId,
      workerName: check.worker?.name || '',
      notes: req.body.notes !== undefined ? String(req.body.notes).trim() : row.notes,
      warnings: check.warnings || [],
    });
  });

  app.delete('/api/roster/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.roster) throw new HttpError(403, 'You cannot edit the roster.');
    const found = await query('SELECT * FROM roster_shifts WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That shift was not found.');
    const siteFound = await query('SELECT name FROM sites WHERE id = $1', [found.rows[0].site_id]);
    if (isScoped(req.user) && siteFound.rowCount && !siteAllowed(siteFound.rows[0].name, req.user.sites)) {
      throw new HttpError(403, 'You cannot roster this site.');
    }
    await query('DELETE FROM roster_shifts WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  function scheduleRange(queryIn) {
    const range = ['day', 'week', 'month'].includes(String(queryIn.range || ''))
      ? String(queryIn.range)
      : 'week';
    if (range === 'day') {
      const date = String(queryIn.date || dubaiDate()).trim() || dubaiDate();
      return { range, anchor: date, dates: [date], from: date, to: date };
    }
    if (range === 'month') {
      const { month, from, to, daysInMonth } = monthBounds(queryIn.month || queryIn.date);
      const dates = [];
      for (let day = 1; day <= daysInMonth; day += 1) {
        dates.push(`${month}-${String(day).padStart(2, '0')}`);
      }
      return { range, anchor: month, dates, from, to };
    }
    const week = mondayOf(queryIn.week || queryIn.date);
    const dates = weekDates(week);
    return { range, anchor: week, dates, from: dates[0], to: dates[dates.length - 1] };
  }

  app.get('/api/me/shifts', async (req, res) => {
    const worker = await ownWorker(req.user);
    const scoped = scheduleRange(req.query);
    const result = await query(
      `SELECT r.*, s.name AS site_name, c.legal_name AS client_name
       FROM roster_shifts r
       JOIN sites s ON s.id = r.site_id
       JOIN clients c ON c.id = s.client_id
       WHERE r.worker_id = $1 AND r.work_date = ANY($2::text[])
       ORDER BY r.work_date, r.start_time`,
      [worker.id, scoped.dates],
    );
    res.json({
      range: scoped.range,
      anchor: scoped.anchor,
      week: scoped.range === 'week' ? scoped.anchor : mondayOf(scoped.from),
      dates: scoped.dates,
      shifts: result.rows.map((row) => ({
        id: row.id,
        workDate: row.work_date,
        startTime: row.start_time,
        endTime: row.end_time,
        siteName: row.site_name,
        clientName: row.client_name,
        notes: row.notes || '',
      })),
    });
  });

  app.post('/api/workers/:id/face', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditIdentity) throw new HttpError(403, 'You cannot upload a face photo.');
    const found = await query('SELECT * FROM workers WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That worker was not found.');
    const photoPath = await savePunchPhoto(req.body.photo);
    if (!photoPath) throw new HttpError(400, 'Send a face photo.');
    const descriptor = Array.isArray(req.body.descriptor) ? req.body.descriptor.map(Number) : null;
    if (found.rows[0].face_photo) {
      const old = path.join(uploadDir, path.basename(found.rows[0].face_photo));
      if (fs.existsSync(old)) fs.unlinkSync(old);
    }
    await query(
      'UPDATE workers SET face_photo = $2, face_descriptor = $3::jsonb WHERE id = $1',
      [req.params.id, photoPath, descriptor ? JSON.stringify(descriptor) : null],
    );
    res.json(await project(mapWorker((await query('SELECT * FROM workers WHERE id = $1', [req.params.id])).rows[0]), req.user));
  });

  app.patch('/api/workers/:id/clock-pin', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerLogin) throw new HttpError(403, 'Only an administrator or HR can set a clock PIN.');
    const found = await query('SELECT * FROM workers WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That worker was not found.');
    const pin = String(req.body.pin || '').trim();
    if (req.body.clear) {
      await query('UPDATE workers SET clock_pin_hash = $2 WHERE id = $1', [req.params.id, '']);
    } else {
      if (!/^\d{4,8}$/.test(pin)) throw new HttpError(400, 'Use a PIN of 4 to 8 digits.');
      await query('UPDATE workers SET clock_pin_hash = $2 WHERE id = $1', [req.params.id, await hashPassword(pin)]);
    }
    res.json(await project(mapWorker((await query('SELECT * FROM workers WHERE id = $1', [req.params.id])).rows[0]), req.user));
  });

  app.get('/api/workers/:id/face-photo', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerRead) throw new HttpError(403, 'You do not have access to this screen.');
    const found = await query('SELECT face_photo FROM workers WHERE id = $1', [req.params.id]);
    if (!found.rowCount || !found.rows[0].face_photo) throw new HttpError(404, 'No face photo.');
    const file = path.resolve(uploadDir, path.basename(found.rows[0].face_photo));
    if (!fs.existsSync(file)) throw new HttpError(404, 'No face photo.');
    res.sendFile(file);
  });

  app.get('/api/attendance', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance) throw new HttpError(403, 'You do not have access to this screen.');
    const date = String(req.query.date || dubaiDate());
    const params = [date];
    let where = 'WHERE p.work_date = $1';
    if (req.query.siteId) {
      params.push(Number(req.query.siteId));
      where += ` AND p.site_id = $${params.length}`;
    }
    if (req.query.exceptions === '1') where += ` AND p.exception = true AND p.status = 'pending'`;
    const result = await query(`${punchSql(where)} ORDER BY p.punched_at DESC, p.id DESC`, params);
    let rows = result.rows.map(mapPunch);
    if (isScoped(req.user)) {
      rows = rows.filter((row) => siteAllowed(row.siteName, req.user.sites));
    }
    const sites = (await query(
      `SELECT s.*, c.legal_name FROM sites s JOIN clients c ON c.id = s.client_id ORDER BY c.legal_name, s.name`,
    )).rows.map(mapSite);
    res.json({
      date,
      punches: rows,
      sites: isScoped(req.user) ? sites.filter((site) => siteAllowed(site.name, req.user.sites)) : sites,
      exceptions: rows.filter((row) => row.exception && row.status === 'pending').length,
    });
  });

  app.post('/api/attendance/office-punch', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance) throw new HttpError(403, 'You cannot enter a punch.');
    const workerId = Number(req.body.workerId);
    const siteId = Number(req.body.siteId);
    const kind = req.body.kind === 'out' ? 'out' : 'in';
    if (!workerId || !siteId) throw new HttpError(400, 'Choose a worker and a site.');
    const site = await loadSiteRow(siteId);
    if (!site) throw new HttpError(404, 'That site was not found.');
    if (isScoped(req.user) && !siteAllowed(site.name, req.user.sites)) throw new HttpError(403, 'You cannot punch for this site.');
    const workerFound = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (!workerFound.rowCount) throw new HttpError(404, 'That worker was not found.');
    const workDate = String(req.body.workDate || dubaiDate());
    const punchedAt = req.body.punchedAt ? new Date(req.body.punchedAt) : new Date();
    if (Number.isNaN(punchedAt.getTime())) throw new HttpError(400, 'Enter a valid time.');
    const created = await query(
      `INSERT INTO punches (
         worker_id, site_id, punched_at, kind, source, face_result, exception, exception_reason, status, work_date, decided_by
       ) VALUES ($1,$2,$3,$4,'office','skipped', false, '', 'accepted', $5, $6) RETURNING *`,
      [workerId, siteId, punchedAt.toISOString(), kind, workDate, req.user.id],
    );
    await rebuildTimesheetLine(workerId, siteId, workDate);
    const full = await query(`${punchSql('WHERE p.id = $1')}`, [created.rows[0].id]);
    res.status(201).json(mapPunch(full.rows[0]));
  });

  app.post('/api/attendance/:id/decide', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance) throw new HttpError(403, 'You cannot decide attendance exceptions.');
    const found = await query(`${punchSql('WHERE p.id = $1')}`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That punch was not found.');
    const row = found.rows[0];
    if (isScoped(req.user) && !siteAllowed(row.site_name, req.user.sites)) throw new HttpError(403, 'You cannot decide this punch.');
    if (!row.exception || row.status !== 'pending') throw new HttpError(400, 'This punch is not waiting for a decision.');
    const decision = req.body.decision === 'rejected' ? 'rejected' : 'accepted';
    const reason = String(req.body.reason || '').trim();
    if (!reason) throw new HttpError(400, 'Enter a reason.');
    await query(
      `UPDATE punches SET status = $2, exception_reason = $3, decided_by = $4 WHERE id = $1`,
      [row.id, decision, reason, req.user.id],
    );
    if (decision === 'accepted') await rebuildTimesheetLine(row.worker_id, row.site_id, row.work_date);
    const full = await query(`${punchSql('WHERE p.id = $1')}`, [row.id]);
    res.json(mapPunch(full.rows[0]));
  });

  app.get('/api/punches/:id/photo', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in first.');
    const found = await query(`${punchSql('WHERE p.id = $1')}`, [req.params.id]);
    if (!found.rowCount || !found.rows[0].photo_path) throw new HttpError(404, 'No photo.');
    const own = req.user.caps.me && Number(req.user.workerId) === Number(found.rows[0].worker_id);
    if (!own && !req.user.caps.attendance) throw new HttpError(403, 'You cannot open this photo.');
    const file = path.resolve(uploadDir, path.basename(found.rows[0].photo_path));
    if (!fs.existsSync(file)) throw new HttpError(404, 'No photo.');
    res.sendFile(file);
  });

  app.get('/api/timesheets', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance && !req.user.caps.timesheetApprove && !req.user.caps.timesheetLock) {
      throw new HttpError(403, 'You do not have access to this screen.');
    }
    const params = [];
    let where = 'WHERE 1=1';
    if (req.query.status) {
      params.push(String(req.query.status));
      where += ` AND t.status = $${params.length}`;
    }
    if (req.query.siteId) {
      params.push(Number(req.query.siteId));
      where += ` AND t.site_id = $${params.length}`;
    }
    if (req.query.from) {
      params.push(String(req.query.from));
      where += ` AND t.work_date >= $${params.length}`;
    }
    if (req.query.to) {
      params.push(String(req.query.to));
      where += ` AND t.work_date <= $${params.length}`;
    }
    const result = await query(`${timesheetSql(where)} ORDER BY t.work_date DESC, t.id DESC`, params);
    let rows = result.rows.map(mapTimesheet);
    if (isScoped(req.user)) rows = rows.filter((row) => siteAllowed(row.siteName, req.user.sites));
    res.json({ timesheets: rows });
  });

  app.get('/api/timesheets/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance && !req.user.caps.timesheetApprove && !req.user.caps.timesheetLock) {
      throw new HttpError(403, 'You do not have access to this screen.');
    }
    const found = await query(`${timesheetSql('WHERE t.id = $1')}`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That timesheet was not found.');
    if (isScoped(req.user) && !siteAllowed(found.rows[0].site_name, req.user.sites)) {
      throw new HttpError(404, 'That timesheet was not found.');
    }
    res.json(mapTimesheet(found.rows[0]));
  });

  app.post('/api/timesheets/:id/approve', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.timesheetApprove) throw new HttpError(403, 'You cannot approve timesheets.');
    const found = await query(`${timesheetSql('WHERE t.id = $1')}`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That timesheet was not found.');
    const row = found.rows[0];
    if (isScoped(req.user) && !siteAllowed(row.site_name, req.user.sites)) throw new HttpError(403, 'You cannot approve this timesheet.');
    if (row.status !== 'draft') throw new HttpError(400, 'Only draft lines can be approved.');
    if (!row.pay_rate || !row.bill_rate) throw new HttpError(400, 'Add a rate card before approving.');
    const workerFound = await query('SELECT * FROM workers WHERE id = $1', [row.worker_id]);
    const [worker] = await attachSteps([mapWorker(workerFound.rows[0])]);
    if (readinessOf(worker).status === 'blocked') throw new HttpError(400, 'A blocked worker cannot be approved.');
    await query(`UPDATE timesheet_lines SET status = 'approved' WHERE id = $1`, [row.id]);
    const full = await query(`${timesheetSql('WHERE t.id = $1')}`, [row.id]);
    res.json(mapTimesheet(full.rows[0]));
  });

  app.post('/api/timesheets/:id/lock', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.timesheetLock) throw new HttpError(403, 'You cannot lock timesheets.');
    const found = await query(`${timesheetSql('WHERE t.id = $1')}`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That timesheet was not found.');
    const row = found.rows[0];
    if (row.status !== 'approved') throw new HttpError(400, 'Approve the line before locking it.');
    await query(`UPDATE timesheet_lines SET status = 'locked' WHERE id = $1`, [row.id]);
    const full = await query(`${timesheetSql('WHERE t.id = $1')}`, [row.id]);
    res.json(mapTimesheet(full.rows[0]));
  });

  app.get('/api/me/timesheets', async (req, res) => {
    const worker = await ownWorker(req.user);
    const scoped = scheduleRange(req.query);
    const result = await query(
      `${timesheetSql('WHERE t.worker_id = $1 AND t.work_date = ANY($2::text[])')} ORDER BY t.work_date, t.id`,
      [worker.id, scoped.dates],
    );
    const hours = result.rows.reduce((sum, row) => sum + Number(row.normal_hours || 0) + Number(row.ot_hours || 0), 0);
    res.json({
      range: scoped.range,
      anchor: scoped.anchor,
      week: scoped.range === 'week' ? scoped.anchor : mondayOf(scoped.from),
      dates: scoped.dates,
      hours: Number(hours.toFixed(2)),
      timesheets: result.rows.map(mapTimesheet),
    });
  });

  app.get('/api/me/attendance-month', async (req, res) => {
    const worker = await ownWorker(req.user);
    const raw = String(req.query.month || '').trim();
    const now = new Date();
    const month = /^\d{4}-\d{2}$/.test(raw)
      ? raw
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [year, mon] = month.split('-').map(Number);
    const daysInMonth = new Date(year, mon, 0).getDate();
    const from = `${month}-01`;
    const to = `${month}-${String(daysInMonth).padStart(2, '0')}`;
    const punches = await query(
      `SELECT work_date FROM punches
       WHERE worker_id = $1 AND work_date >= $2 AND work_date <= $3
         AND kind = 'in' AND status = 'accepted'`,
      [worker.id, from, to],
    );
    const lines = await query(
      `SELECT work_date FROM timesheet_lines
       WHERE worker_id = $1 AND work_date >= $2 AND work_date <= $3
         AND status IN ('approved', 'locked', 'draft')`,
      [worker.id, from, to],
    );
    const roster = await query(
      `SELECT work_date FROM roster_shifts
       WHERE worker_id = $1 AND work_date >= $2 AND work_date <= $3`,
      [worker.id, from, to],
    );
    const present = new Set([
      ...punches.rows.map((row) => row.work_date),
      ...lines.rows.map((row) => row.work_date),
    ]);
    const rostered = new Set(roster.rows.map((row) => row.work_date));
    const days = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${month}-${String(day).padStart(2, '0')}`;
      let mark = '';
      if (present.has(date)) mark = 'P';
      else if (rostered.has(date)) mark = 'A';
      days.push({ date, mark });
    }
    res.json({ month, days });
  });

  app.get('/api/me/clock', async (req, res) => {
    const worker = await ownWorker(req.user);
    const today = dubaiDate();
    const shifts = await query(
      `SELECT r.*, s.name AS site_name, s.lat, s.lng, s.radius_m, s.outside_fence, c.legal_name AS client_name
       FROM roster_shifts r
       JOIN sites s ON s.id = r.site_id
       JOIN clients c ON c.id = s.client_id
       WHERE r.worker_id = $1 AND r.work_date = $2
       ORDER BY r.start_time, r.id`,
      [worker.id, today],
    );
    let sites = shifts.rows.map((row) => ({
      siteId: row.site_id,
      siteName: row.site_name,
      clientName: row.client_name,
      shiftId: row.id,
      startTime: row.start_time,
      endTime: row.end_time,
      lat: row.lat,
      lng: row.lng,
      radiusM: row.radius_m,
      outsideFence: row.outside_fence === 'block' ? 'block' : 'flag',
    }));
    if (!sites.length) {
      const placement = await query(
        `SELECT p.site_id, s.name AS site_name, s.lat, s.lng, s.radius_m, s.outside_fence, c.legal_name AS client_name
         FROM placements p
         LEFT JOIN sites s ON s.id = p.site_id
         LEFT JOIN clients c ON c.id = s.client_id
         WHERE p.worker_id = $1 AND p.status = 'current'
         ORDER BY p.sort_order, p.id DESC LIMIT 1`,
        [worker.id],
      );
      if (placement.rowCount && placement.rows[0].site_id) {
        const row = placement.rows[0];
        sites = [{
          siteId: row.site_id,
          siteName: row.site_name,
          clientName: row.client_name,
          shiftId: null,
          startTime: '',
          endTime: '',
          lat: row.lat,
          lng: row.lng,
          radiusM: row.radius_m,
          outsideFence: row.outside_fence === 'block' ? 'block' : 'flag',
        }];
      }
    }
    const punches = await query(
      `${punchSql('WHERE p.worker_id = $1 AND p.work_date = $2')} ORDER BY p.punched_at`,
      [worker.id, today],
    );
    const mapped = punches.rows.map(mapPunch);
    const signedInOnceToday = mapped.some((row) => row.kind === 'in' && row.status === 'accepted');
    res.json({
      today,
      privacyAccepted: Boolean(worker.privacyAcceptedAt),
      hasFacePhoto: Boolean(worker.facePhoto),
      hasClockPin: Boolean(worker.clockPinHash),
      signedInOnceToday,
      canSignIn: !signedInOnceToday,
      sites,
      punches: mapped,
    });
  });

  app.post('/api/me/clock/privacy', async (req, res) => {
    const worker = await ownWorker(req.user);
    await query('UPDATE workers SET privacy_accepted_at = now() WHERE id = $1', [worker.id]);
    res.json({ privacyAccepted: true });
  });

  app.post('/api/me/face', async (req, res) => {
    const worker = await ownWorker(req.user);
    const photoPath = await savePunchPhoto(req.body.photo);
    if (!photoPath) throw new HttpError(400, 'Send a face photo.');
    const descriptor = Array.isArray(req.body.descriptor) ? req.body.descriptor.map(Number) : null;
    if (!descriptor?.length) throw new HttpError(400, 'Face could not be read from the photo. Try again in better light.');
    if (worker.facePhoto) {
      const old = path.join(uploadDir, path.basename(worker.facePhoto));
      if (fs.existsSync(old)) fs.unlinkSync(old);
    }
    await query(
      'UPDATE workers SET face_photo = $2, face_descriptor = $3::jsonb WHERE id = $1',
      [worker.id, photoPath, JSON.stringify(descriptor)],
    );
    res.json({ hasFacePhoto: true });
  });

  app.get('/api/me/face-photo', async (req, res) => {
    const worker = await ownWorker(req.user);
    if (!worker.facePhoto) throw new HttpError(404, 'No face photo.');
    const file = path.resolve(uploadDir, path.basename(worker.facePhoto));
    if (!fs.existsSync(file)) throw new HttpError(404, 'No face photo.');
    res.sendFile(file);
  });

  app.post('/api/me/clock', async (req, res) => {
    const worker = await ownWorker(req.user);
    if (!worker.privacyAcceptedAt) throw new HttpError(400, 'Accept the privacy notice before clocking.');
    const siteId = Number(req.body.siteId);
    const kind = req.body.kind === 'out' ? 'out' : 'in';
    const source = req.body.source === 'pin' ? 'pin' : 'phone';
    const quickOut = Boolean(req.body.quickOut) && kind === 'out';
    if (!siteId) throw new HttpError(400, 'Choose a site.');
    const site = await loadSiteRow(siteId);
    if (!site) throw new HttpError(404, 'That site was not found.');
    const lat = req.body.lat === undefined || req.body.lat === null || req.body.lat === '' ? null : Number(req.body.lat);
    const lng = req.body.lng === undefined || req.body.lng === null || req.body.lng === '' ? null : Number(req.body.lng);
    const accuracyM = req.body.accuracyM === undefined || req.body.accuracyM === null || req.body.accuracyM === ''
      ? null
      : Number(req.body.accuracyM);
    if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) {
      throw new HttpError(400, 'Location is required to clock in or out.');
    }
    let pinOk = false;
    if (source === 'pin') {
      if (!worker.clockPinHash) throw new HttpError(400, 'No clock PIN is set. Ask HR.');
      pinOk = await checkPassword(String(req.body.pin || ''), worker.clockPinHash);
    }
    const workDate = dubaiDate();
    if (kind === 'in') {
      const alreadyIn = await query(
        `SELECT id FROM punches
         WHERE worker_id = $1 AND work_date = $2 AND kind = 'in' AND status = 'accepted'
         LIMIT 1`,
        [worker.id, workDate],
      );
      if (alreadyIn.rowCount) {
        throw new HttpError(400, 'You already signed in today. You can only sign in once per day.');
      }
    }
    if (quickOut) {
      const open = await query(
        `SELECT id FROM punches
         WHERE worker_id = $1 AND work_date = $2 AND kind = 'in' AND status = 'accepted'
           AND NOT EXISTS (
             SELECT 1 FROM punches o
             WHERE o.worker_id = punches.worker_id AND o.work_date = punches.work_date
               AND o.kind = 'out' AND o.status = 'accepted' AND o.punched_at > punches.punched_at
           )
         ORDER BY punched_at DESC LIMIT 1`,
        [worker.id, workDate],
      );
      if (!open.rowCount) throw new HttpError(400, 'You are not signed in yet.');
    }
    const verdict = evaluatePunch({
      site,
      lat,
      lng,
      accuracyM,
      faceDescriptor: Array.isArray(req.body.descriptor) ? req.body.descriptor.map(Number) : null,
      storedDescriptor: Array.isArray(worker.faceDescriptor) ? worker.faceDescriptor : null,
      source: quickOut ? 'phone' : source,
      pinOk,
      quickOut,
    });
    if (verdict.refuse) throw new HttpError(400, verdict.message);
    const photoPath = await savePunchPhoto(req.body.photo);
    const shiftId = req.body.shiftId ? Number(req.body.shiftId) : null;
    const created = await query(
      `INSERT INTO punches (
         worker_id, site_id, roster_shift_id, punched_at, kind, source, face_result, face_score, photo_path,
         lat, lng, accuracy_m, inside_geofence, exception, exception_reason, status, work_date
       ) VALUES ($1,$2,$3,now(),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [
        worker.id, siteId, shiftId, kind, source, verdict.faceResult, verdict.faceScore, photoPath,
        lat, lng, accuracyM, verdict.insideGeofence, verdict.exception, verdict.exceptionReason,
        verdict.status, workDate,
      ],
    );
    if (verdict.status === 'accepted') await rebuildTimesheetLine(worker.id, siteId, workDate);
    const full = await query(`${punchSql('WHERE p.id = $1')}`, [created.rows[0].id]);
    res.status(201).json(mapPunch(full.rows[0]));
  });

  app.get('/api/notifications', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const result = await query(
      `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 40`,
      [req.user.id],
    );
    const unread = await query(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
      [req.user.id],
    );
    res.json({
      unread: unread.rows[0].count,
      notifications: result.rows.map(mapNotification),
    });
  });

  app.post('/api/notifications/read', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
    if (ids.length) {
      await query(
        `UPDATE notifications SET read_at = now()
         WHERE user_id = $1 AND id = ANY($2::int[]) AND read_at IS NULL`,
        [req.user.id, ids],
      );
    } else {
      await query(
        `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`,
        [req.user.id],
      );
    }
    const unread = await query(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
      [req.user.id],
    );
    res.json({ ok: true, unread: unread.rows[0].count });
  });

  app.get('/api/leave', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage) throw new HttpError(403, 'You cannot manage leave.');
    const result = await query(
      `SELECT r.*, w.name AS worker_name
       FROM leave_requests r JOIN workers w ON w.id = r.worker_id
       ORDER BY r.created_at DESC, r.id DESC`,
    );
    res.json({ leave: result.rows.map(publicLeave) });
  });

  app.post('/api/leave/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage) throw new HttpError(403, 'You cannot manage leave.');
    const status = req.body.status === 'approved' ? 'approved' : req.body.status === 'refused' ? 'refused' : '';
    if (!status) throw new HttpError(400, 'Approve or refuse this leave.');
    const reason = String(req.body.reason || '').trim();
    if (status === 'refused' && !reason) throw new HttpError(400, 'Enter a reason.');
    const found = await query(
      `SELECT r.*, w.name AS worker_name, w.pay
       FROM leave_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That leave request was not found.');
    const row = found.rows[0];
    if (row.status !== 'pending') throw new HttpError(409, 'This leave has already been decided.');
    if (status === 'approved' && row.kind === 'paid') {
      const summary = await leaveMonthSummary(row.worker_id, row.start_date.slice(0, 7), row.pay || {});
      if (summary.paidTaken + Number(row.days || 0) > summary.paidAllowed + 0.001) {
        throw new HttpError(400, `Only ${summary.paidRemaining} paid leave day(s) remain this month for ${row.worker_name}.`);
      }
    }
    const saved = await query(
      `UPDATE leave_requests
       SET status = $2, reason = $3, decided_by = $4, decided_at = now()
       WHERE id = $1 RETURNING *`,
      [row.id, status, reason, req.user.id],
    );
    await notifyWorkerUsers(row.worker_id, {
      title: status === 'approved' ? 'Leave approved' : 'Leave refused',
      body: status === 'approved'
        ? `Your ${row.kind} leave (${row.start_date} to ${row.end_date}) was approved.`
        : (reason || 'HR refused your leave request.'),
      link: '/me/pay',
      kind: 'leave',
    });
    res.json(publicLeave({ ...saved.rows[0], worker_name: row.worker_name }));
  });

  app.post('/api/leave', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage) throw new HttpError(403, 'You cannot create leave for a worker.');
    const workerId = Number(req.body.workerId);
    const kind = req.body.kind === 'unpaid' ? 'unpaid' : 'paid';
    const startDate = String(req.body.startDate || '').trim();
    const endDate = String(req.body.endDate || startDate).trim();
    if (!workerId || !startDate || !endDate) throw new HttpError(400, 'Choose a worker and the leave dates.');
    const days = inclusiveDays(startDate, endDate);
    if (!days) throw new HttpError(400, 'Enter a valid date range.');
    const workerFound = await query('SELECT id, name, pay FROM workers WHERE id = $1', [workerId]);
    if (!workerFound.rowCount) throw new HttpError(404, 'That worker was not found.');
    if (kind === 'paid') {
      const summary = await leaveMonthSummary(workerId, startDate.slice(0, 7), workerFound.rows[0].pay || {});
      if (summary.paidTaken + days > summary.paidAllowed + 0.001) {
        throw new HttpError(400, `Only ${summary.paidRemaining} paid leave day(s) remain this month.`);
      }
    }
    const created = await query(
      `INSERT INTO leave_requests (worker_id, kind, start_date, end_date, days, note, status, decided_by, decided_at)
       VALUES ($1,$2,$3,$4,$5,$6,'approved',$7,now()) RETURNING *`,
      [workerId, kind, startDate, endDate, days, String(req.body.note || '').trim(), req.user.id],
    );
    await notifyWorkerUsers(workerId, {
      title: 'Leave recorded',
      body: `HR recorded ${days} ${kind} leave day(s) from ${startDate} to ${endDate}.`,
      link: '/me/pay',
      kind: 'leave',
    });
    res.status(201).json(publicLeave({ ...created.rows[0], worker_name: workerFound.rows[0].name }));
  });

  app.get('/api/me/leave', async (req, res) => {
    const worker = await ownWorker(req.user);
    const summary = await leaveMonthSummary(worker.id, req.query.month, worker.pay);
    const result = await query(
      `SELECT r.*, w.name AS worker_name
       FROM leave_requests r JOIN workers w ON w.id = r.worker_id
       WHERE r.worker_id = $1
       ORDER BY r.start_date DESC, r.id DESC`,
      [worker.id],
    );
    res.json({
      leave: summary,
      requests: result.rows.map(publicLeave),
    });
  });

  app.post('/api/me/leave', async (req, res) => {
    const worker = await ownWorker(req.user);
    const kind = req.body.kind === 'unpaid' ? 'unpaid' : 'paid';
    const startDate = String(req.body.startDate || '').trim();
    const endDate = String(req.body.endDate || startDate).trim();
    if (!startDate || !endDate) throw new HttpError(400, 'Choose the leave dates.');
    const days = inclusiveDays(startDate, endDate);
    if (!days) throw new HttpError(400, 'Enter a valid date range.');
    const waiting = await query(
      `SELECT id FROM leave_requests WHERE worker_id = $1 AND status = 'pending'`,
      [worker.id],
    );
    if (waiting.rowCount) throw new HttpError(409, 'You already have leave waiting for HR.');
    if (kind === 'paid') {
      const summary = await leaveMonthSummary(worker.id, startDate.slice(0, 7), worker.pay);
      if (summary.paidTaken + days > summary.paidAllowed + 0.001) {
        throw new HttpError(400, `Only ${summary.paidRemaining} paid leave day(s) remain this month.`);
      }
    }
    const created = await query(
      `INSERT INTO leave_requests (worker_id, kind, start_date, end_date, days, note)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [worker.id, kind, startDate, endDate, days, String(req.body.note || '').trim()],
    );
    await notifyOfficeCap('requestManage', {
      title: 'Leave request waiting',
      body: `${worker.name} asked for ${days} ${kind} day(s) (${startDate} to ${endDate}).`,
      link: '/hr/leave',
      kind: 'leave',
    });
    res.status(201).json(publicLeave({ ...created.rows[0], worker_name: worker.name }));
  });

  app.get('/api/payroll', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot open payroll.');
    const period = monthBounds(req.query.month).month;
    const result = await query(
      `SELECT p.*, w.name AS worker_name
       FROM payslips p JOIN workers w ON w.id = p.worker_id
       WHERE p.period = $1
       ORDER BY w.name, p.id`,
      [period],
    );
    res.json({ period, payslips: result.rows.map(publicPayslip) });
  });

  app.post('/api/payroll', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot issue payslips.');
    const workerId = Number(req.body.workerId);
    const { month, from, to, daysInMonth } = monthBounds(req.body.period || req.body.month);
    if (!workerId) throw new HttpError(400, 'Choose a worker.');
    const workerFound = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (!workerFound.rowCount) throw new HttpError(404, 'That worker was not found.');
    const worker = mapWorker(workerFound.rows[0]);
    const pay = worker.pay || {};
    const leave = await leaveMonthSummary(workerId, month, pay);
    const lines = await query(
      `SELECT normal_hours, ot_hours, pay_rate, status
       FROM timesheet_lines
       WHERE worker_id = $1 AND work_date >= $2 AND work_date <= $3`,
      [workerId, from, to],
    );
    let overtimePay = 0;
    for (const row of lines.rows) {
      if (!['approved', 'locked'].includes(row.status)) continue;
      const rate = money(row.pay_rate);
      overtimePay += Number(row.ot_hours || 0) * (rate || 0);
    }
    const basic = money(pay.basic);
    const allowHousing = money(pay.allowHousing);
    const allowTransport = money(pay.allowTransport);
    const allowFood = money(pay.allowFood);
    const allowOther = money(pay.allowOther);
    const daily = daysInMonth ? basic / daysInMonth : 0;
    const unpaidDeduction = daily * leave.unpaidTaken;
    const gross = basic + allowHousing + allowTransport + allowFood + allowOther + overtimePay;
    const net = Math.max(0, gross - unpaidDeduction);
    const slipLines = [
      { label: 'Basic salary', amount: moneyText(basic) },
      { label: 'Housing allowance', amount: moneyText(allowHousing) },
      { label: 'Transport allowance', amount: moneyText(allowTransport) },
      { label: 'Food allowance', amount: moneyText(allowFood) },
      { label: 'Other allowance', amount: moneyText(allowOther) },
      { label: 'Overtime', amount: moneyText(overtimePay) },
      { label: 'Unpaid leave deduction', amount: moneyText(-unpaidDeduction) },
    ];
    const saved = await query(
      `INSERT INTO payslips (
         worker_id, period, basic, allow_housing, allow_transport, allow_food, allow_other,
         overtime_pay, unpaid_deduction, gross, net, lines, status, issued_by, issued_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,'issued',$13,now())
       ON CONFLICT (worker_id, period) DO UPDATE SET
         basic = EXCLUDED.basic,
         allow_housing = EXCLUDED.allow_housing,
         allow_transport = EXCLUDED.allow_transport,
         allow_food = EXCLUDED.allow_food,
         allow_other = EXCLUDED.allow_other,
         overtime_pay = EXCLUDED.overtime_pay,
         unpaid_deduction = EXCLUDED.unpaid_deduction,
         gross = EXCLUDED.gross,
         net = EXCLUDED.net,
         lines = EXCLUDED.lines,
         status = 'issued',
         issued_by = EXCLUDED.issued_by,
         issued_at = now()
       RETURNING *`,
      [
        workerId, month,
        moneyText(basic), moneyText(allowHousing), moneyText(allowTransport), moneyText(allowFood), moneyText(allowOther),
        moneyText(overtimePay), moneyText(unpaidDeduction), moneyText(gross), moneyText(net),
        JSON.stringify(slipLines), req.user.id,
      ],
    );
    await notifyWorkerUsers(workerId, {
      title: 'Pay receipt ready',
      body: `Your ${month} pay receipt is available. Net ${moneyText(net)} AED.`,
      link: '/me/pay',
      kind: 'pay',
    });
    res.status(201).json(publicPayslip({ ...saved.rows[0], worker_name: worker.name }));
  });

  app.get('/api/me/pay', async (req, res) => {
    const worker = await ownWorker(req.user);
    const leave = await leaveMonthSummary(worker.id, req.query.month, worker.pay);
    const slips = await query(
      `SELECT * FROM payslips WHERE worker_id = $1 ORDER BY period DESC, id DESC`,
      [worker.id],
    );
    const leaveRows = await query(
      `SELECT r.*, w.name AS worker_name
       FROM leave_requests r JOIN workers w ON w.id = r.worker_id
       WHERE r.worker_id = $1
       ORDER BY r.start_date DESC, r.id DESC`,
      [worker.id],
    );
    const current = slips.rows.find((row) => row.period === leave.month) || null;
    const pay = worker.pay || {};
    res.json({
      month: leave.month,
      leave,
      pay: {
        basic: pay.basic ?? '',
        allowHousing: pay.allowHousing ?? '',
        allowTransport: pay.allowTransport ?? '',
        allowFood: pay.allowFood ?? '',
        allowOther: pay.allowOther ?? '',
        paidLeavePerMonth: pay.paidLeavePerMonth ?? '2',
      },
      payslip: current ? publicPayslip(current) : null,
      payslips: slips.rows.map(publicPayslip),
      requests: leaveRows.rows.map(publicLeave),
    });
  });

  app.get('/api/me/payslips/:id', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query(
      `SELECT * FROM payslips WHERE id = $1 AND worker_id = $2`,
      [req.params.id, worker.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That pay receipt was not found.');
    res.json(publicPayslip(found.rows[0]));
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'That screen is not available.' });
  });
}
