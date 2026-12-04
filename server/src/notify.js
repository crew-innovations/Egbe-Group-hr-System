import { query } from './db.js';

/** Roles that hold each office capability (mirrors routes.js caps; used because user.caps JSON can be stale). */
const CAP_ROLES = {
  requestManage: ['administrator', 'hr'],
  workerEditPay: ['administrator', 'hr', 'payroll'],
  roster: ['administrator', 'hr', 'operations', 'supervisor'],
  attendance: ['administrator', 'hr', 'payroll', 'operations', 'supervisor'],
  timesheetApprove: ['administrator', 'hr', 'payroll', 'operations', 'supervisor'],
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

export async function createNotification(userId, { title, body = '', link = '', kind = 'info' }) {
  if (!userId || !title) return null;
  const saved = await query(
    `INSERT INTO notifications (user_id, title, body, link, kind)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [userId, String(title).trim(), String(body || '').trim(), String(link || '').trim(), kind || 'info'],
  );
  return mapNotification(saved.rows[0]);
}

async function notifyUserIds(userIds, { title, body = '', link = '', kind = 'info' }) {
  const ids = [...new Set((userIds || []).map(Number).filter(Boolean))];
  if (!ids.length || !title) return;
  await query(
    `INSERT INTO notifications (user_id, title, body, link, kind)
     SELECT x.user_id, $2, $3, $4, $5
     FROM unnest($1::int[]) AS x(user_id)`,
    [ids, String(title).trim(), String(body || '').trim(), String(link || '').trim(), kind || 'info'],
  );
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
    `SELECT id FROM users WHERE role = ANY($1::text[])`,
    [roles],
  );
  await notifyUserIds(users.rows.map((row) => row.id), payload);
}

export async function notifyAllWorkers(payload) {
  const users = await query(`SELECT id FROM users WHERE role = 'worker' AND worker_id IS NOT NULL`);
  await notifyUserIds(users.rows.map((row) => row.id), payload);
}
