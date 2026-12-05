import { query } from './db.js';
import { faceMatch, insideGeofence } from './geo.js';
import { readinessOf } from './rules.js';
import { getSettings } from './settings.js';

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

export function dubaiTimeHHMM(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(value);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('hour')}:${get('minute')}`;
}

/** Active HR sign-in deadline for a work date, or null if none. */
export function activeSignInDeadline(settings, workDate) {
  const by = String(settings?.signInByTime || '').trim();
  if (!/^\d{2}:\d{2}$/.test(by)) return null;
  const from = String(settings?.signInRuleFrom || '').trim();
  const to = String(settings?.signInRuleTo || '').trim();
  const day = String(workDate || dubaiDate());
  if (from && day < from) return null;
  if (to && day > to) return null;
  return by;
}

export function isLateSignIn(settings, workDate, at = new Date()) {
  const deadline = activeSignInDeadline(settings, workDate);
  if (!deadline) return { late: false, deadline: null };
  const now = dubaiTimeHHMM(at);
  return { late: now > deadline, deadline, now };
}

const AUTO_SIGNOUT_HOURS = 12;

/**
 * Close accepted sign-ins that have no accepted out after AUTO_SIGNOUT_HOURS.
 * Out punch is timed at sign-in + 12h so next-day sign-in is free again.
 */
export async function autoCloseStaleSignIns(workerId = null) {
  const stale = await query(
    workerId
      ? `SELECT p.*
         FROM punches p
         WHERE p.kind = 'in'
           AND p.status = 'accepted'
           AND p.worker_id = $1
           AND p.punched_at <= now() - interval '${AUTO_SIGNOUT_HOURS} hours'
           AND NOT EXISTS (
             SELECT 1 FROM punches o
             WHERE o.worker_id = p.worker_id
               AND o.work_date = p.work_date
               AND o.kind = 'out'
               AND o.status IN ('accepted', 'pending')
               AND o.punched_at > p.punched_at
           )
         ORDER BY p.punched_at ASC, p.id ASC`
      : `SELECT p.*
         FROM punches p
         WHERE p.kind = 'in'
           AND p.status = 'accepted'
           AND p.punched_at <= now() - interval '${AUTO_SIGNOUT_HOURS} hours'
           AND NOT EXISTS (
             SELECT 1 FROM punches o
             WHERE o.worker_id = p.worker_id
               AND o.work_date = p.work_date
               AND o.kind = 'out'
               AND o.status IN ('accepted', 'pending')
               AND o.punched_at > p.punched_at
           )
         ORDER BY p.punched_at ASC, p.id ASC`,
    workerId ? [Number(workerId)] : [],
  );

  let closed = 0;
  for (const row of stale.rows) {
    const outAt = new Date(new Date(row.punched_at).getTime() + AUTO_SIGNOUT_HOURS * 3600000);
    await query(
      `INSERT INTO punches (
         worker_id, site_id, roster_shift_id, punched_at, kind, source, face_result, face_score, photo_path,
         lat, lng, accuracy_m, inside_geofence, exception, exception_reason, status, work_date,
         review_flag, device_fingerprint
       ) VALUES (
         $1,$2,$3,$4,'out','auto','skipped',null,'',
         $5,$6,$7,true,false,$9,'accepted',$8,
         'auto_sign_out',''
       )`,
      [
        row.worker_id,
        row.site_id,
        row.roster_shift_id || null,
        outAt.toISOString(),
        row.lat,
        row.lng,
        row.accuracy_m,
        row.work_date,
        `Auto signed out after ${AUTO_SIGNOUT_HOURS} hours`,
      ],
    );
    await rebuildTimesheetLine(row.worker_id, row.site_id, row.work_date);
    closed += 1;
  }
  return closed;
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
    reviewFlag: row.review_flag || '',
    deviceFingerprint: row.device_fingerprint || '',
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
    hourType: row.hour_type || 'normal',
    clientApproved: Boolean(row.client_approved),
    adjustmentOf: row.adjustment_of || null,
    adjustmentReason: row.adjustment_reason || '',
    payRate: row.pay_rate || '',
    billRate: row.bill_rate || '',
    status: row.status,
    punchInId: row.punch_in_id,
    punchOutId: row.punch_out_id,
    warnings: Array.isArray(row.warnings) ? row.warnings : (row.warnings || []),
  };
}

function pickRates(rate, hourType) {
  if (!rate) return { pay: '', bill: '' };
  if (hourType === 'ot') return { pay: rate.pay_ot || rate.pay_normal || '', bill: rate.bill_ot || rate.bill_normal || '' };
  if (hourType === 'night') return { pay: rate.pay_night || rate.pay_normal || '', bill: rate.bill_night || rate.bill_normal || '' };
  if (hourType === 'holiday') return { pay: rate.pay_holiday || rate.pay_normal || '', bill: rate.bill_holiday || rate.bill_normal || '' };
  return { pay: rate.pay_normal || '', bill: rate.bill_normal || '' };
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

  const settings = await getSettings();
  const ms = new Date(punchOut.punched_at) - new Date(punchIn.punched_at);
  const totalHours = Math.max(0, ms / 3600000);
  const inRamadan = settings.ramadanStart && settings.ramadanEnd
    && workDate >= settings.ramadanStart && workDate <= settings.ramadanEnd;
  const dayCap = inRamadan ? Number(settings.ramadanDayHours || 6) : Number(settings.standardDayHours || 8);
  const normalHours = Math.min(dayCap, totalHours);
  const otHours = Math.max(0, totalHours - dayCap);
  const holidays = Array.isArray(settings.publicHolidays) ? settings.publicHolidays : [];
  const restWeekday = settings.restWeekday == null ? 5 : Number(settings.restWeekday); // Friday default (UAE)
  const dow = new Date(`${workDate}T12:00:00`).getDay();
  const nightStartHour = Number(settings.nightOtStartHour ?? 21);
  const inHour = new Date(punchIn.punched_at).getHours();
  let hourType = 'normal';
  if (holidays.includes(workDate)) hourType = 'holiday';
  else if (dow === restWeekday) hourType = 'rest';
  else if (inRamadan) hourType = 'ramadan';
  else if (inHour >= nightStartHour || inHour < 5) hourType = 'night';
  else if (otHours > 0) hourType = 'ot';
  const warnings = [];
  if (otHours > Number(settings.otFlagHours || 2)) warnings.push('Overtime over 2 hours');
  if (totalHours > Number(settings.dayFlagHours || 10)) warnings.push('Day over 10 hours');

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
  const rateKey = hourType === 'ramadan' || hourType === 'rest' ? 'normal'
    : (hourType === 'holiday' ? 'holiday' : hourType === 'night' ? 'night' : hourType === 'ot' ? 'ot' : 'normal');
  const rates = pickRates(rate, rateKey);

  if (existing.rowCount) {
    if (existing.rows[0].status !== 'draft') return existing.rows[0];
    const fixed = await query(
      `UPDATE timesheet_lines SET
         client_id=$2, contract_id=$3, time_in=$4, time_out=$5, normal_hours=$6, ot_hours=$7,
         pay_rate=$8, bill_rate=$9, punch_in_id=$10, punch_out_id=$11, warnings=$12::jsonb, hour_type=$13
       WHERE id=$1 RETURNING *`,
      [
        existing.rows[0].id,
        clientId,
        contractId,
        punchIn.punched_at,
        punchOut.punched_at,
        Number(normalHours.toFixed(2)),
        Number(otHours.toFixed(2)),
        rates.pay,
        rates.bill,
        punchIn.id,
        punchOut.id,
        JSON.stringify(warnings),
        hourType,
      ],
    );
    return fixed.rows[0];
  }

  const created = await query(
    `INSERT INTO timesheet_lines (
       worker_id, site_id, client_id, contract_id, work_date, time_in, time_out,
       normal_hours, ot_hours, pay_rate, bill_rate, punch_in_id, punch_out_id, warnings, status, hour_type
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'draft',$15) RETURNING *`,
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
      rates.pay,
      rates.bill,
      punchIn.id,
      punchOut.id,
      JSON.stringify(warnings),
      hourType,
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

  const fenceMode = site.outside_fence === 'flag' || site.outsideFence === 'flag' ? 'flag' : 'block';
  if (geo.inside === false && fenceMode === 'block') {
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

  const outsideFlag = geo.inside === false && fenceMode === 'flag';

  function finish(base) {
    if (!outsideFlag || base.refuse) return base;
    return {
      ...base,
      insideGeofence: false,
      exception: true,
      exceptionReason: [base.exceptionReason, 'Outside site fence — needs HR review'].filter(Boolean).join(' · '),
      status: 'pending',
    };
  }

  if (source === 'pin') {
    if (!pinOk) {
      return { refuse: true, message: 'PIN is wrong.' };
    }
    return finish({
      refuse: false,
      faceResult: 'pin',
      faceScore: null,
      insideGeofence: true,
      exception: false,
      exceptionReason: '',
      status: 'accepted',
      distance: geo.distance,
    });
  }

  if (quickOut) {
    return finish({
      refuse: false,
      faceResult: 'skipped',
      faceScore: null,
      insideGeofence: true,
      exception: false,
      exceptionReason: '',
      status: 'accepted',
      distance: geo.distance,
    });
  }

  if (!Array.isArray(storedDescriptor) || !storedDescriptor.length) {
    return {
      refuse: true,
      message: 'No face photo on file. Ask HR to enrol your face, or use a PIN if one was set.',
      faceResult: 'skipped',
      faceScore: null,
      insideGeofence: geo.inside,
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
        ? 'Face did not match your enrolled photo. Remove any cap or glasses, face the camera, and try again.'
        : 'Face could not be read. Remove cap/glasses, face the light, and try again.',
      faceResult,
      faceScore,
      insideGeofence: geo.inside,
      exception: false,
      exceptionReason: '',
      status: 'rejected',
      distance: geo.distance,
    };
  }

  return finish({
    refuse: false,
    faceResult: 'matched',
    faceScore,
    insideGeofence: true,
    exception: false,
    exceptionReason: '',
    status: 'accepted',
    distance: geo.distance,
  });
}
