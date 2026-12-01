import { query } from './db.js';
import { faceMatch, insideGeofence } from './geo.js';
import { readinessOf } from './rules.js';

export function dubaiDate(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function mapPunch(row) {
  return {
    id: row.id,
    workerId: row.worker_id,
    workerName: row.worker_name || '',
    siteId: row.site_id,
    siteName: row.site_name || '',
    clientName: row.client_name || '',
    rosterShiftId: row.roster_shift_id,
    punchedAt: row.punched_at,
    kind: row.kind,
    source: row.source,
    faceResult: row.face_result,
    faceScore: row.face_score,
    photoPath: row.photo_path || '',
    hasPhoto: Boolean(row.photo_path),
    lat: row.lat,
    lng: row.lng,
    accuracyM: row.accuracy_m,
    insideGeofence: row.inside_geofence,
    exception: Boolean(row.exception),
    exceptionReason: row.exception_reason || '',
    decidedBy: row.decided_by,
    status: row.status,
    workDate: row.work_date || '',
  };
}

export function mapTimesheet(row) {
  return {
    id: row.id,
    workerId: row.worker_id,
    workerName: row.worker_name || '',
    siteId: row.site_id,
    siteName: row.site_name || '',
    clientId: row.client_id,
    clientName: row.client_name || '',
    contractId: row.contract_id,
    workDate: row.work_date,
    timeIn: row.time_in,
    timeOut: row.time_out,
    normalHours: Number(row.normal_hours || 0),
    otHours: Number(row.ot_hours || 0),
    payRate: row.pay_rate || '',
    billRate: row.bill_rate || '',
    status: row.status,
    punchInId: row.punch_in_id,
    punchOutId: row.punch_out_id,
    warnings: Array.isArray(row.warnings) ? row.warnings : (row.warnings || []),
  };
}

export async function findRateForDay(worker, siteId, workDate) {
  const trade = String(worker?.identity?.trade || '').trim();
  if (!trade || !siteId) return null;
  const site = await query('SELECT client_id FROM sites WHERE id = $1', [siteId]);
  if (!site.rowCount) return null;
  const rates = await query(
    `SELECT r.*
     FROM rate_cards r
     JOIN contracts ct ON ct.id = r.contract_id
     WHERE ct.client_id = $1
       AND lower(r.trade) = lower($2)
       AND r.effective_from <= $3
       AND (r.effective_to = '' OR r.effective_to IS NULL OR r.effective_to >= $3)
     ORDER BY r.effective_from DESC, r.id DESC
     LIMIT 1`,
    [site.rows[0].client_id, trade, workDate],
  );
  return rates.rows[0] || null;
}

export async function rebuildTimesheetLine(workerId, siteId, workDate) {
  const existing = await query(
    'SELECT * FROM timesheet_lines WHERE worker_id = $1 AND site_id = $2 AND work_date = $3',
    [workerId, siteId, workDate],
  );
  if (existing.rowCount && existing.rows[0].status === 'locked') return existing.rows[0];

  const punches = await query(
    `SELECT * FROM punches
     WHERE worker_id = $1 AND site_id = $2 AND work_date = $3 AND status = 'accepted'
     ORDER BY punched_at, id`,
    [workerId, siteId, workDate],
  );
  const punchIn = punches.rows.find((row) => row.kind === 'in') || null;
  const punchOut = [...punches.rows].reverse().find((row) => row.kind === 'out') || null;
  if (!punchIn || !punchOut) {
    if (existing.rowCount && existing.rows[0].status === 'draft') {
      await query('DELETE FROM timesheet_lines WHERE id = $1', [existing.rows[0].id]);
    }
    return null;
  }

  const ms = new Date(punchOut.punched_at) - new Date(punchIn.punched_at);
  const totalHours = Math.max(0, ms / 3600000);
  const normalHours = Math.min(8, totalHours);
  const otHours = Math.max(0, totalHours - 8);
  const warnings = [];
  if (otHours > 2) warnings.push('Overtime over 2 hours');
  if (totalHours > 10) warnings.push('Day over 10 hours');

  const workerResult = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
  const worker = workerResult.rows[0]
    ? {
      id: workerResult.rows[0].id,
      identity: workerResult.rows[0].identity,
      immigration: workerResult.rows[0].immigration,
      contract: workerResult.rows[0].contract,
      pay: workerResult.rows[0].pay,
      hireType: workerResult.rows[0].hire_type || '',
      steps: [],
    }
    : null;
  if (worker && readinessOf(worker).status === 'blocked') {
    warnings.push('Worker is blocked');
  }

  const site = await query(
    `SELECT s.client_id, c.legal_name FROM sites s JOIN clients c ON c.id = s.client_id WHERE s.id = $1`,
    [siteId],
  );
  const clientId = site.rows[0]?.client_id || null;
  const rate = worker ? await findRateForDay(worker, siteId, workDate) : null;
  const contractId = rate?.contract_id || null;
  if (!rate) warnings.push('Missing rate card');

  if (existing.rowCount) {
    if (existing.rows[0].status !== 'draft') return existing.rows[0];
    const fixed = await query(
      `UPDATE timesheet_lines SET
         client_id=$2, contract_id=$3, time_in=$4, time_out=$5, normal_hours=$6, ot_hours=$7,
         pay_rate=$8, bill_rate=$9, punch_in_id=$10, punch_out_id=$11, warnings=$12::jsonb
       WHERE id=$1 RETURNING *`,
      [
        existing.rows[0].id,
        clientId,
        contractId,
        punchIn.punched_at,
        punchOut.punched_at,
        Number(normalHours.toFixed(2)),
        Number(otHours.toFixed(2)),
        rate?.pay_normal || '',
        rate?.bill_normal || '',
        punchIn.id,
        punchOut.id,
        JSON.stringify(warnings),
      ],
    );
    return fixed.rows[0];
  }

  const created = await query(
    `INSERT INTO timesheet_lines (
       worker_id, site_id, client_id, contract_id, work_date, time_in, time_out,
       normal_hours, ot_hours, pay_rate, bill_rate, punch_in_id, punch_out_id, warnings, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'draft') RETURNING *`,
    [
      workerId,
      siteId,
      clientId,
      contractId,
      workDate,
      punchIn.punched_at,
      punchOut.punched_at,
      Number(normalHours.toFixed(2)),
      Number(otHours.toFixed(2)),
      rate?.pay_normal || '',
      rate?.bill_normal || '',
      punchIn.id,
      punchOut.id,
      JSON.stringify(warnings),
    ],
  );
  return created.rows[0];
}

/**
 * Phone/PIN worker punches: hard reject on bad face or outside fence (no exception queue).
 * Office punches skip face/location checks.
 */
export function evaluatePunch({
  site,
  lat,
  lng,
  accuracyM,
  faceDescriptor,
  storedDescriptor,
  source,
  pinOk,
  quickOut = false,
}) {
  const geo = insideGeofence(site, lat, lng, accuracyM);
  let faceResult = 'skipped';
  let faceScore = null;

  if (source === 'office') {
    return {
      refuse: false,
      faceResult: 'skipped',
      faceScore: null,
      insideGeofence: null,
      exception: false,
      exceptionReason: '',
      status: 'accepted',
      distance: null,
    };
  }

  if (geo.inside === false) {
    return {
      refuse: true,
      message: 'You are outside the site boundary. Move closer and try again.',
      faceResult: source === 'pin' ? 'pin' : 'skipped',
      faceScore: null,
      insideGeofence: false,
      exception: false,
      exceptionReason: '',
      status: 'rejected',
      distance: geo.distance,
    };
  }
  if (geo.inside == null) {
    return {
      refuse: true,
      message: geo.reason || 'Location could not be verified. Turn on GPS and try again.',
      faceResult: source === 'pin' ? 'pin' : 'skipped',
      faceScore: null,
      insideGeofence: null,
      exception: false,
      exceptionReason: '',
      status: 'rejected',
      distance: geo.distance,
    };
  }

  if (source === 'pin') {
    if (!pinOk) {
      return { refuse: true, message: 'PIN is wrong.' };
    }
    return {
      refuse: false,
      faceResult: 'pin',
      faceScore: null,
      insideGeofence: true,
      exception: false,
      exceptionReason: '',
      status: 'accepted',
      distance: geo.distance,
    };
  }

  if (quickOut) {
    return {
      refuse: false,
      faceResult: 'skipped',
      faceScore: null,
      insideGeofence: true,
      exception: false,
      exceptionReason: '',
      status: 'accepted',
      distance: geo.distance,
    };
  }

  if (!Array.isArray(storedDescriptor) || !storedDescriptor.length) {
    return {
      refuse: true,
      message: 'No face photo on file. Ask HR to enrol your face, or use a PIN if one was set.',
      faceResult: 'skipped',
      faceScore: null,
      insideGeofence: true,
      exception: false,
      exceptionReason: '',
      status: 'rejected',
      distance: geo.distance,
    };
  }

  const match = faceMatch(storedDescriptor, faceDescriptor);
  faceResult = match.result;
  faceScore = match.score;
  if (match.result !== 'matched') {
    return {
      refuse: true,
      message: match.result === 'not_matched'
        ? 'Face did not match. Try again in better light, facing the camera.'
        : 'Face could not be read. Try again in better light.',
      faceResult,
      faceScore,
      insideGeofence: true,
      exception: false,
      exceptionReason: '',
      status: 'rejected',
      distance: geo.distance,
    };
  }

  return {
    refuse: false,
    faceResult: 'matched',
    faceScore,
    insideGeofence: true,
    exception: false,
    exceptionReason: '',
    status: 'accepted',
    distance: geo.distance,
  };
}
