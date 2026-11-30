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
  updateCandidate: (id, body) => request(`/candidates/${id}`, { method: 'PATCH', body }),
  deleteCandidate: (id) => request(`/candidates/${id}`, { method: 'DELETE' }),
  convertCandidate: (id, relationship) => request(`/candidates/${id}/convert`, { method: 'POST', body: { relationship } }),
  myHome: () => request('/me/home'),
  myProfile: () => request('/me/profile'),
  requestProfileChange: (body) => request('/me/profile-requests', { method: 'POST', body }),
  myDocuments: () => request('/me/documents'),
  myLetters: () => request('/me/letters'),
  requestLetter: (body) => request('/me/letters', { method: 'POST', body }),
  letter: (id) => request(`/letters/${id}`),
  requests: () => request('/requests'),
  decideRequest: (id, body) => request(`/requests/${id}`, { method: 'POST', body }),
  deleteRequest: (id) => request(`/requests/${id}`, { method: 'DELETE' }),
  letters: () => request('/letters'),
  decideLetter: (id, body) => request(`/letters/${id}`, { method: 'POST', body }),
  deleteLetter: (id) => request(`/letters/${id}`, { method: 'DELETE' }),
  apply: async (form) => {
    const response = await fetch(`${base}/apply`, { method: 'POST', body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Something went wrong.');
    return data;
  },
};
