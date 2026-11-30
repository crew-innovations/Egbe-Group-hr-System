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
import { publishVacancy, removeWebsiteVacancy } from './website.js';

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

const officeRead = { candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false };
const caps = {
  admin: {
    portal: true, workerRead: true, workerEditIdentity: true, workerEditImmigration: true,
    workerEditPay: true, workerEditPlacements: true, staffManage: true, siteScoped: false, me: true,
    workerLogin: true, candidateRead: true, candidateWrite: true, requestManage: true,
  },
  hr: {
    portal: true, workerRead: true, workerEditIdentity: true, workerEditImmigration: true,
    workerEditPay: true, workerEditPlacements: true, staffManage: false, siteScoped: false, me: false,
    workerLogin: true, candidateRead: true, candidateWrite: true, requestManage: true,
  },
  recruiter: {
    portal: true, workerRead: true, workerEditIdentity: true, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    workerLogin: false, candidateRead: true, candidateWrite: true,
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
  },
  finance: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    ...officeRead,
  },
  operations: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: true, staffManage: false, siteScoped: false, me: false,
    ...officeRead,
  },
  supervisor: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: true, me: false,
    ...officeRead,
  },
  worker: {
    portal: false, workerRead: false, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: true,
    workerLogin: false, candidateRead: false, candidateWrite: false, requestManage: false,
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
    `SELECT id, status, client, site, start_date AS start, end_date AS "end"
     FROM placements WHERE worker_id = $1 ORDER BY sort_order, id`,
    [workerId],
  );
  return result.rows;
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
  };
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
    if (req.user.caps.requestManage) {
      const requests = await query(`SELECT COUNT(*)::int AS count FROM profile_requests WHERE status = 'pending'`);
      const letters = await query(`SELECT COUNT(*)::int AS count FROM letter_requests WHERE status = 'pending'`);
      pendingRequests = requests.rows[0].count;
      pendingLetters = letters.rows[0].count;
    }
    const openOnboarding = req.user.caps.workerRead
      ? workers.filter((worker) => onboardingState(worker).open).length
      : 0;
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
      openOnboarding,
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
    if (!req.body.client || !req.body.site) throw new HttpError(400, 'Enter the client and the site.');
    await query('UPDATE placements SET sort_order = sort_order + 1 WHERE worker_id = $1', [worker.id]);
    const created = await query(
      `INSERT INTO placements (worker_id, status, client, site, start_date, end_date, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, 0) RETURNING id`,
      [worker.id, req.body.status, req.body.client, req.body.site, req.body.start || '', req.body.end || ''],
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
    await query(
      `UPDATE placements SET status = $2, client = $3, site = $4, start_date = $5, end_date = $6 WHERE id = $1`,
      [
        row.id,
        status,
        req.body.client !== undefined ? req.body.client : row.client,
        req.body.site !== undefined ? req.body.site : row.site,
        req.body.start !== undefined ? req.body.start : row.start_date,
        finishedEnd,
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

  app.get('/api/candidates', async (req, res) => {
    requireCandidateRead(req.user);
    const status = String(req.query.status || '');
    const result = await query(
      `${candidateSql} ${status ? 'WHERE c.status = $1' : ''} ORDER BY c.created_at DESC, c.id DESC`,
      status ? [status] : [],
    );
    res.json({ candidates: result.rows.map(publicCandidate) });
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
    });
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
    res.json(publicLetter({ ...saved.rows[0], worker_name: found.rows[0].worker_name }));
  });

  app.delete('/api/letters/:id', async (req, res) => {
    requireRequestManage(req.user);
    const removed = await query('DELETE FROM letter_requests WHERE id = $1', [req.params.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That letter was not found.');
    res.json({ ok: true });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'That screen is not available.' });
  });
}
