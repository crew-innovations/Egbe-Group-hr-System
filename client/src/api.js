const base = '/api';
const getCache = new Map();
const GET_CACHE_TTL_MS = 15000;

function currentPortal() {
  const path = typeof window !== 'undefined' ? window.location.pathname : '';
  if (path.startsWith('/me')) return 'me';
  if (path.startsWith('/client')) return 'client';
  if (path.startsWith('/hr')) return 'hr';
  return 'hr';
}

function tokenKey(portal = currentPortal()) {
  return `egbe_token_${portal || 'hr'}`;
}

export function getTabToken(portal = currentPortal()) {
  try {
    return sessionStorage.getItem(tokenKey(portal)) || '';
  } catch {
    return '';
  }
}

export function setTabToken(portal, token) {
  try {
    if (token) sessionStorage.setItem(tokenKey(portal), token);
    else sessionStorage.removeItem(tokenKey(portal));
  } catch {
    /* ignore */
  }
}

export function clearTabToken(portal = currentPortal()) {
  setTabToken(portal, '');
}

function authHeaders(portal) {
  const headers = {
    'X-EGBE-Portal': portal || currentPortal(),
  };
  const token = getTabToken(headers['X-EGBE-Portal']);
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function cacheKey(path, portal) {
  return `${portal || currentPortal()}:${path}`;
}

function readGetCache(path, portal) {
  const hit = getCache.get(cacheKey(path, portal));
  if (!hit) return null;
  if (Date.now() - hit.at > GET_CACHE_TTL_MS) {
    getCache.delete(cacheKey(path, portal));
    return null;
  }
  return hit.data;
}

function writeGetCache(path, portal, data) {
  getCache.set(cacheKey(path, portal), { at: Date.now(), data });
}

function bustGetCache() {
  getCache.clear();
}

async function request(path, { method = 'GET', body, portal, cache = false } = {}) {
  const headers = authHeaders(portal);
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method === 'GET' && cache) {
    const cached = readGetCache(path, headers['X-EGBE-Portal']);
    if (cached) return cached;
  }
  let response;
  try {
    response = await fetch(`${base}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // Browser-level failure ("Failed to fetch"): offline, server restarting, or blocked.
    const error = new Error(navigator.onLine === false
      ? 'You appear to be offline. Check your internet connection and try again.'
      : "We couldn't reach the server. Please check your connection and try again in a moment.");
    error.status = 0;
    throw error;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) clearTabToken(headers['X-EGBE-Portal']);
    const fallback = response.status >= 500
      ? 'Something went wrong on our side. Please try again in a moment.'
      : response.status === 403
        ? "You don't have permission to do this."
        : response.status === 404
          ? 'This item could not be found. It may have been removed.'
          : 'Something went wrong. Please try again.';
    const error = new Error(data.message || fallback);
    error.status = response.status;
    throw error;
  }
  if (method === 'GET' && cache) writeGetCache(path, headers['X-EGBE-Portal'], data);
  if (method !== 'GET') bustGetCache();
  return data;
}

/** Fetch a protected binary/image URL with Bearer auth; returns an object URL. */
export async function fetchAuthedBlobUrl(pathOrUrl, portal) {
  let apiPath = String(pathOrUrl || '');
  if (apiPath.startsWith('/api/')) apiPath = apiPath.slice(4);
  else if (apiPath.startsWith('api/')) apiPath = `/${apiPath.slice(4)}`;
  if (!apiPath.startsWith('/')) apiPath = `/${apiPath}`;
  const headers = authHeaders(portal);
  headers.Accept = 'image/*,application/octet-stream;q=0.8,*/*;q=0.5';
  const response = await fetch(`${base}${apiPath}`, {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  if (!response.ok) {
    if (response.status === 401) clearTabToken(headers['X-EGBE-Portal']);
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || 'Could not load file.');
  }
  const blob = await response.blob();
  const type = String(blob.type || response.headers.get('content-type') || '');
  if (type && !type.startsWith('image/') && !type.includes('octet-stream')) {
    throw new Error('Could not load image.');
  }
  return URL.createObjectURL(blob);
}

/** Download any protected file (CV/PDF/doc) with Bearer auth. */
export async function downloadAuthedFile(pathOrUrl, filename = 'download', portal) {
  let apiPath = String(pathOrUrl || '');
  if (apiPath.startsWith('/api/')) apiPath = apiPath.slice(4);
  else if (apiPath.startsWith('api/')) apiPath = `/${apiPath.slice(4)}`;
  if (!apiPath.startsWith('/')) apiPath = `/${apiPath}`;
  const headers = authHeaders(portal);
  headers.Accept = 'application/octet-stream,*/*';
  const response = await fetch(`${base}${apiPath}`, {
    method: 'GET',
    credentials: 'include',
    headers,
  });
  if (!response.ok) {
    if (response.status === 401) clearTabToken(headers['X-EGBE-Portal']);
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || 'Could not download file.');
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename || 'download';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
}

export const api = {
  register: async (body) => {
    const session = await request('/auth/register', { method: 'POST', body, portal: 'hr' });
    if (session?.token) setTabToken('hr', session.token);
    return session;
  },
  clientRegister: async (body) => {
    const session = await request('/client/register', { method: 'POST', body, portal: 'client' });
    if (session?.token) setTabToken('client', session.token);
    return session;
  },
  setup: () => request('/auth/setup'),
  login: async (email, password, portal) => {
    const nextPortal = portal === 'me' || portal === 'client' ? portal : 'hr';
    const session = await request('/auth/login', {
      method: 'POST',
      body: { email, password, portal: nextPortal },
      portal: nextPortal,
    });
    if (session?.token) setTabToken(nextPortal, session.token);
    return session;
  },
  logout: async () => {
    const portal = currentPortal();
    try {
      await request('/auth/logout', { method: 'POST', body: {} });
    } finally {
      clearTabToken(portal);
    }
  },
  me: () => request('/auth/me'),
  forgotPassword: (body) => request('/auth/forgot', { method: 'POST', body, portal: body?.portal }),
  resetPassword: (body) => request('/auth/reset', { method: 'POST', body, portal: body?.portal }),
  stats: () => request('/stats', { cache: true }),
  statsNav: () => request('/stats/nav', { cache: true }),
  markNavSeen: (keys) => request('/stats/nav/seen', {
    method: 'POST',
    body: { keys: Array.isArray(keys) ? keys : [keys] },
  }),
  onboarding: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/onboarding${suffix}`);
  },
  onboardingOf: (id) => request(`/workers/${id}/onboarding`),
  updateOnboarding: (id, body) => request(`/workers/${id}/onboarding`, { method: 'PATCH', body }),
  workers: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/workers${suffix}`);
  },
  worker: (id) => request(`/workers/${id}`),
  createWorker: (body) => request('/workers', { method: 'POST', body }),
  updateWorker: (id, body) => request(`/workers/${id}`, { method: 'PATCH', body }),
  confirmWorkerBank: (id) => request(`/workers/${id}/pay-bank/confirm`, { method: 'POST', body: {} }),
  deleteWorker: (id) => request(`/workers/${id}`, { method: 'DELETE' }),
  createWorkerLogin: (id, body) => request(`/workers/${id}/login`, { method: 'POST', body }),
  updateWorkerLogin: (id, body) => request(`/workers/${id}/login`, { method: 'PATCH', body }),
  deleteWorkerLogin: (id) => request(`/workers/${id}/login`, { method: 'DELETE' }),
  myAccount: () => request('/me/account'),
  updateMyAccount: (body) => request('/me/account', { method: 'PATCH', body }),
  addPlacement: (id, body) => request(`/workers/${id}/placements`, { method: 'POST', body }),
  updatePlacement: (id, placementId, body) => request(`/workers/${id}/placements/${placementId}`, { method: 'PATCH', body }),
  deletePlacement: (id, placementId) => request(`/workers/${id}/placements/${placementId}`, { method: 'DELETE' }),
  saveDocument: (id, body) => request(`/workers/${id}/documents`, { method: 'POST', body }),
  deleteDocument: (id, docId) => request(`/workers/${id}/documents/${docId}`, { method: 'DELETE' }),
  staff: () => request('/staff'),
  createStaff: (body) => request('/staff', { method: 'POST', body }),
  updateStaff: (id, body) => request(`/staff/${id}`, { method: 'PATCH', body }),
  deleteStaff: (id) => request(`/staff/${id}`, { method: 'DELETE' }),
  openVacancies: () => request('/vacancies/open'),
  vacancies: () => request('/vacancies'),
  createVacancy: (body) => request('/vacancies', { method: 'POST', body }),
  updateVacancy: (id, body) => request(`/vacancies/${id}`, { method: 'PATCH', body }),
  deleteVacancy: (id) => request(`/vacancies/${id}`, { method: 'DELETE' }),
  candidates: (status) => request(status ? `/candidates?status=${encodeURIComponent(status)}` : '/candidates'),
  candidate: (id) => request(`/candidates/${id}`),
  syncCandidates: () => request('/candidates/sync', { method: 'POST', body: {} }),
  updateCandidate: (id, body) => request(`/candidates/${id}`, { method: 'PATCH', body }),
  deleteCandidate: (id) => request(`/candidates/${id}`, { method: 'DELETE' }),
  convertCandidate: (id, relationship, hireType) => request(`/candidates/${id}/convert`, {
    method: 'POST',
    body: { relationship, hireType },
  }),
  myHome: () => request('/me/home'),
  myProfile: () => request('/me/profile'),
  requestProfileChange: (body) => request('/me/profile-requests', { method: 'POST', body }),
  uploadMyFace: (body) => request('/me/face', { method: 'POST', body }),
  myDocuments: () => request('/me/documents'),
  saveMyDocument: (body) => request('/me/documents', { method: 'POST', body }),
  deleteMyDocument: (docId) => request(`/me/documents/${docId}`, { method: 'DELETE' }),
  myLetters: () => request('/me/letters'),
  requestLetter: (body) => request('/me/letters', { method: 'POST', body }),
  myClock: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/me/clock${suffix}`);
  },
  acceptClockPrivacy: () => request('/me/clock/privacy', { method: 'POST', body: {} }),
  clockPunch: (body) => request('/me/clock', { method: 'POST', body }),
  myAttendanceMonth: (month) => request(month ? `/me/attendance-month?month=${encodeURIComponent(month)}` : '/me/attendance-month'),
  myTimesheets: (params) => {
    if (typeof params === 'string') return request(`/me/timesheets?week=${encodeURIComponent(params)}`);
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/me/timesheets${suffix}`);
  },
  myShifts: (params) => {
    if (typeof params === 'string') return request(`/me/shifts?week=${encodeURIComponent(params)}`);
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value === 0 || value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/me/shifts${suffix}`);
  },
  respondMyShift: (id, body) => request(`/me/shifts/${id}/respond`, { method: 'POST', body }),
  myShift: (id) => request(`/me/shifts/${id}`),
  workerShifts: (id, params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value != null && value !== '') query.set(key, value);
    });
    const qs = query.toString();
    return request(`/workers/${id}/shifts${qs ? `?${qs}` : ''}`);
  },
  notifications: () => request('/notifications'),
  notificationsUnread: () => request('/notifications/unread', { cache: true }),
  readNotifications: (body = {}) => request('/notifications/read', { method: 'POST', body }),
  leaveQueue: () => request('/leave'),
  decideLeave: (id, body) => request(`/leave/${id}`, { method: 'POST', body }),
  createLeave: (body) => request('/leave', { method: 'POST', body }),
  myLeave: (month) => request(month ? `/me/leave?month=${encodeURIComponent(month)}` : '/me/leave'),
  requestLeave: (body) => request('/me/leave', { method: 'POST', body }),
  payroll: (month) => request(month ? `/payroll?month=${encodeURIComponent(month)}` : '/payroll'),
  issuePayslip: (body) => request('/payroll', { method: 'POST', body }),
  payslipPrefill: (body) => {
    const query = new URLSearchParams();
    if (body?.workerId) query.set('workerId', body.workerId);
    if (body?.period) query.set('period', body.period);
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/payslips/prefill${suffix}`);
  },
  generatePayslip: (body) => request('/payslips/generate', { method: 'POST', body }),
  payslipPdfUrl: (id, { download = false } = {}) => (
    `/api/payslips/${id}/pdf${download ? '?download=1' : ''}`
  ),
  myPay: (month) => request(month ? `/me/pay?month=${encodeURIComponent(month)}` : '/me/pay'),
  myAdvances: () => request('/me/advances'),
  requestAdvance: (body) => request('/me/advances', { method: 'POST', body }),
  myExpenses: () => request('/me/expenses'),
  requestExpense: (body) => request('/me/expenses', { method: 'POST', body }),
  myAllowanceClaims: (period) => request(
    period ? `/me/allowance-claims?period=${encodeURIComponent(period)}` : '/me/allowance-claims',
  ),
  requestAllowanceClaim: (body) => request('/me/allowance-claims', { method: 'POST', body }),
  myLedger: () => request('/me/ledger'),
  advances: () => request('/advances'),
  createAdvance: (body) => request('/advances', { method: 'POST', body }),
  decideAdvance: (id, body) => request(`/advances/${id}`, { method: 'POST', body }),
  allowanceClaims: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/allowance-claims${suffix}`);
  },
  decideAllowanceClaim: (id, body) => request(`/allowance-claims/${id}`, { method: 'POST', body }),
  allowanceClaimProofUrl: (id) => `/api/allowance-claims/${id}/proof`,
  expenseReceiptUrl: (id) => `/api/expenses/${id}/receipt`,
  suppliedPayPreview: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/supplied-pay/preview${suffix}`);
  },
  suppliedPayPay: (body) => request('/supplied-pay/pay', { method: 'POST', body }),
  expenses: () => request('/expenses'),
  decideExpense: (id, body) => request(`/expenses/${id}`, { method: 'POST', body }),
  deductions: () => request('/deductions'),
  createDeduction: (body) => request('/deductions', { method: 'POST', body }),
  decideDeduction: (id, body) => request(`/deductions/${id}`, { method: 'POST', body }),
  payrollProfilePay: () => request('/payroll/profile-pay'),
  payrollBalances: (period) => request(
    period ? `/payroll/balances?period=${encodeURIComponent(period)}` : '/payroll/balances',
  ),
  payrollRuns: (month) => request(month ? `/payroll/runs?month=${encodeURIComponent(month)}` : '/payroll/runs'),
  createPayrollRun: (body) => request('/payroll/runs', { method: 'POST', body }),
  payrollRun: (id) => request(`/payroll/runs/${id}`),
  updatePayrollRun: (id, body) => request(`/payroll/runs/${id}`, { method: 'PATCH', body }),
  advancePayrollRun: (id, body) => request(`/payroll/runs/${id}/advance`, { method: 'POST', body }),
  issueOnePayslip: (body) => request('/payroll/issue-one', { method: 'POST', body }),
  markPayrollPaid: (body) => request('/payroll/mark-paid', { method: 'POST', body }),
  settleLedgerEntry: (partyType, partyId, entryId, body) => (
    request(`/ledger/${partyType}/${partyId}/entries/${entryId}/settle`, { method: 'POST', body })
  ),
  updateLedgerEntry: (partyType, partyId, entryId, body) => (
    request(`/ledger/${partyType}/${partyId}/entries/${entryId}`, { method: 'PATCH', body })
  ),
  deleteLedgerEntry: (partyType, partyId, entryId) => (
    request(`/ledger/${partyType}/${partyId}/entries/${entryId}`, { method: 'DELETE' })
  ),
  payrollWpsUrl: (id) => `/api/payroll/runs/${id}/wps`,
  invoices: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/invoices${suffix}`);
  },
  invoice: (id) => request(`/invoices/${id}`),
  invoicePrefill: (body) => request('/invoices/prefill', { method: 'POST', body }),
  generateInvoice: (body) => request('/invoices/generate', { method: 'POST', body }),
  finaliseInvoice: (id, body = {}) => request(`/invoices/${id}/finalise`, { method: 'POST', body }),
  deleteInvoice: (id) => request(`/invoices/${id}`, { method: 'DELETE' }),
  payInvoice: (id, body) => request(`/invoices/${id}/payments`, { method: 'POST', body }),
  invoicesAged: () => request('/invoices/aged'),
  marginReport: (period) => request(
    period ? `/reports/margin?period=${encodeURIComponent(period)}` : '/reports/margin',
  ),
  updateInvoice: (id, body) => request(`/invoices/${id}`, { method: 'PATCH', body }),
  // Edit / delete across portals (office documents; worker & client own pending requests).
  deletePayslip: (id) => request(`/payslips/${id}`, { method: 'DELETE' }),
  deleteJobOrder: (id) => request(`/job-orders/${id}`, { method: 'DELETE' }),
  deleteAdvance: (id) => request(`/advances/${id}`, { method: 'DELETE' }),
  deleteLeave: (id) => request(`/leave/${id}`, { method: 'DELETE' }),
  deleteClientRequest: (id) => request(`/client-requests/${id}`, { method: 'DELETE' }),
  updateMyAdvance: (id, body) => request(`/me/advances/${id}`, { method: 'PATCH', body }),
  deleteMyAdvance: (id) => request(`/me/advances/${id}`, { method: 'DELETE' }),
  updateMyLetter: (id, body) => request(`/me/letters/${id}`, { method: 'PATCH', body }),
  deleteMyLetter: (id) => request(`/me/letters/${id}`, { method: 'DELETE' }),
  deleteMyProfileRequest: (id) => request(`/me/profile-requests/${id}`, { method: 'DELETE' }),
  updateMyLeave: (id, body) => request(`/me/leave/${id}`, { method: 'PATCH', body }),
  deleteMyLeave: (id) => request(`/me/leave/${id}`, { method: 'DELETE' }),
  deleteRecruitmentRequest: (id) => request(`/recruitment/requests/${id}`, { method: 'DELETE' }),
  deleteClientRecruitmentRequest: (id) => request(`/client/recruitment/requests/${id}`, { method: 'DELETE' }),
  updateRecruitmentAgreement: (id, body) => request(`/recruitment/agreements/${id}`, { method: 'PATCH', body }),
  deleteRecruitmentAgreement: (id) => request(`/recruitment/agreements/${id}`, { method: 'DELETE' }),
  deleteRecruitmentInvoice: (id) => request(`/recruitment/invoices/${id}`, { method: 'DELETE' }),
  invoicePdfUrl: (id, { download = false } = {}) => (
    `/api/invoices/${id}/pdf${download ? '?download=1' : ''}`
  ),
  accounts: () => request('/accounts/summary', { cache: true }),
  accountsSummary: () => request('/accounts/summary', { cache: true }),
  accountsSeries: () => request('/accounts/series'),
  accountsTotals: () => request('/accounts/totals'),
  accountsClient: (id) => request(`/accounts/clients/${id}`),
  accountsWorker: (id) => request(`/accounts/workers/${id}`),
  workerLedger: (id, period) => request(
    period ? `/workers/${id}/ledger?period=${encodeURIComponent(period)}` : `/workers/${id}/ledger`,
  ),
  clientLedger: (id) => request(`/clients/${id}/ledger`),
  financeWorkers: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/finance/workers${suffix}`);
  },
  financeClients: () => request('/finance/clients'),
  postAbsenceCharge: (id, body) => request(`/workers/${id}/ledger/absence`, { method: 'POST', body }),
  payShift: (id, body) => request(`/roster/${id}/pay`, { method: 'POST', body }),
  generateLetter: (id, body) => request(`/letters/${id}/generate`, { method: 'POST', body }),
  letterPreview: async (id, body) => {
    const response = await fetch(`${base}/letters/${id}/preview`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...authHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body || {}),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const error = new Error(data.message || 'Could not preview letter.');
      error.status = response.status;
      throw error;
    }
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  },
  attendanceReport: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/reports/attendance${suffix}`);
  },
  attendanceReportCsvUrl: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    query.set('format', 'csv');
    return `/api/reports/attendance?${query}`;
  },
  clientRequests: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/client-requests${suffix}`);
  },
  syncClientRequests: () => request('/client-requests/sync', { method: 'POST', body: {} }),
  updateClientRequest: (id, body) => request(`/client-requests/${id}`, { method: 'PATCH', body }),
  jobOrders: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/job-orders${suffix}`);
  },
  jobOrder: (id) => request(`/job-orders/${id}`),
  createJobOrder: (body) => request('/job-orders', { method: 'POST', body }),
  updateJobOrder: (id, body) => request(`/job-orders/${id}`, { method: 'PATCH', body }),
  rosterJobOrder: (id, body = {}) => request(`/job-orders/${id}/roster`, { method: 'POST', body }),
  createJobOrderContract: (id, body = {}) => request(`/job-orders/${id}/contract`, { method: 'POST', body }),
  invoiceFromJobOrders: (body) => request('/invoices/from-job-orders', { method: 'POST', body }),
  crewPunch: (body) => request('/attendance/crew-punch', { method: 'POST', body }),
  setWorkerDevice: (id, body) => request(`/workers/${id}/device`, { method: 'PATCH', body }),
  createClientLogin: (body) => request('/staff/client-login', { method: 'POST', body }),
  settings: () => request('/settings'),
  saveSettings: (body) => request('/settings', { method: 'PATCH', body }),
  testSmtp: () => request('/settings/smtp-test', { method: 'POST', body: {} }),
  audit: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/audit${suffix}`);
  },
  runExpiryAlerts: () => request('/expiry-alerts/run', { method: 'POST', body: {} }),
  purgeSelfies: () => request('/attendance/selfie-purge', { method: 'POST', body: {} }),
  candidateOfferPdf: async (id, body) => {
    const response = await fetch(`${base}/candidates/${id}/offer-pdf`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...authHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body || {}),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || 'Could not build offer PDF.');
    }
    return URL.createObjectURL(await response.blob());
  },
  convertCandidatesBulk: (body) => request('/candidates/convert-bulk', { method: 'POST', body }),
  acceptMyOffer: (body) => request('/me/offer-accept', { method: 'POST', body: body || {} }),
  acceptMyContract: (body) => request('/me/contract-accept', { method: 'POST', body: body || {} }),
  financeAgedDebtors: () => request('/finance/aged-debtors'),
  payrollWpsSifUrl: (id) => `/api/payroll/runs/${id}/wps`,
  rosterNoShows: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/roster/no-shows${suffix}`);
  },
  contractRenewalReminders: () => request('/contracts/renewal-reminders', { method: 'POST', body: {} }),
  clientHome: () => request('/client/home'),
  clientProfile: () => request('/client/profile'),
  clientHiringReady: () => request('/client/profile/hiring-ready'),
  submitClientKyc: () => request('/client/profile/submit-kyc', { method: 'POST', body: {} }),
  updateClientProfile: (body) => request('/client/profile', { method: 'PATCH', body }),
  verifyClientCompliance: (id) => request(`/clients/${id}/verify-compliance`, { method: 'POST', body: {} }),
  uploadClientProfileDocument: (body) => request('/client/profile/documents', { method: 'POST', body }),
  deleteClientProfileDocument: (docId) => request(`/client/profile/documents/${docId}`, { method: 'DELETE' }),
  clientProfileDocumentFileUrl: (docId) => `/api/client/profile/documents/${docId}/file`,
  clientContracts: () => request('/client/contracts'),
  clientContract: (id) => request(`/client/contracts/${id}`),
  clientJobOrders: () => request('/client/job-orders'),
  clientJobOrder: (id) => request(`/client/job-orders/${id}`),
  clientPeople: () => request('/client/people'),
  clientInvoices: () => request('/client/invoices'),
  clientTimesheets: () => request('/client/timesheets'),
  clientApproveTimesheet: (id) => request(`/client/timesheets/${id}/approve`, { method: 'POST', body: {} }),
  adjustTimesheet: (id, body) => request(`/timesheets/${id}/adjust`, { method: 'POST', body }),
  attendance: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/attendance${suffix}`);
  },
  attendanceCalendar: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/attendance/calendar${suffix}`);
  },
  officePunch: (body) => request('/attendance/office-punch', { method: 'POST', body }),
  decidePunch: (id, body) => request(`/attendance/${id}/decide`, { method: 'POST', body }),
  timesheets: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/timesheets${suffix}`);
  },
  timesheet: (id) => request(`/timesheets/${id}`),
  approveTimesheet: (id) => request(`/timesheets/${id}/approve`, { method: 'POST', body: {} }),
  lockTimesheet: (id) => request(`/timesheets/${id}/lock`, { method: 'POST', body: {} }),
  uploadWorkerFace: (id, body) => request(`/workers/${id}/face`, { method: 'POST', body }),
  setClockPin: (id, body) => request(`/workers/${id}/clock-pin`, { method: 'PATCH', body }),
  announcements: () => request('/announcements'),
  createAnnouncement: (body) => request('/announcements', { method: 'POST', body }),
  deleteAnnouncement: (id) => request(`/announcements/${id}`, { method: 'DELETE' }),
  letter: (id) => request(`/letters/${id}`),
  letterFileUrl: (id, { download = false } = {}) => (
    `/api/letters/${id}/file${download ? '?download=1' : ''}`
  ),
  uploadLetterFile: (id, body) => request(`/letters/${id}/file`, { method: 'POST', body }),
  requests: () => request('/requests'),
  decideRequest: (id, body) => request(`/requests/${id}`, { method: 'POST', body }),
  deleteRequest: (id) => request(`/requests/${id}`, { method: 'DELETE' }),
  letters: () => request('/letters'),
  decideLetter: (id, body) => request(`/letters/${id}`, { method: 'POST', body }),
  deleteLetter: (id) => request(`/letters/${id}`, { method: 'DELETE' }),
  workerDocumentFileUrl: (workerId, docId) => `/api/workers/${workerId}/documents/${docId}/file`,
  clients: () => request('/clients'),
  client: (id) => request(`/clients/${id}`),
  createClient: (body) => request('/clients', { method: 'POST', body }),
  updateClient: (id, body) => request(`/clients/${id}`, { method: 'PATCH', body }),
  deleteClient: (id) => request(`/clients/${id}`, { method: 'DELETE' }),
  clientDocuments: (id) => request(`/clients/${id}/documents`),
  uploadClientDocument: (id, body) => request(`/clients/${id}/documents`, { method: 'POST', body }),
  deleteClientDocument: (id, docId) => request(`/clients/${id}/documents/${docId}`, { method: 'DELETE' }),
  clientDocumentFileUrl: (id, docId) => `/api/clients/${id}/documents/${docId}/file`,
  sites: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/sites${suffix}`);
  },
  site: (id) => request(`/sites/${id}`),
  createSite: (body) => request('/sites', { method: 'POST', body }),
  updateSite: (id, body) => request(`/sites/${id}`, { method: 'PATCH', body }),
  deleteSite: (id) => request(`/sites/${id}`, { method: 'DELETE' }),
  contracts: () => request('/contracts'),
  contract: (id) => request(`/contracts/${id}`),
  createContract: (body) => request('/contracts', { method: 'POST', body }),
  updateContract: (id, body) => request(`/contracts/${id}`, { method: 'PATCH', body }),
  deleteContract: (id) => request(`/contracts/${id}`, { method: 'DELETE' }),
  contractPdfUrl: (id, { download = false } = {}) => (
    `/api/contracts/${id}/pdf${download ? '?download=1' : ''}`
  ),
  createRate: (id, body) => request(`/contracts/${id}/rates`, { method: 'POST', body }),
  deleteRate: (id, rateId) => request(`/contracts/${id}/rates/${rateId}`, { method: 'DELETE' }),
  roster: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/roster${suffix}`);
  },
  createShift: (body) => request('/roster', { method: 'POST', body }),
  updateShift: (id, body) => request(`/roster/${id}`, { method: 'PATCH', body }),
  deleteShift: (id) => request(`/roster/${id}`, { method: 'DELETE' }),
  reassignShift: (id, body) => request(`/roster/${id}`, { method: 'PATCH', body: { ...body, reassign: true } }),
  apply: async (form) => {
    const response = await fetch(`${base}/apply`, { method: 'POST', body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Something went wrong.');
    return data;
  },

  // Recruitment module
  recruitmentOverview: () => request('/recruitment/overview'),
  recruitmentRequests: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/recruitment/requests${suffix}`);
  },
  recruitmentRequest: (id) => request(`/recruitment/requests/${id}`),
  createRecruitmentRequest: (body) => request('/recruitment/requests', { method: 'POST', body }),
  updateRecruitmentRequest: (id, body) => request(`/recruitment/requests/${id}`, { method: 'PATCH', body }),
  createRecruitmentVacancy: (id, body) => request(`/recruitment/requests/${id}/vacancy`, { method: 'POST', body }),
  recruitmentSubmissions: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/recruitment/submissions${suffix}`);
  },
  recruitmentSubmission: (id) => request(`/recruitment/submissions/${id}`),
  createRecruitmentSubmission: (body) => request('/recruitment/submissions', { method: 'POST', body }),
  updateRecruitmentSubmission: (id, body) => request(`/recruitment/submissions/${id}`, { method: 'PATCH', body }),
  uploadRedactedCv: async (id, file) => {
    const form = new FormData();
    form.append('file', file);
    const headers = authHeaders();
    delete headers['Content-Type'];
    const response = await fetch(`${base}/recruitment/submissions/${id}/redacted-cv`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: form,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Could not upload redacted CV.');
    bustGetCache();
    return data;
  },
  parseRecruitmentCv: (id) => request(`/recruitment/submissions/${id}/parse-cv`, { method: 'POST', body: {} }),
  approveRecruitmentSubmission: (id, body) => request(`/recruitment/submissions/${id}/approve`, { method: 'POST', body: body || {} }),
  rejectRecruitmentSubmission: (id, body) => request(`/recruitment/submissions/${id}/reject-profile`, { method: 'POST', body }),
  recruitmentRedactedCvUrl: (id) => `/api/recruitment/submissions/${id}/redacted-cv`,
  recruitmentOriginalCvUrl: (id) => `/api/recruitment/submissions/${id}/original-cv`,
  recruitmentInterviews: () => request('/recruitment/interviews'),
  createRecruitmentInterview: (body) => request('/recruitment/interviews', { method: 'POST', body }),
  updateRecruitmentInterview: (id, body) => request(`/recruitment/interviews/${id}`, { method: 'PATCH', body }),
  emailRecruitmentInterviewCandidate: (id) => request(`/recruitment/interviews/${id}/email-candidate`, { method: 'POST', body: {} }),
  recruitmentPlacements: () => request('/recruitment/placements'),
  updateRecruitmentPlacement: (id, body) => request(`/recruitment/placements/${id}`, { method: 'PATCH', body }),
  recruitmentAgreements: () => request('/recruitment/agreements'),
  createRecruitmentAgreement: (body) => request('/recruitment/agreements', { method: 'POST', body }),
  acceptRecruitmentAgreement: (id) => request(`/recruitment/agreements/${id}/accept`, { method: 'POST', body: {} }),
  recruitmentAgreementPdfUrl: (id, { download = false } = {}) => (
    `/api/recruitment/agreements/${id}/pdf${download ? '?download=1' : ''}`
  ),
  recruitmentInvoices: () => request('/recruitment/invoices'),
  recruitmentInvoicePdfUrl: (id, { download = false } = {}) => (
    `/api/recruitment/invoices/${id}/pdf${download ? '?download=1' : ''}`
  ),
  recordRecruitmentPayment: (id, body) => request(`/recruitment/invoices/${id}/payments`, { method: 'POST', body }),
  recruitmentRefunds: () => request('/recruitment/refunds'),
  closeRecruitmentNoSelection: (id, body) => request(`/recruitment/requests/${id}/close-no-selection`, { method: 'POST', body: body || {} }),
  decideRecruitmentRefund: (id, body) => request(`/recruitment/refunds/${id}/decide`, { method: 'POST', body }),
  recruitmentReportSummary: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/recruitment/reports/summary${suffix}`);
  },
  clientRecruitmentOverview: () => request('/client/recruitment/overview'),
  clientRecruitmentRequests: () => request('/client/recruitment/requests'),
  clientRecruitmentRequest: (id) => request(`/client/recruitment/requests/${id}`),
  createClientRecruitmentRequest: (body) => request('/client/recruitment/requests', { method: 'POST', body }),
  updateClientRecruitmentRequest: (id, body) => request(`/client/recruitment/requests/${id}`, { method: 'PATCH', body }),
  clientRequestMoreCandidates: (id, body) => request(`/client/recruitment/requests/${id}/more-candidates`, { method: 'POST', body: body || {} }),
  clientRecruitmentAction: (id, body) => request(`/recruitment/submissions/${id}/client-action`, { method: 'POST', body }),
};
