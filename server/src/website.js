import { query } from './db.js';

function site() {
  return String(process.env.WP_URL || '').replace(/\/$/, '');
}

export function websiteConfigured() {
  return Boolean(site() && process.env.WP_USER && process.env.WP_APP_PASSWORD);
}

function authHeader() {
  const password = String(process.env.WP_APP_PASSWORD).replace(/\s+/g, '');
  return `Basic ${Buffer.from(`${process.env.WP_USER}:${password}`).toString('base64')}`;
}

function cleanMessage(data) {
  const raw = data?.message || 'The website did not accept this vacancy.';
  return String(raw).replace(/<[^>]+>/g, '');
}

export async function pushVacancy(row) {
  if (!websiteConfigured()) return { wpId: row.wp_id || null, skipped: true };
  const payload = {
    title: row.title,
    content: row.description || '',
    excerpt: row.description || '',
    status: row.status === 'open' ? 'publish' : 'draft',
    meta: {
      _egbe_category: row.trade || '',
      _egbe_type: row.employment_type || '',
      _egbe_location: row.location || '',
      _egbe_salary: row.salary || '',
      _egbe_openings: row.openings || '',
    },
  };
  const target = row.wp_id
    ? `${site()}/wp-json/wp/v2/egbe_vacancy/${row.wp_id}`
    : `${site()}/wp-json/wp/v2/egbe_vacancy`;
  let response = await fetch(target, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (row.wp_id && response.status === 404) {
    response = await fetch(`${site()}/wp-json/wp/v2/egbe_vacancy`, {
      method: 'POST',
      headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(cleanMessage(data));
  return { wpId: data.id, skipped: false };
}

export async function removeWebsiteVacancy(wpId) {
  if (!wpId || !websiteConfigured()) return;
  const response = await fetch(`${site()}/wp-json/wp/v2/egbe_vacancy/${wpId}?force=true`, {
    method: 'DELETE',
    headers: { Authorization: authHeader() },
  });
  if (!response.ok && response.status !== 404) {
    const data = await response.json().catch(() => ({}));
    throw new Error(cleanMessage(data));
  }
}

export async function publishVacancy(row) {
  const pushed = await pushVacancy(row);
  if (pushed.wpId && Number(pushed.wpId) !== Number(row.wp_id)) {
    const saved = await query('UPDATE vacancies SET wp_id = $2 WHERE id = $1 RETURNING *', [row.id, pushed.wpId]);
    return { row: saved.rows[0], skipped: pushed.skipped };
  }
  return { row, skipped: pushed.skipped };
}

export async function syncStoredVacancies() {
  if (!websiteConfigured()) return;
  const result = await query('SELECT * FROM vacancies ORDER BY id');
  for (const row of result.rows) {
    try {
      await publishVacancy(row);
    } catch (error) {
      console.error(`Website vacancy ${row.id} was not updated: ${error.message}`);
    }
  }
}
