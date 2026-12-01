const base = '/api';

async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || 'Something went wrong.');
    error.status = response.status;
    throw error;
  }
  return data;
}

export const api = {
  register: (body) => request('/auth/register', { method: 'POST', body }),
  setup: () => request('/auth/setup'),
  login: (email, password, portal) => request('/auth/login', { method: 'POST', body: { email, password, portal } }),
  logout: () => request('/auth/logout', { method: 'POST', body: {} }),
  me: () => request('/auth/me'),
  stats: () => request('/stats'),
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
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/workers${suffix}`);
  },
  worker: (id) => request(`/workers/${id}`),
  createWorker: (body) => request('/workers', { method: 'POST', body }),
  updateWorker: (id, body) => request(`/workers/${id}`, { method: 'PATCH', body }),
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
  convertCandidate: (id, relationship) => request(`/candidates/${id}/convert`, { method: 'POST', body: { relationship } }),
  myHome: () => request('/me/home'),
  myProfile: () => request('/me/profile'),
  requestProfileChange: (body) => request('/me/profile-requests', { method: 'POST', body }),
  uploadMyFace: (body) => request('/me/face', { method: 'POST', body }),
  myDocuments: () => request('/me/documents'),
  myLetters: () => request('/me/letters'),
  requestLetter: (body) => request('/me/letters', { method: 'POST', body }),
  myClock: () => request('/me/clock'),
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
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/me/shifts${suffix}`);
  },
  notifications: () => request('/notifications'),
  readNotifications: (body = {}) => request('/notifications/read', { method: 'POST', body }),
  leaveQueue: () => request('/leave'),
  decideLeave: (id, body) => request(`/leave/${id}`, { method: 'POST', body }),
  createLeave: (body) => request('/leave', { method: 'POST', body }),
  myLeave: (month) => request(month ? `/me/leave?month=${encodeURIComponent(month)}` : '/me/leave'),
  requestLeave: (body) => request('/me/leave', { method: 'POST', body }),
  payroll: (month) => request(month ? `/payroll?month=${encodeURIComponent(month)}` : '/payroll'),
  issuePayslip: (body) => request('/payroll', { method: 'POST', body }),
  myPay: (month) => request(month ? `/me/pay?month=${encodeURIComponent(month)}` : '/me/pay'),
  myPayslip: (id) => request(`/me/payslips/${id}`),
  attendance: (params) => {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query}` : '';
    return request(`/attendance${suffix}`);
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
  letter: (id) => request(`/letters/${id}`),
  requests: () => request('/requests'),
  decideRequest: (id, body) => request(`/requests/${id}`, { method: 'POST', body }),
  deleteRequest: (id) => request(`/requests/${id}`, { method: 'DELETE' }),
  letters: () => request('/letters'),
  decideLetter: (id, body) => request(`/letters/${id}`, { method: 'POST', body }),
  deleteLetter: (id) => request(`/letters/${id}`, { method: 'DELETE' }),
  clients: () => request('/clients'),
  client: (id) => request(`/clients/${id}`),
  createClient: (body) => request('/clients', { method: 'POST', body }),
  updateClient: (id, body) => request(`/clients/${id}`, { method: 'PATCH', body }),
  deleteClient: (id) => request(`/clients/${id}`, { method: 'DELETE' }),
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
  apply: async (form) => {
    const response = await fetch(`${base}/apply`, { method: 'POST', body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Something went wrong.');
    return data;
  },
};
