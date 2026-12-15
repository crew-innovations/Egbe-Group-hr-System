import { query } from './db.js';
import { sendMailSafe } from './mail.js';

/** Roles that hold each office capability (mirrors routes.js caps; used because user.caps JSON can be stale). */
const CAP_ROLES = {
  requestManage: ['administrator', 'hr'],
  workerEditPay: ['administrator', 'hr', 'payroll'],
  roster: ['administrator', 'hr', 'operations', 'supervisor'],
  attendance: ['administrator', 'hr', 'payroll', 'operations', 'supervisor'],
  timesheetApprove: ['administrator', 'hr', 'payroll', 'operations', 'supervisor'],
  workerEditImmigration: ['administrator', 'hr', 'pro'],
  expiryDigest: ['administrator', 'hr', 'pro'],
  candidateWrite: ['administrator', 'hr', 'recruiter'],
  recruitmentWrite: ['administrator', 'hr', 'recruiter'],
  recruitmentApprove: ['administrator', 'hr'],
  recruitmentFinance: ['administrator', 'hr', 'finance'],
  clientWrite: ['administrator', 'hr', 'finance', 'sales'],
};

export function mapNotification(row) {
  return {
    id: row.id,
    title: row.title,
    body: row.body || '',
    link: row.link || '',
    kind: row.kind || 'info',
    readAt: row.read_at || null,
    createdAt: row.created_at,
  };
}

async function emailUsers(userIds, { title, body = '', link = '' }) {
  if (!userIds?.length || !title) return;
  const users = await query(
    `SELECT email FROM users WHERE id IN (${userIds.map((_, i) => `$${i + 1}`).join(',')}) AND email IS NOT NULL AND email <> ''`,
    [...userIds],
  );
  const base = String(process.env.APP_BASE_URL || '').replace(/\/$/, '');
  const href = link && base ? `${base}${link.startsWith('/') ? link : `/${link}`}` : '';
  await Promise.all(users.rows.map((row) => sendMailSafe({
    to: row.email,
    subject: `EGBE: ${title}`,
    text: `${title}\n\n${body || ''}${href ? `\n\n${href}` : ''}`,
    html: `<p><strong>${title}</strong></p><p>${body || ''}</p>${href ? `<p><a href="${href}">Open in EGBE</a></p>` : ''}`,
  })));
}

export async function createNotification(userId, { title, body = '', link = '', kind = 'info', email = true }) {
  if (!userId || !title) return null;
  const saved = await query(
    `INSERT INTO notifications (user_id, title, body, link, kind)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [userId, String(title).trim(), String(body || '').trim(), String(link || '').trim(), kind || 'info'],
  );
  if (email && ['expiry', 'alert', 'password', 'request', 'advance', 'announcement'].includes(kind)) {
    await emailUsers([userId], { title, body, link });
  }
  return mapNotification(saved.rows[0]);
}

async function notifyUserIds(userIds, { title, body = '', link = '', kind = 'info', email = true }) {
  const ids = [...new Set((userIds || []).map(Number).filter(Boolean))];
  if (!ids.length || !title) return;
  const cleanTitle = String(title).trim();
  const cleanBody = String(body || '').trim();
  const cleanLink = String(link || '').trim();
  const cleanKind = kind || 'info';
  const rowsSql = ids.map((_, i) => {
    const b = i * 5;
    return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`;
  }).join(', ');
  await query(
    `INSERT INTO notifications (user_id, title, body, link, kind) VALUES ${rowsSql}`,
    ids.flatMap((id) => [id, cleanTitle, cleanBody, cleanLink, cleanKind]),
  );
  if (email && ['expiry', 'alert', 'password', 'request', 'advance', 'announcement'].includes(kind)) {
    await emailUsers(ids, { title, body, link });
  }
}

export async function notifyWorkerUsers(workerId, payload) {
  if (!workerId) return;
  const users = await query(
    `SELECT id FROM users WHERE worker_id = $1 AND role = 'worker'`,
    [workerId],
  );
  await notifyUserIds(users.rows.map((row) => row.id), payload);
}

export async function notifyOfficeCap(cap, payload) {
  const roles = CAP_ROLES[cap] || [];
  if (!roles.length) return;
  const users = await query(
    `SELECT id FROM users WHERE role IN (${roles.map((_, i) => `$${i + 1}`).join(',')})`,
    [...roles],
  );
  await notifyUserIds(users.rows.map((row) => row.id), payload);
}

export async function notifyOfficeRoles(roles, payload) {
  const list = (roles || []).filter(Boolean);
  if (!list.length) return;
  const users = await query(
    `SELECT id FROM users WHERE role IN (${list.map((_, i) => `$${i + 1}`).join(',')})`,
    [...list],
  );
  await notifyUserIds(users.rows.map((row) => row.id), payload);
}

export async function notifyAllWorkers(payload) {
  const users = await query(`SELECT id FROM users WHERE role = 'worker' AND worker_id IS NOT NULL`);
  await notifyUserIds(users.rows.map((row) => row.id), payload);
}
