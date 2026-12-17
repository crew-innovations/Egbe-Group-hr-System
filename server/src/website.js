import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { query } from './db.js';

const uploadDir = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../uploads');
fs.mkdirSync(uploadDir, { recursive: true });

function site() {
  return String(process.env.WP_URL || '').replace(/\/$/, '');
}

export function websiteConfigured() {
  return Boolean(site() && process.env.WP_USER && process.env.WP_APP_PASSWORD);
}

export function websiteSyncReady() {
  return Boolean(site() && (syncKey() || websiteConfigured()));
}

function authHeader() {
  const password = String(process.env.WP_APP_PASSWORD || '').replace(/\s+/g, '');
  return `Basic ${Buffer.from(`${process.env.WP_USER}:${password}`).toString('base64')}`;
}

function syncKey() {
  return String(process.env.WEBSITE_SYNC_KEY || '').trim();
}

function vacancyHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (websiteConfigured()) {
    const auth = authHeader();
    headers.Authorization = auth;
    // Hostinger often strips Authorization; theme restores this backup header.
    headers['X-Egbe-Authorization'] = auth;
  }
  const key = syncKey();
  if (key) headers['X-EGBE-Sync-Key'] = key;
  return headers;
}

function cleanMessage(data, { context = 'vacancy' } = {}) {
  const raw = data?.message || 'The website did not accept this request.';
  const text = String(raw).replace(/<[^>]+>/g, '');
  if (/no route was found/i.test(text) || data?.code === 'rest_no_route') {
    if (context === 'requests') {
      return 'Client-request bridge missing. Update/activate the “EGBE HR Candidate Bridge” plugin (folder egbe-candidate-rest) so GET /wp-json/egbe/v1/requests is registered, then Settings → Permalinks → Save. Match WEBSITE_SYNC_KEY to the plugin sync key.';
    }
    return 'Candidate bridge missing. Install/activate the “EGBE HR Candidate Bridge” plugin (folder egbe-candidate-rest), then Settings → Permalinks → Save. Sync uses /wp-json/egbe/v1/candidates (not the wp-admin list URL). Match WEBSITE_SYNC_KEY to the plugin sync key.';
  }
  if (
    context === 'vacancy'
    && (/not allowed to (edit|create)/i.test(text)
      || data?.code === 'rest_cannot_edit'
      || data?.code === 'rest_cannot_create'
      || data?.code === 'rest_forbidden'
      || data?.code === 'rest_not_logged_in')
  ) {
    return `${text} — Hostinger often blocks Application Password auth. Deploy the updated EGBE theme (rest-bridge), set the same key in WP EGBE → Settings → HR sync key and HR WEBSITE_SYNC_KEY, then re-save the vacancy.`;
  }
  return text;
}

function fieldsValue(fields, keys) {
  if (!fields || typeof fields !== 'object') return '';
  return profileValue(fields, keys);
}

function mapCandidateStatus(value) {
  const status = String(value || '').toLowerCase();
  if (status === 'placed' || status === 'hired') return 'placed';
  if (status === 'rejected' || status === 'closed') return 'rejected';
  if (status === 'hold' || status === 'on_hold') return 'hold';
  if (status === 'screening' || status === 'interview') return 'screening';
  return 'new';
}

function profileValue(profile, keys) {
  if (!profile || typeof profile !== 'object') return '';
  for (const key of keys) {
    if (profile[key]) return String(profile[key]).trim();
  }
  const lower = Object.fromEntries(Object.entries(profile).map(([key, value]) => [key.toLowerCase(), value]));
  for (const key of keys) {
    if (lower[key.toLowerCase()]) return String(lower[key.toLowerCase()]).trim();
  }
  return '';
}

function fileFetchHeaders() {
  const headers = { ...candidateListHeaders() };
  // Bridge file URLs need the same sync key / app-password auth as list.
  return headers;
}

async function downloadRemoteFile(file) {
  const url = file?.url || file?.source_url || '';
  const name = file?.name || file?.filename || path.basename(String(url).split('?')[0] || 'file.bin');
  if (!url || !/^https?:\/\//i.test(url)) {
    if (name || file?.path) {
      console.warn('[website] candidate file has no downloadable URL', { name, label: file?.label || '', hasPath: Boolean(file?.path) });
    }
    return { stored: '', name: name || '', label: file?.label || '', error: 'missing_url' };
  }
  try {
    const response = await fetch(url, { headers: fileFetchHeaders() });
    if (!response.ok) {
      console.warn('[website] candidate file download failed', { url, status: response.status, name });
      return { stored: '', name, label: file?.label || '', error: `http_${response.status}` };
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) {
      console.warn('[website] candidate file download empty', { url, name });
      return { stored: '', name, label: file?.label || '', error: 'empty' };
    }
    const ext = path.extname(name) || '.bin';
    const stored = `${randomBytes(12).toString('hex')}${ext.toLowerCase()}`;
    fs.writeFileSync(path.join(uploadDir, stored), buffer);
    return { stored, name, label: file?.label || '' };
  } catch (err) {
    console.warn('[website] candidate file download error', { url, name, message: err?.message || String(err) });
    return { stored: '', name, label: file?.label || '', error: err?.message || 'fetch_failed' };
  }
}

function isCvFile(file) {
  const label = String(file?.label || '').toLowerCase();
  const name = String(file?.name || '').toLowerCase();
  return label.includes('cv') || label.includes('resume') || /(^|[^a-z])cv([^a-z]|$)/i.test(name) || name.includes('resume');
}

async function downloadCandidateFiles(files) {
  if (!Array.isArray(files) || !files.length) {
    return { cv: { stored: '', name: '' }, docs: [] };
  }
  const ordered = [...files];
  const cvIndex = ordered.findIndex(isCvFile);
  if (cvIndex > 0) {
    const [cvFile] = ordered.splice(cvIndex, 1);
    ordered.unshift(cvFile);
  }
  const downloaded = [];
  for (const file of ordered) {
    downloaded.push(await downloadRemoteFile(file));
  }
  const cv = downloaded.find((f) => f.stored) || downloaded[0] || { stored: '', name: '' };
  const docs = downloaded
    .filter((f) => f !== cv && f.stored)
    .map((f) => ({ stored: f.stored, name: f.name, label: f.label || 'Supporting document' }));
  const failed = downloaded.filter((f) => !f.stored && (f.name || f.error));
  return {
    cv: { stored: cv.stored || '', name: cv.name || '' },
    docs,
    warnings: failed.map((f) => `${f.name || 'file'}: ${f.error || 'not downloaded'}`),
  };
}

export async function pushVacancy(row) {
  if (!websiteConfigured() && !syncKey()) return { wpId: row.wp_id || null, skipped: true };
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
  const headers = vacancyHeaders();

  // Prefer theme bridge (sync key) — Hostinger often blocks Application Password auth.
  if (syncKey()) {
    const bridgeUrl = row.wp_id
      ? `${site()}/wp-json/egbe/v1/vacancies/${row.wp_id}`
      : `${site()}/wp-json/egbe/v1/vacancies`;
    let bridge = await fetch(bridgeUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (row.wp_id && (bridge.status === 404 || bridge.status === 401 || bridge.status === 403)) {
      bridge = await fetch(`${site()}/wp-json/egbe/v1/vacancies`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
    }
    if (bridge.ok) {
      const data = await bridge.json().catch(() => ({}));
      return { wpId: data.id, skipped: false };
    }
    const bridgeData = await bridge.json().catch(() => ({}));
    if (bridge.status === 404 || bridgeData?.code === 'rest_no_route') {
      throw new Error(
        'Vacancy bridge missing on the WordPress site. Upload/activate plugin folder egbe-candidate-rest (EGBE HR Bridge v1.2+), then Settings → EGBE HR Bridge → set Sync key to match WEBSITE_SYNC_KEY, then Settings → Permalinks → Save. Local HR still pushes to WP_URL (egbegroup.com).'
      );
    }
    throw new Error(cleanMessage(bridgeData, { context: 'vacancy' }));
  }

  if (!websiteConfigured()) {
    throw new Error('Set WP_USER/WP_APP_PASSWORD or WEBSITE_SYNC_KEY (and install EGBE HR Bridge on WordPress).');
  }

  const target = row.wp_id
    ? `${site()}/wp-json/wp/v2/egbe_vacancy/${row.wp_id}`
    : `${site()}/wp-json/wp/v2/egbe_vacancy`;
  let response = await fetch(target, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (row.wp_id && (response.status === 404 || response.status === 401 || response.status === 403)) {
    response = await fetch(`${site()}/wp-json/wp/v2/egbe_vacancy`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } else if (row.wp_id && !response.ok) {
    const probe = await response.clone().json().catch(() => ({}));
    const blocked = probe?.code === 'rest_cannot_edit'
      || probe?.code === 'rest_cannot_create'
      || probe?.code === 'rest_forbidden'
      || /not allowed to (edit|create)/i.test(String(probe?.message || ''));
    if (blocked) {
      response = await fetch(`${site()}/wp-json/wp/v2/egbe_vacancy`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
    }
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(cleanMessage(data, { context: 'vacancy' }));
  return { wpId: data.id, skipped: false };
}

export async function removeWebsiteVacancy(wpId) {
  if (!wpId) return;
  const headers = vacancyHeaders();
  if (syncKey()) {
    const bridge = await fetch(`${site()}/wp-json/egbe/v1/vacancies/${wpId}`, {
      method: 'DELETE',
      headers,
    });
    if (bridge.ok || bridge.status === 404) return;
  }
  if (!websiteConfigured()) return;
  const response = await fetch(`${site()}/wp-json/wp/v2/egbe_vacancy/${wpId}?force=true`, {
    method: 'DELETE',
    headers,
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
  const seen = new Set();
  for (const row of result.rows) {
    try {
      await publishVacancy(row);
    } catch (error) {
      const key = error.message || 'error';
      if (seen.has(key)) continue;
      seen.add(key);
      console.error(`Website vacancy ${row.id} was not updated: ${error.message}`);
      if (result.rows.length > 1) {
        console.error(`(Further identical vacancy sync errors for this boot are suppressed.)`);
      }
    }
  }
}

function candidateListHeaders() {
  const headers = {};
  if (websiteConfigured()) headers.Authorization = authHeader();
  const key = syncKey();
  if (key) headers['X-EGBE-Sync-Key'] = key;
  return headers;
}

export function websiteSyncKey() {
  return syncKey();
}

async function vacancyWpMap() {
  const vacancies = await query('SELECT id, wp_id FROM vacancies WHERE wp_id IS NOT NULL');
  return new Map(vacancies.rows.map((row) => [Number(row.wp_id), row.id]));
}

function parseDocs(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Normalize a website candidate payload (custom egbe/v1 or legacy CPT shape). */
export async function upsertWebsiteCandidate(post, byWp = null) {
  const vacancyByWp = byWp || await vacancyWpMap();
  const meta = post.meta || {};
  const reference = String(meta._egbe_ref || '').trim() || `CN-WP-${post.id}`;
  const profile = meta._egbe_profile || {};
  const name = String(post.title?.rendered || post.title || '').replace(/<[^>]+>/g, '').trim()
    || profileValue(profile, ['Full name', 'Name', 'name'])
    || reference;
  const email = String(meta._egbe_email || profileValue(profile, ['Email', 'email', 'Email address']) || '').trim();
  const phone = String(meta._egbe_phone || profileValue(profile, ['Phone', 'Mobile', 'phone', 'Contact number']) || '').trim();
  const trade = String(meta._egbe_category || profileValue(profile, ['Trade', 'Job category', 'Category']) || '').trim();
  const nationality = profileValue(profile, ['Nationality', 'nationality']);
  const visaNote = String(meta._egbe_visa || profileValue(profile, ['Visa', 'Visa status']) || '').trim();
  const location = profileValue(profile, ['Current location', 'Location', 'location']);
  const education = profileValue(profile, ['Educational qualifications', 'Education', 'education']);
  const experience = profileValue(profile, ['Work experience', 'Experience', 'experience']);
  const expectedSalary = profileValue(profile, ['Expected salary', 'Salary', 'salary']);
  const status = mapCandidateStatus(meta._egbe_status);
  const vacancyId = vacancyByWp.get(Number(meta._egbe_vacancy)) || null;
  const existing = await query(
    'SELECT * FROM candidates WHERE wp_id = $1 OR lower(reference) = lower($2) LIMIT 1',
    [post.id, reference],
  );
  let cvStored = existing.rows[0]?.cv_stored || '';
  let cvName = existing.rows[0]?.cv_name || '';
  let docs = parseDocs(existing.rows[0]?.docs);
  const needCv = !cvStored;
  const needDocs = !docs.length && Array.isArray(meta._egbe_files) && meta._egbe_files.length > 1;
  const fileWarnings = [];
  if (needCv || needDocs || (!cvStored && Array.isArray(meta._egbe_files) && meta._egbe_files.length)) {
    const pulled = await downloadCandidateFiles(meta._egbe_files);
    if (!cvStored) {
      cvStored = pulled.cv.stored;
      cvName = pulled.cv.name || cvName;
    }
    if (!docs.length && pulled.docs.length) docs = pulled.docs;
    if (pulled.warnings?.length) fileWarnings.push(...pulled.warnings);
  }
  if (needCv && !cvStored && Array.isArray(meta._egbe_files) && meta._egbe_files.length) {
    fileWarnings.push('CV not stored after sync (bridge file URL missing or download failed)');
  }
  const profileData = profile && typeof profile === 'object' ? profile : {};
  if (existing.rowCount) {
    await query(
      `UPDATE candidates SET
         reference = $2, vacancy_id = COALESCE($3, vacancy_id), name = $4, email = $5, phone = $6,
         nationality = $7, trade = $8, visa_note = $9, status = CASE WHEN status = 'placed' THEN status ELSE $10 END,
         cv_stored = CASE WHEN cv_stored = '' THEN $11 ELSE cv_stored END,
         cv_name = CASE WHEN cv_name = '' THEN $12 ELSE cv_name END,
         wp_id = $13,
         location = $14, education = $15, experience = $16, expected_salary = $17,
         profile = $18,
         docs = $19
       WHERE id = $1`,
      [
        existing.rows[0].id, reference, vacancyId, name, email, phone, nationality, trade, visaNote,
        existing.rows[0].status === 'placed' ? 'placed' : status, cvStored, cvName, post.id,
        location, education, experience, expectedSalary, profileData, docs,
      ],
    );
    return { action: 'updated', id: existing.rows[0].id, reference, warnings: fileWarnings, hasCv: Boolean(cvStored) };
  }
  const created = await query(
    `INSERT INTO candidates (
       reference, vacancy_id, name, email, phone, nationality, trade, visa_note, cv_stored, cv_name, status, wp_id,
       location, education, experience, expected_salary, profile, docs
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
    [
      reference, vacancyId, name, email, phone, nationality, trade, visaNote, cvStored, cvName, status, post.id,
      location, education, experience, expectedSalary, profileData, docs,
    ],
  );
  return { action: 'imported', id: created.rows[0].id, reference, warnings: fileWarnings, hasCv: Boolean(cvStored) };
}

export async function pullWebsiteCandidates() {
  if (!websiteConfigured() && !syncKey()) {
    return { configured: false, imported: 0, updated: 0, errors: ['Website credentials are not set.'] };
  }
  const errors = [];
  let imported = 0;
  let updated = 0;
  let removed = 0;
  let unlinked = 0;
  let page = 1;
  const byWp = await vacancyWpMap();
  const seenWpIds = new Set();

  // Prefer our bridge route (works without CPT show_in_rest). Fall back to legacy CPT REST.
  const endpoints = [
    (p) => `${site()}/wp-json/egbe/v1/candidates?per_page=50&page=${p}&_=${Date.now()}`,
    (p) => `${site()}/wp-json/wp/v2/egbe_candidate?per_page=50&page=${p}&status=publish,private,draft,pending&context=edit&_=${Date.now()}`,
  ];

  let useIndex = 0;
  while (page <= 20) {
    const headers = useIndex === 0
      ? (syncKey() ? { 'X-EGBE-Sync-Key': syncKey(), 'Cache-Control': 'no-cache' } : { ...candidateListHeaders(), 'Cache-Control': 'no-cache' })
      : { ...candidateListHeaders(), 'Cache-Control': 'no-cache' };
    const response = await fetch(endpoints[useIndex](page), { headers, cache: 'no-store' });
    const data = await response.json().catch(() => ([]));
    if (!response.ok) {
      if (useIndex === 0 && (data?.code === 'rest_no_route' || /no route was found/i.test(String(data?.message || '')))) {
        useIndex = 1;
        page = 1;
        continue;
      }
      errors.push(cleanMessage(data, { context: 'candidates' }));
      break;
    }
    if (!Array.isArray(data) || !data.length) break;

    for (const post of data) {
      try {
        if (!post?.id) continue;
        seenWpIds.add(Number(post.id));
        const result = await upsertWebsiteCandidate(post, byWp);
        if (result.action === 'imported') imported += 1;
        else updated += 1;
        if (result.warnings?.length) {
          errors.push(`WP ${post.id} (${result.reference}): ${result.warnings.join('; ')}`);
        }
      } catch (error) {
        errors.push(`WP ${post.id}: ${error.message}`);
      }
    }

    if (data.length < 50) break;
    page += 1;
  }

  // Remove HR copies of website candidates that no longer exist on WordPress.
  // Placed / linked workers keep their HR row but lose the stale wp_id.
  if (!errors.some((msg) => /bridge missing|credentials|not configured/i.test(msg))) {
    const existing = await query(
      `SELECT id, wp_id, status, worker_id, cv_stored FROM candidates WHERE wp_id IS NOT NULL`,
    );
    for (const row of existing.rows) {
      const wpId = Number(row.wp_id);
      if (!wpId || seenWpIds.has(wpId)) continue;
      if (row.worker_id || row.status === 'placed') {
        await query(`UPDATE candidates SET wp_id = NULL WHERE id = $1`, [row.id]);
        unlinked += 1;
        continue;
      }
      if (row.cv_stored) {
        const file = path.resolve(uploadDir, path.basename(row.cv_stored));
        if (file.startsWith(`${uploadDir}${path.sep}`) && fs.existsSync(file)) {
          try { fs.unlinkSync(file); } catch { /* ignore */ }
        }
      }
      await query(`DELETE FROM candidates WHERE id = $1`, [row.id]);
      removed += 1;
    }
  }

  return {
    configured: true,
    imported,
    updated,
    removed,
    unlinked,
    seen: seenWpIds.size,
    errors,
    source: useIndex === 0 ? 'egbe/v1' : 'wp/v2',
  };
}

export async function pushCandidateStatus(row) {
  if (!websiteConfigured() || !row?.wp_id) return { skipped: true };
  const statusMap = {
    new: 'profile submitted',
    screening: 'CV screening',
    interview: 'interview',
    hold: 'on hold',
    placed: 'placed',
    rejected: 'not selected',
  };
  const payload = {
    meta: {
      _egbe_status: statusMap[row.status] || row.status || 'profile submitted',
    },
  };
  const response = await fetch(`${site()}/wp-json/wp/v2/egbe_candidate/${row.wp_id}`, {
    method: 'POST',
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok && response.status !== 404) {
    const data = await response.json().catch(() => ({}));
    throw new Error(cleanMessage(data));
  }
  return { skipped: false };
}

function mapRequestStatus(value) {
  const status = String(value || '').toLowerCase().replace(/\s+/g, '_');
  if (['new', 'in_progress', 'quoted', 'confirmed', 'completed', 'closed'].includes(status)) return status;
  if (status === 'in-progress') return 'in_progress';
  return 'new';
}

function metaOf(post, keys) {
  const meta = post?.meta || post?.acf || {};
  for (const key of keys) {
    if (meta[key] != null && String(meta[key]).trim()) return String(meta[key]).trim();
    if (meta[`_${key}`] != null && String(meta[`_${key}`]).trim()) return String(meta[`_${key}`]).trim();
  }
  return '';
}

async function upsertWebsiteClientRequest(post) {
  const wpId = Number(post.id);
  if (!wpId) return { action: 'skipped' };
  const meta = post?.meta || post?.acf || {};
  const fields = (meta._egbe_fields && typeof meta._egbe_fields === 'object')
    ? meta._egbe_fields
    : {};
  const reference = metaOf(post, ['_egbe_ref', '_egbe_reference', 'egbe_reference', 'reference'])
    || `EG-${wpId}`;
  const company = metaOf(post, ['_egbe_company', 'company', 'organisation']) || String(post.title?.rendered || post.title || '').replace(/<[^>]+>/g, '').trim();
  const contactName = metaOf(post, ['_egbe_contact', '_egbe_name', 'contact_name', 'name']);
  const contactEmail = metaOf(post, ['_egbe_email', 'email']);
  const contactPhone = metaOf(post, ['_egbe_phone', 'phone']);
  const division = metaOf(post, ['_egbe_division', 'division']);
  const source = metaOf(post, ['_egbe_source', 'source']) || 'website';
  const status = mapRequestStatus(metaOf(post, ['_egbe_status', 'status']));
  const headcount = Number(
    metaOf(post, ['_egbe_headcount', 'headcount'])
    || fieldsValue(fields, ['Headcount', 'Number of workers', 'Workers needed', 'Quantity', 'headcount'])
    || 0,
  ) || 0;
  const category = metaOf(post, ['_egbe_category', 'category', 'trade'])
    || fieldsValue(fields, ['Category', 'Trade', 'Job category', 'Service', 'Services selected']);
  const location = metaOf(post, ['_egbe_location', 'location'])
    || fieldsValue(fields, ['Location', 'Site', 'Work location']);
  const duration = metaOf(post, ['_egbe_duration', 'duration'])
    || fieldsValue(fields, ['Duration', 'Contract duration', 'Preferred date', 'Time slot']);
  const message = String(post.content?.rendered || post.content || metaOf(post, ['_egbe_message', 'message']) || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const existing = await query(
    `SELECT id FROM client_requests WHERE wp_id = $1 OR lower(reference) = lower($2) LIMIT 1`,
    [wpId, reference],
  );
  if (existing.rowCount) {
    await query(
      `UPDATE client_requests SET
         company=$2, contact_name=$3, contact_email=$4, contact_phone=$5, division=$6, source=$7,
         status=$8, headcount=$9, category=$10, location=$11, duration=$12, message=$13,
         wp_id=$14, updated_at=now()
       WHERE id=$1`,
      [
        existing.rows[0].id, company, contactName, contactEmail, contactPhone, division, source,
        status, headcount, category, location, duration, message, wpId,
      ],
    );
    return { action: 'updated', id: existing.rows[0].id, reference };
  }
  const created = await query(
    `INSERT INTO client_requests (
       reference, company, contact_name, contact_email, contact_phone, division, source, status,
       headcount, category, location, duration, message, wp_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    [
      reference, company, contactName, contactEmail, contactPhone, division, source, status,
      headcount, category, location, duration, message, wpId,
    ],
  );
  return { action: 'imported', id: created.rows[0].id, reference };
}

export async function pullWebsiteClientRequests() {
  if (!websiteConfigured() && !syncKey()) {
    return { configured: false, imported: 0, updated: 0, errors: ['Website credentials are not set.'] };
  }
  const errors = [];
  let imported = 0;
  let updated = 0;
  let page = 1;
  // egbe_request CPT is not show_in_rest — only the bridge /requests route works.
  const endpoints = [
    (p) => `${site()}/wp-json/egbe/v1/requests?per_page=50&page=${p}`,
  ];
  let useIndex = 0;
  while (page <= 20) {
    const headers = syncKey() ? { 'X-EGBE-Sync-Key': syncKey() } : candidateListHeaders();
    const response = await fetch(endpoints[useIndex](page), { headers });
    const data = await response.json().catch(() => ([]));
    if (!response.ok) {
      errors.push(cleanMessage(data, { context: 'requests' }));
      break;
    }
    if (!Array.isArray(data) || !data.length) break;
    for (const post of data) {
      try {
        const result = await upsertWebsiteClientRequest(post);
        if (result.action === 'imported') imported += 1;
        else if (result.action === 'updated') updated += 1;
      } catch (error) {
        errors.push(`WP request ${post.id}: ${error.message}`);
      }
    }
    if (data.length < 50) break;
    page += 1;
  }
  return { configured: true, imported, updated, errors, source: useIndex === 0 ? 'egbe/v1' : 'wp/v2' };
}

// Shared, throttled pulls: the background poll and screens opening share one in-flight
// request, and a pull that finished moments ago is not repeated against WordPress.
const pullState = new Map();
const NO_CHANGE = { imported: 0, updated: 0, removed: 0, unlinked: 0 };

function throttledPull(key, fn, minGapMs) {
  const state = pullState.get(key);
  if (state?.running) return state.running;
  if (state?.result && Date.now() - state.at < minGapMs) {
    return Promise.resolve({ ...state.result, ...NO_CHANGE, cached: true });
  }
  const running = fn().then(
    (result) => {
      pullState.set(key, { at: Date.now(), result });
      return result;
    },
    (error) => {
      pullState.delete(key);
      throw error;
    },
  );
  pullState.set(key, { ...(state || {}), running });
  return running;
}

export function autoPullWebsiteCandidates(minGapMs = 30 * 1000) {
  return throttledPull('candidates', pullWebsiteCandidates, minGapMs);
}

export function autoPullWebsiteClientRequests(minGapMs = 30 * 1000) {
  return throttledPull('clientRequests', pullWebsiteClientRequests, minGapMs);
}

export function startCandidatePoll(intervalMs = 2 * 60 * 1000) {
  if (!websiteConfigured() && !syncKey()) return;
  const run = () => {
    autoPullWebsiteCandidates()
      .then((result) => {
        if (result.imported || result.updated) {
          console.log(`Website candidates: imported ${result.imported}, updated ${result.updated}`);
        }
        if (result.errors?.length) console.error(result.errors.join(' | '));
      })
      .catch((error) => console.error(error.message));
    autoPullWebsiteClientRequests()
      .then((result) => {
        if (result.imported || result.updated) {
          console.log(`Website client requests: imported ${result.imported}, updated ${result.updated}`);
        }
        if (result.errors?.length) console.error(result.errors.join(' | '));
      })
      .catch((error) => console.error(error.message));
  };
  run();
  setInterval(run, intervalMs);
}
