import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { pool, query } from './db.js';
import { checkPassword, hashPassword, isBcrypt } from './passwords.js';
import { smtpConfiguredAsync, sendMail, sendMailSafe } from './mail.js';
import {
  canSetHireType, canTickStep, currentAssignment, expiryBand, hireTypes, isExpiring, isScoped,
  onboardingState, readinessOf, readyAllowed, siteAllowed, stepLabel, isoDays,
} from './rules.js';
import {
  activeSignInDeadline, autoCloseStaleSignIns, dubaiDate, evaluatePunch, isLateSignIn, mapPunch, mapTimesheet, rebuildTimesheetLine,
} from './attendance.js';
import { createNotification, mapNotification, notifyAllWorkers, notifyOfficeCap, notifyWorkerUsers } from './notify.js';
import {
  autoPullWebsiteCandidates, autoPullWebsiteClientRequests,
  publishVacancy, pushCandidateStatus, removeWebsiteVacancy,
  upsertWebsiteCandidate, websiteSyncKey,
} from './website.js';
import { postLedgerEntry, removeLedgerRef } from './ledger.js';
import { registerMoneyRoutes } from './moneyRoutes.js';
import { registerRecruitmentRoutes } from './recruitmentRoutes.js';
import { buildContractPdf, buildLetterPdf, sendPdf } from './pdfDocs.js';
import {
  LETTER_TEMPLATE_VERSION,
  amountInWords,
  buildLetterPrefill,
  letterPayloadFromRow,
  nextLetterDocumentNumber,
  validateLetterFields,
} from './letters.js';
import { companyFromSettings, getSettings, isSummerMidday, money, moneyText, shiftHours } from './settings.js';
import { writeAudit } from './audit.js';

const uploadDir = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../uploads');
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
    recruitmentRead: true, recruitmentWrite: true, recruitmentApprove: true, recruitmentFinance: true,
  },
  hr: {
    portal: true, workerRead: true, workerEditIdentity: true, workerEditImmigration: true,
    workerEditPay: true, workerEditPlacements: true, staffManage: false, siteScoped: false, me: false,
    workerLogin: true, candidateRead: true, candidateWrite: true, requestManage: true,
    clientRead: true, clientWrite: true, siteWrite: true, contractWrite: true, roster: true,
    attendance: true, timesheetApprove: true, timesheetLock: true,
    recruitmentRead: true, recruitmentWrite: true, recruitmentApprove: true, recruitmentFinance: true,
  },
  recruiter: {
    portal: true, workerRead: true, workerEditIdentity: true, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    workerLogin: false, candidateRead: true, candidateWrite: true, requestManage: false,
    clientRead: true, clientWrite: false, siteWrite: false, contractWrite: false, roster: false,
    attendance: false, timesheetApprove: false, timesheetLock: false,
    recruitmentRead: true, recruitmentWrite: true, recruitmentApprove: false, recruitmentFinance: false,
  },
  pro: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: true,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    ...officeRead,
    recruitmentRead: false, recruitmentWrite: false, recruitmentApprove: false, recruitmentFinance: false,
  },
  payroll: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: true, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    ...officeRead,
    candidateRead: false, clientWrite: false,
    attendance: true, timesheetApprove: true, timesheetLock: true,
    recruitmentRead: false, recruitmentWrite: false, recruitmentApprove: false, recruitmentFinance: false,
  },
  finance: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false,
    clientRead: true, clientWrite: true, siteWrite: false, contractWrite: true, roster: false,
    attendance: false, timesheetApprove: false, timesheetLock: false,
    recruitmentRead: true, recruitmentWrite: false, recruitmentApprove: false, recruitmentFinance: true,
  },
  operations: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: true, staffManage: false, siteScoped: false, me: false,
    candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false,
    clientRead: true, clientWrite: false, siteWrite: true, contractWrite: false, roster: true,
    attendance: true, timesheetApprove: true, timesheetLock: false,
    recruitmentRead: false, recruitmentWrite: false, recruitmentApprove: false, recruitmentFinance: false,
  },
  supervisor: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: true, me: false,
    candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false,
    clientRead: true, clientWrite: false, siteWrite: false, contractWrite: false, roster: true,
    attendance: true, timesheetApprove: true, timesheetLock: false,
    recruitmentRead: false, recruitmentWrite: false, recruitmentApprove: false, recruitmentFinance: false,
  },
  sales: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false,
    clientRead: true, clientWrite: true, siteWrite: false, contractWrite: true, roster: false,
    attendance: false, timesheetApprove: false, timesheetLock: false,
    recruitmentRead: true, recruitmentWrite: false, recruitmentApprove: false, recruitmentFinance: false,
  },
  auditor: {
    portal: true, workerRead: true, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
    candidateRead: true, candidateWrite: false, workerLogin: false, requestManage: false,
    clientRead: true, clientWrite: false, siteWrite: false, contractWrite: false, roster: false,
    attendance: false, timesheetApprove: false, timesheetLock: false,
    recruitmentRead: true, recruitmentWrite: false, recruitmentApprove: false, recruitmentFinance: false,
  },
  worker: {
    portal: false, workerRead: false, workerEditIdentity: false, workerEditImmigration: false,
    workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: true,
    workerLogin: false, candidateRead: false, candidateWrite: false, requestManage: false,
    clientRead: false, clientWrite: false, siteWrite: false, contractWrite: false, roster: false,
    attendance: false, timesheetApprove: false, timesheetLock: false,
    recruitmentRead: false, recruitmentWrite: false, recruitmentApprove: false, recruitmentFinance: false,
  },
};

const staffRoles = {
  hr: { role: 'hr', roleLabel: 'HR', caps: caps.hr },
  recruiter: { role: 'recruiter', roleLabel: 'Recruiter', caps: caps.recruiter },
  pro: { role: 'pro', roleLabel: 'PRO', caps: caps.pro },
  payroll: { role: 'payroll', roleLabel: 'Payroll', caps: caps.payroll },
  finance: { role: 'finance', roleLabel: 'Finance', caps: caps.finance },
  sales: { role: 'sales', roleLabel: 'Sales', caps: caps.sales },
  operations: { role: 'operations', roleLabel: 'Operations', caps: caps.operations },
  supervisor: { role: 'supervisor', roleLabel: 'Supervisor', caps: caps.supervisor },
  auditor: { role: 'auditor', roleLabel: 'Auditor', caps: caps.auditor },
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
  if (role === 'administrator' || role === 'admin') return caps.admin;
  if (role === 'worker') return caps.worker;
  if (role === 'client') {
    return {
      portal: false, workerRead: false, workerEditIdentity: false, workerEditImmigration: false,
      workerEditPay: false, workerEditPlacements: false, staffManage: false, siteScoped: false, me: false,
      workerLogin: false, candidateRead: false, candidateWrite: false, requestManage: false,
      clientRead: true, clientWrite: false, siteWrite: false, contractWrite: false, roster: false,
      attendance: false, timesheetApprove: false, timesheetLock: false,
      recruitmentRead: false, recruitmentWrite: false, recruitmentApprove: false, recruitmentFinance: false,
    };
  }
  return staffRoles[role]?.caps || null;
}

function normalizeCaps(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
}

function mapUser(row) {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    name: row.name,
    role: row.role,
    roleLabel: row.role_label,
    caps: capsForRole(row.role) || normalizeCaps(row.caps),
    sites: row.sites || [],
    workerId: row.worker_id,
    clientId: row.client_id || null,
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
    clientId: user.clientId || null,
    workerId: user.workerId || null,
  };
}

function blankPay() {
  return {
    basic: '', allowHousing: '', allowTransport: '', allowFood: '', allowOther: '',
    allowHousingEnabled: false,
    allowTransportEnabled: false,
    allowFoodEnabled: false,
    allowOtherEnabled: false,
    paidLeavePerMonth: '2',
    payBasis: 'monthly', overtime: false, iban: '', wpsId: '', gratuity: 'basic', emirati: false,
    siteRates: [],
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

function sessionCookieName(portal) {
  if (portal === 'me') return 'egbe_session_me';
  if (portal === 'client') return 'egbe_session_client';
  return 'egbe_session_hr';
}

function portalFromRequest(req) {
  const header = String(req.get('x-egbe-portal') || req.body?.portal || '').toLowerCase();
  if (header === 'me' || header === 'client' || header === 'hr') return header;
  const referer = String(req.get('referer') || '');
  try {
    const path = new URL(referer).pathname;
    if (path.startsWith('/me')) return 'me';
    if (path.startsWith('/client')) return 'client';
    if (path.startsWith('/hr')) return 'hr';
  } catch {
    /* ignore */
  }
  return '';
}

function bearerToken(req) {
  const header = String(req.get('authorization') || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function tokenFromRequest(req, portalHint = '') {
  // Per-tab sessions: Bearer from sessionStorage wins over shared cookies.
  const bearer = bearerToken(req);
  if (bearer) return bearer;
  const portal = portalHint || portalFromRequest(req);
  const cookies = req.cookies || {};
  if (portal === 'me') return cookies.egbe_session_me || '';
  if (portal === 'client') return cookies.egbe_session_client || '';
  if (portal === 'hr') return cookies.egbe_session_hr || '';
  // <img> requests may omit X-EGBE-Portal / useful Referer — still accept any portal cookie.
  return cookies.egbe_session_hr || cookies.egbe_session_me || cookies.egbe_session_client || '';
}

function setSessionCookie(res, portal, token) {
  const name = sessionCookieName(portal);
  const secure = String(process.env.COOKIE_SECURE || '').trim() === '1'
    || String(process.env.NODE_ENV || '').toLowerCase() === 'production';
  res.cookie(name, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
  });
  // Drop legacy shared cookie so one portal login cannot overwrite another.
  res.clearCookie('egbe_session', { path: '/' });
}

function clearSessionCookie(res, portal) {
  res.clearCookie(sessionCookieName(portal), { path: '/' });
  res.clearCookie('egbe_session', { path: '/' });
}

async function sessionFromRequest(req, portalHint = '') {
  const portal = portalHint || portalFromRequest(req);
  const session = await userFromToken(tokenFromRequest(req, portal));
  if (!session) return null;
  if (portal && session.portal !== portal) return null;
  return session;
}

/** `$a,$b,...` placeholder list for IN (...) clauses; yields NULL for an empty list. */
function inPlaceholders(count, start = 1) {
  if (!count) return 'NULL';
  return Array.from({ length: count }, (_, i) => `$${start + i}`).join(',');
}

/** Multi-value INSERT IGNORE of onboarding steps (runner is a pool client or `{ query }`). */
async function insertOnboardingSteps(runner, workerId, steps) {
  const keys = [...new Set(steps || [])];
  if (!keys.length) return;
  const rowsSql = keys.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ');
  await runner.query(
    `INSERT IGNORE INTO onboarding_steps (worker_id, step_key) VALUES ${rowsSql}`,
    keys.flatMap((key) => [workerId, key]),
  );
}

async function openSession(userId, portal) {
  const token = randomBytes(24).toString('hex');
  // Concurrent sessions: same account on multiple devices/tabs (Bearer in sessionStorage).
  // Cap at 8 per user+portal; oldest sessions are dropped. Different portals (hr/client/me)
  // and different accounts in other tabs are independent.
  const maxSessionsPerPortal = 8;
  const existing = await query(
    `SELECT token FROM sessions WHERE user_id = $1 AND portal = $2 ORDER BY created_at ASC, token ASC`,
    [userId, portal],
  );
  if (existing.rowCount >= maxSessionsPerPortal) {
    const dropTokens = existing.rows.slice(0, existing.rowCount - (maxSessionsPerPortal - 1)).map((row) => row.token);
    await query(`DELETE FROM sessions WHERE token IN (${inPlaceholders(dropTokens.length)})`, [...dropTokens]);
  }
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
  const registered = row.registered_address || row.address || '';
  const billing = row.billing_address || registered;
  return {
    id: row.id,
    legalName: row.legal_name,
    tradeLicence: row.trade_licence || '',
    tradeLicenceExpiry: row.trade_licence_expiry || '',
    trn: row.trn || '',
    address: row.address || registered,
    registeredAddress: registered,
    billingAddress: billing,
    ownerName: row.owner_name || '',
    ownerIdRef: row.owner_id_ref || '',
    contactPerson: row.contact_person || '',
    contactPhone: row.contact_phone || '',
    sector: row.sector || '',
    accountManager: row.account_manager || '',
    paymentTerms: row.payment_terms || '',
    creditLimit: row.credit_limit || '',
    invoiceEmail: row.invoice_email || '',
    poRequired: Boolean(row.po_required),
    status: row.status,
    complianceStatus: row.compliance_status || 'docs_pending',
    internal: Boolean(row.internal),
  };
}

function mapClientDocument(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    type: row.type || 'other',
    number: row.number || '',
    expiry: row.expiry || '',
    fileName: row.file_name || '',
    uploadedBy: row.uploaded_by || null,
    createdAt: row.created_at || null,
  };
}

const CLIENT_DOC_TYPES = new Set(['trade_licence', 'trn_certificate', 'trade_name', 'mou', 'other']);
const COMPLIANCE_STATUSES = new Set(['docs_pending', 'under_review', 'verified', 'expired']);

function clientRequiredFieldsOk(row) {
  const registered = String(row.registered_address || row.address || '').trim();
  return Boolean(
    String(row.owner_name || '').trim()
    && String(row.trade_licence || '').trim()
    && String(row.trn || '').trim()
    && registered,
  );
}

function clientHasRequiredDocs(docs) {
  const types = new Set((docs || []).map((doc) => doc.type));
  return types.has('trade_licence') && types.has('trn_certificate');
}

function clientComplianceExpired(row, docs) {
  const today = isoDays(0);
  if (row.trade_licence_expiry && String(row.trade_licence_expiry) < today) return true;
  return (docs || []).some((doc) => {
    if (doc.type !== 'trade_licence' && doc.type !== 'trn_certificate') return false;
    return doc.expiry && String(doc.expiry) < today;
  });
}

function isOfficeAdmin(user) {
  // Administrator and HR may override KYC gates (compliance, activation, contracts).
  return Boolean(user && (
    user.role === 'administrator'
    || user.role === 'hr'
    || user.caps?.staffManage
  ));
}

/** Admin, HR, or recruiter may force client compliance to verified for hiring. */
function canForceClientCompliance(user) {
  return Boolean(user && (
    isOfficeAdmin(user)
    || user.role === 'recruiter'
    || user.caps?.recruitmentApprove
  ));
}

function clientProfileComplete(row, docs) {
  return clientRequiredFieldsOk(row) && clientHasRequiredDocs(docs);
}

function clientHiringReady(row, docs) {
  if ((row.compliance_status || '') === 'verified') {
    return { ready: true, reason: 'verified', missing: [] };
  }
  const missing = [];
  if (!String(row.owner_name || '').trim()) missing.push('owner_name');
  if (!String(row.trade_licence || '').trim()) missing.push('trade_licence');
  if (!String(row.trn || '').trim()) missing.push('trn');
  if (!String(row.registered_address || row.address || '').trim()) missing.push('registered_address');
  const types = new Set((docs || []).map((doc) => doc.type));
  if (!types.has('trade_licence')) missing.push('doc_trade_licence');
  if (!types.has('trn_certificate')) missing.push('doc_trn_certificate');
  if (missing.length) {
    return { ready: false, reason: 'profile_incomplete', missing };
  }
  // Profile + docs complete, but portal/hiring stay blocked until EGBE verifies.
  const status = row.compliance_status || 'docs_pending';
  return {
    ready: false,
    reason: status === 'under_review' ? 'under_review' : 'awaiting_verification',
    missing: [],
  };
}

function computeComplianceStatus(row, docs, preferred, { forcePreferred = false } = {}) {
  if (forcePreferred && preferred && COMPLIANCE_STATUSES.has(preferred)) {
    return preferred;
  }
  if (clientComplianceExpired(row, docs)) return 'expired';
  if (!clientRequiredFieldsOk(row) || !clientHasRequiredDocs(docs)) return 'docs_pending';
  if (preferred === 'verified') return 'verified';
  if (preferred === 'under_review') return 'under_review';
  if (row.compliance_status === 'verified') return 'verified';
  return 'under_review';
}

async function loadClientDocuments(clientId) {
  const result = await query(
    `SELECT * FROM client_documents WHERE client_id = $1 ORDER BY created_at DESC, id DESC`,
    [clientId],
  );
  return result.rows;
}

function assertClientActivation(row, docs) {
  if (!String(row.owner_name || '').trim()) throw new HttpError(400, 'Owner / authorised signatory is required to activate a client.');
  if (!String(row.trade_licence || '').trim()) throw new HttpError(400, 'Trade licence is required to activate a client.');
  if (!String(row.trn || '').trim()) throw new HttpError(400, 'TRN is required to activate a client.');
  if (!String(row.registered_address || row.address || '').trim()) {
    throw new HttpError(400, 'Registered address is required to activate a client.');
  }
  if (!clientHasRequiredDocs(docs)) {
    throw new HttpError(400, 'Trade licence and TRN certificate documents are required to activate a client.');
  }
}

function assertClientContractReady(row, { adminOverride = false } = {}) {
  if (row.status === 'credit_stop' && !adminOverride) {
    throw new HttpError(400, 'Client is on credit stop — contracts are blocked.');
  }
  if ((row.compliance_status || 'docs_pending') !== 'verified' && !adminOverride) {
    throw new HttpError(400, 'Client must be compliance-verified before active contracts. An administrator can override.');
  }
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

function mapRosterShift(row) {
  return {
    id: row.id,
    siteId: row.site_id,
    workDate: row.work_date,
    startTime: row.start_time,
    endTime: row.end_time,
    workerId: row.worker_id,
    workerName: row.worker_name || '',
    notes: row.notes || '',
    payAmount: row.pay_amount || '',
    paidAmount: row.paid_amount || '0',
    paidAt: row.paid_at || null,
    payNote: row.pay_note || '',
    jobOrderId: row.job_order_id || null,
    assignmentStatus: row.assignment_status || (row.worker_id ? 'pending' : 'open'),
    rejectReason: row.reject_reason || '',
    siteName: row.site_name || '',
    clientName: row.client_name || '',
  };
}

function mapContract(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.legal_name || '',
    clientComplianceStatus: row.client_compliance_status || '',
    reference: row.reference || '',
    status: row.status || 'draft',
    type: row.type,
    startDate: row.start_date || '',
    endDate: row.end_date || '',
    durationDays: Number(row.duration_days || 0),
    headcount: Number(row.headcount || 0),
    primarySiteId: row.primary_site_id || null,
    primarySiteName: row.primary_site_name || '',
    workLocationNote: row.work_location_note || '',
    monthlyValue: row.monthly_value || '',
    currency: row.currency || 'AED',
    paymentTermsOverride: row.payment_terms_override || '',
    clientSignatory: row.client_signatory || '',
    egbeSignatory: row.egbe_signatory || '',
    renewalNoticeDays: Number(row.renewal_notice_days || 90),
    timesheetApproval: Boolean(row.timesheet_approval),
  };
}

function addDaysIso(start, days) {
  if (!start || !days) return '';
  const date = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + Number(days));
  return date.toISOString().slice(0, 10);
}

function daysBetweenIso(start, end) {
  if (!start || !end) return 0;
  const a = new Date(`${start}T00:00:00Z`);
  const b = new Date(`${end}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

async function nextContractReference() {
  const year = new Date().getFullYear();
  const prefix = `CTR-${year}-`;
  const found = await query(
    `SELECT reference FROM contracts WHERE reference LIKE $1 ORDER BY reference DESC LIMIT 1`,
    [`${prefix}%`],
  );
  let seq = 1;
  if (found.rowCount) {
    const tail = String(found.rows[0].reference || '').slice(prefix.length);
    const n = Number(tail);
    if (Number.isFinite(n)) seq = n + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

function resolveContractDates({ startDate, endDate, durationDays }) {
  let start = String(startDate || '').trim();
  let end = String(endDate || '').trim();
  let days = Number(durationDays || 0);
  if (start && days > 0 && !end) end = addDaysIso(start, days);
  else if (start && end && !days) days = daysBetweenIso(start, end);
  else if (start && days > 0 && endDate === undefined) end = addDaysIso(start, days);
  if (start && end && end < start) {
    throw new HttpError(400, 'End date must be on or after the start date.');
  }
  return { startDate: start, endDate: end, durationDays: days || 0 };
}

function assertPhone(value, label = 'phone number') {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || /[A-Za-z]/.test(raw)) {
    throw new HttpError(400, `Enter a valid ${label}.`);
  }
  return raw;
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
  const scoped = isScoped(user);
  const [placements, loginEmail, documents, candidate] = await Promise.all([
    placementsOf(worker.id),
    loginName(worker.id),
    scoped ? Promise.resolve([]) : documentsOf(worker.id),
    candidateOf(worker.candidateId),
  ]);
  const visiblePlacements = scoped
    ? placements.filter((row) => siteAllowed(row.site, user.sites))
    : placements;
  const ready = readinessOf(worker);
  const base = {
    ...summary(worker, placements, Boolean(loginEmail)),
    limited: scoped,
    warnings: scoped ? [] : ready.warnings,
    placements: visiblePlacements,
    documents,
    loginEmail,
    candidate,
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
    // Always expose pay for office readers; edit stays behind can.pay.
    pay: { ...(worker.pay || blankPay()) },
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
    registeredDevice: row.registered_device || '',
    offerAcceptedAt: row.offer_accepted_at || null,
    contractAcceptedAt: row.contract_accepted_at || null,
  };
}

/** Columns for list/stats paths — skips heavy face blobs. */
const WORKER_LIGHT_SQL = `id, name, identity, immigration, contract, pay, candidate_id, hire_type,
  CASE WHEN COALESCE(face_photo, '') <> '' THEN '1' ELSE '' END AS face_photo,
  NULL::jsonb AS face_descriptor,
  CASE WHEN COALESCE(clock_pin_hash, '') <> '' THEN '1' ELSE '' END AS clock_pin_hash,
  privacy_accepted_at, registered_device, offer_accepted_at, contract_accepted_at`;

async function placementsByWorkerIds(workerIds) {
  const map = new Map();
  if (!workerIds.length) return map;
  const result = await query(
    `SELECT id, worker_id, status, client, site, start_date AS start, end_date AS "end",
            client_id AS "clientId", site_id AS "siteId"
     FROM placements WHERE worker_id IN (${inPlaceholders(workerIds.length)})
     ORDER BY sort_order, id`,
    [...workerIds],
  );
  for (const row of result.rows) {
    const list = map.get(row.worker_id) || [];
    list.push({
      id: row.id,
      status: row.status,
      client: row.client,
      site: row.site,
      start: row.start,
      end: row.end,
      clientId: row.clientId,
      siteId: row.siteId,
    });
    map.set(row.worker_id, list);
  }
  return map;
}

async function attachSteps(workers) {
  if (!workers.length) return workers;
  const result = await query(
    `SELECT s.worker_id, s.step_key, s.done, s.note, s.done_at, u.name AS done_by_name
     FROM onboarding_steps s
     LEFT JOIN users u ON u.id = s.done_by
     WHERE s.worker_id IN (${inPlaceholders(workers.length)})
     ORDER BY s.id`,
    workers.map((worker) => worker.id),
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

async function visibleWorkerRows(user, { light = false, withSteps = true } = {}) {
  const sql = light
    ? `SELECT ${WORKER_LIGHT_SQL} FROM workers ORDER BY name, id`
    : 'SELECT * FROM workers ORDER BY name, id';
  const result = await query(sql);
  let rows = result.rows.map(mapWorker);
  if (withSteps) rows = await attachSteps(rows);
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
  if (isScoped(user)) {
    if (!user.sites?.length) throw new HttpError(404, 'That worker was not found.');
    const current = await query(
      `SELECT site FROM placements WHERE worker_id = $1 AND status = 'current'`,
      [worker.id],
    );
    const ok = current.rows.some((row) => siteAllowed(row.site, user.sites));
    if (!ok) throw new HttpError(404, 'That worker was not found.');
  }
  return worker;
}

const statsCache = new Map();
const STATS_TTL_MS = 60000;
const navStatsCache = new Map();
const NAV_STATS_TTL_MS = 30000;

const NAV_ATTENTION_KEYS = new Set([
  'recruitmentPendingRequests',
  'recruitmentPendingSubmissions',
  'recruitmentAwaitingClient',
  'recruitmentPendingInterviews',
  'recruitmentPendingAgreements',
  'recruitmentOpenInvoices',
  'recruitmentPendingFinance',
  'clientAwaitingCandidates',
  'clientInterviewUpdates',
  'clientPendingAgreements',
  'clientOpenInvoices',
  'clientRequestsAttention',
  'clientFeesAttention',
]);

async function loadNavSeenMap(userId) {
  const result = await query(
    `SELECT attention_key, seen_at FROM nav_attention_seen WHERE user_id = $1`,
    [userId],
  );
  const map = {};
  for (const row of result.rows) map[row.attention_key] = row.seen_at;
  return map;
}

function unseenSinceSql(columnSql, seenAt, params) {
  if (!seenAt) return '';
  params.push(seenAt);
  return ` AND ${columnSql} > $${params.length}`;
}

function normal(value) {
  return String(value || '').replace(/\s+/g, '').toUpperCase();
}

async function assertUnique(workerId, field, value, label) {
  const needle = normal(value);
  if (!needle) return;
  const column = field === 'iban' ? 'pay' : 'immigration';
  const result = await query(
    `SELECT id FROM workers
     WHERE id <> $1
       AND REPLACE(UPPER(COALESCE(${column}->>$2, '')), ' ', '') = $3
     LIMIT 1`,
    [workerId, field, needle],
  );
  if (result.rows.length) throw new HttpError(409, `This ${label} is already on another profile.`);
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
  other: 'Other / general letter',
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
    hasFile: Boolean(row.file_stored || row.file_name),
    fileName: row.file_name || '',
    documentId: row.document_id || '',
    documentNumber: row.document_number || '',
    templateVersion: row.template_version || LETTER_TEMPLATE_VERSION,
    issued: Boolean(row.issued_snapshot),
    fields: row.fields && typeof row.fields === 'object' ? row.fields : {},
  };
}

function mergeLetterFields(row, body = {}) {
  const fields = { ...(row.fields || {}), ...(body || {}) };
  delete fields.fileName;
  delete fields.fileData;
  delete fields.markReady;
  return fields;
}

async function renderLetterBuffer(row, fields, company, { allocateNumber = false } = {}) {
  const nextFields = { ...fields };
  if (allocateNumber && !String(nextFields.document_number || row.document_number || '').trim()) {
    nextFields.document_number = await nextLetterDocumentNumber(row.type);
  } else if (!nextFields.document_number && row.document_number) {
    nextFields.document_number = row.document_number;
  } else if (!nextFields.document_number) {
    nextFields.document_number = `PREVIEW-${row.type || 'letter'}-${row.id}`.toUpperCase();
  }
  if (row.type === 'salary' && !String(nextFields.salary_in_words || '').trim() && nextFields.gross_salary) {
    nextFields.salary_in_words = amountInWords(nextFields.gross_salary, nextFields.currency || 'AED');
  }
  const errors = validateLetterFields(row.type, nextFields);
  if (errors.length) {
    throw new HttpError(400, errors[0]);
  }
  try {
    const buffer = await buildLetterPdf(letterPayloadFromRow(row, nextFields, company));
    return { buffer, fields: nextFields };
  } catch (error) {
    if (error?.code === 'LETTER_OVERFLOW') throw new HttpError(400, error.message);
    throw error;
  }
}

function publicAnnouncement(row) {
  return {
    id: row.id,
    title: row.title,
    body: row.body || '',
    audience: row.audience || 'all',
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    expiresAt: row.expires_at || '',
  };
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
    advanceRecovery: row.advance_recovery,
    otherDeductions: row.other_deductions,
    leavePay: (() => {
      let lines = row.lines;
      if (typeof lines === 'string') { try { lines = JSON.parse(lines); } catch { lines = []; } }
      return (Array.isArray(lines) ? lines : []).find((line) => line?.label === 'Leave pay')?.amount || '0';
    })(),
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
  SELECT c.*, v.title AS vacancy_title,
         sh.client_share_count, ls.id AS share_submission_id, ls.client_status AS share_client_status,
         ls.shared_at AS share_shared_at, ls.anonymous_code AS share_anonymous_code,
         lr.id AS share_request_id, lr.request_reference AS share_request_reference,
         lc.legal_name AS share_client_name
  FROM candidates c
  LEFT JOIN vacancies v ON v.id = c.vacancy_id
  LEFT JOIN (
    SELECT candidate_id, COUNT(*) AS client_share_count, MAX(id) AS last_share_id
    FROM recruitment_submissions
    WHERE approval_status = 'shared'
    GROUP BY candidate_id
  ) sh ON sh.candidate_id = c.id
  LEFT JOIN recruitment_submissions ls ON ls.id = sh.last_share_id
  LEFT JOIN recruitment_requests lr ON lr.id = ls.recruitment_request_id
  LEFT JOIN clients lc ON lc.id = ls.client_id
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
  // Return local row immediately; WordPress sync must not block form saves.
  setImmediate(() => {
    publishVacancy(row).catch((error) => {
      console.error(`Vacancy ${row.id} website sync failed: ${error.message}`);
    });
  });
  return publicVacancy(row);
}

const CANDIDATE_STAGES = ['new', 'screening', 'interview', 'offer', 'hold', 'placed', 'rejected'];

function candidateDocs(row) {
  const raw = row.docs;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function publicCandidate(row) {
  const docs = candidateDocs(row).map((doc, index) => ({
    index,
    name: doc.name || `document-${index + 1}`,
    label: doc.label || 'Supporting document',
    hasFile: Boolean(doc.stored),
  }));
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
    location: row.location || '',
    education: row.education || '',
    experience: row.experience || '',
    expectedSalary: row.expected_salary || '',
    profile: row.profile && typeof row.profile === 'object' ? row.profile : {},
    cvName: row.cv_name,
    hasCv: Boolean(row.cv_stored),
    docs,
    status: row.status,
    stageAt: row.stage_at || null,
    createdAt: row.created_at || null,
    workerId: row.worker_id,
    wpId: row.wp_id || null,
    // Latest profile shared with a client (any client response), from recruitment submissions.
    clientShare: row.share_submission_id ? {
      count: Number(row.client_share_count) || 1,
      submissionId: row.share_submission_id,
      clientStatus: row.share_client_status || '',
      sharedAt: row.share_shared_at || null,
      anonymousCode: row.share_anonymous_code || '',
      requestId: row.share_request_id || null,
      requestReference: row.share_request_reference || '',
      clientName: row.share_client_name || '',
    } : null,
    whatsappUrl: (() => {
      const digits = String(row.phone || '').replace(/\D/g, '');
      if (!digits) return '';
      return `https://wa.me/${digits}?text=${encodeURIComponent(`Hello ${row.name || ''}, regarding your EGBE application.`)}`;
    })(),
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
    setSessionCookie(res, 'hr', token);
    res.json({ ...publicUser(user, 'hr'), token });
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
    if (req.body.portal === 'client') {
      if (user.role !== 'client' || !user.clientId) throw new HttpError(403, 'This sign-in is for client users.');
    }
    const portal = req.body.portal === 'me' ? 'me' : req.body.portal === 'client' ? 'client' : 'hr';
    const token = await openSession(user.id, portal);
    setSessionCookie(res, portal, token);
    res.json({ ...publicUser(user, portal), token });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const portal = portalFromRequest(req) || 'hr';
    const token = tokenFromRequest(req, portal);
    if (token) await query('DELETE FROM sessions WHERE token = $1', [token]);
    clearSessionCookie(res, portal);
    res.json({ ok: true });
  });

  app.post('/api/auth/forgot', async (req, res) => {
    const email = emailOf(req.body.email);
    const portal = req.body.portal === 'me' ? 'me' : req.body.portal === 'client' ? 'client' : 'hr';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    const generic = { ok: true, message: 'If that account exists, a reset code was sent.' };
    const recent = await query(
      `SELECT id FROM password_resets
       WHERE email = $1 AND portal = $2 AND created_at > now() - interval '60 seconds'
       LIMIT 1`,
      [email, portal],
    );
    if (recent.rowCount) throw new HttpError(429, 'Wait a minute before requesting another code.');

    const found = await query('SELECT * FROM users WHERE lower(email) = $1', [email]);
    const row = found.rows[0];
    let allowed = false;
    if (row) {
      const user = mapUser(row);
      if (portal === 'hr' && user.caps.portal) allowed = true;
      if (portal === 'me' && user.caps.me) allowed = true;
      if (portal === 'client' && user.role === 'client') allowed = true;
    }
    if (!allowed) return res.json(generic);
    if (!(await smtpConfiguredAsync())) {
      throw new HttpError(503, 'Email is not configured. Ask an administrator to open Settings and enter SMTP details.');
    }

    const code = String(randomInt(100000, 1000000));
    const codeHash = createHash('sha256').update(code).digest('hex');
    await query('DELETE FROM password_resets WHERE email = $1 AND portal = $2', [email, portal]);
    await query(
      `INSERT INTO password_resets (email, portal, code_hash, expires_at)
       VALUES ($1, $2, $3, now() + interval '10 minutes')`,
      [email, portal, codeHash],
    );
    const loginPath = portal === 'me' ? '/me/login' : portal === 'client' ? '/client/login' : '/hr/login';
    const baseUrl = String(process.env.APP_BASE_URL || '').replace(/\/$/, '');
    await sendMail({
      to: email,
      subject: 'EGBE password reset code',
      text: `Your EGBE reset code is ${code}. It expires in 10 minutes.\n\nSign in again at ${baseUrl}${loginPath}`,
      html: `<p>Your EGBE reset code is <strong>${code}</strong>.</p><p>It expires in 10 minutes.</p>`,
    });
    res.json(generic);
  });

  app.post('/api/auth/reset', async (req, res) => {
    const email = emailOf(req.body.email);
    const portal = req.body.portal === 'me' ? 'me' : req.body.portal === 'client' ? 'client' : 'hr';
    const code = String(req.body.code || '').trim();
    const password = String(req.body.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'Enter the 6-digit code from your email.');
    if (password.length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');

    const reset = await query(
      `SELECT * FROM password_resets
       WHERE email = $1 AND portal = $2
       ORDER BY created_at DESC LIMIT 1`,
      [email, portal],
    );
    const row = reset.rows[0];
    if (!row) throw new HttpError(400, 'Reset code is invalid or expired.');
    if (new Date(row.expires_at).getTime() < Date.now()) {
      await query('DELETE FROM password_resets WHERE id = $1', [row.id]);
      throw new HttpError(400, 'Reset code is invalid or expired.');
    }
    if (Number(row.attempts || 0) >= 5) {
      await query('DELETE FROM password_resets WHERE id = $1', [row.id]);
      throw new HttpError(400, 'Too many attempts. Request a new code.');
    }
    const expected = Buffer.from(String(row.code_hash));
    const actual = Buffer.from(createHash('sha256').update(code).digest('hex'));
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      await query('UPDATE password_resets SET attempts = attempts + 1 WHERE id = $1', [row.id]);
      throw new HttpError(400, 'Reset code is invalid or expired.');
    }

    const userRow = await query('SELECT * FROM users WHERE lower(email) = $1', [email]);
    if (!userRow.rowCount) throw new HttpError(400, 'Reset code is invalid or expired.');
    const user = mapUser(userRow.rows[0]);
    if (portal === 'hr' && !user.caps.portal) throw new HttpError(400, 'Reset code is invalid or expired.');
    if (portal === 'me' && !user.caps.me) throw new HttpError(400, 'Reset code is invalid or expired.');
    if (portal === 'client' && user.role !== 'client') throw new HttpError(400, 'Reset code is invalid or expired.');

    await query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, await hashPassword(password)]);
    await query('DELETE FROM sessions WHERE user_id = $1 AND portal = $2', [user.id, portal]);
    await query('DELETE FROM password_resets WHERE email = $1 AND portal = $2', [email, portal]);
    res.json({ ok: true, message: 'Password updated. Sign in with your new password.' });
  });

  app.get('/api/auth/me', async (req, res) => {
    const session = await sessionFromRequest(req);
    if (!session) throw new HttpError(401, 'Sign in required.');
    res.json(publicUser(session.user, session.portal));
  });

  app.use('/api', async (req, res, next) => {
    const session = await sessionFromRequest(req);
    // Attach portal onto user so client/me/hr route guards (req.user.portal) work.
    req.user = session ? { ...session.user, portal: session.portal } : null;
    req.portal = session?.portal || '';
    next();
  });

  // Lightweight badge counts for the sidebar — no full worker hydration.
  // Recruitment/client badges are "unattended" only: items newer than the user's last tab visit.
  app.get('/api/stats/nav', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const seen = await loadNavSeenMap(req.user.id);

    // Client portal: recruitment attention counts for their company only.
    if (req.user.portal === 'client' && req.user.clientId) {
      const cacheKey = `nav:client:${req.user.clientId}:${req.user.id}`;
      const cached = navStatsCache.get(cacheKey);
      if (cached && Date.now() - cached.at < NAV_STATS_TTL_MS) {
        return res.json(cached.payload);
      }
      const clientId = req.user.clientId;
      const reqSeen = seen.clientRequestsAttention || seen.clientAwaitingCandidates;
      const feeSeen = seen.clientFeesAttention || seen.clientPendingAgreements;
      const candParams = [clientId];
      const candSince = unseenSinceSql('COALESCE(shared_at, updated_at, created_at)', reqSeen, candParams);
      const intParams = [clientId];
      const intSince = unseenSinceSql('COALESCE(i.updated_at, i.scheduled_at, i.created_at)', reqSeen, intParams);
      const agrParams = [clientId];
      const agrSince = unseenSinceSql('COALESCE(updated_at, created_at)', feeSeen, agrParams);
      const invParams = [clientId];
      const invSince = unseenSinceSql('COALESCE(updated_at, created_at)', feeSeen, invParams);

      const [awaitingCandidates, pendingAgreements, openInvoices, interviewUpdates] = await Promise.all([
        query(
          `SELECT COUNT(*)::int AS count FROM recruitment_submissions
           WHERE client_id = $1 AND approval_status = 'shared' AND client_status = 'awaiting_review'${candSince}`,
          candParams,
        ),
        query(
          `SELECT COUNT(*)::int AS count FROM recruitment_agreements
           WHERE client_id = $1 AND status = 'pending_acceptance'${agrSince}`,
          agrParams,
        ),
        query(
          `SELECT COUNT(*)::int AS count FROM recruitment_invoices
           WHERE client_id = $1 AND status IN ('issued','awaiting_payment','partially_paid','overdue')${invSince}`,
          invParams,
        ),
        query(
          `SELECT COUNT(*)::int AS count
           FROM recruitment_interviews i
           JOIN recruitment_submissions s ON s.id = i.submission_id
           WHERE s.client_id = $1
             AND i.scheduled_at IS NOT NULL
             AND i.attendance_status IN ('awaiting_confirmation','both_confirmed')
             AND i.client_confirmation = 'awaiting'${intSince}`,
          intParams,
        ),
      ]);
      const payload = {
        clientAwaitingCandidates: awaitingCandidates.rows[0].count,
        clientPendingAgreements: pendingAgreements.rows[0].count,
        clientOpenInvoices: openInvoices.rows[0].count,
        clientInterviewUpdates: interviewUpdates.rows[0].count,
        clientFeesAttention: pendingAgreements.rows[0].count + openInvoices.rows[0].count,
        clientRequestsAttention: awaitingCandidates.rows[0].count + interviewUpdates.rows[0].count,
      };
      navStatsCache.set(cacheKey, { at: Date.now(), payload });
      res.set('Cache-Control', 'private, max-age=15');
      return res.json(payload);
    }

    requirePortal(req.user);
    const cacheKey = `nav:${req.user.id}:${req.user.role}`;
    const cached = navStatsCache.get(cacheKey);
    if (cached && Date.now() - cached.at < NAV_STATS_TTL_MS) {
      return res.json(cached.payload);
    }

    const tasks = [];
    const idx = {};
    if (req.user.caps.workerRead) {
      idx.openOnboarding = tasks.length;
      tasks.push(query(
        `SELECT COUNT(*)::int AS count FROM workers w
         WHERE NOT EXISTS (
           SELECT 1 FROM onboarding_steps s
           WHERE s.worker_id = w.id AND s.step_key = 'ready' AND s.done = true
         )`,
      ));
    }
    if (req.user.caps.requestManage) {
      idx.pendingRequests = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM profile_requests WHERE status = 'pending'`));
      idx.pendingLetters = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM letter_requests WHERE status = 'pending'`));
      idx.pendingLeave = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM leave_requests WHERE status = 'pending'`));
    }
    if (req.user.caps.attendance) {
      idx.openExceptions = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM punches WHERE exception = true AND status = 'pending'`));
    }
    if (req.user.caps.timesheetApprove || req.user.caps.timesheetLock) {
      idx.draftTimesheets = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM timesheet_lines WHERE status = 'draft'`));
    }
    if (req.user.caps.requestManage || req.user.caps.workerEditPay) {
      idx.pendingAdvances = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM advances WHERE status IN ('requested','supervisor_ok','hr_ok')`));
      idx.pendingExpenses = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM expense_claims WHERE status = 'requested'`));
      idx.pendingAllowances = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM allowance_claims WHERE status = 'requested'`));
    }
    if (req.user.caps.recruitmentRead || req.user.caps.candidateRead) {
      const reqParams = [];
      const reqSince = unseenSinceSql('COALESCE(updated_at, created_at)', seen.recruitmentPendingRequests, reqParams);
      idx.recruitmentPendingRequests = tasks.length;
      tasks.push(query(
        `SELECT COUNT(*)::int AS count FROM recruitment_requests
         WHERE status IN ('submitted','under_review','changes_requested')${reqSince}`,
        reqParams,
      ));

      const subParams = [];
      const subSince = unseenSinceSql('COALESCE(updated_at, created_at)', seen.recruitmentPendingSubmissions, subParams);
      idx.recruitmentPendingSubmissions = tasks.length;
      tasks.push(query(
        `SELECT COUNT(*)::int AS count FROM recruitment_submissions
         WHERE approval_status = 'pending_approval'${subSince}`,
        subParams,
      ));

      const awaitParams = [];
      const awaitSince = unseenSinceSql(
        'COALESCE(shared_at, updated_at, created_at)',
        seen.recruitmentAwaitingClient || seen.recruitmentPendingSubmissions,
        awaitParams,
      );
      idx.recruitmentAwaitingClient = tasks.length;
      tasks.push(query(
        `SELECT COUNT(*)::int AS count FROM recruitment_submissions
         WHERE approval_status = 'shared' AND client_status = 'awaiting_review'${awaitSince}`,
        awaitParams,
      ));

      const intParams = [];
      const intSince = unseenSinceSql('COALESCE(created_at, updated_at)', seen.recruitmentPendingInterviews, intParams);
      idx.recruitmentPendingInterviews = tasks.length;
      tasks.push(query(
        `SELECT COUNT(*)::int AS count FROM recruitment_interviews
         WHERE scheduled_at IS NULL
           AND attendance_status NOT IN ('completed','cancelled','client_cancelled','candidate_cancelled')${intSince}`,
        intParams,
      ));
    }
    if (req.user.caps.recruitmentRead || req.user.caps.recruitmentFinance) {
      const feeSeen = seen.recruitmentPendingFinance || seen.recruitmentPendingAgreements;
      const agrParams = [];
      const agrSince = unseenSinceSql('COALESCE(updated_at, created_at)', feeSeen, agrParams);
      idx.recruitmentPendingAgreements = tasks.length;
      tasks.push(query(
        `SELECT COUNT(*)::int AS count FROM recruitment_agreements
         WHERE status = 'pending_acceptance'${agrSince}`,
        agrParams,
      ));

      const invParams = [];
      const invSince = unseenSinceSql(
        'COALESCE(updated_at, created_at)',
        seen.recruitmentPendingFinance || seen.recruitmentOpenInvoices,
        invParams,
      );
      idx.recruitmentOpenInvoices = tasks.length;
      tasks.push(query(
        `SELECT COUNT(*)::int AS count FROM recruitment_invoices
         WHERE status IN ('issued','awaiting_payment','partially_paid','overdue')${invSince}`,
        invParams,
      ));
    }

    const results = await Promise.all(tasks);
    const countAt = (key) => (idx[key] != null ? results[idx[key]].rows[0].count : 0);
    const payload = {
      openOnboarding: countAt('openOnboarding'),
      pendingRequests: countAt('pendingRequests'),
      pendingLetters: countAt('pendingLetters'),
      pendingLeave: countAt('pendingLeave'),
      openExceptions: countAt('openExceptions'),
      draftTimesheets: countAt('draftTimesheets'),
      pendingAdvances: countAt('pendingAdvances'),
      pendingExpenses: countAt('pendingExpenses'),
      pendingAllowances: countAt('pendingAllowances'),
      recruitmentPendingRequests: countAt('recruitmentPendingRequests'),
      recruitmentPendingSubmissions: countAt('recruitmentPendingSubmissions'),
      recruitmentAwaitingClient: countAt('recruitmentAwaitingClient'),
      recruitmentPendingInterviews: countAt('recruitmentPendingInterviews'),
      recruitmentPendingAgreements: countAt('recruitmentPendingAgreements'),
      recruitmentOpenInvoices: countAt('recruitmentOpenInvoices'),
      recruitmentPendingFinance:
        countAt('recruitmentPendingAgreements') + countAt('recruitmentOpenInvoices'),
    };
    navStatsCache.set(cacheKey, { at: Date.now(), payload });
    res.set('Cache-Control', 'private, max-age=15');
    res.json(payload);
  });

  app.post('/api/stats/nav/seen', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const keys = Array.isArray(req.body?.keys) ? req.body.keys : [req.body?.key].filter(Boolean);
    const allowed = keys.map((k) => String(k || '').trim()).filter((k) => NAV_ATTENTION_KEYS.has(k));
    if (!allowed.length) throw new HttpError(400, 'No valid attention keys.');

    for (const key of allowed) {
      await query(
        `INSERT INTO nav_attention_seen (user_id, attention_key, seen_at)
         VALUES ($1, $2, now())
         ON DUPLICATE KEY UPDATE seen_at = now()`,
        [req.user.id, key],
      );
    }

    // Drop cached badge payloads for this user so the next poll is fresh.
    for (const cacheKey of [...navStatsCache.keys()]) {
      if (String(cacheKey).includes(`:${req.user.id}`) || String(cacheKey).startsWith(`nav:${req.user.id}:`)) {
        navStatsCache.delete(cacheKey);
      }
    }

    res.json({ ok: true, keys: allowed });
  });

  app.get('/api/notifications/unread', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const unread = await query(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
      [req.user.id],
    );
    res.json({ unread: unread.rows[0].count });
  });

  app.get('/api/stats', async (req, res) => {
    requirePortal(req.user);
    const cacheKey = `${req.user.id}:${req.user.role}:${(req.user.sites || []).join(',')}`;
    const cached = statsCache.get(cacheKey);
    if (cached && Date.now() - cached.at < STATS_TTL_MS) {
      return res.json(cached.payload);
    }

    const [workers, logins] = await Promise.all([
      visibleWorkerRows(req.user, { light: true, withSteps: true }),
      loginIds(),
    ]);
    let own = 0;
    let supplied = 0;
    let ready = 0;
    let blocked = 0;
    let expiring = 0;
    let noLogin = 0;
    let openOnboarding = 0;
    for (const worker of workers) {
      if (worker.identity.relationship === 'own') own += 1;
      if (worker.identity.relationship === 'supplied') supplied += 1;
      if (readinessOf(worker).status === 'blocked') blocked += 1;
      else ready += 1;
      if (isExpiring(worker)) expiring += 1;
      if (!logins.has(worker.id)) noLogin += 1;
      if (req.user.caps.workerRead && onboardingState(worker).open) openOnboarding += 1;
    }
    const ids = workers.map((worker) => worker.id);

    const weekDatesList = (() => {
      const date = new Date();
      date.setHours(12, 0, 0, 0);
      const day = date.getDay();
      date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
      const dates = [];
      for (let i = 0; i < 7; i += 1) {
        const d = new Date(date);
        d.setDate(date.getDate() + i);
        dates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      }
      return dates;
    })();

    const tasks = [
      ids.length
        ? query(
          `SELECT COUNT(*)::int AS count FROM placements WHERE status = 'current' AND worker_id IN (${inPlaceholders(ids.length)})`,
          [...ids],
        )
        : Promise.resolve({ rows: [{ count: 0 }] }),
    ];
    const idx = { placed: 0 };
    if (req.user.caps.candidateRead) {
      idx.vacancies = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM vacancies WHERE status = 'open'`));
      idx.candidates = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM candidates WHERE status = 'new'`));
    }
    if (req.user.caps.requestManage) {
      idx.requests = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM profile_requests WHERE status = 'pending'`));
      idx.letters = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM letter_requests WHERE status = 'pending'`));
      idx.leave = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM leave_requests WHERE status = 'pending'`));
    }
    if (req.user.caps.clientRead) {
      idx.clients = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM clients`));
      idx.sites = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM sites`));
      idx.unbilled = tasks.length;
      tasks.push(query(
        `SELECT COALESCE(SUM(normal_hours + ot_hours),0)::float AS hours FROM timesheet_lines t
         WHERE t.status = 'locked'
           AND NOT EXISTS (SELECT 1 FROM invoice_lines il WHERE il.timesheet_line_id = t.id)`,
      ));
      idx.aged = tasks.length;
      tasks.push(query(
        `SELECT COALESCE(SUM(CAST(total AS numeric) - CAST(paid_total AS numeric)),0)::float AS bal
         FROM invoices WHERE status = 'final'`,
      ));
      idx.agedRows = tasks.length;
      tasks.push(query(
        `SELECT CAST(total AS numeric) - CAST(paid_total AS numeric) AS bal,
           GREATEST(0, EXTRACT(DAY FROM (now() - COALESCE(issued_at, created_at))))::int AS age_days
         FROM invoices
         WHERE status = 'final' AND CAST(total AS numeric) > CAST(paid_total AS numeric)`,
      ));
    }
    if (req.user.caps.roster) {
      idx.shifts = tasks.length;
      tasks.push(query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(CASE WHEN worker_id IS NULL THEN 1 ELSE 0 END), 0)::int AS open
         FROM roster_shifts WHERE work_date IN (${inPlaceholders(weekDatesList.length)})`,
        [...weekDatesList],
      ));
    }
    if (req.user.caps.attendance) {
      idx.exceptions = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM punches WHERE exception = true AND status = 'pending'`));
    }
    if (req.user.caps.timesheetApprove || req.user.caps.timesheetLock) {
      idx.drafts = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM timesheet_lines WHERE status = 'draft'`));
    }
    if (req.user.caps.requestManage || req.user.caps.workerEditPay) {
      idx.advances = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM advances WHERE status IN ('requested','supervisor_ok','hr_ok')`));
      idx.expenses = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM expense_claims WHERE status = 'requested'`));
      idx.allowances = tasks.length;
      tasks.push(query(`SELECT COUNT(*)::int AS count FROM allowance_claims WHERE status = 'requested'`));
    }

    const results = await Promise.all(tasks);
    const countAt = (key) => (idx[key] != null ? results[idx[key]].rows[0].count : 0);
    const agedBuckets = { d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
    if (idx.agedRows != null) {
      for (const row of results[idx.agedRows].rows) {
        const bal = Number(row.bal || 0);
        const age = Number(row.age_days || 0);
        if (age <= 30) agedBuckets.d0_30 += bal;
        else if (age <= 60) agedBuckets.d31_60 += bal;
        else if (age <= 90) agedBuckets.d61_90 += bal;
        else agedBuckets.d90_plus += bal;
      }
    }
    const payload = {
      workers: workers.length,
      own,
      supplied,
      ready,
      blocked,
      expiring,
      noLogin,
      placements: results[idx.placed].rows[0].count,
      openVacancies: countAt('vacancies'),
      newCandidates: countAt('candidates'),
      pendingRequests: countAt('requests'),
      pendingLetters: countAt('letters'),
      pendingLeave: countAt('leave'),
      openOnboarding,
      clients: countAt('clients'),
      sites: countAt('sites'),
      weekShifts: idx.shifts != null ? results[idx.shifts].rows[0].count : 0,
      unassignedShifts: idx.shifts != null ? results[idx.shifts].rows[0].open : 0,
      openExceptions: countAt('exceptions'),
      draftTimesheets: countAt('drafts'),
      pendingAdvances: countAt('advances'),
      pendingExpenses: countAt('expenses'),
      pendingAllowances: countAt('allowances'),
      unbilledHours: Number(Number(idx.unbilled != null ? results[idx.unbilled].rows[0].hours : 0).toFixed(2)),
      agedDebt: Number(Number(idx.aged != null ? results[idx.aged].rows[0].bal : 0).toFixed(2)),
      agedBuckets: {
        d0_30: Number(agedBuckets.d0_30.toFixed(2)),
        d31_60: Number(agedBuckets.d31_60.toFixed(2)),
        d61_90: Number(agedBuckets.d61_90.toFixed(2)),
        d90_plus: Number(agedBuckets.d90_plus.toFixed(2)),
      },
    };
    statsCache.set(cacheKey, { at: Date.now(), payload });
    res.json(payload);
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
    await writeAudit({
      actorId: req.user.id, action: 'staff.create', entityType: 'user', entityId: person.id,
      after: { email: person.email, role: person.role, name: person.name },
    });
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
    await writeAudit({
      actorId: req.user.id, action: 'staff.update', entityType: 'user', entityId: saved.id,
      before: { name: person.name, role: person.role, sites: person.sites },
      after: { name: saved.name, role: saved.role, sites: saved.sites },
    });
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
    await writeAudit({
      actorId: req.user.id, action: 'staff.delete', entityType: 'user', entityId: req.params.id,
      before: { email: current.rows[0].email, role: current.rows[0].role },
    });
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
    const basicOnly = req.query.basic === '1';
    if (basicOnly) {
      const visible = await visibleWorkerRows(req.user, { light: true, withSteps: false });
      const workers = visible
        .filter((worker) => {
          if (relationship && worker.identity.relationship !== relationship) return false;
          if (search) {
            const hay = `${worker.name} ${worker.identity.trade || ''}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        })
        .map((worker) => ({ id: worker.id, name: worker.name }));
      return res.json({ workers });
    }
    const [logins, visible] = await Promise.all([
      loginIds(),
      visibleWorkerRows(req.user, { light: true, withSteps: true }),
    ]);
    const placementMap = await placementsByWorkerIds(visible.map((worker) => worker.id));
    const workers = [];
    for (const worker of visible) {
      if (relationship && worker.identity.relationship !== relationship) continue;
      const ready = readinessOf(worker);
      if (readiness && ready.status !== readiness) continue;
      if (login === 'missing' && logins.has(worker.id)) continue;
      if (expiringOnly && !isExpiring(worker)) continue;
      const placements = placementMap.get(worker.id) || [];
      if (placement === 'current' && !placements.some((row) => row.status === 'current')) continue;
      const hay = `${worker.name} ${worker.identity.trade} ${worker.identity.phone} ${worker.identity.nationality}`.toLowerCase();
      if (search && !hay.includes(search)) continue;
      workers.push(summary(worker, placements, logins.has(worker.id)));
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
    const worker = mapWorker(created.rows[0]);
    await writeAudit({
      actorId: req.user.id, action: 'worker.create', entityType: 'worker', entityId: worker.id,
      after: { name: worker.name, relationship: worker.identity?.relationship },
    });
    res.json(await project(worker, req.user));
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
    await writeAudit({
      actorId: req.user.id, action: 'worker.login.create', entityType: 'worker', entityId: worker.id,
      after: { email },
    });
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
    await writeAudit({
      actorId: req.user.id, action: 'worker.login.update', entityType: 'worker', entityId: worker.id,
      after: { email, passwordChanged: req.body.password !== undefined },
    });
    res.json(await project(worker, req.user));
  });

  app.delete('/api/workers/:id/login', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerLogin) throw new HttpError(403, 'Only an administrator or HR can delete a worker login.');
    const worker = await findWorker(req.user, req.params.id);
    const found = await query('SELECT id FROM users WHERE worker_id = $1', [worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'This worker does not have a login.');
    await query('DELETE FROM users WHERE id = $1', [found.rows[0].id]);
    await writeAudit({
      actorId: req.user.id, action: 'worker.login.delete', entityType: 'worker', entityId: worker.id,
    });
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
    for (const worker of await visibleWorkerRows(req.user, { light: true, withSteps: true })) {
      const state = onboardingState(worker);
      if (!state.open) continue;
      if (notStarted && worker.hireType) continue;
      if (typeFilter && worker.hireType !== typeFilter) continue;
      const probationEnd = worker.contract?.probationEnd || '';
      rows.push({
        id: worker.id,
        name: worker.name,
        trade: worker.identity.trade || '',
        hireType: worker.hireType || '',
        hireLabel: hireTypes[worker.hireType]?.label || 'Not started',
        nextStep: state.nextKey ? stepLabel(state.nextKey) : 'Choose a hire type',
        done: state.done,
        total: state.total,
        probationEnd,
        offerAcceptedAt: worker.offerAcceptedAt || null,
        contractAcceptedAt: worker.contractAcceptedAt || null,
      });
    }
    const probation = String(req.query.probation || '');
    const today = dubaiDate();
    const filtered = probation === 'open'
      ? rows.filter((row) => row.probationEnd && row.probationEnd >= today)
      : probation === 'ended'
        ? rows.filter((row) => row.probationEnd && row.probationEnd < today)
        : rows;
    filtered.sort((a, b) => Number(Boolean(a.hireType)) - Number(Boolean(b.hireType)) || a.name.localeCompare(b.name));
    res.json({
      workers: filtered,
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
        if (type.steps.length) {
          await client.query(
            `DELETE FROM onboarding_steps WHERE worker_id = $1 AND step_key NOT IN (${inPlaceholders(type.steps.length, 2)})`,
            [worker.id, ...type.steps],
          );
        } else {
          await client.query('DELETE FROM onboarding_steps WHERE worker_id = $1', [worker.id]);
        }
        await insertOnboardingSteps(client, worker.id, type.steps);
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
    await writeAudit({
      actorId: req.user.id, action: 'onboarding.step', entityType: 'worker', entityId: worker.id,
      after: { step: key, done, note },
    });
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
      const beforePay = section === 'pay' ? { ...(worker.pay || {}) } : null;
      const incoming = { ...req.body[section] };
      if (section === 'pay' && beforePay) {
        const nextIban = incoming.iban !== undefined ? normal(incoming.iban || '') : beforePay.iban;
        const nextWps = incoming.wpsId !== undefined ? String(incoming.wpsId || '').trim() : beforePay.wpsId;
        const bankChanged = nextIban !== (beforePay.iban || '') || nextWps !== (beforePay.wpsId || '');
        if (bankChanged) {
          incoming.pendingBank = {
            iban: nextIban,
            wpsId: nextWps,
            requestedBy: req.user.id,
            requestedAt: new Date().toISOString(),
          };
          // Keep live bank details until a second person confirms.
          incoming.iban = beforePay.iban || '';
          incoming.wpsId = beforePay.wpsId || '';
          await writeAudit({
            actorId: req.user.id,
            action: 'worker.bank_change_request',
            entityType: 'worker',
            entityId: worker.id,
            before: { iban: beforePay.iban, wpsId: beforePay.wpsId },
            after: { iban: nextIban, wpsId: nextWps },
          });
        }
      }
      worker[section] = { ...worker[section], ...incoming };
      if (section === 'pay' && worker.pay.iban) worker.pay.iban = normal(worker.pay.iban);
    }
    const settings = await getSettings();
    const warnings = [];
    if (worker.contract?.contractStart && worker.contract?.contractEnd) {
      const years = (new Date(`${worker.contract.contractEnd}T12:00:00`) - new Date(`${worker.contract.contractStart}T12:00:00`)) / (365.25 * 86400000);
      if (years > Number(settings.maxContractYears || 3)) warnings.push('Contract length exceeds 3 years.');
    }
    if (worker.contract?.contractStart && worker.contract?.probationEnd) {
      const months = (new Date(`${worker.contract.probationEnd}T12:00:00`) - new Date(`${worker.contract.contractStart}T12:00:00`)) / (30.44 * 86400000);
      if (months > Number(settings.maxProbationMonths || 6)) warnings.push('Probation exceeds 6 months.');
    }
    if (String(worker.contract?.workModel || '').includes('part') && Number(worker.contract?.hoursWeek || 0) > 0
      && Number(worker.contract.hoursWeek) < Number(settings.partTimeMinHours || 20)) {
      warnings.push(`Part-time should be at least ${settings.partTimeMinHours} hours a week.`);
    }
    if (worker.pay?.emirati && Number(String(worker.pay.basic || '').replace(/[^\d.]/g, '')) > 0
      && Number(String(worker.pay.basic || '').replace(/[^\d.]/g, '')) < Number(settings.emiratiMinBasic || 6000)) {
      warnings.push(`Emirati basic should be at least AED ${settings.emiratiMinBasic}.`);
    }
    const saved = await query(
      `UPDATE workers SET name = $2, identity = $3, immigration = $4, contract = $5, pay = $6 WHERE id = $1 RETURNING *`,
      [worker.id, worker.name, worker.identity, worker.immigration, worker.contract, worker.pay],
    );
    const projected = await project(mapWorker(saved.rows[0]), req.user);
    res.json({ ...projected, warnings });
  });

  app.post('/api/workers/:id/pay-bank/confirm', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot confirm bank details.');
    const worker = await findWorker(req.user, req.params.id);
    const pending = worker.pay?.pendingBank;
    if (!pending) throw new HttpError(400, 'There is no pending bank change to confirm.');
    if (Number(pending.requestedBy) === req.user.id && req.user.role !== 'administrator') {
      throw new HttpError(403, 'A second person must confirm bank details.');
    }
    const before = { iban: worker.pay.iban, wpsId: worker.pay.wpsId };
    worker.pay = {
      ...worker.pay,
      iban: normal(pending.iban || ''),
      wpsId: String(pending.wpsId || '').trim(),
      pendingBank: null,
    };
    await assertUnique(worker.id, 'iban', worker.pay.iban, 'IBAN');
    const saved = await query(
      `UPDATE workers SET pay = $2 WHERE id = $1 RETURNING *`,
      [worker.id, worker.pay],
    );
    await writeAudit({
      actorId: req.user.id,
      action: 'worker.bank_change_confirm',
      entityType: 'worker',
      entityId: worker.id,
      before,
      after: { iban: worker.pay.iban, wpsId: worker.pay.wpsId },
    });
    res.json(await project(mapWorker(saved.rows[0]), req.user));
  });

  app.delete('/api/workers/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditIdentity) throw new HttpError(403, 'You do not have access to this screen.');
    const worker = await findWorker(req.user, req.params.id);
    await query(`UPDATE candidates SET worker_id = NULL, status = 'screening' WHERE worker_id = $1 AND status = 'placed'`, [worker.id]);
    await query('DELETE FROM users WHERE worker_id = $1', [worker.id]);
    await query('DELETE FROM workers WHERE id = $1', [worker.id]);
    await writeAudit({
      actorId: req.user.id, action: 'worker.delete', entityType: 'worker', entityId: worker.id,
      before: { name: worker.name },
    });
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

  function storeDocFile(fileName, dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.includes('base64,')) return fileName || '';
    const ext = path.extname(fileName || '') || '.bin';
    const stored = `${randomBytes(12).toString('hex')}${ext.toLowerCase()}`;
    const buffer = Buffer.from(dataUrl.split('base64,').pop(), 'base64');
    fs.writeFileSync(path.join(uploadDir, stored), buffer);
    return stored;
  }

  app.post('/api/workers/:id/documents', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditIdentity && !req.user.caps.workerEditImmigration) {
      throw new HttpError(403, 'You do not have access to this screen.');
    }
    const worker = await findWorker(req.user, req.params.id);
    const fields = req.body || {};
    const storedName = storeDocFile(fields.fileName, fields.fileData);
    if (fields.docId) {
      const existing = await query('SELECT * FROM documents WHERE id = $1 AND worker_id = $2', [fields.docId, worker.id]);
      if (!existing.rowCount) throw new HttpError(404, 'That document was not found.');
      const doc = existing.rows[0];
      const versions = Array.isArray(doc.versions) ? [...doc.versions] : [];
      if (storedName && doc.file_name) versions.push({ name: doc.file_name, replacedAt: isoDays(0) });
      await query(
        `UPDATE documents SET type = $2, number = $3, expiry = $4, file_name = $5, versions = $6 WHERE id = $1`,
        [doc.id, fields.type || doc.type, fields.number || '', fields.expiry || '', storedName || fields.fileName || doc.file_name, JSON.stringify(versions)],
      );
    } else {
      const id = `d${randomBytes(6).toString('hex')}`;
      await query(
        `INSERT INTO documents (id, worker_id, type, number, expiry, file_name, versions) VALUES ($1, $2, $3, $4, $5, $6, '[]')`,
        [id, worker.id, fields.type || '', fields.number || '', fields.expiry || '', storedName || fields.fileName || ''],
      );
    }
    res.json(await project(worker, req.user));
  });

  app.get('/api/workers/:id/documents/:docId/file', async (req, res) => {
    requirePortal(req.user);
    const worker = await findWorker(req.user, req.params.id);
    const found = await query('SELECT * FROM documents WHERE id = $1 AND worker_id = $2', [req.params.docId, worker.id]);
    if (!found.rowCount || !found.rows[0].file_name) throw new HttpError(404, 'That file was not found.');
    const file = path.resolve(uploadDir, path.basename(found.rows[0].file_name));
    if (!file.startsWith(`${uploadDir}${path.sep}`) || !fs.existsSync(file)) throw new HttpError(404, 'That file was not found.');
    res.download(file, found.rows[0].file_name);
  });

  app.delete('/api/workers/:id/documents/:docId', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditIdentity && !req.user.caps.workerEditImmigration) {
      throw new HttpError(403, 'You do not have access to this screen.');
    }
    const worker = await findWorker(req.user, req.params.id);
    const found = await query('SELECT * FROM documents WHERE id = $1 AND worker_id = $2', [req.params.docId, worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'That document was not found.');
    if (found.rows[0].file_name) {
      const file = path.resolve(uploadDir, path.basename(found.rows[0].file_name));
      if (file.startsWith(`${uploadDir}${path.sep}`) && fs.existsSync(file)) fs.unlinkSync(file);
    }
    await query('DELETE FROM documents WHERE id = $1 AND worker_id = $2', [req.params.docId, worker.id]);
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
    const phone = assertPhone(req.body.phone, 'phone number');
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
        phone,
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
    const vacancy = await saveVacancyResponse(created.rows[0]);
    await writeAudit({
      actorId: req.user.id, action: 'vacancy.create', entityType: 'vacancy', entityId: vacancy.id,
      after: vacancy,
    });
    res.status(201).json(vacancy);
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
    const vacancy = await saveVacancyResponse(result.rows[0]);
    await writeAudit({
      actorId: req.user.id, action: 'vacancy.update', entityType: 'vacancy', entityId: vacancy.id,
      after: vacancy,
    });
    res.json(vacancy);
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
    await writeAudit({
      actorId: req.user.id, action: 'vacancy.delete', entityType: 'vacancy', entityId: req.params.id,
      before: publicVacancy(current.rows[0]),
    });
    res.json({ ok: true });
  });

  app.post('/api/integrations/website/candidates', async (req, res) => {
    const expected = websiteSyncKey();
    if (!expected) throw new HttpError(503, 'WEBSITE_SYNC_KEY is not configured on the HR server.');
    const given = String(req.get('x-egbe-sync-key') || '').trim();
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    if (!given || a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new HttpError(401, 'Invalid sync key.');
    }
    if (!req.body?.id) throw new HttpError(400, 'Candidate payload requires id.');
    const result = await upsertWebsiteCandidate(req.body);
    res.json(result);
  });

  app.post('/api/candidates/sync', async (req, res) => {
    requireCandidateWrite(req.user);
    const result = await autoPullWebsiteCandidates();
    res.json(result);
  });

  function publicClientRequest(row) {
    return {
      id: row.id,
      reference: row.reference,
      company: row.company || '',
      contactName: row.contact_name || '',
      contactEmail: row.contact_email || '',
      contactPhone: row.contact_phone || '',
      division: row.division || '',
      source: row.source || '',
      status: row.status || 'new',
      headcount: Number(row.headcount || 0),
      category: row.category || '',
      location: row.location || '',
      duration: row.duration || '',
      message: row.message || '',
      clientId: row.client_id || null,
      jobOrderId: row.job_order_id || null,
      wpId: row.wp_id || null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  app.get('/api/client-requests', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You cannot open client requests.');
    const status = String(req.query.status || '');
    const result = await query(
      `SELECT * FROM client_requests
       WHERE dismissed_at IS NULL ${status ? 'AND status = $1' : ''}
       ORDER BY created_at DESC, id DESC`,
      status ? [status] : [],
    );
    res.json({ requests: result.rows.map(publicClientRequest) });
  });

  app.post('/api/client-requests/sync', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite && !req.user.caps.candidateWrite) {
      throw new HttpError(403, 'You cannot sync client requests.');
    }
    const result = await autoPullWebsiteClientRequests();
    res.json(result);
  });

  app.patch('/api/client-requests/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite) throw new HttpError(403, 'You cannot update client requests.');
    const found = await query(`SELECT * FROM client_requests WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That client request was not found.');
    const status = String(req.body.status || found.rows[0].status);
    const clientId = req.body.clientId === '' || req.body.clientId == null
      ? found.rows[0].client_id
      : Number(req.body.clientId) || null;
    const saved = await query(
      `UPDATE client_requests SET status=$2, client_id=$3, updated_at=now() WHERE id=$1 RETURNING *`,
      [req.params.id, status, clientId],
    );
    res.json(publicClientRequest(saved.rows[0]));
  });

  app.delete('/api/client-requests/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite) throw new HttpError(403, 'You cannot delete client requests.');
    const found = await query(`SELECT * FROM client_requests WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That client request was not found.');
    if (found.rows[0].job_order_id) {
      throw new HttpError(400, 'This request already became a job order. Delete or close the job order first.');
    }
    // Website leads re-sync from WordPress, so a hard delete would come back. Dismiss instead: hidden for good.
    await query(`UPDATE client_requests SET dismissed_at = now() WHERE id = $1`, [found.rows[0].id]);
    await writeAudit({
      actorId: req.user.id, action: 'client_request.delete', entityType: 'client_request', entityId: found.rows[0].id,
      before: { reference: found.rows[0].reference, company: found.rows[0].company },
    });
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

  app.get('/api/candidates/:id/docs/:index', async (req, res) => {
    requireCandidateRead(req.user);
    const result = await query('SELECT docs FROM candidates WHERE id = $1', [req.params.id]);
    if (!result.rowCount) throw new HttpError(404, 'That candidate was not found.');
    const docs = candidateDocs(result.rows[0]);
    const index = Number(req.params.index);
    const doc = docs[index];
    if (!doc?.stored) throw new HttpError(404, 'That document was not found.');
    const file = path.resolve(uploadDir, path.basename(doc.stored));
    if (!file.startsWith(`${uploadDir}${path.sep}`) || !fs.existsSync(file)) {
      throw new HttpError(404, 'That document was not found.');
    }
    res.download(file, doc.name || 'document');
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
      if (!CANDIDATE_STAGES.includes(status) || status === 'placed') {
        throw new HttpError(400, 'Choose a candidate status.');
      }
      if (row.status === 'placed') throw new HttpError(409, 'This candidate is already a worker.');
    }
    const name = req.body.name !== undefined ? String(req.body.name).trim() : row.name;
    if (!name) throw new HttpError(400, 'Enter the applicant’s name.');
    const email = req.body.email !== undefined ? emailOf(req.body.email) : row.email;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    const stageChanged = status !== row.status;
    await query(
      `UPDATE candidates
       SET name = $2, email = $3, phone = $4, nationality = $5, trade = $6, visa_note = $7, status = $8,
           stage_at = CASE WHEN $9::boolean THEN now() ELSE stage_at END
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
        stageChanged,
      ],
    );
    const result = await query(`${candidateSql} WHERE c.id = $1`, [row.id]);
    const updated = result.rows[0];
    if (updated.wp_id && req.body.status !== undefined) {
      try { await pushCandidateStatus(updated); } catch (error) { /* website optional */ }
    }
    await writeAudit({
      actorId: req.user.id, action: 'candidate.update', entityType: 'candidate', entityId: row.id,
      before: { status: row.status, name: row.name },
      after: publicCandidate(updated),
    });
    res.json(publicCandidate(updated));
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
    await writeAudit({
      actorId: req.user.id, action: 'candidate.delete', entityType: 'candidate', entityId: req.params.id,
      before: { name: current.rows[0].name, status: current.rows[0].status },
    });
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
    const hireType = String(req.body.hireType || '').trim();
    if (hireType && hireTypes[hireType]) {
      await query('UPDATE workers SET hire_type = $2 WHERE id = $1', [workerId, hireType]);
      await insertOnboardingSteps({ query }, workerId, hireTypes[hireType].steps);
    }
    const placed = await query('SELECT * FROM candidates WHERE id = $1', [candidate.id]);
    if (placed.rows[0]?.wp_id) {
      try { await pushCandidateStatus(placed.rows[0]); } catch (error) { /* website optional */ }
    }
    await writeAudit({
      actorId: req.user.id, action: 'candidate.convert', entityType: 'candidate', entityId: candidate.id,
      after: { workerId, relationship, hireType: hireType || null },
    });
    res.status(201).json({ workerId });
  });

  app.post('/api/candidates/convert-bulk', async (req, res) => {
    requireCandidateWrite(req.user);
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
    if (!ids.length) throw new HttpError(400, 'Select at least one candidate.');
    const relationship = req.body.relationship === 'own' ? 'own' : 'supplied';
    const hireType = String(req.body.hireType || '').trim();
    const created = [];
    const skipped = [];
    for (const id of ids) {
      const found = await query(`${candidateSql} WHERE c.id = $1`, [id]);
      if (!found.rowCount || found.rows[0].status === 'placed' || found.rows[0].worker_id) {
        skipped.push(id);
        continue;
      }
      const candidate = found.rows[0];
      const blank = blankWorker({
        name: candidate.name,
        phone: candidate.phone,
        nationality: candidate.nationality,
        trade: candidate.trade,
        relationship,
      });
      const inserted = await query(
        `INSERT INTO workers (name, identity, immigration, contract, pay, candidate_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [candidate.name, blank.identity, blank.immigration, blank.contract, blank.pay, candidate.id],
      );
      const workerId = inserted.rows[0].id;
      await query(`UPDATE candidates SET status = 'placed', worker_id = $2, stage_at = now() WHERE id = $1`, [candidate.id, workerId]);
      if (hireType && hireTypes[hireType]) {
        await query('UPDATE workers SET hire_type = $2 WHERE id = $1', [workerId, hireType]);
        await insertOnboardingSteps({ query }, workerId, hireTypes[hireType].steps);
      }
      const placed = await query('SELECT * FROM candidates WHERE id = $1', [candidate.id]);
      if (placed.rows[0]?.wp_id) {
        try { await pushCandidateStatus(placed.rows[0]); } catch (error) { /* website optional */ }
      }
      created.push({ candidateId: candidate.id, workerId });
    }
    await writeAudit({
      actorId: req.user.id, action: 'candidate.convert_bulk', entityType: 'candidate', entityId: ids.join(','),
      after: { created, skipped, relationship, hireType: hireType || null },
    });
    res.status(201).json({ created, skipped });
  });

  app.post('/api/candidates/:id/offer-pdf', async (req, res) => {
    requireCandidateWrite(req.user);
    const found = await query(`${candidateSql} WHERE c.id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That candidate was not found.');
    const candidate = found.rows[0];
    const lang = String(req.body.language || 'en').toLowerCase() === 'ar' ? 'ar' : 'en';
    const settings = await getSettings();
    const company = companyFromSettings(settings);
    const title = lang === 'ar' ? 'Offer letter (AR)' : 'Offer letter';
    const greeting = `Dear ${candidate.name}`;
    const body = `${company.legalName || 'EGBE'} is pleased to offer you a role as ${candidate.trade || 'staff'}. Please respond within 7 days.`;
    const PDFDocument = (await import('pdfkit')).default;
    const doc = new PDFDocument({ margin: 50 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    const done = new Promise((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
    doc.fontSize(16).text(title);
    doc.moveDown();
    doc.fontSize(11).text(company.legalName || 'EGBE');
    if (company.address) doc.text(company.address);
    doc.moveDown();
    doc.text(greeting);
    doc.moveDown();
    doc.text(body);
    if (lang === 'ar') {
      doc.moveDown();
      doc.text('(Arabic version requested — content above is the official offer text.)');
    }
    doc.moveDown();
    doc.text(company.defaultSignatoryName || 'HR');
    doc.end();
    const pdf = await done;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="offer-${candidate.id}-${lang}.pdf"`);
    res.send(pdf);
  });

  app.post('/api/me/offer-accept', async (req, res) => {
    const worker = await ownWorker(req.user);
    await query('UPDATE workers SET offer_accepted_at = now() WHERE id = $1', [worker.id]);
    await writeAudit({
      actorId: req.user.id, action: 'worker.offer_accept', entityType: 'worker', entityId: worker.id,
      after: { offerAcceptedAt: new Date().toISOString() },
    });
    res.json({ ok: true, offerAcceptedAt: new Date().toISOString() });
  });

  app.post('/api/me/contract-accept', async (req, res) => {
    const worker = await ownWorker(req.user);
    await query('UPDATE workers SET contract_accepted_at = now() WHERE id = $1', [worker.id]);
    await writeAudit({
      actorId: req.user.id, action: 'worker.contract_accept', entityType: 'worker', entityId: worker.id,
      after: { contractAcceptedAt: new Date().toISOString() },
    });
    res.json({ ok: true, contractAcceptedAt: new Date().toISOString() });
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
    const today = dubaiDate();
    const announcements = await query(
      `SELECT * FROM announcements
       WHERE (expires_at = '' OR expires_at >= $1)
       ORDER BY created_at DESC, id DESC LIMIT 5`,
      [today],
    );
    const upcoming = await query(
      `SELECT r.*, s.name AS site_name, s.address AS site_address, s.lat AS site_lat, s.lng AS site_lng,
              s.radius_m AS site_radius_m, s.supervisor_name AS site_supervisor,
              s.induction_note AS site_induction, s.indoor_outdoor,
              c.legal_name AS client_name
       FROM roster_shifts r
       JOIN sites s ON s.id = r.site_id
       JOIN clients c ON c.id = s.client_id
       WHERE r.worker_id = $1
         AND r.assignment_status = 'accepted'
         AND r.work_date >= $2
       ORDER BY r.work_date, r.start_time
       LIMIT 12`,
      [worker.id, today],
    );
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
      upcomingShifts: upcoming.rows.map((row) => ({
        id: row.id,
        workDate: row.work_date,
        startTime: row.start_time,
        endTime: row.end_time,
        siteName: row.site_name || '',
        clientName: row.client_name || '',
        payAmount: row.pay_amount != null && row.pay_amount !== '' ? String(row.pay_amount) : '',
        assignmentStatus: row.assignment_status || 'accepted',
      })),
      announcements: announcements.rows.map(publicAnnouncement),
      offerAcceptedAt: worker.offerAcceptedAt || null,
      contractAcceptedAt: worker.contractAcceptedAt || null,
      probationEnd: worker.contract?.probationEnd || '',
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
        tokenFromRequest(req) || '',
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
      if (req.body[key] !== undefined) {
        const value = String(req.body[key]).trim();
        fields[key] = (key === 'phone' || key === 'emergencyPhone')
          ? assertPhone(value, key === 'phone' ? 'phone number' : 'emergency phone')
          : value;
      }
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
    const stored = await documentsOf(worker.id);
    res.json({
      documents: documentVault(worker, stored),
      files: stored.map((doc) => ({
        id: doc.id,
        type: doc.type,
        number: doc.number,
        expiry: doc.expiry,
        fileName: doc.fileName,
        hasFile: Boolean(doc.fileName),
      })),
    });
  });

  app.post('/api/me/documents', async (req, res) => {
    const worker = await ownWorker(req.user);
    const fields = req.body || {};
    const type = String(fields.type || '').trim();
    if (!type) throw new HttpError(400, 'Enter a document type.');
    const storedName = storeDocFile(fields.fileName, fields.fileData);
    if (fields.docId) {
      const existing = await query('SELECT * FROM documents WHERE id = $1 AND worker_id = $2', [fields.docId, worker.id]);
      if (!existing.rowCount) throw new HttpError(404, 'That document was not found.');
      const doc = existing.rows[0];
      const versions = Array.isArray(doc.versions) ? [...doc.versions] : [];
      if (storedName && doc.file_name) versions.push({ name: doc.file_name, replacedAt: isoDays(0) });
      await query(
        `UPDATE documents SET type = $2, number = $3, expiry = $4, file_name = $5, versions = $6 WHERE id = $1`,
        [
          doc.id,
          type,
          String(fields.number || '').trim(),
          String(fields.expiry || '').trim(),
          storedName || fields.fileName || doc.file_name,
          JSON.stringify(versions),
        ],
      );
    } else {
      const id = `d${randomBytes(6).toString('hex')}`;
      await query(
        `INSERT INTO documents (id, worker_id, type, number, expiry, file_name, versions) VALUES ($1,$2,$3,$4,$5,$6,'[]')`,
        [id, worker.id, type, String(fields.number || '').trim(), String(fields.expiry || '').trim(), storedName || String(fields.fileName || '').trim()],
      );
    }
    const stored = await documentsOf(worker.id);
    res.status(fields.docId ? 200 : 201).json({
      documents: documentVault(worker, stored),
      files: stored.map((doc) => ({
        id: doc.id,
        type: doc.type,
        number: doc.number,
        expiry: doc.expiry,
        fileName: doc.fileName,
        hasFile: Boolean(doc.fileName),
      })),
    });
  });

  app.delete('/api/me/documents/:docId', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query('SELECT * FROM documents WHERE id = $1 AND worker_id = $2', [req.params.docId, worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'That document was not found.');
    if (found.rows[0].file_name) {
      const file = path.resolve(uploadDir, path.basename(found.rows[0].file_name));
      if (file.startsWith(`${uploadDir}${path.sep}`) && fs.existsSync(file)) fs.unlinkSync(file);
    }
    await query('DELETE FROM documents WHERE id = $1 AND worker_id = $2', [req.params.docId, worker.id]);
    const stored = await documentsOf(worker.id);
    res.json({
      ok: true,
      documents: documentVault(worker, stored),
      files: stored.map((doc) => ({
        id: doc.id,
        type: doc.type,
        number: doc.number,
        expiry: doc.expiry,
        fileName: doc.fileName,
        hasFile: Boolean(doc.fileName),
      })),
    });
  });

  app.get('/api/me/documents/:docId/file', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query('SELECT * FROM documents WHERE id = $1 AND worker_id = $2', [req.params.docId, worker.id]);
    if (!found.rowCount || !found.rows[0].file_name) throw new HttpError(404, 'That file was not found.');
    const file = path.resolve(uploadDir, path.basename(found.rows[0].file_name));
    if (!file.startsWith(`${uploadDir}${path.sep}`) || !fs.existsSync(file)) throw new HttpError(404, 'That file was not found.');
    res.download(file, found.rows[0].file_name);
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

  // Worker edits / cancels their own letter request while HR has not acted on it.
  app.patch('/api/me/letters/:id', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query(`SELECT * FROM letter_requests WHERE id = $1 AND worker_id = $2`, [req.params.id, worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'That letter request was not found.');
    if (found.rows[0].status !== 'pending') throw new HttpError(400, 'HR has already acted on this request, so it can no longer be changed.');
    const type = req.body.type !== undefined ? String(req.body.type || '') : found.rows[0].type;
    if (!letterTypes[type]) throw new HttpError(400, 'Choose a letter.');
    const note = req.body.note !== undefined ? String(req.body.note || '').trim() : found.rows[0].note;
    const saved = await query(
      `UPDATE letter_requests SET type = $2, note = $3 WHERE id = $1 RETURNING *`,
      [found.rows[0].id, type, note],
    );
    res.json(publicLetter({ ...saved.rows[0], worker_name: worker.name }));
  });

  app.delete('/api/me/letters/:id', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query(`SELECT * FROM letter_requests WHERE id = $1 AND worker_id = $2`, [req.params.id, worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'That letter request was not found.');
    if (found.rows[0].status !== 'pending') throw new HttpError(400, 'HR has already acted on this request, so it can no longer be cancelled.');
    await query(`DELETE FROM letter_requests WHERE id = $1`, [found.rows[0].id]);
    res.json({ ok: true });
  });

  // Worker withdraws their pending profile change.
  app.delete('/api/me/profile-requests/:id', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query(`SELECT * FROM profile_requests WHERE id = $1 AND worker_id = $2`, [req.params.id, worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'That request was not found.');
    if (found.rows[0].status !== 'pending') throw new HttpError(400, 'HR has already decided this change.');
    await query(`DELETE FROM profile_requests WHERE id = $1`, [found.rows[0].id]);
    res.json({ ok: true });
  });

  // Worker edits / cancels their own pending leave.
  app.patch('/api/me/leave/:id', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query(`SELECT * FROM leave_requests WHERE id = $1 AND worker_id = $2`, [req.params.id, worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'That leave request was not found.');
    const row = found.rows[0];
    if (row.status !== 'pending') throw new HttpError(400, 'HR has already decided this leave, so it can no longer be changed.');
    const kind = req.body.kind !== undefined ? (req.body.kind === 'unpaid' ? 'unpaid' : 'paid') : row.kind;
    const startDate = req.body.startDate !== undefined ? String(req.body.startDate || '').trim() : row.start_date;
    const endDate = req.body.endDate !== undefined ? String(req.body.endDate || startDate).trim() : row.end_date;
    if (!startDate || !endDate) throw new HttpError(400, 'Choose the leave dates.');
    const days = inclusiveDays(startDate, endDate);
    if (!days) throw new HttpError(400, 'Enter a valid date range.');
    if (kind === 'paid') {
      const summary = await leaveMonthSummary(worker.id, startDate.slice(0, 7), worker.pay);
      if (summary.paidTaken + days > summary.paidAllowed + 0.001) {
        throw new HttpError(400, `Only ${summary.paidRemaining} paid leave day(s) remain this month.`);
      }
    }
    const note = req.body.note !== undefined ? String(req.body.note || '').trim() : row.note;
    const saved = await query(
      `UPDATE leave_requests SET kind = $2, start_date = $3, end_date = $4, days = $5, note = $6 WHERE id = $1 RETURNING *`,
      [row.id, kind, startDate, endDate, days, note],
    );
    res.json(publicLeave({ ...saved.rows[0], worker_name: worker.name }));
  });

  app.delete('/api/me/leave/:id', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query(`SELECT * FROM leave_requests WHERE id = $1 AND worker_id = $2`, [req.params.id, worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'That leave request was not found.');
    if (found.rows[0].status !== 'pending') throw new HttpError(400, 'HR has already decided this leave, so it can no longer be cancelled.');
    await query(`DELETE FROM leave_requests WHERE id = $1`, [found.rows[0].id]);
    res.json({ ok: true });
  });

  // Office removes a leave record. Approved leave feeds payroll, so only administrators may remove it.
  app.delete('/api/leave/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage) throw new HttpError(403, 'You cannot delete leave.');
    const found = await query(`SELECT * FROM leave_requests WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That leave request was not found.');
    if (found.rows[0].status === 'approved' && req.user.role !== 'administrator') {
      throw new HttpError(400, 'Approved leave affects pay, so only an administrator can delete it.');
    }
    await query(`DELETE FROM leave_requests WHERE id = $1`, [found.rows[0].id]);
    await writeAudit({
      actorId: req.user.id, action: 'leave.delete', entityType: 'leave', entityId: found.rows[0].id,
      before: { workerId: found.rows[0].worker_id, startDate: found.rows[0].start_date, endDate: found.rows[0].end_date, status: found.rows[0].status },
    });
    res.json({ ok: true });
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
          if (row.fields?.[key] !== undefined) {
            if (key === 'phone' || key === 'emergencyPhone') {
              worker.identity[key] = assertPhone(row.fields[key], key === 'phone' ? 'phone number' : 'emergency phone');
            } else {
              worker.identity[key] = row.fields[key];
            }
          }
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
      `SELECT r.*, w.name AS worker_name, w.identity, w.immigration, w.contract, w.pay
       FROM letter_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That letter was not found.');
    const row = found.rows[0];
    const own = req.user.caps.me && Number(req.user.workerId) === Number(row.worker_id);
    if (!own && !req.user.caps.requestManage) throw new HttpError(404, 'That letter was not found.');
    const settings = await getSettings();
    const company = companyFromSettings(settings);
    const letter = publicLetter(row);
    letter.prefill = buildLetterPrefill(row, company, settings);
    if (row.status === 'approved') {
      const snap = row.issued_snapshot && typeof row.issued_snapshot === 'object' ? row.issued_snapshot : null;
      const fields = snap?.fields || letter.fields || letter.prefill;
      letter.certificate = {
        name: fields.employee_full_name || row.worker_name,
        trade: fields.job_title || row.identity?.trade || '',
        basic: fields.basic_salary || row.pay?.basic || '',
        contractStart: fields.joining_date || row.contract?.contractStart || '',
        contractEnd: fields.last_working_date || row.contract?.contractEnd || '',
        documentNumber: row.document_number || fields.document_number || '',
      };
    }
    res.json(letter);
  });

  app.post('/api/letters/:id/preview', async (req, res) => {
    requireRequestManage(req.user);
    const found = await query(
      `SELECT r.*, w.name AS worker_name, w.identity, w.immigration, w.contract, w.pay
       FROM letter_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That letter was not found.');
    const row = found.rows[0];
    if (row.status === 'refused') throw new HttpError(409, 'This letter was refused.');
    const settings = await getSettings();
    const company = companyFromSettings(settings);
    const fields = mergeLetterFields(row, req.body);
    const { buffer, fields: renderedFields } = await renderLetterBuffer(row, fields, company, { allocateNumber: false });
    await writeAudit({
      actorId: req.user.id,
      action: 'letter.preview',
      entityType: 'letter',
      entityId: row.id,
      after: { type: row.type, document_number: renderedFields.document_number || row.document_number || '' },
    });
    sendPdf(res, buffer, {
      filename: `${row.type || 'letter'}-${row.id}-preview.pdf`,
      download: false,
    });
  });

  app.post('/api/letters/:id/generate', async (req, res) => {
    requireRequestManage(req.user);
    const found = await query(
      `SELECT r.*, w.name AS worker_name, w.identity, w.immigration, w.contract, w.pay
       FROM letter_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That letter was not found.');
    const row = found.rows[0];
    if (row.status === 'refused') throw new HttpError(409, 'This letter was refused.');
    const settings = await getSettings();
    const company = companyFromSettings(settings);
    const fields = mergeLetterFields(row, req.body);
    const markReady = req.body.markReady !== false && row.status === 'pending';
    const allocateNumber = Boolean(markReady || !row.document_number);
    const { buffer, fields: renderedFields } = await renderLetterBuffer(row, fields, company, { allocateNumber });
    const originalName = `${renderedFields.document_number || row.type || 'letter'}.pdf`;
    const stored = `${randomBytes(12).toString('hex')}.pdf`;
    fs.writeFileSync(path.join(uploadDir, stored), buffer);
    if (row.file_stored) {
      const old = path.resolve(uploadDir, path.basename(row.file_stored));
      if (old.startsWith(`${uploadDir}${path.sep}`) && fs.existsSync(old)) fs.unlinkSync(old);
    }
    const documentId = await syncLetterDocument(row, stored, originalName);
    const documentNumber = String(renderedFields.document_number || row.document_number || '').trim();
    const issuedSnapshot = markReady
      ? {
          fields: renderedFields,
          company,
          templateVersion: LETTER_TEMPLATE_VERSION,
          issuedAt: renderedFields.issue_date || new Date().toISOString().slice(0, 10),
          documentNumber,
        }
      : null;
    await query(
      `UPDATE letter_requests
       SET file_stored = $2, file_name = $3, document_id = $4, fields = $5::jsonb,
           document_number = CASE WHEN $6 <> '' THEN $6 ELSE document_number END,
           template_version = $7,
           issued_snapshot = COALESCE($8::jsonb, issued_snapshot)
       WHERE id = $1`,
      [
        row.id,
        stored,
        originalName,
        documentId,
        JSON.stringify(renderedFields),
        documentNumber,
        LETTER_TEMPLATE_VERSION,
        issuedSnapshot ? JSON.stringify(issuedSnapshot) : null,
      ],
    );
    if (markReady) {
      await query(
        `UPDATE letter_requests SET status = 'approved', decided_by = $2, decided_at = now() WHERE id = $1`,
        [row.id, req.user.id],
      );
      await notifyWorkerUsers(row.worker_id, {
        title: 'Letter ready',
        body: `Your ${letterTypes[row.type] || 'letter'} is ready to download.`,
        link: `/me/letters/${row.id}`,
        kind: 'letter',
      });
    }
    await writeAudit({
      actorId: req.user.id,
      action: markReady ? 'letter.approve' : 'letter.generate',
      entityType: 'letter',
      entityId: row.id,
      before: { status: row.status, document_number: row.document_number || '' },
      after: {
        status: markReady ? 'approved' : row.status,
        document_number: documentNumber,
        fileName: originalName,
        markReady,
      },
    });
    const fresh = await query(
      `SELECT r.*, w.name AS worker_name FROM letter_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [row.id],
    );
    res.json(publicLetter({ ...fresh.rows[0], worker_name: row.worker_name }));
  });

  async function syncLetterDocument(letterRow, stored, originalName) {
    const docType = letterTypes[letterRow.type] || letterRow.type || 'Letter';
    let documentId = String(letterRow.document_id || '').trim();
    if (documentId) {
      const existing = await query('SELECT * FROM documents WHERE id = $1 AND worker_id = $2', [documentId, letterRow.worker_id]);
      if (existing.rowCount) {
        const versions = Array.isArray(existing.rows[0].versions) ? [...existing.rows[0].versions] : [];
        if (existing.rows[0].file_name) versions.push({ name: existing.rows[0].file_name, replacedAt: isoDays(0) });
        await query(
          `UPDATE documents SET type = $2, file_name = $3, versions = $4 WHERE id = $1`,
          [documentId, docType, stored, JSON.stringify(versions)],
        );
        return documentId;
      }
    }
    documentId = `d${randomBytes(6).toString('hex')}`;
    await query(
      `INSERT INTO documents (id, worker_id, type, number, expiry, file_name, versions)
       VALUES ($1, $2, $3, $4, '', $5, '[]')`,
      [documentId, letterRow.worker_id, docType, originalName || '', stored],
    );
    return documentId;
  }

  app.post('/api/letters/:id/file', async (req, res) => {
    requireRequestManage(req.user);
    const found = await query(
      `SELECT r.*, w.name AS worker_name FROM letter_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That letter was not found.');
    const row = found.rows[0];
    if (row.status === 'refused') throw new HttpError(409, 'This letter was refused — reopen is not available; ask the worker to request again.');
    const originalName = String(req.body.fileName || '').trim() || 'letter.pdf';
    const stored = storeDocFile(originalName, req.body.fileData);
    if (!stored) throw new HttpError(400, 'Attach the letter file (PDF or image).');
    if (row.file_stored) {
      const old = path.resolve(uploadDir, path.basename(row.file_stored));
      if (old.startsWith(`${uploadDir}${path.sep}`) && fs.existsSync(old)) fs.unlinkSync(old);
    }
    const documentId = await syncLetterDocument(row, stored, originalName);
    const saved = await query(
      `UPDATE letter_requests
       SET file_stored = $2, file_name = $3, document_id = $4
       WHERE id = $1 RETURNING *`,
      [row.id, stored, originalName, documentId],
    );
    res.json(publicLetter({ ...saved.rows[0], worker_name: row.worker_name }));
  });

  app.get('/api/letters/:id/file', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const found = await query(
      `SELECT r.*, w.name AS worker_name FROM letter_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That letter was not found.');
    const row = found.rows[0];
    const own = req.user.caps.me && Number(req.user.workerId) === Number(row.worker_id);
    if (!own && !req.user.caps.requestManage) throw new HttpError(404, 'That letter was not found.');
    if (own && row.status !== 'approved') throw new HttpError(403, 'This letter is not ready yet.');
    if (!row.file_stored) throw new HttpError(404, 'No file has been uploaded for this letter yet.');
    const file = path.resolve(uploadDir, path.basename(row.file_stored));
    if (!file.startsWith(`${uploadDir}${path.sep}`) || !fs.existsSync(file)) throw new HttpError(404, 'That file was not found.');
    const download = String(req.query.download || '') === '1';
    if (download) {
      res.download(file, row.file_name || 'letter.pdf');
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${row.file_name || 'letter.pdf'}"`);
    fs.createReadStream(file).pipe(res);
  });

  app.post('/api/letters/:id', async (req, res) => {
    requireRequestManage(req.user);
    const status = req.body.status === 'approved' ? 'approved' : req.body.status === 'refused' ? 'refused' : '';
    if (!status) throw new HttpError(400, 'Mark this letter ready or refused.');
    const reason = String(req.body.reason || '').trim();
    if (status === 'refused' && !reason) throw new HttpError(400, 'Enter a reason.');
    const found = await query(
      `SELECT r.*, w.name AS worker_name, w.identity, w.immigration, w.contract, w.pay
       FROM letter_requests r JOIN workers w ON w.id = r.worker_id WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That letter was not found.');
    const row = found.rows[0];
    if (row.status !== 'pending') throw new HttpError(409, 'This letter has already been decided.');
    if (status === 'approved' && !row.file_stored) {
      throw new HttpError(400, 'Upload or generate the letter document before marking it ready.');
    }
    let documentNumber = row.document_number || '';
    let issuedSnapshot = row.issued_snapshot || null;
    if (status === 'approved' && !issuedSnapshot) {
      const settings = await getSettings();
      const company = companyFromSettings(settings);
      const fields = {
        ...buildLetterPrefill(row, company, settings),
        ...(row.fields && typeof row.fields === 'object' ? row.fields : {}),
      };
      if (!documentNumber) {
        documentNumber = await nextLetterDocumentNumber(row.type);
        fields.document_number = documentNumber;
      } else {
        fields.document_number = documentNumber;
      }
      issuedSnapshot = {
        fields,
        company,
        templateVersion: LETTER_TEMPLATE_VERSION,
        issuedAt: fields.issue_date || new Date().toISOString().slice(0, 10),
        documentNumber,
      };
    }
    const saved = await query(
      `UPDATE letter_requests
       SET status = $2, reason = $3, decided_by = $4, decided_at = now(),
           document_number = CASE WHEN $5 <> '' THEN $5 ELSE document_number END,
           issued_snapshot = COALESCE($6::jsonb, issued_snapshot),
           template_version = COALESCE(NULLIF(template_version, ''), $7)
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        status,
        reason,
        req.user.id,
        documentNumber,
        issuedSnapshot ? JSON.stringify(issuedSnapshot) : null,
        LETTER_TEMPLATE_VERSION,
      ],
    );
    await writeAudit({
      actorId: req.user.id,
      action: status === 'approved' ? 'letter.approve' : 'letter.refuse',
      entityType: 'letter',
      entityId: row.id,
      before: { status: row.status, document_number: row.document_number || '' },
      after: { status, document_number: documentNumber || saved.rows[0].document_number || '', reason },
    });
    await notifyWorkerUsers(row.worker_id, {
      title: status === 'approved' ? 'Letter ready' : 'Letter refused',
      body: status === 'approved'
        ? `Your ${letterTypes[row.type] || 'letter'} is ready to download.`
        : (reason || 'HR refused your letter request.'),
      link: status === 'approved' ? `/me/letters/${saved.rows[0].id}` : '/me/letters',
      kind: 'letter',
    });
    res.json(publicLetter({ ...saved.rows[0], worker_name: row.worker_name }));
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
    const status = ['prospect', 'active', 'on_hold', 'credit_stop'].includes(req.body.status) ? req.body.status : 'prospect';
    const registered = String(req.body.registeredAddress || req.body.address || '').trim();
    const billing = String(req.body.billingAddress || '').trim() || registered;
    const draft = {
      owner_name: String(req.body.ownerName || '').trim(),
      owner_id_ref: String(req.body.ownerIdRef || '').trim(),
      contact_person: String(req.body.contactPerson || '').trim(),
      contact_phone: String(req.body.contactPhone || '').trim(),
      trade_licence: String(req.body.tradeLicence || '').trim(),
      trade_licence_expiry: String(req.body.tradeLicenceExpiry || '').trim(),
      trn: String(req.body.trn || '').trim(),
      address: registered,
      registered_address: registered,
      billing_address: billing,
      sector: String(req.body.sector || '').trim(),
      account_manager: String(req.body.accountManager || '').trim(),
      payment_terms: String(req.body.paymentTerms || '').trim(),
      credit_limit: String(req.body.creditLimit || '').trim(),
      invoice_email: String(req.body.invoiceEmail || '').trim(),
      po_required: Boolean(req.body.poRequired),
      status,
      internal: Boolean(req.body.internal),
      compliance_status: 'docs_pending',
    };
    const adminForce = isOfficeAdmin(req.user);
    if (status === 'active' && !adminForce) assertClientActivation(draft, []);
    const preferred = COMPLIANCE_STATUSES.has(req.body.complianceStatus) ? req.body.complianceStatus : 'docs_pending';
    draft.compliance_status = computeComplianceStatus(draft, [], preferred, {
      forcePreferred: adminForce && COMPLIANCE_STATUSES.has(req.body.complianceStatus),
    });
    const created = await query(
      `INSERT INTO clients (
         legal_name, trade_licence, trade_licence_expiry, trn, address, registered_address, billing_address,
         owner_name, owner_id_ref, contact_person, contact_phone,
         sector, account_manager, payment_terms, credit_limit, invoice_email, po_required, status, internal, compliance_status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
      [
        name,
        draft.trade_licence,
        draft.trade_licence_expiry,
        draft.trn,
        draft.address,
        draft.registered_address,
        draft.billing_address,
        draft.owner_name,
        draft.owner_id_ref,
        draft.contact_person,
        draft.contact_phone,
        draft.sector,
        draft.account_manager,
        draft.payment_terms,
        draft.credit_limit,
        draft.invoice_email,
        draft.po_required,
        draft.status,
        draft.internal,
        draft.compliance_status,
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
    const contracts = await query(
      `SELECT ct.*, c.legal_name, c.compliance_status AS client_compliance_status, s.name AS primary_site_name
       FROM contracts ct
       JOIN clients c ON c.id = ct.client_id
       LEFT JOIN sites s ON s.id = ct.primary_site_id
       WHERE ct.client_id = $1 ORDER BY ct.id DESC`,
      [req.params.id],
    );
    const docs = await loadClientDocuments(req.params.id);
    res.json({
      ...mapClient(found.rows[0]),
      sites: sites.rows.map(mapSite),
      contracts: contracts.rows.map(mapContract),
      documents: docs.map(mapClientDocument),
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
    const registered = req.body.registeredAddress !== undefined
      ? String(req.body.registeredAddress).trim()
      : (req.body.address !== undefined ? String(req.body.address).trim() : (row.registered_address || row.address || ''));
    const billingRaw = req.body.billingAddress !== undefined ? String(req.body.billingAddress).trim() : (row.billing_address || '');
    const next = {
      ...row,
      legal_name: name,
      trade_licence: req.body.tradeLicence !== undefined ? String(req.body.tradeLicence).trim() : row.trade_licence,
      trade_licence_expiry: req.body.tradeLicenceExpiry !== undefined ? String(req.body.tradeLicenceExpiry).trim() : row.trade_licence_expiry,
      trn: req.body.trn !== undefined ? String(req.body.trn).trim() : row.trn,
      address: registered,
      registered_address: registered,
      billing_address: billingRaw || registered,
      owner_name: req.body.ownerName !== undefined ? String(req.body.ownerName).trim() : row.owner_name,
      owner_id_ref: req.body.ownerIdRef !== undefined ? String(req.body.ownerIdRef).trim() : row.owner_id_ref,
      contact_person: req.body.contactPerson !== undefined ? String(req.body.contactPerson).trim() : row.contact_person,
      contact_phone: req.body.contactPhone !== undefined ? String(req.body.contactPhone).trim() : row.contact_phone,
      sector: req.body.sector !== undefined ? String(req.body.sector).trim() : row.sector,
      account_manager: req.body.accountManager !== undefined ? String(req.body.accountManager).trim() : row.account_manager,
      payment_terms: req.body.paymentTerms !== undefined ? String(req.body.paymentTerms).trim() : row.payment_terms,
      credit_limit: req.body.creditLimit !== undefined ? String(req.body.creditLimit).trim() : row.credit_limit,
      invoice_email: req.body.invoiceEmail !== undefined ? String(req.body.invoiceEmail).trim() : row.invoice_email,
      po_required: req.body.poRequired !== undefined ? Boolean(req.body.poRequired) : row.po_required,
      status,
      internal: req.body.internal !== undefined ? Boolean(req.body.internal) : row.internal,
      compliance_status: row.compliance_status,
    };
    const docs = await loadClientDocuments(row.id);
    const adminForce = isOfficeAdmin(req.user);
    const complianceForce = canForceClientCompliance(req.user);
    if (status === 'active' && row.status !== 'active' && !adminForce) {
      assertClientActivation(next, docs);
    }
    const preferred = req.body.complianceStatus !== undefined && COMPLIANCE_STATUSES.has(req.body.complianceStatus)
      ? req.body.complianceStatus
      : row.compliance_status;
    // Admin/HR/recruiter can force verified (or other statuses) for hiring even if KYC is incomplete.
    // Other roles keep the automatic docs_pending / under_review / expired rules.
    if (complianceForce && req.body.complianceStatus !== undefined && COMPLIANCE_STATUSES.has(req.body.complianceStatus)) {
      next.compliance_status = req.body.complianceStatus;
    } else if (adminForce) {
      next.compliance_status = row.compliance_status;
    } else {
      next.compliance_status = computeComplianceStatus(next, docs, preferred);
    }
    const saved = await query(
      `UPDATE clients SET
         legal_name=$2, trade_licence=$3, trade_licence_expiry=$4, trn=$5, address=$6, registered_address=$7, billing_address=$8,
         owner_name=$9, owner_id_ref=$10, contact_person=$11, contact_phone=$12,
         sector=$13, account_manager=$14, payment_terms=$15, credit_limit=$16, invoice_email=$17, po_required=$18,
         status=$19, internal=$20, compliance_status=$21
       WHERE id=$1 RETURNING *`,
      [
        row.id,
        next.legal_name,
        next.trade_licence,
        next.trade_licence_expiry,
        next.trn,
        next.address,
        next.registered_address,
        next.billing_address,
        next.owner_name,
        next.owner_id_ref,
        next.contact_person,
        next.contact_phone,
        next.sector,
        next.account_manager,
        next.payment_terms,
        next.credit_limit,
        next.invoice_email,
        next.po_required,
        next.status,
        next.internal,
        next.compliance_status,
      ],
    );
    res.json(mapClient(saved.rows[0]));
  });

  app.get('/api/clients/:id/documents', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const found = await query('SELECT id FROM clients WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That client was not found.');
    const docs = await loadClientDocuments(req.params.id);
    res.json({ documents: docs.map(mapClientDocument) });
  });

  app.post('/api/clients/:id/documents', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite) throw new HttpError(403, 'You cannot upload client documents.');
    const found = await query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That client was not found.');
    const type = CLIENT_DOC_TYPES.has(req.body.type) ? req.body.type : 'other';
    const expiry = String(req.body.expiry || '').trim();
    if (expiry && expiry < isoDays(0)) {
      throw new HttpError(400, 'Document expiry cannot be in the past.');
    }
    const storedName = storeDocFile(req.body.fileName, req.body.fileData);
    if (!storedName && !req.body.fileName) throw new HttpError(400, 'Attach a document file.');
    const created = await query(
      `INSERT INTO client_documents (client_id, type, number, expiry, file_name, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [
        req.params.id,
        type,
        String(req.body.number || '').trim(),
        expiry,
        storedName || String(req.body.fileName || '').trim(),
        req.user.id || null,
      ],
    );
    const docs = await loadClientDocuments(req.params.id);
    const wasVerified = found.rows[0].compliance_status === 'verified';
    const preferred = wasVerified ? 'verified' : 'under_review';
    const compliance = computeComplianceStatus(found.rows[0], docs, preferred, { forcePreferred: wasVerified });
    await query('UPDATE clients SET compliance_status = $2 WHERE id = $1', [req.params.id, compliance]);
    res.status(201).json({ document: mapClientDocument(created.rows[0]), complianceStatus: compliance, documents: docs.map(mapClientDocument) });
  });

  app.get('/api/clients/:id/documents/:docId/file', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const found = await query(
      'SELECT * FROM client_documents WHERE id = $1 AND client_id = $2',
      [req.params.docId, req.params.id],
    );
    if (!found.rowCount || !found.rows[0].file_name) throw new HttpError(404, 'That file was not found.');
    const file = path.resolve(uploadDir, path.basename(found.rows[0].file_name));
    if (!file.startsWith(`${uploadDir}${path.sep}`) || !fs.existsSync(file)) throw new HttpError(404, 'That file was not found.');
    res.download(file, found.rows[0].file_name);
  });

  app.delete('/api/clients/:id/documents/:docId', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite) throw new HttpError(403, 'You cannot delete client documents.');
    const found = await query(
      'SELECT * FROM client_documents WHERE id = $1 AND client_id = $2',
      [req.params.docId, req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That document was not found.');
    if (found.rows[0].file_name) {
      const file = path.resolve(uploadDir, path.basename(found.rows[0].file_name));
      if (file.startsWith(`${uploadDir}${path.sep}`) && fs.existsSync(file)) fs.unlinkSync(file);
    }
    await query('DELETE FROM client_documents WHERE id = $1 AND client_id = $2', [req.params.docId, req.params.id]);
    const client = await query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    const docs = await loadClientDocuments(req.params.id);
    const wasVerified = client.rows[0].compliance_status === 'verified';
    const compliance = computeComplianceStatus(
      client.rows[0],
      docs,
      wasVerified ? 'verified' : 'under_review',
      { forcePreferred: wasVerified },
    );
    await query('UPDATE clients SET compliance_status = $2 WHERE id = $1', [req.params.id, compliance]);
    res.json({ ok: true, complianceStatus: compliance, documents: docs.map(mapClientDocument) });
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
    const site = mapSite(found.rows[0]);
    const today = dubaiDate();
    const placements = await query(
      `SELECT p.*, w.name AS worker_name, w.identity
       FROM placements p JOIN workers w ON w.id = p.worker_id
       WHERE p.site_id = $1 AND p.status = 'current'
       ORDER BY w.name, p.id`,
      [site.id],
    );
    const todayShifts = await query(
      `SELECT r.*, w.name AS worker_name
       FROM roster_shifts r
       LEFT JOIN workers w ON w.id = r.worker_id
       WHERE r.site_id = $1 AND r.work_date = $2
       ORDER BY r.start_time, r.id`,
      [site.id, today],
    );
    const crewMap = new Map();
    for (const row of placements.rows) {
      crewMap.set(row.worker_id, {
        workerId: row.worker_id,
        workerName: row.worker_name,
        trade: row.identity?.trade || '',
        source: 'placement',
        placementId: row.id,
      });
    }
    for (const row of todayShifts.rows) {
      if (!row.worker_id) continue;
      const existing = crewMap.get(row.worker_id);
      if (existing) {
        existing.source = existing.source === 'placement' ? 'placement+roster' : 'roster';
        existing.shift = `${row.start_time}–${row.end_time}`;
      } else {
        crewMap.set(row.worker_id, {
          workerId: row.worker_id,
          workerName: row.worker_name || 'Worker',
          trade: '',
          source: 'roster',
          shift: `${row.start_time}–${row.end_time}`,
        });
      }
    }
    res.json({
      ...site,
      crew: [...crewMap.values()],
      openShiftsToday: todayShifts.rows.filter((row) => !row.worker_id).length,
    });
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
      `SELECT ct.*, c.legal_name, c.compliance_status AS client_compliance_status, s.name AS primary_site_name
       FROM contracts ct
       JOIN clients c ON c.id = ct.client_id
       LEFT JOIN sites s ON s.id = ct.primary_site_id
       ORDER BY c.legal_name, ct.id DESC`,
    );
    res.json({ contracts: result.rows.map(mapContract) });
  });

  app.post('/api/contracts', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite) throw new HttpError(403, 'You cannot create a contract.');
    const clientId = Number(req.body.clientId);
    if (!clientId) throw new HttpError(400, 'Choose a client.');
    const client = await query('SELECT * FROM clients WHERE id = $1', [clientId]);
    if (!client.rowCount) throw new HttpError(404, 'That client was not found.');
    const type = ['hourly', 'fixed_monthly', 'project', 'recruitment', 'pro_fee'].includes(req.body.type) ? req.body.type : 'hourly';
    const status = ['draft', 'active', 'expired', 'terminated'].includes(req.body.status) ? req.body.status : 'draft';
    const adminOverride = Boolean(req.body.complianceOverride) && req.user.role === 'administrator';
    if (status === 'active') assertClientContractReady(client.rows[0], { adminOverride });
    const dates = resolveContractDates({
      startDate: req.body.startDate,
      endDate: req.body.endDate,
      durationDays: req.body.durationDays,
    });
    const reference = String(req.body.reference || '').trim() || await nextContractReference();
    const primarySiteId = req.body.primarySiteId ? Number(req.body.primarySiteId) : null;
    if (primarySiteId) {
      const site = await query('SELECT id FROM sites WHERE id = $1 AND client_id = $2', [primarySiteId, clientId]);
      if (!site.rowCount) throw new HttpError(400, 'Primary site must belong to this client.');
    }
    const jobOrderId = req.body.jobOrderId ? Number(req.body.jobOrderId) : null;
    if (jobOrderId) {
      const jo = await query(
        `SELECT id, client_id, contract_id FROM job_orders WHERE id = $1`,
        [jobOrderId],
      );
      if (!jo.rowCount) throw new HttpError(404, 'That job order was not found.');
      if (Number(jo.rows[0].client_id) !== clientId) {
        throw new HttpError(400, 'Job order belongs to a different client.');
      }
      if (jo.rows[0].contract_id) {
        throw new HttpError(400, 'That job order already has a contract.');
      }
    }
    const created = await query(
      `INSERT INTO contracts (
         client_id, type, start_date, end_date, timesheet_approval, reference, status, headcount, duration_days,
         primary_site_id, work_location_note, monthly_value, currency, payment_terms_override,
         client_signatory, egbe_signatory, renewal_notice_days
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [
        clientId,
        type,
        dates.startDate,
        dates.endDate,
        Boolean(req.body.timesheetApproval),
        reference,
        status,
        Number(req.body.headcount || 0),
        dates.durationDays,
        primarySiteId,
        String(req.body.workLocationNote || '').trim(),
        String(req.body.monthlyValue || '').trim(),
        String(req.body.currency || 'AED').trim() || 'AED',
        String(req.body.paymentTermsOverride || '').trim(),
        String(req.body.clientSignatory || '').trim() || String(client.rows[0].owner_name || '').trim(),
        String(req.body.egbeSignatory || '').trim(),
        Number(req.body.renewalNoticeDays || 90) || 90,
      ],
    );
    if (jobOrderId) {
      await query(`UPDATE job_orders SET contract_id = $2 WHERE id = $1 AND contract_id IS NULL`, [
        jobOrderId, created.rows[0].id,
      ]);
    }
    const full = await query(
      `SELECT ct.*, c.legal_name, c.compliance_status AS client_compliance_status, s.name AS primary_site_name
       FROM contracts ct
       JOIN clients c ON c.id = ct.client_id
       LEFT JOIN sites s ON s.id = ct.primary_site_id
       WHERE ct.id = $1`,
      [created.rows[0].id],
    );
    res.status(201).json({ ...mapContract(full.rows[0]), jobOrderId: jobOrderId || null });
  });

  app.get('/api/contracts/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const found = await query(
      `SELECT ct.*, c.legal_name, c.compliance_status AS client_compliance_status, s.name AS primary_site_name
       FROM contracts ct
       JOIN clients c ON c.id = ct.client_id
       LEFT JOIN sites s ON s.id = ct.primary_site_id
       WHERE ct.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That contract was not found.');
    const rates = await query('SELECT * FROM rate_cards WHERE contract_id = $1 ORDER BY effective_from DESC, id DESC', [req.params.id]);
    const supply = await query(
      `SELECT
         (SELECT COUNT(*)::int FROM job_orders jo WHERE jo.client_id = $1 AND jo.status = 'open') AS open_job_orders,
         (SELECT COUNT(*)::int FROM placements p WHERE p.client_id = $1 AND p.status = 'current') AS current_placements`,
      [found.rows[0].client_id],
    );
    const linkedJo = await query(
      `SELECT id, trade, status, headcount, day_count, start_date, client_bill_amount
       FROM job_orders WHERE contract_id = $1 ORDER BY id DESC LIMIT 1`,
      [req.params.id],
    );
    const sites = await query(
      'SELECT id, name FROM sites WHERE client_id = $1 ORDER BY name',
      [found.rows[0].client_id],
    );
    res.json({
      ...mapContract(found.rows[0]),
      rates: rates.rows.map(mapRate),
      openJobOrders: supply.rows[0].open_job_orders,
      currentPlacements: supply.rows[0].current_placements,
      sites: sites.rows,
      jobOrder: linkedJo.rowCount
        ? {
          id: linkedJo.rows[0].id,
          ref: `JO-${String(linkedJo.rows[0].id).padStart(5, '0')}`,
          trade: linkedJo.rows[0].trade || '',
          status: linkedJo.rows[0].status,
          headcount: linkedJo.rows[0].headcount,
          dayCount: Number(linkedJo.rows[0].day_count || 1),
          startDate: linkedJo.rows[0].start_date || '',
          clientBillAmount: linkedJo.rows[0].client_bill_amount || '',
        }
        : null,
    });
  });

  app.patch('/api/contracts/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite) throw new HttpError(403, 'You cannot edit this contract.');
    const found = await query('SELECT * FROM contracts WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That contract was not found.');
    const row = found.rows[0];
    const client = await query('SELECT * FROM clients WHERE id = $1', [row.client_id]);
    const type = req.body.type !== undefined
      ? (['hourly', 'fixed_monthly', 'project', 'recruitment', 'pro_fee'].includes(req.body.type) ? req.body.type : row.type)
      : row.type;
    const status = req.body.status !== undefined
      ? (['draft', 'active', 'expired', 'terminated'].includes(req.body.status) ? req.body.status : row.status)
      : (row.status || 'draft');
    const adminOverride = Boolean(req.body.complianceOverride) && req.user.role === 'administrator';
    if (status === 'active' && (row.status || 'draft') !== 'active') {
      assertClientContractReady(client.rows[0], { adminOverride });
    }
    const startDate = req.body.startDate !== undefined ? String(req.body.startDate).trim() : row.start_date;
    const durationInput = req.body.durationDays !== undefined ? Number(req.body.durationDays || 0) : Number(row.duration_days || 0);
    let endInput;
    if (req.body.endDate !== undefined) endInput = String(req.body.endDate).trim();
    else if (req.body.durationDays !== undefined || (req.body.startDate !== undefined && durationInput > 0)) endInput = '';
    else endInput = row.end_date;
    const dates = resolveContractDates({
      startDate,
      endDate: endInput,
      durationDays: durationInput,
    });
    let primarySiteId = req.body.primarySiteId !== undefined
      ? (req.body.primarySiteId ? Number(req.body.primarySiteId) : null)
      : row.primary_site_id;
    if (primarySiteId) {
      const site = await query('SELECT id FROM sites WHERE id = $1 AND client_id = $2', [primarySiteId, row.client_id]);
      if (!site.rowCount) throw new HttpError(400, 'Primary site must belong to this client.');
    }
    await query(
      `UPDATE contracts SET
         type=$2, start_date=$3, end_date=$4, timesheet_approval=$5, reference=$6, status=$7, headcount=$8, duration_days=$9,
         primary_site_id=$10, work_location_note=$11, monthly_value=$12, currency=$13, payment_terms_override=$14,
         client_signatory=$15, egbe_signatory=$16, renewal_notice_days=$17
       WHERE id=$1`,
      [
        row.id,
        type,
        dates.startDate,
        dates.endDate,
        req.body.timesheetApproval !== undefined ? Boolean(req.body.timesheetApproval) : row.timesheet_approval,
        req.body.reference !== undefined ? String(req.body.reference).trim() : (row.reference || ''),
        status,
        req.body.headcount !== undefined ? Number(req.body.headcount || 0) : Number(row.headcount || 0),
        dates.durationDays,
        primarySiteId,
        req.body.workLocationNote !== undefined ? String(req.body.workLocationNote).trim() : (row.work_location_note || ''),
        req.body.monthlyValue !== undefined ? String(req.body.monthlyValue).trim() : (row.monthly_value || ''),
        req.body.currency !== undefined ? (String(req.body.currency).trim() || 'AED') : (row.currency || 'AED'),
        req.body.paymentTermsOverride !== undefined ? String(req.body.paymentTermsOverride).trim() : (row.payment_terms_override || ''),
        req.body.clientSignatory !== undefined ? String(req.body.clientSignatory).trim() : (row.client_signatory || ''),
        req.body.egbeSignatory !== undefined ? String(req.body.egbeSignatory).trim() : (row.egbe_signatory || ''),
        req.body.renewalNoticeDays !== undefined ? (Number(req.body.renewalNoticeDays) || 90) : (Number(row.renewal_notice_days || 90) || 90),
      ],
    );
    const full = await query(
      `SELECT ct.*, c.legal_name, c.compliance_status AS client_compliance_status, s.name AS primary_site_name
       FROM contracts ct
       JOIN clients c ON c.id = ct.client_id
       LEFT JOIN sites s ON s.id = ct.primary_site_id
       WHERE ct.id = $1`,
      [row.id],
    );
    res.json(mapContract(full.rows[0]));
  });

  app.delete('/api/contracts/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite) throw new HttpError(403, 'You cannot delete this contract.');
    const found = await query('SELECT * FROM contracts WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That contract was not found.');
    const billed = await query(
      `SELECT i.number FROM timesheet_lines tl JOIN invoices i ON i.id = tl.billed_invoice_id
       WHERE tl.contract_id = $1 LIMIT 1`,
      [found.rows[0].id],
    );
    if (billed.rowCount) {
      throw new HttpError(400, `Hours under this contract are already billed on invoice ${billed.rows[0].number}. Set the contract to ended instead of deleting it.`);
    }
    await query('UPDATE job_orders SET contract_id = NULL WHERE contract_id = $1', [found.rows[0].id]);
    await query('DELETE FROM contracts WHERE id = $1', [found.rows[0].id]);
    await writeAudit({
      actorId: req.user.id, action: 'contract.delete', entityType: 'contract', entityId: found.rows[0].id,
      before: { clientId: found.rows[0].client_id, reference: found.rows[0].reference },
    });
    res.json({ ok: true });
  });

  app.get('/api/contracts/:id/pdf', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const found = await query(
      `SELECT ct.*, c.legal_name, c.trn, c.trade_licence, c.trade_licence_expiry, c.address, c.registered_address,
              c.billing_address, c.owner_name, c.payment_terms, c.compliance_status AS client_compliance_status,
              s.name AS primary_site_name
       FROM contracts ct
       JOIN clients c ON c.id = ct.client_id
       LEFT JOIN sites s ON s.id = ct.primary_site_id
       WHERE ct.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That contract was not found.');
    const rates = await query(
      'SELECT * FROM rate_cards WHERE contract_id = $1 ORDER BY effective_from DESC, id DESC',
      [req.params.id],
    );
    const row = found.rows[0];
    const settings = await getSettings();
    const buffer = await buildContractPdf({
      contract: mapContract(row),
      client: mapClient({
        ...row,
        id: row.client_id,
        compliance_status: row.client_compliance_status,
      }),
      company: companyFromSettings(settings),
      rates: rates.rows.map(mapRate),
    });
    const download = String(req.query.download || '') === '1' || String(req.query.disposition || '') === 'attachment';
    const filename = `${row.reference || `contract-${row.id}`}.pdf`.replace(/[^\w.-]+/g, '_');
    sendPdf(res, buffer, { filename, download });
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
         pay_normal, pay_ot, pay_night, pay_holiday, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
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
        req.user.id,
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

  function dateRangeInclusive(from, to) {
    const start = String(from || '').trim();
    const end = String(to || start).trim() || start;
    if (!start) return [];
    if (end < start) throw new HttpError(400, 'End date must be on or after the start date.');
    const dates = [];
    const cursor = new Date(`${start}T12:00:00`);
    const last = new Date(`${end}T12:00:00`);
    let guard = 0;
    while (cursor <= last && guard < 62) {
      const month = String(cursor.getMonth() + 1).padStart(2, '0');
      const d = String(cursor.getDate()).padStart(2, '0');
      dates.push(`${cursor.getFullYear()}-${month}-${d}`);
      cursor.setDate(cursor.getDate() + 1);
      guard += 1;
    }
    if (guard >= 62) throw new HttpError(400, 'Shift range cannot exceed 62 days.');
    return dates;
  }

  function shiftStamp(workDate, hhmm) {
    const time = /^\d{2}:\d{2}$/.test(String(hhmm || '')) ? hhmm : '08:00';
    return new Date(`${workDate}T${time}:00+04:00`);
  }

  /** Shifts assigned to the worker for a day (pending or accepted — not rejected/open). */
  async function assignedShiftsForDay(workerId, workDate) {
    const result = await query(
      `SELECT r.*, s.name AS site_name, s.lat, s.lng, s.radius_m, s.outside_fence, c.legal_name AS client_name
       FROM roster_shifts r
       JOIN sites s ON s.id = r.site_id
       JOIN clients c ON c.id = s.client_id
       WHERE r.worker_id = $1
         AND r.work_date = $2
         AND COALESCE(r.assignment_status, 'accepted') IN ('pending', 'accepted')
       ORDER BY r.start_time, r.id`,
      [workerId, workDate],
    );
    return result.rows;
  }

  function mapAssignedClockSites(rows) {
    return rows.map((row) => ({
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
      assignmentStatus: row.assignment_status || 'accepted',
      attendanceRequired: true,
    }));
  }

  async function ensureAcceptedShiftAttendance(shift, actorId) {
    if (!shift?.worker_id || !shift.site_id || !shift.work_date) return;
    // Future / same-day accepts stay unmarked until the worker clocks in.
    // Only backfill when accepting a past shift after the day already passed.
    const today = dubaiDate();
    if (String(shift.work_date) >= today) return;
    const existing = await query(
      `SELECT kind FROM punches
       WHERE worker_id = $1 AND site_id = $2 AND work_date = $3 AND status = 'accepted'`,
      [shift.worker_id, shift.site_id, shift.work_date],
    );
    const kinds = new Set(existing.rows.map((row) => row.kind));
    if (!kinds.has('in')) {
      await query(
        `INSERT INTO punches (
           worker_id, site_id, punched_at, kind, source, face_result, exception, exception_reason, status, work_date, decided_by
         ) VALUES ($1,$2,$3,'in','roster','skipped', false, 'Shift accepted', 'accepted', $4, $5)`,
        [shift.worker_id, shift.site_id, shiftStamp(shift.work_date, shift.start_time).toISOString(), shift.work_date, actorId || null],
      );
    }
    if (!kinds.has('out')) {
      await query(
        `INSERT INTO punches (
           worker_id, site_id, punched_at, kind, source, face_result, exception, exception_reason, status, work_date, decided_by
         ) VALUES ($1,$2,$3,'out','roster','skipped', false, 'Shift accepted', 'accepted', $4, $5)`,
        [shift.worker_id, shift.site_id, shiftStamp(shift.work_date, shift.end_time).toISOString(), shift.work_date, actorId || null],
      );
    }
    await rebuildTimesheetLine(shift.worker_id, shift.site_id, shift.work_date);
  }

  async function assertRosterAssign(req, site, workerId, workDate, startTime = '08:00', endTime = '17:00') {
    if (!workerId) return { warnings: [] };
    const found = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (!found.rowCount) throw new HttpError(400, 'That worker was not found.');
    const [worker] = await attachSteps([mapWorker(found.rows[0])]);
    const warnings = [];
    const ready = readinessOf(worker);
    if (ready.status === 'blocked' || !readyAllowed(worker)) {
      throw new HttpError(
        400,
        `Cannot assign this worker until onboarding is ready: ${(ready.reasons.length ? ready.reasons : ['Incomplete checklist or documents']).join('; ')}`,
      );
    }
    const skip = new Set(hireTypes[worker.hireType]?.skipExpiry || []);
    const imm = worker.immigration || {};
    if (!skip.has('visa') && imm.visaExpiry && imm.visaExpiry < workDate) warnings.push('Visa does not cover this shift date.');
    if (!skip.has('eid') && imm.eidExpiry && imm.eidExpiry < workDate) warnings.push('Emirates ID does not cover this shift date.');
    if (!skip.has('permit') && imm.permitExpiry && imm.permitExpiry < workDate) warnings.push('Work permit does not cover this shift date.');
    if (worker.identity.relationship === 'supplied' && site.internal) {
      throw new HttpError(400, 'A supplied worker is rostered to a client site.');
    }
    if (site.clientStatus === 'credit_stop' && req.user.role !== 'administrator') {
      throw new HttpError(400, 'This client is on credit stop.');
    }
    const settings = await getSettings();
    if ((site.indoorOutdoor || site.indoor_outdoor) === 'outdoor' && isSummerMidday(workDate, startTime, endTime, settings)) {
      throw new HttpError(400, 'Outdoor shifts are blocked in the summer midday window.');
    }
    const leaveHit = await query(
      `SELECT id FROM leave_requests
       WHERE worker_id = $1 AND status = 'approved' AND start_date <= $2 AND end_date >= $2`,
      [workerId, workDate],
    );
    if (leaveHit.rowCount) throw new HttpError(400, 'This worker has approved leave on that date.');
    const sameDay = await query(
      `SELECT start_time, end_time FROM roster_shifts WHERE worker_id = $1 AND work_date = $2`,
      [workerId, workDate],
    );
    if (sameDay.rowCount) {
      throw new HttpError(400, 'This worker is already booked on that day (double booking blocked).');
    }
    const dayHours = sameDay.rows.reduce((sum, row) => sum + shiftHours(row.start_time, row.end_time), 0) + shiftHours(startTime, endTime);
    if (dayHours > Number(settings.dayFlagHours || 10)) {
      throw new HttpError(400, `Day would exceed ${settings.dayFlagHours || 10} hours.`);
    }
    const ot = Math.max(0, dayHours - Number(settings.standardDayHours || 8));
    if (ot > Number(settings.otFlagHours || 2)) {
      throw new HttpError(400, `Day would exceed ${settings.otFlagHours || 2} overtime hours.`);
    }
    if (String(worker.contract?.workModel || '').includes('part') && Number(worker.contract?.hoursWeek || 0) > 0) {
      const weekStart = mondayOf(workDate);
      const dates = weekDates(weekStart);
      const weekShifts = await query(
        `SELECT start_time, end_time FROM roster_shifts WHERE worker_id = $1 AND work_date IN (${inPlaceholders(dates.length, 2)})`,
        [workerId, ...dates],
      );
      const weekHours = weekShifts.rows.reduce((sum, row) => sum + shiftHours(row.start_time, row.end_time), 0) + shiftHours(startTime, endTime);
      if (weekHours > Number(worker.contract.hoursWeek)) {
        warnings.push('Part-time contracted weekly hours would be exceeded.');
      }
    }
    return { worker, warnings };
  }

  function monthDates(monthKey) {
    const [year, mon] = String(monthKey || '').split('-').map(Number);
    if (!year || !mon) return [];
    const last = new Date(year, mon, 0).getDate();
    const dates = [];
    for (let d = 1; d <= last; d += 1) {
      dates.push(`${year}-${String(mon).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    return dates;
  }

  function yearMonthKeys(year) {
    const y = Number(year) || new Date().getFullYear();
    return Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
  }

  app.get('/api/roster', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.roster) throw new HttpError(403, 'You do not have access to this screen.');
    const grain = ['day', 'week', 'month', 'year'].includes(String(req.query.grain || ''))
      ? String(req.query.grain)
      : 'week';
    let anchor = '';
    let dates = [];
    let periodKey = '';
    let shiftFrom = '';
    let shiftTo = '';
    if (grain === 'day') {
      anchor = String(req.query.day || req.query.week || isoDays(0)).slice(0, 10);
      dates = [anchor];
      periodKey = anchor;
      shiftFrom = anchor;
      shiftTo = anchor;
    } else if (grain === 'month') {
      const month = String(req.query.month || req.query.week || '').slice(0, 7)
        || (() => {
          const now = new Date();
          return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        })();
      dates = monthDates(month);
      anchor = dates[0] || `${month}-01`;
      periodKey = month;
      shiftFrom = dates[0];
      shiftTo = dates[dates.length - 1];
    } else if (grain === 'year') {
      const year = String(req.query.year || req.query.week || new Date().getFullYear()).slice(0, 4);
      dates = yearMonthKeys(year);
      anchor = `${year}-01-01`;
      periodKey = year;
      shiftFrom = `${year}-01-01`;
      shiftTo = `${year}-12-31`;
    } else {
      anchor = mondayOf(req.query.week);
      dates = weekDates(anchor);
      periodKey = anchor;
      shiftFrom = dates[0];
      shiftTo = dates[dates.length - 1];
    }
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
         WHERE r.site_id = $1 AND r.work_date >= $2 AND r.work_date <= $3
         ORDER BY r.work_date, r.start_time, r.id`,
        [siteId, shiftFrom, shiftTo],
      )
      : { rows: [] };
    const workers = (await visibleWorkerRows(req.user, { light: true, withSteps: true })).map((worker) => ({
      id: worker.id,
      name: worker.name,
      readiness: readinessOf(worker).status,
      relationship: worker.identity.relationship,
    }));
    res.json({
      grain,
      week: grain === 'week' ? anchor : mondayOf(anchor),
      anchor,
      periodKey,
      dates,
      sites,
      siteId,
      shifts: shifts.rows.map((row) => mapRosterShift(row)),
      workers,
    });
  });

  async function syncShiftPayLedger(shift, createdBy) {
    const workerId = shift.worker_id;
    const payAmount = money(shift.pay_amount);
    const status = shift.assignment_status || (workerId ? 'pending' : 'open');
    if (!workerId || payAmount <= 0 || status !== 'accepted') {
      if (shift.id && workerId) {
        await removeLedgerRef('worker', workerId, 'shift_pay', 'roster_shift', shift.id).catch(() => {});
        await removeLedgerRef('worker', workerId, 'shift_payment', 'roster_shift_pay', shift.id).catch(() => {});
      }
      return;
    }
    const workerRow = await query('SELECT pay FROM workers WHERE id = $1', [workerId]);
    const pay = workerRow.rows[0]?.pay || {};
    const hasBasic = money(pay.basic) > 0;
    const period = String(shift.work_date || '').slice(0, 7);
    await postLedgerEntry({
      partyType: 'worker',
      partyId: workerId,
      kind: 'shift_pay',
      direction: 'credit',
      amount: payAmount,
      refType: 'roster_shift',
      refId: shift.id,
      period,
      note: hasBasic
        ? `Shift ${shift.work_date} · added to pay`
        : `Shift ${shift.work_date} pay`,
      createdBy,
      upsert: true,
    });
    const paid = money(shift.paid_amount);
    if (paid > 0) {
      await postLedgerEntry({
        partyType: 'worker',
        partyId: workerId,
        kind: 'shift_payment',
        direction: 'debit',
        amount: paid,
        refType: 'roster_shift_pay',
        refId: shift.id,
        period,
        note: shift.pay_note
          || (hasBasic
            ? `Shift payment ${shift.work_date} · deducted from pay`
            : `Shift payment ${shift.work_date}`),
        createdBy,
        entryDate: shift.paid_at,
        upsert: true,
      });
      await query(
        `UPDATE ledger_entries SET settled_amount = LEAST(CAST(amount AS numeric), $2)::text
         WHERE party_type = 'worker' AND party_id = $1 AND kind = 'shift_pay'
           AND ref_type = 'roster_shift' AND ref_id = $3`,
        [workerId, moneyText(paid), String(shift.id)],
      ).catch(() => {});
    }
  }

  app.post('/api/roster', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.roster) throw new HttpError(403, 'You cannot edit the roster.');
    const siteId = Number(req.body.siteId);
    const startDate = String(req.body.startDate || req.body.workDate || '').trim();
    const endDate = String(req.body.endDate || startDate).trim();
    const dates = dateRangeInclusive(startDate, endDate);
    if (!siteId || !dates.length) throw new HttpError(400, 'Choose a site and a date range.');
    const siteFound = await query(
      `SELECT s.*, c.legal_name, c.status AS client_status, c.internal
       FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.id = $1`,
      [siteId],
    );
    if (!siteFound.rowCount) throw new HttpError(404, 'That site was not found.');
    const site = { ...mapSite(siteFound.rows[0]), internal: Boolean(siteFound.rows[0].internal) };
    if (isScoped(req.user) && !siteAllowed(site.name, req.user.sites)) throw new HttpError(403, 'You cannot roster this site.');
    const workerId = req.body.workerId ? Number(req.body.workerId) : null;
    const startTime = String(req.body.startTime || '08:00');
    const endTime = String(req.body.endTime || '17:00');
    const payAmount = req.body.payAmount !== undefined && req.body.payAmount !== ''
      ? moneyText(money(req.body.payAmount))
      : null;
    const notes = String(req.body.notes || '').trim();
    const assignmentStatus = workerId ? 'pending' : 'open';
    const createdRows = [];
    let warnings = [];
    let workerName = '';
    for (const workDate of dates) {
      const check = await assertRosterAssign(req, site, workerId, workDate, startTime, endTime);
      warnings = [...new Set([...(warnings || []), ...(check.warnings || [])])];
      workerName = check.worker?.name || workerName;
      const created = await query(
        `INSERT INTO roster_shifts (
           site_id, work_date, start_time, end_time, worker_id, notes, created_by, pay_amount, assignment_status, reject_reason
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'') RETURNING *`,
        [siteId, workDate, startTime, endTime, workerId, notes, req.user.id, payAmount, assignmentStatus],
      );
      createdRows.push(created.rows[0]);
    }
    if (workerId) {
      const rangeLabel = dates.length === 1 ? dates[0] : `${dates[0]} → ${dates[dates.length - 1]}`;
      notifyWorkerUsers(workerId, {
        title: 'Shift assigned — please accept or reject',
        body: `${site.clientName || siteFound.rows[0].legal_name} · ${site.name} · ${rangeLabel}, ${startTime}–${endTime}${payAmount ? ` · AED ${payAmount}/day` : ''}`,
        link: '/me/shifts',
        kind: 'roster',
      }).catch(() => {});
    }
    const mapped = createdRows.map((row) => ({
      ...mapRosterShift({ ...row, worker_name: workerName }),
      warnings,
    }));
    await writeAudit({
      actorId: req.user.id, action: 'roster.create', entityType: 'roster_shift',
      entityId: createdRows.map((row) => row.id).join(','),
      after: { siteId, dates, workerId, startTime, endTime, count: createdRows.length },
    });
    res.status(201).json(mapped.length === 1 ? mapped[0] : { shifts: mapped, warnings, count: mapped.length });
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
    const startTime = req.body.startTime !== undefined ? String(req.body.startTime) : row.start_time;
    const endTime = req.body.endTime !== undefined ? String(req.body.endTime) : row.end_time;
    const payAmount = req.body.payAmount !== undefined
      ? (req.body.payAmount === '' || req.body.payAmount == null ? null : moneyText(money(req.body.payAmount)))
      : row.pay_amount;
    const check = await assertRosterAssign(req, site, workerId, workDate, startTime, endTime);
    const workerChanged = workerId !== row.worker_id;
    let assignmentStatus = row.assignment_status || 'open';
    let rejectReason = row.reject_reason || '';
    if (!workerId) {
      assignmentStatus = 'open';
      rejectReason = '';
    } else if (workerChanged || req.body.reassign) {
      assignmentStatus = 'pending';
      rejectReason = '';
    } else if (req.body.assignmentStatus) {
      assignmentStatus = String(req.body.assignmentStatus);
    }
    const updated = await query(
      `UPDATE roster_shifts
       SET work_date=$2, start_time=$3, end_time=$4, worker_id=$5, notes=$6, pay_amount=$7,
           assignment_status=$8, reject_reason=$9
       WHERE id=$1 RETURNING *`,
      [
        row.id,
        workDate,
        startTime,
        endTime,
        workerId,
        req.body.notes !== undefined ? String(req.body.notes).trim() : row.notes,
        payAmount,
        assignmentStatus,
        rejectReason,
      ],
    );
    if (workerId && (workerChanged || req.body.reassign)) {
      notifyWorkerUsers(workerId, {
        title: 'Shift assigned — please accept or reject',
        body: `${site.clientName || siteFound.rows[0].legal_name} · ${site.name} on ${workDate}, ${startTime}–${endTime}${payAmount ? ` · AED ${payAmount}/day` : ''}`,
        link: '/me/shifts',
        kind: 'roster',
      }).catch(() => {});
    }
    if (row.worker_id && row.worker_id !== workerId) {
      await removeLedgerRef('worker', row.worker_id, 'shift_pay', 'roster_shift', row.id);
      await removeLedgerRef('worker', row.worker_id, 'shift_payment', 'roster_shift_pay', row.id);
    }
    if (assignmentStatus === 'accepted' && workerId) {
      await syncShiftPayLedger(updated.rows[0], req.user.id);
    } else if (!workerId || assignmentStatus !== 'accepted') {
      await removeLedgerRef('worker', workerId || row.worker_id || 0, 'shift_pay', 'roster_shift', row.id).catch(() => {});
    }
    await writeAudit({
      actorId: req.user.id, action: 'roster.update', entityType: 'roster_shift', entityId: row.id,
      before: { workerId: row.worker_id, workDate: row.work_date, assignmentStatus: row.assignment_status },
      after: {
        workerId, workDate, assignmentStatus,
        startTime, endTime,
      },
    });
    res.json({
      ...mapRosterShift({ ...updated.rows[0], worker_name: check.worker?.name || '' }),
      warnings: check.warnings || [],
    });
  });

  app.post('/api/roster/:id/pay', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.roster && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot record shift pay.');
    }
    const found = await query('SELECT * FROM roster_shifts WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That shift was not found.');
    const row = found.rows[0];
    if (!row.worker_id) throw new HttpError(400, 'Assign a worker before recording pay.');
    if (!row.pay_amount || money(row.pay_amount) <= 0) {
      throw new HttpError(400, 'Set an optional shift pay amount first.');
    }
    const add = money(req.body.amount);
    if (add <= 0) throw new HttpError(400, 'Enter the amount paid.');
    const nextPaid = money(row.paid_amount) + add;
    if (nextPaid > money(row.pay_amount) + 0.009) {
      throw new HttpError(400, 'Paid amount cannot exceed the shift pay.');
    }
    const updated = await query(
      `UPDATE roster_shifts SET paid_amount=$2, paid_at=now(), pay_note=$3 WHERE id=$1 RETURNING *`,
      [row.id, moneyText(nextPaid), String(req.body.note || row.pay_note || '').trim()],
    );
    await syncShiftPayLedger(updated.rows[0], req.user.id);
    res.json({
      id: updated.rows[0].id,
      payAmount: updated.rows[0].pay_amount || '',
      paidAmount: updated.rows[0].paid_amount || '0',
      paidAt: updated.rows[0].paid_at,
      payNote: updated.rows[0].pay_note || '',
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
    if (found.rows[0].worker_id) {
      await removeLedgerRef('worker', found.rows[0].worker_id, 'shift_pay', 'roster_shift', found.rows[0].id);
      await removeLedgerRef('worker', found.rows[0].worker_id, 'shift_payment', 'roster_shift_pay', found.rows[0].id);
    }
    await query('DELETE FROM roster_shifts WHERE id = $1', [req.params.id]);
    await writeAudit({
      actorId: req.user.id, action: 'roster.delete', entityType: 'roster_shift', entityId: found.rows[0].id,
      before: { workerId: found.rows[0].worker_id, workDate: found.rows[0].work_date },
    });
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

  function mapMyShift(row) {
    return {
      ...mapRosterShift(row),
      siteName: row.site_name || '',
      clientName: row.client_name || '',
      siteAddress: row.site_address || '',
      siteLat: row.site_lat != null ? Number(row.site_lat) : null,
      siteLng: row.site_lng != null ? Number(row.site_lng) : null,
      siteRadiusM: row.site_radius_m != null ? Number(row.site_radius_m) : 150,
      siteSupervisor: row.site_supervisor || '',
      siteInduction: row.site_induction || '',
      indoorOutdoor: row.indoor_outdoor || '',
    };
  }

  const myShiftSelect = `SELECT r.*,
       s.name AS site_name, s.address AS site_address, s.lat AS site_lat, s.lng AS site_lng,
       s.radius_m AS site_radius_m, s.supervisor_name AS site_supervisor,
       s.induction_note AS site_induction, s.indoor_outdoor,
       c.legal_name AS client_name
     FROM roster_shifts r
     JOIN sites s ON s.id = r.site_id
     JOIN clients c ON c.id = s.client_id`;

  app.get('/api/me/shifts', async (req, res) => {
    const worker = await ownWorker(req.user);
    const scoped = scheduleRange(req.query);
    const pendingOnly = String(req.query.pending || '') === '1';
    const result = await query(
      pendingOnly
        ? `${myShiftSelect}
           WHERE r.worker_id = $1 AND r.assignment_status = 'pending'
           ORDER BY r.work_date, r.start_time`
        : `${myShiftSelect}
           WHERE r.worker_id = $1 AND r.work_date IN (${inPlaceholders(scoped.dates.length, 2)})
           ORDER BY r.work_date, r.start_time`,
      pendingOnly ? [worker.id] : [worker.id, ...scoped.dates],
    );
    res.json({
      range: scoped.range,
      anchor: scoped.anchor,
      week: scoped.range === 'week' ? scoped.anchor : mondayOf(scoped.from),
      dates: scoped.dates,
      shifts: result.rows.map((row) => mapMyShift(row)),
    });
  });

  app.get('/api/me/shifts/:id', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query(
      `${myShiftSelect}
       WHERE r.id = $1 AND r.worker_id = $2`,
      [req.params.id, worker.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That shift was not found.');
    res.json(mapMyShift(found.rows[0]));
  });

  app.post('/api/me/shifts/:id/respond', async (req, res) => {
    const worker = await ownWorker(req.user);
    const decision = req.body.decision === 'rejected' ? 'rejected' : 'accepted';
    const reason = String(req.body.reason || '').trim();
    if (decision === 'rejected' && !reason) throw new HttpError(400, 'Enter a reason for rejecting the shift.');
    const found = await query(
      `${myShiftSelect}
       WHERE r.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That shift was not found.');
    const row = found.rows[0];
    if (Number(row.worker_id) !== Number(worker.id)) throw new HttpError(403, 'This shift is not assigned to you.');
    if (row.assignment_status !== 'pending') throw new HttpError(400, 'This shift was already answered.');
    const updated = await query(
      `UPDATE roster_shifts
       SET assignment_status = $2, reject_reason = $3
       WHERE id = $1 RETURNING *`,
      [row.id, decision, decision === 'rejected' ? reason : ''],
    );
    if (decision === 'accepted') {
      await ensureAcceptedShiftAttendance(updated.rows[0], req.user.id);
      await syncShiftPayLedger(updated.rows[0], req.user.id);
    }
    if (decision === 'rejected') {
      if (row.created_by) {
        await createNotification(row.created_by, {
          title: 'Shift rejected',
          body: `${worker.name} rejected ${row.work_date} at ${row.site_name}: ${reason}`,
          link: '/hr/board',
          kind: 'roster',
        });
      } else {
        await notifyOfficeCap('roster', {
          title: 'Shift rejected',
          body: `${worker.name} rejected ${row.work_date} at ${row.site_name}: ${reason}`,
          link: '/hr/board',
          kind: 'roster',
        });
      }
    }
    res.json(mapMyShift({ ...row, ...updated.rows[0], worker_name: worker.name }));
  });

  app.get('/api/workers/:id/shifts', async (req, res) => {
    requirePortal(req.user);
    await findWorker(req.user, req.params.id);
    const month = String(req.query.month || '').trim().slice(0, 7);
    const from = String(req.query.from || '').trim().slice(0, 10);
    const to = String(req.query.to || '').trim().slice(0, 10);
    let sql = `SELECT r.*, s.name AS site_name, c.legal_name AS client_name
       FROM roster_shifts r
       JOIN sites s ON s.id = r.site_id
       JOIN clients c ON c.id = s.client_id
       WHERE r.worker_id = $1`;
    const params = [req.params.id];
    if (/^\d{4}-\d{2}$/.test(month)) {
      const dates = monthDates(month);
      params.push(dates[0], dates[dates.length - 1]);
      sql += ` AND r.work_date >= $2 AND r.work_date <= $3`;
    } else if (from && to) {
      params.push(from, to);
      sql += ` AND r.work_date >= $2 AND r.work_date <= $3`;
    }
    sql += ` ORDER BY r.work_date ASC, r.start_time ASC`;
    if (!month && !(from && to)) sql += ' LIMIT 120';
    const result = await query(sql, params);
    res.json({
      month: month || null,
      from: from || null,
      to: to || null,
      shifts: result.rows.map((row) => ({
        ...mapRosterShift(row),
        siteName: row.site_name,
        clientName: row.client_name,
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
    if (!req.user.caps.workerEditIdentity && !req.user.caps.attendance && !req.user.caps.staffManage) {
      throw new HttpError(403, 'You do not have access to face photos.');
    }
    const found = await query('SELECT face_photo FROM workers WHERE id = $1', [req.params.id]);
    if (!found.rowCount || !found.rows[0].face_photo) throw new HttpError(404, 'No face photo.');
    const file = path.resolve(uploadDir, path.basename(found.rows[0].face_photo));
    if (!fs.existsSync(file)) throw new HttpError(404, 'No face photo.');
    const ext = path.extname(file).toLowerCase();
    const type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.type(type);
    res.sendFile(file);
  });

  app.get('/api/attendance', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance) throw new HttpError(403, 'You do not have access to this screen.');
    await autoCloseStaleSignIns();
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

  app.get('/api/attendance/calendar', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance) throw new HttpError(403, 'You do not have access to this screen.');
    await autoCloseStaleSignIns();
    const raw = String(req.query.month || '').trim();
    const now = new Date();
    const month = /^\d{4}-\d{2}$/.test(raw)
      ? raw
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [year, mon] = month.split('-').map(Number);
    const daysInMonth = new Date(year, mon, 0).getDate();
    const from = `${month}-01`;
    const to = `${month}-${String(daysInMonth).padStart(2, '0')}`;
    const siteId = req.query.siteId ? Number(req.query.siteId) : null;

    const workersResult = await query(
      `SELECT id, name, identity->>'relationship' AS relationship FROM workers ORDER BY name`,
    );
    let workers = workersResult.rows.map((row) => ({
      id: row.id,
      name: row.name,
      relationship: row.relationship || '',
    }));

    const punchParams = [from, to];
    let punchSite = '';
    if (siteId) {
      punchParams.push(siteId);
      punchSite = ` AND site_id = $${punchParams.length}`;
    }
    const punches = await query(
      `SELECT worker_id, work_date FROM punches
       WHERE work_date >= $1 AND work_date <= $2
         AND kind = 'in' AND status = 'accepted'${punchSite}`,
      punchParams,
    );
    const lineParams = [from, to];
    let lineSite = '';
    if (siteId) {
      lineParams.push(siteId);
      lineSite = ` AND site_id = $${lineParams.length}`;
    }
    const lines = await query(
      `SELECT worker_id, work_date FROM timesheet_lines
       WHERE work_date >= $1 AND work_date <= $2
         AND status IN ('approved', 'locked', 'draft')${lineSite}`,
      lineParams,
    );
    const rosterParams = [from, to];
    let rosterSite = '';
    if (siteId) {
      rosterParams.push(siteId);
      rosterSite = ` AND site_id = $${rosterParams.length}`;
    }
    const roster = await query(
      `SELECT worker_id, work_date FROM roster_shifts
       WHERE work_date >= $1 AND work_date <= $2
         AND worker_id IS NOT NULL
         AND COALESCE(assignment_status, 'accepted') IN ('pending', 'accepted')${rosterSite}`,
      rosterParams,
    );
    // Leave is worker-level (not site-scoped).
    const leaveRows = await query(
      `SELECT worker_id, start_date, end_date FROM leave_requests
       WHERE status = 'approved' AND start_date <= $2 AND end_date >= $1`,
      [from, to],
    );

    const presentByWorker = new Map();
    const rosteredByWorker = new Map();
    const leaveByWorker = new Map();
    function addMark(map, workerId, date) {
      if (!map.has(workerId)) map.set(workerId, new Set());
      map.get(workerId).add(date);
    }
    for (const row of punches.rows) addMark(presentByWorker, row.worker_id, row.work_date);
    for (const row of lines.rows) addMark(presentByWorker, row.worker_id, row.work_date);
    for (const row of roster.rows) addMark(rosteredByWorker, row.worker_id, row.work_date);
    for (const row of leaveRows.rows) {
      const cursor = new Date(`${row.start_date}T12:00:00`);
      const last = new Date(`${row.end_date}T12:00:00`);
      let guard = 0;
      while (cursor <= last && guard < 62) {
        const stamp = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
        if (stamp >= from && stamp <= to) addMark(leaveByWorker, row.worker_id, stamp);
        cursor.setDate(cursor.getDate() + 1);
        guard += 1;
      }
    }

    const dates = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      dates.push(`${month}-${String(day).padStart(2, '0')}`);
    }
    const today = dubaiDate();

    const sites = (await query(
      `SELECT s.*, c.legal_name FROM sites s JOIN clients c ON c.id = s.client_id ORDER BY c.legal_name, s.name`,
    )).rows.map(mapSite);

    const filteredSites = isScoped(req.user)
      ? sites.filter((site) => siteAllowed(site.name, req.user.sites))
      : sites;

    workers = workers.map((worker) => {
      const present = presentByWorker.get(worker.id) || new Set();
      const rostered = rosteredByWorker.get(worker.id) || new Set();
      const onLeave = leaveByWorker.get(worker.id) || new Set();
      const marks = {};
      let presentCount = 0;
      let absentCount = 0;
      let leaveCount = 0;
      for (const date of dates) {
        let mark = '';
        if (onLeave.has(date)) {
          mark = 'L';
          leaveCount += 1;
        } else if (present.has(date)) {
          mark = 'P';
          presentCount += 1;
        } else if (rostered.has(date) && date < today) {
          // Past rostered day with no attendance (and not leave) = absent.
          mark = 'A';
          absentCount += 1;
        }
        marks[date] = mark;
      }
      return { ...worker, marks, presentCount, absentCount, leaveCount };
    });

    res.json({
      month,
      dates,
      workers,
      sites: filteredSites,
      summary: {
        workers: workers.length,
        presentDays: workers.reduce((sum, w) => sum + w.presentCount, 0),
        absentDays: workers.reduce((sum, w) => sum + w.absentCount, 0),
        leaveDays: workers.reduce((sum, w) => sum + (w.leaveCount || 0), 0),
      },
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
    if (kind === 'in') {
      const alreadyIn = await query(
        `SELECT id FROM punches
         WHERE worker_id = $1 AND work_date = $2 AND kind = 'in' AND status IN ('accepted', 'pending')
         LIMIT 1`,
        [workerId, workDate],
      );
      if (alreadyIn.rowCount) {
        throw new HttpError(400, 'This worker already has an In punch for that date.');
      }
    } else {
      const openIn = await query(
        `SELECT id FROM punches
         WHERE worker_id = $1 AND work_date = $2 AND kind = 'in' AND status IN ('accepted', 'pending')
         LIMIT 1`,
        [workerId, workDate],
      );
      if (!openIn.rowCount) {
        throw new HttpError(400, 'Record an In punch before Out for that date.');
      }
      const alreadyOut = await query(
        `SELECT id FROM punches
         WHERE worker_id = $1 AND work_date = $2 AND kind = 'out' AND status IN ('accepted', 'pending')
         LIMIT 1`,
        [workerId, workDate],
      );
      if (alreadyOut.rowCount) {
        throw new HttpError(400, 'This worker already has an Out punch for that date.');
      }
    }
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
    const ext = path.extname(file).toLowerCase();
    const type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.type(type);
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
    if (!req.user.caps.timesheetApprove && req.user.role !== 'administrator') {
      throw new HttpError(403, 'You cannot approve timesheets.');
    }
    const found = await query(`${timesheetSql('WHERE t.id = $1')}`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That timesheet was not found.');
    const row = found.rows[0];
    if (isScoped(req.user) && !siteAllowed(row.site_name, req.user.sites)) throw new HttpError(403, 'You cannot approve this timesheet.');
    if (row.status !== 'draft') throw new HttpError(400, 'Only draft lines can be approved.');
    // Re-resolve rates in case a rate card was added after the timesheet was created.
    await rebuildTimesheetLine(row.worker_id, row.site_id, row.work_date);
    const refreshed = await query(`${timesheetSql('WHERE t.id = $1')}`, [row.id]);
    const current = refreshed.rows[0] || row;
    if (!current.pay_rate || !current.bill_rate) {
      throw new HttpError(400, 'Add a contract rate card (pay + bill rate) for this trade/site before approving.');
    }
    await query(`UPDATE timesheet_lines SET status = 'approved' WHERE id = $1`, [row.id]);
    const full = await query(`${timesheetSql('WHERE t.id = $1')}`, [row.id]);
    res.json(mapTimesheet(full.rows[0]));
  });

  app.post('/api/timesheets/:id/lock', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.timesheetLock && req.user.role !== 'administrator') {
      throw new HttpError(403, 'You cannot lock timesheets.');
    }
    const found = await query(`${timesheetSql('WHERE t.id = $1')}`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That timesheet was not found.');
    const row = found.rows[0];
    if (row.status !== 'approved') throw new HttpError(400, 'Approve the line before locking it.');
    if (row.contract_id) {
      const contract = await query(`SELECT timesheet_approval FROM contracts WHERE id = $1`, [row.contract_id]);
      if (contract.rowCount && contract.rows[0].timesheet_approval && !row.client_approved) {
        throw new HttpError(400, 'Client must approve this timesheet before it can be locked.');
      }
    }
    await query(`UPDATE timesheet_lines SET status = 'locked' WHERE id = $1`, [row.id]);
    await writeAudit({
      actorId: req.user.id, action: 'timesheet.lock', entityType: 'timesheet_line', entityId: row.id, after: { status: 'locked' },
    });
    const full = await query(`${timesheetSql('WHERE t.id = $1')}`, [row.id]);
    res.json(mapTimesheet(full.rows[0]));
  });

  app.post('/api/timesheets/:id/adjust', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.timesheetLock) throw new HttpError(403, 'You cannot adjust locked timesheets.');
    const found = await query(`${timesheetSql('WHERE t.id = $1')}`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That timesheet was not found.');
    const row = found.rows[0];
    if (row.status !== 'locked') throw new HttpError(400, 'Only locked lines get an adjustment in the next period.');
    const reason = String(req.body.reason || '').trim();
    if (!reason) throw new HttpError(400, 'Enter an adjustment reason.');
    const created = await query(
      `INSERT INTO timesheet_lines (
         worker_id, site_id, client_id, contract_id, work_date, normal_hours, ot_hours,
         pay_rate, bill_rate, status, warnings, hour_type, adjustment_of, adjustment_reason
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'draft',CAST('[]' AS JSON),$10,$11,$12) RETURNING id`,
      [
        row.worker_id, row.site_id, row.client_id, row.contract_id,
        String(req.body.workDate || dubaiDate()).trim(),
        Number(req.body.normalHours || 0), Number(req.body.otHours || 0),
        row.pay_rate, row.bill_rate, row.hour_type || 'normal', row.id, reason,
      ],
    );
    const full = await query(`${timesheetSql('WHERE t.id = $1')}`, [created.rows[0].id]);
    res.status(201).json(mapTimesheet(full.rows[0]));
  });

  app.get('/api/me/timesheets', async (req, res) => {
    const worker = await ownWorker(req.user);
    const scoped = scheduleRange(req.query);
    const result = await query(
      `${timesheetSql(`WHERE t.worker_id = $1 AND t.work_date IN (${inPlaceholders(scoped.dates.length, 2)})`)} ORDER BY t.work_date, t.id`,
      [worker.id, ...scoped.dates],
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
       WHERE worker_id = $1 AND work_date >= $2 AND work_date <= $3
         AND COALESCE(assignment_status, 'accepted') IN ('pending', 'accepted')`,
      [worker.id, from, to],
    );
    const leaveRows = await query(
      `SELECT start_date, end_date FROM leave_requests
       WHERE worker_id = $1 AND status = 'approved'
         AND start_date <= $3 AND end_date >= $2`,
      [worker.id, from, to],
    );
    const present = new Set([
      ...punches.rows.map((row) => row.work_date),
      ...lines.rows.map((row) => row.work_date),
    ]);
    const rostered = new Set(roster.rows.map((row) => row.work_date));
    const onLeave = new Set();
    for (const row of leaveRows.rows) {
      const cursor = new Date(`${row.start_date}T12:00:00`);
      const last = new Date(`${row.end_date}T12:00:00`);
      let guard = 0;
      while (cursor <= last && guard < 62) {
        const stamp = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
        if (stamp >= from && stamp <= to) onLeave.add(stamp);
        cursor.setDate(cursor.getDate() + 1);
        guard += 1;
      }
    }
    const today = dubaiDate();
    const days = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${month}-${String(day).padStart(2, '0')}`;
      let mark = '';
      if (onLeave.has(date)) mark = 'L';
      else if (present.has(date)) mark = 'P';
      else if (rostered.has(date) && date < today) mark = 'A';
      days.push({ date, mark });
    }
    res.json({ month, days });
  });

  app.get('/api/me/clock', async (req, res) => {
    const worker = await ownWorker(req.user);
    // Skip auto-close on every home/dashboard poll — only when actively punching or explicitly requested.
    if (String(req.query.closeStale || '') === '1') {
      await autoCloseStaleSignIns(worker.id);
    }
    const today = dubaiDate();
    const assigned = await assignedShiftsForDay(worker.id, today);
    let sites = mapAssignedClockSites(assigned);
    const hasAssignedShift = sites.length > 0;
    // Placement is only a fallback when the worker has no roster assignment today.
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
          assignmentStatus: null,
          attendanceRequired: false,
        }];
      }
    }
    const punches = await query(
      `${punchSql('WHERE p.worker_id = $1 AND p.work_date = $2')} ORDER BY p.punched_at`,
      [worker.id, today],
    );
    const mapped = punches.rows.map(mapPunch);
    // If already signed in but roster/placement list is empty, still expose the punch site for sign-out.
    if (!sites.length) {
      const openIn = mapped.find((row) => row.kind === 'in' && row.status === 'accepted'
        && !mapped.some((out) => out.kind === 'out' && out.status === 'accepted'
          && new Date(out.punchedAt) > new Date(row.punchedAt)));
      if (openIn?.siteId) {
        sites = [{
          siteId: openIn.siteId,
          siteName: openIn.siteName || 'Signed-in site',
          clientName: openIn.clientName || '',
          shiftId: openIn.rosterShiftId || null,
          startTime: '',
          endTime: '',
          lat: null,
          lng: null,
          radiusM: 150,
          outsideFence: 'flag',
        }];
      }
    }
    const signedInOnceToday = mapped.some((row) => row.kind === 'in' && (row.status === 'accepted' || row.status === 'pending'));
    const pendingSignIn = mapped.find((row) => row.kind === 'in' && row.status === 'pending') || null;
    const settings = await getSettings();
    const signInByTime = activeSignInDeadline(settings, today);
    res.json({
      today,
      privacyAccepted: Boolean(worker.privacyAcceptedAt),
      hasFacePhoto: Boolean(worker.facePhoto),
      hasClockPin: Boolean(worker.clockPinHash),
      signedInOnceToday,
      canSignIn: !signedInOnceToday,
      pendingSignIn,
      signInByTime: signInByTime || '',
      signInRuleFrom: settings.signInRuleFrom || '',
      signInRuleTo: settings.signInRuleTo || '',
      hasAssignedShift,
      attendanceRequired: hasAssignedShift,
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
    const ext = path.extname(file).toLowerCase();
    const type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.type(type);
    res.sendFile(file);
  });

  app.post('/api/me/clock', async (req, res) => {
    const worker = await ownWorker(req.user);
    await autoCloseStaleSignIns(worker.id);
    if (!worker.privacyAcceptedAt) throw new HttpError(400, 'Accept the privacy notice before clocking.');
    const deploy = readinessOf(worker);
    if (deploy.status === 'blocked' || !readyAllowed(worker)) {
      throw new HttpError(
        400,
        `You cannot clock until you are ready to deploy: ${(deploy.reasons.length ? deploy.reasons : ['Incomplete onboarding']).slice(0, 3).join('; ')}`,
      );
    }
    let siteId = Number(req.body.siteId);
    const kind = req.body.kind === 'out' ? 'out' : 'in';
    const rawSource = String(req.body.source || 'phone');
    const source = rawSource === 'pin' || rawSource === 'tablet' ? rawSource : 'phone';
    const quickOut = Boolean(req.body.quickOut) && kind === 'out';
    if (!siteId) throw new HttpError(400, 'Choose a site.');
    const lat = req.body.lat === undefined || req.body.lat === null || req.body.lat === '' ? null : Number(req.body.lat);
    const lng = req.body.lng === undefined || req.body.lng === null || req.body.lng === '' ? null : Number(req.body.lng);
    const accuracyM = req.body.accuracyM === undefined || req.body.accuracyM === null || req.body.accuracyM === ''
      ? null
      : Number(req.body.accuracyM);
    if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) {
      throw new HttpError(400, 'Location is required to clock in or out.');
    }
    const deviceFingerprint = String(req.body.deviceFingerprint || '').trim().slice(0, 120);
    let pinOk = false;
    if (source === 'pin' || (source === 'tablet' && req.body.pin)) {
      if (!worker.clockPinHash) throw new HttpError(400, 'No clock PIN is set. Ask HR.');
      pinOk = await checkPassword(String(req.body.pin || ''), worker.clockPinHash);
    }
    const workDate = dubaiDate();
    const assigned = await assignedShiftsForDay(worker.id, workDate);
    let shiftId = req.body.shiftId ? Number(req.body.shiftId) : null;
    let matchedShift = null;
    if (assigned.length) {
      if (shiftId) {
        matchedShift = assigned.find((row) => Number(row.id) === shiftId) || null;
        if (!matchedShift) {
          throw new HttpError(400, 'That shift is not assigned to you today. Clock at your rostered shift site.');
        }
      } else {
        matchedShift = assigned.find((row) => Number(row.site_id) === siteId) || assigned[0];
        shiftId = matchedShift.id;
      }
      if (Number(matchedShift.site_id) !== siteId) {
        throw new HttpError(
          400,
          `Attendance today must be at your assigned shift site (${matchedShift.site_name}). Location must match that site.`,
        );
      }
      siteId = Number(matchedShift.site_id);
    } else if (shiftId) {
      // No roster today — ignore stale shift ids from the client.
      shiftId = null;
    }
    let site = await loadSiteRow(siteId);
    if (!site) throw new HttpError(404, 'That site was not found.');
    // Assigned-shift days require a hard location match to the shift site.
    if (matchedShift) {
      site = { ...site, outside_fence: 'block', outsideFence: 'block' };
    }
    if (kind === 'in') {
      const alreadyIn = await query(
        `SELECT id FROM punches
         WHERE worker_id = $1 AND work_date = $2 AND kind = 'in' AND status IN ('accepted', 'pending')
         LIMIT 1`,
        [worker.id, workDate],
      );
      if (alreadyIn.rowCount) {
        throw new HttpError(400, 'You already signed in today. You can only sign in once per day.');
      }
    }
    if (quickOut) {
      const open = await query(
        `SELECT id, site_id, roster_shift_id FROM punches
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
      // Sign-out must stay on the same site (and shift) as the open sign-in.
      siteId = Number(open.rows[0].site_id);
      shiftId = open.rows[0].roster_shift_id ? Number(open.rows[0].roster_shift_id) : shiftId;
      site = await loadSiteRow(siteId);
      if (!site) throw new HttpError(404, 'That site was not found.');
      if (matchedShift || assigned.length) {
        site = { ...site, outside_fence: 'block', outsideFence: 'block' };
      }
    }
    const evalSource = quickOut ? 'phone' : (source === 'tablet' && pinOk ? 'pin' : source === 'tablet' ? 'phone' : source);
    const verdict = evaluatePunch({
      site,
      lat,
      lng,
      accuracyM,
      faceDescriptor: Array.isArray(req.body.descriptor) ? req.body.descriptor.map(Number) : null,
      storedDescriptor: Array.isArray(worker.faceDescriptor) ? worker.faceDescriptor : null,
      source: evalSource,
      pinOk,
      quickOut,
    });
    if (verdict.refuse) {
      const base = verdict.message || 'Punch was refused.';
      throw new HttpError(
        400,
        matchedShift
          ? `${base} You must be at ${matchedShift.site_name} for today’s assigned shift.`
          : base,
      );
    }

    const flags = [];
    if (accuracyM != null && accuracyM > 80 && accuracyM <= 300) flags.push('weak_gps');
    if (accuracyM != null && accuracyM < 3) flags.push('gps_too_precise');
    const registered = String(worker.registeredDevice || '').trim();
    if (registered && deviceFingerprint && registered !== deviceFingerprint) {
      flags.push('device_mismatch');
    }
    if (!registered && deviceFingerprint && source !== 'tablet') {
      // First phone punch can register quietly for future checks.
      await query('UPDATE workers SET registered_device = $2 WHERE id = $1 AND registered_device = \'\'', [
        worker.id, deviceFingerprint,
      ]);
    }
    let exception = verdict.exception;
    let exceptionReason = verdict.exceptionReason || '';
    let status = verdict.status;
    if (kind === 'in' && status === 'accepted') {
      const settings = await getSettings();
      const late = isLateSignIn(settings, workDate);
      if (late.late) {
        exception = true;
        status = 'pending';
        exceptionReason = [exceptionReason, `Late sign-in after ${late.deadline} (Dubai)`].filter(Boolean).join(' · ');
        flags.push('late_sign_in');
      }
    }
    const reviewFlag = flags.join(',');
    if (reviewFlag && status === 'accepted') {
      exception = true;
      status = 'pending';
      exceptionReason = [exceptionReason, `Review: ${reviewFlag}`].filter(Boolean).join(' · ');
    }

    const photoPath = await savePunchPhoto(req.body.photo);
    const punchSource = source === 'tablet' ? 'tablet' : source;
    const created = await query(
      `INSERT INTO punches (
         worker_id, site_id, roster_shift_id, punched_at, kind, source, face_result, face_score, photo_path,
         lat, lng, accuracy_m, inside_geofence, exception, exception_reason, status, work_date,
         review_flag, device_fingerprint
       ) VALUES ($1,$2,$3,now(),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
      [
        worker.id, siteId, shiftId, kind, punchSource, verdict.faceResult, verdict.faceScore, photoPath,
        lat, lng, accuracyM, verdict.insideGeofence, exception, exceptionReason,
        status, workDate, reviewFlag, deviceFingerprint,
      ],
    );
    if (status === 'accepted') await rebuildTimesheetLine(worker.id, siteId, workDate);
    const full = await query(`${punchSql('WHERE p.id = $1')}`, [created.rows[0].id]);
    res.status(201).json(mapPunch(full.rows[0]));
  });

  app.post('/api/attendance/selfie-purge', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance && !req.user.caps.staffManage) {
      throw new HttpError(403, 'You cannot purge attendance selfies.');
    }
    const settings = await getSettings();
    const days = Number(settings.selfieRetentionDays || 90);
    const cut = new Date(Date.now() - days * 86400000);
    const old = await query(
      `SELECT id, photo_path FROM punches
       WHERE photo_path <> '' AND punched_at < $1`,
      [cut.toISOString()],
    );
    let removed = 0;
    for (const row of old.rows) {
      const file = path.resolve(uploadDir, path.basename(row.photo_path));
      if (file.startsWith(`${uploadDir}${path.sep}`) && fs.existsSync(file)) {
        fs.unlinkSync(file);
        removed += 1;
      }
      await query(`UPDATE punches SET photo_path = '' WHERE id = $1`, [row.id]);
    }
    res.json({ scanned: old.rowCount, removedFiles: removed, retentionDays: days });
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
         WHERE user_id = $1 AND id IN (${inPlaceholders(ids.length, 2)}) AND read_at IS NULL`,
        [req.user.id, ...ids],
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
    // Allowances only after worker claim + HR approval for this period.
    const approvedAllow = await query(
      `SELECT kind, amount FROM allowance_claims
       WHERE worker_id = $1 AND period = $2 AND status = 'approved'`,
      [workerId, month],
    );
    const allowByKind = { housing: 0, transport: 0, food: 0, other: 0 };
    for (const row of approvedAllow.rows) {
      if (Object.prototype.hasOwnProperty.call(allowByKind, row.kind)) {
        allowByKind[row.kind] = money(row.amount);
      }
    }
    const allowHousing = allowByKind.housing;
    const allowTransport = allowByKind.transport;
    const allowFood = allowByKind.food;
    const allowOther = allowByKind.other;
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
       ON DUPLICATE KEY UPDATE
         basic = VALUES(basic),
         allow_housing = VALUES(allow_housing),
         allow_transport = VALUES(allow_transport),
         allow_food = VALUES(allow_food),
         allow_other = VALUES(allow_other),
         overtime_pay = VALUES(overtime_pay),
         unpaid_deduction = VALUES(unpaid_deduction),
         gross = VALUES(gross),
         net = VALUES(net),
         lines = VALUES(lines),
         status = 'issued',
         issued_by = VALUES(issued_by),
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
        payBasis: pay.payBasis || '',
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

  app.post('/api/attendance/crew-punch', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance) throw new HttpError(403, 'You cannot enter crew punches.');
    const siteId = Number(req.body.siteId);
    const workerIds = Array.isArray(req.body.workerIds) ? req.body.workerIds.map(Number).filter(Boolean) : [];
    const kind = req.body.kind === 'out' ? 'out' : 'in';
    if (!siteId || !workerIds.length) throw new HttpError(400, 'Choose a site and at least one worker.');
    const site = await loadSiteRow(siteId);
    if (!site) throw new HttpError(404, 'That site was not found.');
    if (isScoped(req.user) && !siteAllowed(site.name, req.user.sites)) {
      throw new HttpError(403, 'That site is outside your assigned sites.');
    }
    const workDate = dubaiDate();
    const created = [];
    for (const workerId of workerIds) {
      const found = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
      if (!found.rowCount) throw new HttpError(400, `Worker #${workerId} was not found.`);
      const [worker] = await attachSteps([mapWorker(found.rows[0])]);
      const deploy = readinessOf(worker);
      if (deploy.status === 'blocked' || !readyAllowed(worker)) {
        throw new HttpError(400, `${worker.name} is not ready to deploy and cannot be clocked.`);
      }
      if (kind === 'in') {
        const alreadyIn = await query(
          `SELECT id FROM punches
           WHERE worker_id = $1 AND work_date = $2 AND kind = 'in' AND status IN ('accepted', 'pending')
           LIMIT 1`,
          [workerId, workDate],
        );
        if (alreadyIn.rowCount) {
          throw new HttpError(400, `${worker.name} already has an In punch for today.`);
        }
      } else {
        const openIn = await query(
          `SELECT id FROM punches
           WHERE worker_id = $1 AND work_date = $2 AND kind = 'in' AND status IN ('accepted', 'pending')
           LIMIT 1`,
          [workerId, workDate],
        );
        if (!openIn.rowCount) {
          throw new HttpError(400, `${worker.name} needs an In punch before Out.`);
        }
      }
      const punch = await query(
        `INSERT INTO punches (
           worker_id, site_id, punched_at, kind, source, face_result, exception, exception_reason, status, work_date
         ) VALUES ($1,$2,now(),$3,'supervisor','crew',true,'Supervisor crew clock','accepted',$4) RETURNING id`,
        [workerId, siteId, kind, workDate],
      );
      await rebuildTimesheetLine(workerId, siteId, workDate);
      created.push(punch.rows[0].id);
    }
    res.status(201).json({ punchIds: created, count: created.length });
  });

  app.patch('/api/workers/:id/device', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditIdentity) throw new HttpError(403, 'You cannot change the registered phone.');
    const worker = await findWorker(req.user, req.params.id);
    const device = String(req.body.device || '').trim();
    await query('UPDATE workers SET registered_device = $2 WHERE id = $1', [worker.id, device]);
    await writeAudit({
      actorId: req.user.id, action: 'worker.device', entityType: 'worker', entityId: worker.id, after: { device },
    });
    res.json(await project(mapWorker((await query('SELECT * FROM workers WHERE id = $1', [worker.id])).rows[0]), req.user));
  });

  app.post('/api/staff/client-login', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.staffManage) throw new HttpError(403, 'Only an administrator can create client logins.');
    const clientId = Number(req.body.clientId);
    const email = emailOf(req.body.email);
    const name = String(req.body.name || '').trim();
    if (!clientId || !name) throw new HttpError(400, 'Choose a client and enter a name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    if (String(req.body.password || '').length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');
    const client = await query('SELECT id FROM clients WHERE id = $1', [clientId]);
    if (!client.rowCount) throw new HttpError(404, 'That client was not found.');
    const duplicate = await query('SELECT id FROM users WHERE lower(email) = $1', [email]);
    if (duplicate.rowCount) throw new HttpError(409, 'That email is already registered.');
    await query(
      `INSERT INTO users (email, password_hash, name, role, role_label, caps, sites, client_id)
       VALUES ($1,$2,$3,'client','Client', $4::jsonb, '[]', $5)`,
      [email, await hashPassword(req.body.password), name, JSON.stringify({ portal: false, me: false }), clientId],
    );
    res.status(201).json({ ok: true, email, clientId });
  });

  /** Public client portal self-registration (hiring request flow). */
  app.post('/api/client/register', async (req, res) => {
    const legalName = String(req.body.legalName || req.body.companyName || '').trim();
    const contactName = String(req.body.name || req.body.contactName || '').trim();
    const email = emailOf(req.body.email);
    const password = String(req.body.password || '');
    const phone = assertPhone(req.body.phone || req.body.contactPhone || '', 'phone number');
    if (!legalName) throw new HttpError(400, 'Enter your company legal name.');
    assertAccount(contactName, email, password);
    const duplicate = await query('SELECT id FROM users WHERE lower(email) = $1', [email]);
    if (duplicate.rowCount) throw new HttpError(409, 'That email is already registered. Sign in instead.');
    const createdClient = await query(
      `INSERT INTO clients (
         legal_name, trade_licence, trade_licence_expiry, trn, address, registered_address, billing_address,
         owner_name, owner_id_ref, contact_person, contact_phone,
         sector, account_manager, payment_terms, credit_limit, invoice_email, po_required, status, internal, compliance_status
       ) VALUES ($1,'','','','','','',$2,'',$3,$4,'','','','',$5,0,'prospect',0,'docs_pending') RETURNING *`,
      [legalName, contactName, contactName, phone, email],
    );
    const clientId = createdClient.rows[0].id;
    const createdUser = await query(
      `INSERT INTO users (email, password_hash, name, role, role_label, caps, sites, client_id)
       VALUES ($1,$2,$3,'client','Client', $4::jsonb, '[]', $5) RETURNING *`,
      [email, await hashPassword(password), contactName, JSON.stringify({ portal: false, me: false }), clientId],
    );
    const user = mapUser(createdUser.rows[0]);
    const token = await openSession(user.id, 'client');
    setSessionCookie(res, 'client', token);
    await writeAudit({
      actorId: user.id,
      action: 'client.self_register',
      entityType: 'client',
      entityId: clientId,
      after: { email, legalName },
    }).catch(() => {});
    await notifyOfficeCap('recruitmentApprove', {
      title: 'New client self-registered',
      body: `${legalName} · ${email}`,
      link: `/hr/clients/${clientId}`,
      kind: 'request',
    }).catch(() => {});
    res.status(201).json({ ...publicUser(user, 'client'), token, clientId, next: '/client/profile' });
  });

  // Expiry digest into notifications (HR/PRO) when stats are opened
  app.post('/api/expiry-alerts/run', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerRead) throw new HttpError(403, 'You cannot run expiry alerts.');
    const workers = await visibleWorkerRows(req.user);
    let sent = 0;
    for (const worker of workers) {
      const vault = documentVault(worker, await documentsOf(worker.id));
      for (const doc of vault) {
        if (!doc.band || doc.band === '') continue;
        if (!['expired', '7', '30', '60', '90'].includes(String(doc.band))) continue;
        const expiryPayload = {
          title: `Document ${doc.band === 'expired' ? 'expired' : `due in ${doc.band} days`}`,
          body: `${worker.name}: ${doc.label} ${doc.date || ''}`.trim(),
          link: `/hr/workers/${worker.id}`,
          kind: 'expiry',
        };
        await notifyOfficeCap('requestManage', expiryPayload);
        await notifyOfficeCap('expiryDigest', expiryPayload);
        await notifyWorkerUsers(worker.id, {
          title: `Document reminder`,
          body: `${doc.label} ${doc.band === 'expired' ? 'has expired' : `is due within ${doc.band} days`}.`,
          link: '/me/documents',
          kind: 'expiry',
        });
        sent += 1;
      }
    }
    res.json({ sent });
  });

  app.get('/api/reports/attendance', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.attendance && !req.user.caps.roster && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot open attendance reports.');
    }
    const grain = ['daily', 'monthly', 'yearly'].includes(String(req.query.grain))
      ? String(req.query.grain)
      : 'daily';
    const today = dubaiDate();
    let from = String(req.query.from || '').trim();
    let to = String(req.query.to || '').trim();
    if (!from || !to) {
      if (grain === 'yearly') {
        from = `${today.slice(0, 4)}-01-01`;
        to = `${today.slice(0, 4)}-12-31`;
      } else if (grain === 'monthly') {
        from = `${today.slice(0, 7)}-01`;
        to = today;
      } else {
        const d = new Date(`${today}T12:00:00`);
        d.setDate(d.getDate() - 13);
        from = d.toISOString().slice(0, 10);
        to = today;
      }
    }
    const params = [from, to];
    let filter = 't.work_date >= $1 AND t.work_date <= $2';
    if (req.query.workerId) {
      params.push(Number(req.query.workerId));
      filter += ` AND t.worker_id = $${params.length}`;
    }
    if (req.query.siteId) {
      params.push(Number(req.query.siteId));
      filter += ` AND t.site_id = $${params.length}`;
    }
    const bucket = grain === 'yearly'
      ? `substring(t.work_date from 1 for 4)`
      : grain === 'monthly'
        ? `substring(t.work_date from 1 for 7)`
        : `t.work_date`;
    const result = await query(
      `SELECT ${bucket} AS period,
              t.worker_id,
              w.name AS worker_name,
              t.site_id,
              s.name AS site_name,
              c.legal_name AS client_name,
              COUNT(*)::int AS days,
              COALESCE(SUM(t.normal_hours),0)::float AS normal_hours,
              COALESCE(SUM(t.ot_hours),0)::float AS ot_hours,
              COALESCE(SUM(t.normal_hours + t.ot_hours),0)::float AS total_hours
       FROM timesheet_lines t
       JOIN workers w ON w.id = t.worker_id
       JOIN sites s ON s.id = t.site_id
       LEFT JOIN clients c ON c.id = t.client_id
       WHERE ${filter}
       GROUP BY period, t.worker_id, w.name, t.site_id, s.name, c.legal_name
       ORDER BY period DESC, w.name, s.name`,
      params,
    );
    let rows = result.rows.map((row) => ({
      period: row.period,
      workerId: row.worker_id,
      workerName: row.worker_name,
      siteId: row.site_id,
      siteName: row.site_name,
      clientName: row.client_name || '',
      days: row.days,
      normalHours: Number(row.normal_hours || 0).toFixed(2),
      otHours: Number(row.ot_hours || 0).toFixed(2),
      totalHours: Number(row.total_hours || 0).toFixed(2),
    }));
    if (isScoped(req.user)) {
      rows = rows.filter((row) => siteAllowed(row.siteName, req.user.sites));
    }

    if (String(req.query.format || '') === 'csv') {
      const header = ['period', 'worker', 'client', 'site', 'days', 'normal_hours', 'ot_hours', 'total_hours'];
      const lines = [header.join(',')];
      for (const row of rows) {
        lines.push([
          row.period,
          `"${String(row.workerName).replace(/"/g, '""')}"`,
          `"${String(row.clientName).replace(/"/g, '""')}"`,
          `"${String(row.siteName).replace(/"/g, '""')}"`,
          row.days,
          row.normalHours,
          row.otHours,
          row.totalHours,
        ].join(','));
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="attendance-${grain}-${from}-to-${to}.csv"`);
      return res.send(lines.join('\n'));
    }

    res.json({
      grain,
      from,
      to,
      rows,
      totals: {
        days: rows.reduce((sum, row) => sum + row.days, 0),
        totalHours: rows.reduce((sum, row) => sum + Number(row.totalHours), 0).toFixed(2),
      },
    });
  });

  app.get('/api/announcements', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const today = dubaiDate();
    if (req.user.caps.requestManage || req.user.caps.staffManage) {
      const result = await query(`SELECT * FROM announcements ORDER BY created_at DESC, id DESC`);
      return res.json({ announcements: result.rows.map(publicAnnouncement) });
    }
    requireWorker(req.user);
    const result = await query(
      `SELECT * FROM announcements
       WHERE (expires_at = '' OR expires_at >= $1)
       ORDER BY created_at DESC, id DESC`,
      [today],
    );
    res.json({ announcements: result.rows.map(publicAnnouncement) });
  });

  app.post('/api/announcements', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.staffManage) {
      throw new HttpError(403, 'You cannot publish announcements.');
    }
    const title = String(req.body.title || '').trim();
    if (!title) throw new HttpError(400, 'Enter a title.');
    const body = String(req.body.body || '').trim();
    const expiresAt = String(req.body.expiresAt || '').trim();
    const created = await query(
      `INSERT INTO announcements (title, body, audience, created_by, expires_at)
       VALUES ($1, $2, 'all', $3, $4) RETURNING *`,
      [title, body, req.user.id, expiresAt],
    );
    await notifyAllWorkers({
      title: 'New announcement',
      body: title,
      link: '/me/announcements',
      kind: 'announcement',
    });
    res.status(201).json(publicAnnouncement(created.rows[0]));
  });

  app.delete('/api/announcements/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.staffManage) {
      throw new HttpError(403, 'You cannot delete announcements.');
    }
    const removed = await query('DELETE FROM announcements WHERE id = $1', [req.params.id]);
    if (!removed.rowCount) throw new HttpError(404, 'That announcement was not found.');
    res.json({ ok: true });
  });

  app.get('/api/roster/no-shows', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.roster && !req.user.caps.attendance) {
      throw new HttpError(403, 'You cannot open no-show reports.');
    }
    const day = String(req.query.day || dubaiDate()).slice(0, 10);
    const siteId = req.query.site ? Number(req.query.site) : null;
    const params = [day];
    let siteClause = '';
    if (siteId) {
      params.push(siteId);
      siteClause = ` AND r.site_id = $${params.length}`;
    }
    const result = await query(
      `SELECT r.*, w.name AS worker_name, s.name AS site_name, c.legal_name AS client_name
       FROM roster_shifts r
       JOIN workers w ON w.id = r.worker_id
       JOIN sites s ON s.id = r.site_id
       JOIN clients c ON c.id = s.client_id
       WHERE r.work_date = $1
         AND r.worker_id IS NOT NULL
         AND COALESCE(r.assignment_status, 'accepted') IN ('pending', 'accepted')
         ${siteClause}
         AND NOT EXISTS (
           SELECT 1 FROM punches p
           WHERE p.worker_id = r.worker_id AND p.work_date = r.work_date AND p.kind = 'in'
         )
       ORDER BY r.start_time, w.name`,
      params,
    );
    res.json({
      day,
      noShows: result.rows.map((row) => ({
        shiftId: row.id,
        workerId: row.worker_id,
        workerName: row.worker_name,
        siteName: row.site_name,
        clientName: row.client_name,
        startTime: row.start_time,
        endTime: row.end_time,
      })),
    });
  });

  app.post('/api/contracts/renewal-reminders', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite && !req.user.caps.clientWrite) {
      throw new HttpError(403, 'You cannot send contract renewal reminders.');
    }
    const today = dubaiDate();
    const horizon = isoDays(60);
    const due = await query(
      `SELECT c.*, cl.legal_name AS client_name
       FROM contracts c JOIN clients cl ON cl.id = c.client_id
       WHERE c.end_date <> '' AND c.end_date >= $1 AND c.end_date <= $2
       ORDER BY c.end_date`,
      [today, horizon],
    );
    let sent = 0;
    for (const row of due.rows) {
      await notifyOfficeCap('requestManage', {
        title: 'Contract renewal due',
        body: `${row.client_name}: contract ends ${row.end_date}`,
        link: `/hr/contracts/${row.id}`,
        kind: 'expiry',
      });
      sent += 1;
    }
    res.json({ sent, count: due.rowCount });
  });

  app.get('/api/finance/aged-debtors', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot open aged debtors.');
    }
    const today = dubaiDate();
    const result = await query(
      `SELECT i.*, c.legal_name AS client_name
       FROM invoices i JOIN clients c ON c.id = i.client_id
       WHERE i.status = 'final'
       ORDER BY i.issued_at`,
    );
    const buckets = { d0_30: [], d31_60: [], d61_90: [], d90_plus: [] };
    for (const row of result.rows) {
      const total = money(row.total);
      const paid = money(row.paid_total);
      const balance = Math.max(0, total - paid);
      if (balance <= 0.001) continue;
      const issued = String(row.issued_at || '').slice(0, 10) || today;
      const age = Math.max(0, Math.floor((new Date(`${today}T12:00:00`) - new Date(`${issued}T12:00:00`)) / 86400000));
      const item = {
        invoiceId: row.id,
        number: row.number,
        clientId: row.client_id,
        clientName: row.client_name,
        balance: moneyText(balance),
        ageDays: age,
        eInvoiceUuid: row.e_invoice_uuid || '',
        eInvoiceStatus: row.e_invoice_status || '',
      };
      if (age <= 30) buckets.d0_30.push(item);
      else if (age <= 60) buckets.d31_60.push(item);
      else if (age <= 90) buckets.d61_90.push(item);
      else buckets.d90_plus.push(item);
    }
    res.json({ buckets, asOf: today });
  });

  function requireClientUser(user) {
    if (!user || user.portal !== 'client') throw new HttpError(401, 'Client sign-in required.');
    if (!user.clientId) throw new HttpError(403, 'No company is linked to this login.');
    return user.clientId;
  }

  function mapClientPortalJobOrder(row) {
    const dayCount = Math.max(1, Number(row.day_count || 1));
    const startDate = row.start_date || '';
    let endDate = '';
    if (startDate) {
      const d = new Date(`${startDate}T00:00:00Z`);
      if (!Number.isNaN(d.getTime())) {
        d.setUTCDate(d.getUTCDate() + dayCount - 1);
        endDate = d.toISOString().slice(0, 10);
      }
    }
    return {
      id: row.id,
      ref: `JO-${String(row.id).padStart(5, '0')}`,
      contractId: row.contract_id || null,
      contractReference: row.contract_reference || '',
      contractStatus: row.contract_status || '',
      siteId: row.site_id || null,
      siteName: row.site_name || '',
      trade: row.trade || '',
      headcount: Number(row.headcount || 0),
      dayCount,
      clientBillAmount: row.client_bill_amount || '',
      billingStatus: row.billing_status || 'unbilled',
      startDate,
      endDate,
      status: row.status || '',
      requestRef: row.request_ref || '',
      notes: row.notes || '',
      workersSupplied: Number(row.workers_supplied || 0),
      createdAt: row.created_at || null,
    };
  }

  function mapClientPortalEmployee(row) {
    let identity = row.identity || {};
    if (typeof identity === 'string') {
      try { identity = JSON.parse(identity); } catch { identity = {}; }
    }
    return {
      id: row.id,
      placementId: row.placement_id,
      name: row.name || '',
      trade: identity.trade || '',
      nationality: identity.nationality || '',
      phone: identity.phone || identity.whatsapp || '',
      siteId: row.site_id || null,
      siteName: row.site_name || row.site || '',
      status: row.status || '',
      startDate: row.start_date || '',
      endDate: row.end_date || '',
    };
  }

  function mapClientPortalBillRate(row) {
    return {
      id: row.id,
      trade: row.trade || '',
      effectiveFrom: row.effective_from || '',
      effectiveTo: row.effective_to || '',
      billNormal: row.bill_normal || '',
      billOt: row.bill_ot || '',
      billNight: row.bill_night || '',
      billHoliday: row.bill_holiday || '',
    };
  }

  async function loadClientPortalJobOrders(clientId) {
    const result = await query(
      `SELECT j.*, s.name AS site_name, ct.reference AS contract_reference, ct.status AS contract_status,
              (SELECT COUNT(DISTINCT rs.worker_id)::int FROM roster_shifts rs
               WHERE rs.job_order_id = j.id AND rs.worker_id IS NOT NULL) AS workers_supplied
       FROM job_orders j
       LEFT JOIN sites s ON s.id = j.site_id
       LEFT JOIN contracts ct ON ct.id = j.contract_id
       WHERE j.client_id = $1
       ORDER BY j.created_at DESC`,
      [clientId],
    );
    return result.rows.map(mapClientPortalJobOrder);
  }

  async function loadClientPortalEmployees(clientId) {
    const result = await query(
      `SELECT w.id, w.name, w.identity, p.id AS placement_id, p.status, p.site, p.site_id,
              p.start_date, p.end_date, s.name AS site_name
       FROM placements p
       JOIN workers w ON w.id = p.worker_id
       LEFT JOIN sites s ON s.id = p.site_id
       WHERE p.client_id = $1
       ORDER BY CASE p.status WHEN 'current' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END, w.name, p.id DESC`,
      [clientId],
    );
    return result.rows.map(mapClientPortalEmployee);
  }

  async function loadClientPortalProfile(clientId) {
    const found = await query('SELECT * FROM clients WHERE id = $1', [clientId]);
    if (!found.rowCount) throw new HttpError(404, 'Your company profile was not found.');
    const sites = await query(
      'SELECT s.*, c.legal_name FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.client_id = $1 ORDER BY s.name',
      [clientId],
    );
    const contracts = await query(
      `SELECT ct.*, c.legal_name, c.compliance_status AS client_compliance_status, s.name AS primary_site_name
       FROM contracts ct
       JOIN clients c ON c.id = ct.client_id
       LEFT JOIN sites s ON s.id = ct.primary_site_id
       WHERE ct.client_id = $1 ORDER BY ct.id DESC`,
      [clientId],
    );
    const docs = await loadClientDocuments(clientId);
    const [jobOrders, employees] = await Promise.all([
      loadClientPortalJobOrders(clientId),
      loadClientPortalEmployees(clientId),
    ]);
    return {
      ...mapClient(found.rows[0]),
      sites: sites.rows.map(mapSite),
      contracts: contracts.rows.map(mapContract),
      documents: docs.map(mapClientDocument),
      jobOrders,
      employees,
    };
  }

  app.get('/api/client/profile/hiring-ready', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const found = await query('SELECT * FROM clients WHERE id = $1', [clientId]);
    if (!found.rowCount) throw new HttpError(404, 'Your company profile was not found.');
    const docs = await loadClientDocuments(clientId);
    const readiness = clientHiringReady(found.rows[0], docs);
    const types = new Set(docs.map((d) => d.type));
    const hasRequiredDocs = types.has('trade_licence') && types.has('trn_certificate');
    const complianceStatus = found.rows[0].compliance_status || 'docs_pending';
    res.json({
      ...readiness,
      complianceStatus,
      profileComplete: clientProfileComplete(found.rows[0], docs),
      hasRequiredDocs,
      // Portal unlock only after EGBE verifies.
      portalUnlocked: complianceStatus === 'verified',
      needsKyc: complianceStatus !== 'verified',
    });
  });

  app.post('/api/client/profile/submit-kyc', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const found = await query('SELECT * FROM clients WHERE id = $1', [clientId]);
    if (!found.rowCount) throw new HttpError(404, 'Your company profile was not found.');
    if (found.rows[0].compliance_status === 'verified') {
      return res.json({
        ok: true,
        complianceStatus: 'verified',
        portalUnlocked: true,
        needsKyc: false,
      });
    }
    const docs = await loadClientDocuments(clientId);
    const types = new Set(docs.map((d) => d.type));
    if (!types.has('trade_licence') || !types.has('trn_certificate')) {
      throw new HttpError(400, 'Upload trade licence and TRN certificate (2 documents) before submitting.');
    }
    await query(
      `UPDATE clients SET compliance_status = 'under_review' WHERE id = $1`,
      [clientId],
    );
    await notifyOfficeCap('clientWrite', {
      title: 'Client KYC submitted',
      body: found.rows[0].legal_name || `Client #${clientId}`,
      link: `/hr/clients/${clientId}`,
      kind: 'request',
    }).catch(() => {});
    res.json({
      ok: true,
      complianceStatus: 'under_review',
      portalUnlocked: false,
      needsKyc: true,
      hasRequiredDocs: true,
    });
  });

  app.post('/api/clients/:id/verify-compliance', async (req, res) => {
    requirePortal(req.user);
    if (!canForceClientCompliance(req.user)) {
      throw new HttpError(403, 'Only admin, HR, or a recruiter can verify a client.');
    }
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You do not have access to this screen.');
    const found = await query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That client was not found.');
    const docs = await loadClientDocuments(req.params.id);
    if (clientComplianceExpired(found.rows[0], docs) && !req.body.overrideExpired) {
      throw new HttpError(400, 'One or more company documents are expired. Ask the client to upload replacements, or confirm override.');
    }
    await query(
      `UPDATE clients SET compliance_status = 'verified' WHERE id = $1`,
      [req.params.id],
    );
    await writeAudit({
      actorId: req.user.id,
      action: 'client.verify_compliance',
      entityType: 'client',
      entityId: Number(req.params.id),
      after: { complianceStatus: 'verified' },
    });
    const updated = await query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    res.json(mapClient(updated.rows[0]));
  });

  app.get('/api/client/profile', async (req, res) => {
    const clientId = requireClientUser(req.user);
    res.json(await loadClientPortalProfile(clientId));
  });

  app.patch('/api/client/profile', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const found = await query('SELECT * FROM clients WHERE id = $1', [clientId]);
    if (!found.rowCount) throw new HttpError(404, 'Your company profile was not found.');
    const row = found.rows[0];
    const name = req.body.legalName !== undefined ? String(req.body.legalName).trim() : row.legal_name;
    if (!name) throw new HttpError(400, 'Enter the legal name.');
    const registered = req.body.registeredAddress !== undefined
      ? String(req.body.registeredAddress).trim()
      : (req.body.address !== undefined ? String(req.body.address).trim() : (row.registered_address || row.address || ''));
    const billingRaw = req.body.billingAddress !== undefined
      ? String(req.body.billingAddress).trim()
      : (row.billing_address || '');
    const next = {
      ...row,
      legal_name: name,
      trade_licence: req.body.tradeLicence !== undefined ? String(req.body.tradeLicence).trim() : row.trade_licence,
      trade_licence_expiry: req.body.tradeLicenceExpiry !== undefined ? String(req.body.tradeLicenceExpiry).trim() : row.trade_licence_expiry,
      trn: req.body.trn !== undefined ? String(req.body.trn).trim() : row.trn,
      address: registered,
      registered_address: registered,
      billing_address: billingRaw || registered,
      owner_name: req.body.ownerName !== undefined ? String(req.body.ownerName).trim() : row.owner_name,
      owner_id_ref: req.body.ownerIdRef !== undefined ? String(req.body.ownerIdRef).trim() : row.owner_id_ref,
      contact_person: req.body.contactPerson !== undefined ? String(req.body.contactPerson).trim() : row.contact_person,
      contact_phone: req.body.contactPhone !== undefined ? String(req.body.contactPhone).trim() : row.contact_phone,
      sector: req.body.sector !== undefined ? String(req.body.sector).trim() : row.sector,
      invoice_email: req.body.invoiceEmail !== undefined ? String(req.body.invoiceEmail).trim() : row.invoice_email,
      po_required: req.body.poRequired !== undefined ? Boolean(req.body.poRequired) : row.po_required,
      // Commercial / compliance controls stay with EGBE office
      account_manager: row.account_manager,
      payment_terms: row.payment_terms,
      credit_limit: row.credit_limit,
      status: row.status,
      internal: row.internal,
      compliance_status: row.compliance_status,
    };
    const docs = await loadClientDocuments(clientId);
    next.compliance_status = computeComplianceStatus(next, docs, 'under_review');
    const saved = await query(
      `UPDATE clients SET
         legal_name=$2, trade_licence=$3, trade_licence_expiry=$4, trn=$5, address=$6, registered_address=$7, billing_address=$8,
         owner_name=$9, owner_id_ref=$10, contact_person=$11, contact_phone=$12,
         sector=$13, invoice_email=$14, po_required=$15, compliance_status=$16
       WHERE id=$1 RETURNING *`,
      [
        clientId,
        next.legal_name,
        next.trade_licence,
        next.trade_licence_expiry,
        next.trn,
        next.address,
        next.registered_address,
        next.billing_address,
        next.owner_name,
        next.owner_id_ref,
        next.contact_person,
        next.contact_phone,
        next.sector,
        next.invoice_email,
        next.po_required,
        next.compliance_status,
      ],
    );
    const profile = await loadClientPortalProfile(clientId);
    res.json({ ...profile, ...mapClient(saved.rows[0]) });
  });

  app.post('/api/client/profile/documents', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const found = await query('SELECT * FROM clients WHERE id = $1', [clientId]);
    if (!found.rowCount) throw new HttpError(404, 'Your company profile was not found.');
    const allowedKyc = new Set(['trade_licence', 'trn_certificate']);
    const type = allowedKyc.has(req.body.type) ? req.body.type : '';
    if (!type) throw new HttpError(400, 'Only trade licence and TRN certificate are accepted (max 2 documents).');
    const expiry = String(req.body.expiry || '').trim();
    if (expiry && expiry < isoDays(0)) {
      throw new HttpError(400, 'Document expiry cannot be in the past.');
    }
    const existing = await loadClientDocuments(clientId);
    const sameType = existing.filter((d) => d.type === type);
    const today = isoDays(0);
    const canReplace = found.rows[0].compliance_status === 'expired'
      || sameType.some((d) => d.expiry && String(d.expiry) < today);
    if (sameType.length && !canReplace) {
      throw new HttpError(400, 'That document type is already uploaded. Remove it first to replace.');
    }
    if (sameType.length && canReplace) {
      for (const doc of sameType) {
        await query('DELETE FROM client_documents WHERE id = $1 AND client_id = $2', [doc.id, clientId]);
      }
    }
    const storedName = storeDocFile(req.body.fileName, req.body.fileData);
    if (!storedName && !req.body.fileName) throw new HttpError(400, 'Attach a document file.');
    const created = await query(
      `INSERT INTO client_documents (client_id, type, number, expiry, file_name, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [
        clientId,
        type,
        String(req.body.number || '').trim(),
        expiry,
        storedName || String(req.body.fileName || '').trim(),
        req.user.id || null,
      ],
    );
    const docs = await loadClientDocuments(clientId);
    // After replace/upload from expired state, send back for review.
    let compliance = found.rows[0].compliance_status || 'docs_pending';
    if (compliance === 'expired' || canReplace) compliance = 'under_review';
    else if (compliance === 'verified') compliance = 'verified';
    else if (compliance !== 'under_review') compliance = 'docs_pending';
    if (compliance !== found.rows[0].compliance_status) {
      await query('UPDATE clients SET compliance_status = $2 WHERE id = $1', [clientId, compliance]);
    }
    res.status(201).json({
      document: mapClientDocument(created.rows[0]),
      complianceStatus: compliance,
      documents: docs.map(mapClientDocument),
    });
  });

  app.get('/api/client/profile/documents/:docId/file', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const found = await query(
      'SELECT * FROM client_documents WHERE id = $1 AND client_id = $2',
      [req.params.docId, clientId],
    );
    if (!found.rowCount || !found.rows[0].file_name) throw new HttpError(404, 'That file was not found.');
    const file = path.resolve(uploadDir, path.basename(found.rows[0].file_name));
    if (!file.startsWith(`${uploadDir}${path.sep}`) || !fs.existsSync(file)) throw new HttpError(404, 'That file was not found.');
    res.download(file, found.rows[0].file_name);
  });

  app.delete('/api/client/profile/documents/:docId', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const found = await query(
      'SELECT * FROM client_documents WHERE id = $1 AND client_id = $2',
      [req.params.docId, clientId],
    );
    if (!found.rowCount) throw new HttpError(404, 'That document was not found.');
    if (found.rows[0].file_name) {
      const file = path.resolve(uploadDir, path.basename(found.rows[0].file_name));
      if (file.startsWith(`${uploadDir}${path.sep}`) && fs.existsSync(file)) fs.unlinkSync(file);
    }
    await query('DELETE FROM client_documents WHERE id = $1 AND client_id = $2', [req.params.docId, clientId]);
    const client = await query('SELECT * FROM clients WHERE id = $1', [clientId]);
    const docs = await loadClientDocuments(clientId);
    const compliance = computeComplianceStatus(client.rows[0], docs, 'under_review');
    await query('UPDATE clients SET compliance_status = $2 WHERE id = $1', [clientId, compliance]);
    res.json({ ok: true, complianceStatus: compliance, documents: docs.map(mapClientDocument) });
  });

  app.get('/api/client/contracts', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const contracts = await query(
      `SELECT ct.*, c.legal_name, c.compliance_status AS client_compliance_status, s.name AS primary_site_name
       FROM contracts ct
       JOIN clients c ON c.id = ct.client_id
       LEFT JOIN sites s ON s.id = ct.primary_site_id
       WHERE ct.client_id = $1 ORDER BY ct.id DESC`,
      [clientId],
    );
    res.json({ contracts: contracts.rows.map(mapContract) });
  });

  app.get('/api/client/contracts/:id', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const found = await query(
      `SELECT ct.*, c.legal_name, c.compliance_status AS client_compliance_status, s.name AS primary_site_name
       FROM contracts ct
       JOIN clients c ON c.id = ct.client_id
       LEFT JOIN sites s ON s.id = ct.primary_site_id
       WHERE ct.id = $1 AND ct.client_id = $2`,
      [req.params.id, clientId],
    );
    if (!found.rowCount) throw new HttpError(404, 'That contract was not found.');
    const rates = await query(
      'SELECT * FROM rate_cards WHERE contract_id = $1 ORDER BY effective_from DESC, id DESC',
      [req.params.id],
    );
    const linkedJo = await query(
      `SELECT id, trade, status, headcount, day_count, start_date, client_bill_amount
       FROM job_orders WHERE contract_id = $1 AND client_id = $2 ORDER BY id DESC LIMIT 5`,
      [req.params.id, clientId],
    );
    res.json({
      ...mapContract(found.rows[0]),
      rates: rates.rows.map(mapClientPortalBillRate),
      jobOrders: linkedJo.rows.map((row) => ({
        id: row.id,
        ref: `JO-${String(row.id).padStart(5, '0')}`,
        trade: row.trade || '',
        status: row.status,
        headcount: row.headcount,
        dayCount: Number(row.day_count || 1),
        startDate: row.start_date || '',
        clientBillAmount: row.client_bill_amount || '',
      })),
    });
  });

  app.get('/api/client/job-orders', async (req, res) => {
    const clientId = requireClientUser(req.user);
    res.json({ orders: await loadClientPortalJobOrders(clientId) });
  });

  app.get('/api/client/job-orders/:id', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const found = await query(
      `SELECT j.*, s.name AS site_name, ct.reference AS contract_reference, ct.status AS contract_status,
              (SELECT COUNT(DISTINCT rs.worker_id)::int FROM roster_shifts rs
               WHERE rs.job_order_id = j.id AND rs.worker_id IS NOT NULL) AS workers_supplied
       FROM job_orders j
       LEFT JOIN sites s ON s.id = j.site_id
       LEFT JOIN contracts ct ON ct.id = j.contract_id
       WHERE j.id = $1 AND j.client_id = $2`,
      [req.params.id, clientId],
    );
    if (!found.rowCount) throw new HttpError(404, 'That job order was not found.');
    const order = found.rows[0];
    const crew = order.site_id
      ? await query(
        `SELECT ranked.id, ranked.name, ranked.identity, ranked.placement_status, ranked.placement_id,
                ranked.start_date, ranked.end_date, ranked.site_id, ranked.site_name
         FROM (
           SELECT w.id, w.name, w.identity, p.status AS placement_status, p.id AS placement_id,
                  p.start_date, p.end_date, p.site_id, s.name AS site_name,
                  ROW_NUMBER() OVER (PARTITION BY w.id ORDER BY p.id DESC) AS rn
           FROM placements p
           JOIN workers w ON w.id = p.worker_id
           LEFT JOIN sites s ON s.id = p.site_id
           WHERE p.client_id = $1 AND p.site_id = $2 AND p.status IN ('current', 'planned')
         ) ranked
         WHERE ranked.rn = 1
         ORDER BY ranked.name`,
        [clientId, order.site_id],
      )
      : { rows: [] };
    const shifts = await query(
      `SELECT rs.work_date, rs.start_time, rs.end_time, rs.assignment_status, w.name AS worker_name
       FROM roster_shifts rs
       LEFT JOIN workers w ON w.id = rs.worker_id
       WHERE rs.job_order_id = $1
       ORDER BY rs.work_date, rs.start_time
       LIMIT 200`,
      [order.id],
    );
    res.json({
      order: mapClientPortalJobOrder(order),
      crew: crew.rows.map((row) => mapClientPortalEmployee({
        id: row.id,
        name: row.name,
        identity: row.identity,
        placement_id: row.placement_id,
        status: row.placement_status,
        start_date: row.start_date,
        end_date: row.end_date,
        site_id: row.site_id,
        site_name: row.site_name,
      })),
      shifts: shifts.rows.map((row) => ({
        workDate: row.work_date,
        startTime: row.start_time || '',
        endTime: row.end_time || '',
        assignmentStatus: row.assignment_status || '',
        workerName: row.worker_name || '',
      })),
    });
  });

  app.get('/api/client/people', async (req, res) => {
    const clientId = requireClientUser(req.user);
    const employees = await loadClientPortalEmployees(clientId);
    res.json({
      people: employees,
      current: employees.filter((row) => row.status === 'current').length,
      planned: employees.filter((row) => row.status === 'planned').length,
    });
  });

  registerMoneyRoutes(app, {
    HttpError,
    requirePortal,
    requireWorker,
    ownWorker,
    mapWorker,
    visibleWorkerRows,
    readinessOf,
    isScoped,
    siteAllowed,
    storeDocFile,
    uploadDir,
  });

  registerRecruitmentRoutes(app, {
    HttpError,
    requirePortal,
    uploadDir,
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'That screen is not available.' });
  });
}
