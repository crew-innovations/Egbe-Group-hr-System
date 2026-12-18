import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { randomBytes } from 'node:crypto';
import { query } from './db.js';
import { writeAudit } from './audit.js';
import { createNotification, notifyOfficeCap } from './notify.js';
import { companyFromSettings, getSettings, money, moneyText } from './settings.js';
import { sendMailSafe } from './mail.js';
import { parseCvFile, toAnonymousShareProfile } from './cvParse.js';
import { publishVacancy } from './website.js';
import {
  buildRecruitmentAgreementPdf,
  buildRecruitmentInvoicePdf,
  sendPdf,
} from './pdfDocs.js';

const REQUEST_STATUSES = [
  'draft', 'submitted', 'under_review', 'changes_requested', 'approved', 'rejected',
  'vacancy_published', 'sourcing', 'candidates_submitted', 'interviews', 'candidate_selected',
  'placement_in_progress', 'completed', 'cancelled', 'on_hold', 'closed_no_selection', 'refunded',
];

/** Forward-only pipeline used for automatic status advances. */
const REQUEST_PIPELINE_ORDER = [
  'draft',
  'submitted',
  'under_review',
  'approved',
  'vacancy_published',
  'sourcing',
  'candidates_submitted',
  'interviews',
  'candidate_selected',
  'placement_in_progress',
  'completed',
];

const REQUEST_AUTO_LOCK = new Set([
  'draft', 'rejected', 'cancelled', 'closed_no_selection', 'refunded', 'on_hold', 'changes_requested',
]);

function padRef(prefix, id) {
  return `${prefix}-${String(id).padStart(4, '0')}`;
}

function pipelineIndex(status) {
  return REQUEST_PIPELINE_ORDER.indexOf(String(status || ''));
}

function asJson(value, fallback = {}) {
  if (!value) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function decimalMoney(value) {
  const n = money(value);
  return moneyText(Number.isFinite(n) ? n : 0);
}

function roundMoney(value) {
  return Math.round((money(value) + Number.EPSILON) * 100) / 100;
}

async function logActivity({
  actorUserId, clientId, entityType, entityId, action, previousValue = null, newValue = null,
}) {
  await query(
    `INSERT INTO recruitment_activity_log
      (actor_user_id, client_id, entity_type, entity_id, action, previous_value, new_value)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
    [
      actorUserId || null,
      clientId || null,
      String(entityType),
      entityId == null ? '' : String(entityId),
      String(action),
      JSON.stringify(previousValue),
      JSON.stringify(newValue),
    ],
  );
}

async function pushRequestStatus(requestId, toStatus, actorUserId, notes = '') {
  const found = await query('SELECT * FROM recruitment_requests WHERE id = $1', [requestId]);
  if (!found.rowCount) return null;
  const row = found.rows[0];
  const fromStatus = row.status;
  if (fromStatus === toStatus) return row;
  await query(
    `UPDATE recruitment_requests SET status = $2, updated_at = now() WHERE id = $1`,
    [requestId, toStatus],
  );
  await query(
    `INSERT INTO recruitment_request_status_history
      (request_id, from_status, to_status, notes, actor_user_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [requestId, fromStatus, toStatus, notes || '', actorUserId || null],
  );
  await logActivity({
    actorUserId,
    clientId: row.client_id,
    entityType: 'recruitment_request',
    entityId: requestId,
    action: 'status_change',
    previousValue: { status: fromStatus },
    newValue: { status: toStatus, notes },
  });
  return { ...row, status: toStatus };
}

/**
 * Advance request status from hiring evidence (submissions, interviews, selection, placements).
 * Never moves backwards; skips locked / decision statuses (hold, rejected, etc.).
 */
async function syncRequestStatusFromProgress(requestId, actorUserId = null) {
  const found = await query('SELECT * FROM recruitment_requests WHERE id = $1', [requestId]);
  if (!found.rowCount) return null;
  const request = found.rows[0];
  if (REQUEST_AUTO_LOCK.has(request.status)) return request;

  const openings = Math.max(1, Number(request.number_of_openings) || 1);
  const [subs, ints, placements] = await Promise.all([
    query(
      `SELECT client_status FROM recruitment_submissions WHERE recruitment_request_id = $1`,
      [requestId],
    ),
    query(
      `SELECT i.id
       FROM recruitment_interviews i
       JOIN recruitment_submissions s ON s.id = i.submission_id
       WHERE s.recruitment_request_id = $1
       LIMIT 1`,
      [requestId],
    ),
    query(
      `SELECT status FROM recruitment_placements WHERE recruitment_request_id = $1`,
      [requestId],
    ),
  ]);

  const completedPlacements = placements.rows.filter((p) => (
    ['joined', 'placement_completed'].includes(String(p.status || ''))
  )).length;
  const activePlacements = placements.rows.filter((p) => (
    !['cancelled', 'failed'].includes(String(p.status || ''))
  )).length;
  const selectedSubs = subs.rows.filter((s) => String(s.client_status) === 'selected').length;

  let inferred = null;
  // Openings fulfilled by selection alone → completed (placements can continue in parallel).
  if (selectedSubs >= openings || completedPlacements >= openings) inferred = 'completed';
  else if (activePlacements > 0 || completedPlacements > 0) inferred = 'placement_in_progress';
  else if (selectedSubs > 0) inferred = 'candidate_selected';
  else if (ints.rowCount > 0) inferred = 'interviews';
  else if (subs.rowCount > 0) inferred = 'candidates_submitted';
  else if (request.vacancy_id) inferred = request.status === 'sourcing' ? 'sourcing' : 'vacancy_published';

  if (!inferred) return request;

  const curIdx = pipelineIndex(request.status);
  const nextIdx = pipelineIndex(inferred);
  if (nextIdx > curIdx) {
    return pushRequestStatus(
      requestId,
      inferred,
      actorUserId,
      'Auto-updated when hiring progress was fulfilled',
    );
  }
  return request;
}

function mapRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.client_name || '',
    requestReference: row.request_reference,
    title: row.title || '',
    jobTitle: row.job_title || '',
    department: row.department || '',
    numberOfOpenings: row.number_of_openings || 1,
    location: row.location || '',
    employmentType: row.employment_type || '',
    experienceRequired: row.experience_required || '',
    educationRequired: row.education_required || '',
    requiredSkills: row.required_skills || '',
    responsibilities: row.responsibilities || '',
    salaryMin: row.salary_min || '',
    salaryMax: row.salary_max || '',
    currency: row.currency || 'AED',
    workingHours: row.working_hours || '',
    requiredJoiningDate: row.required_joining_date || '',
    jobDescription: row.job_description || '',
    additionalRequirements: row.additional_requirements || '',
    priority: row.priority || 'normal',
    status: row.status,
    internalNotes: row.internal_notes || '',
    changeRequestNotes: row.change_request_notes || '',
    assignedTo: row.assigned_to || null,
    vacancyId: row.vacancy_id || null,
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSubmissionOffice(row) {
  return {
    id: row.id,
    candidateId: row.candidate_id,
    candidateName: row.candidate_name || '',
    candidateEmail: row.candidate_email || '',
    candidatePhone: row.candidate_phone || '',
    candidateReference: row.candidate_reference || '',
    originalCvStored: row.cv_stored || '',
    originalCvName: row.cv_name || '',
    vacancyId: row.vacancy_id,
    vacancyTitle: row.vacancy_title || '',
    recruitmentRequestId: row.recruitment_request_id,
    requestReference: row.request_reference || '',
    clientId: row.client_id,
    clientName: row.client_name || '',
    submissionReference: row.submission_reference,
    anonymousCode: row.anonymous_code,
    anonymousProfile: asJson(row.anonymous_profile),
    screening: asJson(row.screening),
    screeningStatus: row.screening_status,
    redactedCvStored: row.redacted_cv_stored || '',
    redactedCvName: row.redacted_cv_name || '',
    redactionStatus: row.redaction_status,
    redactionNotes: row.redaction_notes || '',
    approvalStatus: row.approval_status,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    sharedAt: row.shared_at,
    clientStatus: row.client_status,
    clientFeedback: row.client_feedback || '',
    clientRejectReason: row.client_reject_reason || '',
    viewedAt: row.viewed_at,
    identityRevealed: Boolean(row.identity_revealed),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSubmissionClient(row) {
  return {
    id: row.id,
    anonymousCode: row.anonymous_code,
    submissionReference: row.submission_reference,
    recruitmentRequestId: row.recruitment_request_id,
    requestReference: row.request_reference || '',
    vacancyId: row.vacancy_id,
    vacancyTitle: row.vacancy_title || '',
    anonymousProfile: asJson(row.anonymous_profile),
    hasRedactedCv: Boolean(row.redacted_cv_stored),
    redactedCvName: row.redacted_cv_name || '',
    clientStatus: row.client_status,
    clientFeedback: row.client_feedback || '',
    clientRejectReason: row.client_reject_reason || '',
    viewedAt: row.viewed_at,
    sharedAt: row.shared_at,
    identityRevealed: Boolean(row.identity_revealed),
    revealedName: row.identity_revealed ? (row.candidate_name || '') : undefined,
    revealedEmail: row.identity_revealed ? (row.candidate_email || '') : undefined,
    revealedPhone: row.identity_revealed ? (row.candidate_phone || '') : undefined,
  };
}

function mapInterview(row, { internal = false } = {}) {
  const base = {
    id: row.id,
    submissionId: row.submission_id,
    anonymousCode: row.anonymous_code || '',
    interviewReference: row.interview_reference,
    roundNumber: row.round_number,
    interviewType: row.interview_type,
    scheduledAt: row.scheduled_at,
    timezone: row.timezone || 'Asia/Dubai',
    location: row.location || '',
    meetingPlatform: row.meeting_platform || '',
    meetingLink: row.meeting_link || '',
    interviewerName: row.interviewer_name || '',
    interviewerDesignation: row.interviewer_designation || '',
    instructions: row.instructions || '',
    notes: row.notes || '',
    preferredDate: row.preferred_date || '',
    preferredTime: row.preferred_time || '',
    candidateConfirmation: row.candidate_confirmation,
    clientConfirmation: row.client_confirmation,
    attendanceStatus: row.attendance_status,
    feedback: asJson(row.feedback),
    result: row.result || '',
    rescheduledFromId: row.rescheduled_from_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    requestReference: row.request_reference || '',
    clientName: row.client_name || '',
    jobTitle: row.job_title || row.request_title || '',
    requestTitle: row.request_title || '',
  };
  if (internal) {
    base.internalNotes = row.internal_notes || '';
    base.candidateId = row.candidate_id || null;
    base.candidateName = row.candidate_name || '';
    base.candidateEmail = row.candidate_email || '';
    base.candidateNotifiedAt = row.candidate_notified_at || null;
  }
  return base;
}

function formatInterviewWhen(row) {
  if (row.scheduled_at || row.scheduledAt) {
    const raw = row.scheduled_at || row.scheduledAt;
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString('en-GB', {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    return String(raw).slice(0, 16).replace('T', ' ');
  }
  const date = row.preferred_date || row.preferredDate || '';
  const time = row.preferred_time || row.preferredTime || '';
  return [date, time].filter(Boolean).join(' ') || 'To be confirmed';
}

async function emailCandidateInterviewInvite({ interview, candidate, request, notifyClient = true }) {
  const to = String(candidate?.email || '').trim();
  if (!to) {
    const err = new Error('This candidate has no email on their profile. Add an email under Candidates first.');
    err.code = 'NO_CANDIDATE_EMAIL';
    throw err;
  }
  const settings = await getSettings().catch(() => ({}));
  const company = companyFromSettings(settings);
  const brand = company.name || company.legal || 'EGBE';
  const role = request?.job_title || request?.title || interview.jobTitle || 'the open role';
  const typeLabel = String(interview.interview_type || interview.interviewType || 'online').replace(/_/g, ' ');
  const when = formatInterviewWhen(interview);
  const tz = interview.timezone || 'Asia/Dubai';
  const location = interview.location || '';
  const platform = interview.meeting_platform || interview.meetingPlatform || '';
  const link = interview.meeting_link || interview.meetingLink || '';
  const interviewer = [interview.interviewer_name || interview.interviewerName, interview.interviewer_designation || interview.interviewerDesignation]
    .filter(Boolean)
    .join(', ');
  const instructions = interview.instructions || '';
  const ref = interview.interview_reference || interview.interviewReference || '';
  const candidateName = candidate.name || 'Candidate';

  const lines = [
    `Hello ${candidateName},`,
    '',
    `${brand} has scheduled an interview with you for: ${role}.`,
    '',
    `Reference: ${ref}`,
    `Type: ${typeLabel}`,
    `When: ${when} (${tz})`,
  ];
  if (location) lines.push(`Location / office: ${location}`);
  if (platform) lines.push(`Platform: ${platform}`);
  if (link) lines.push(`Meeting link: ${link}`);
  if (interviewer) lines.push(`Interviewer: ${interviewer}`);
  if (instructions) {
    lines.push('', 'Instructions:', instructions);
  }
  lines.push(
    '',
    'Please reply to confirm you can attend, or tell us if you need to reschedule.',
    '',
    `Regards,`,
    brand,
  );
  const text = lines.join('\n');
  const html = `<p>Hello ${escapeHtml(candidateName)},</p>
<p><strong>${escapeHtml(brand)}</strong> has scheduled an interview with you for: <strong>${escapeHtml(role)}</strong>.</p>
<ul>
<li><strong>Reference:</strong> ${escapeHtml(ref)}</li>
<li><strong>Type:</strong> ${escapeHtml(typeLabel)}</li>
<li><strong>When:</strong> ${escapeHtml(when)} (${escapeHtml(tz)})</li>
${location ? `<li><strong>Location / office:</strong> ${escapeHtml(location)}</li>` : ''}
${platform ? `<li><strong>Platform:</strong> ${escapeHtml(platform)}</li>` : ''}
${link ? `<li><strong>Meeting link:</strong> <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></li>` : ''}
${interviewer ? `<li><strong>Interviewer:</strong> ${escapeHtml(interviewer)}</li>` : ''}
</ul>
${instructions ? `<p><strong>Instructions</strong><br/>${escapeHtml(instructions).replace(/\n/g, '<br/>')}</p>` : ''}
<p>Please reply to confirm you can attend, or tell us if you need to reschedule.</p>
<p>Regards,<br/>${escapeHtml(brand)}</p>`;

  const mailed = await sendMailSafe({
    to,
    subject: `Interview invitation — ${role} (${ref})`,
    text,
    html,
  });
  if (mailed.skipped) {
    const err = new Error('Email is not configured. Open Settings and enter SMTP host, user, and password.');
    err.code = 'SMTP_NOT_CONFIGURED';
    throw err;
  }
  if (!mailed.ok) {
    const err = new Error(mailed.error || 'Could not send the interview email.');
    err.code = 'MAIL_FAILED';
    throw err;
  }

  await query(
    `UPDATE recruitment_interviews SET candidate_notified_at = now(), updated_at = now() WHERE id = $1`,
    [interview.id],
  );

  if (notifyClient && (interview.client_id || request?.client_id)) {
    const clientId = interview.client_id || request.client_id;
    const requestId = interview.recruitment_request_id || request?.id;
    await notifyClientUsers(clientId, {
      title: 'Interview scheduled with candidate',
      body: `${ref} · ${when}`,
      link: requestId ? `/client/recruitment/requests/${requestId}` : '/client/recruitment/finance',
      kind: 'request',
    }).catch(() => {});
  }

  return { ok: true, to };
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function mapAgreement(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.client_name || '',
    recruitmentRequestId: row.recruitment_request_id,
    agreementReference: row.agreement_reference,
    version: row.version,
    documentStored: row.document_stored || '',
    documentName: row.document_name || '',
    feeMethod: row.fee_method,
    feeValue: row.fee_value,
    currency: row.currency || 'AED',
    feeTrigger: row.fee_trigger,
    advanceEnabled: Boolean(row.advance_enabled),
    advancePercentage: row.advance_percentage || '50',
    refundPolicy: row.refund_policy || '',
    protectionPeriodDays: row.protection_period_days || 365,
    termsText: row.terms_text || '',
    status: row.status,
    acceptedBy: row.accepted_by,
    acceptedAt: row.accepted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapInvoice(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.client_name || '',
    recruitmentRequestId: row.recruitment_request_id,
    placementId: row.placement_id,
    agreementId: row.agreement_id,
    invoiceReference: row.invoice_reference,
    invoiceType: row.invoice_type,
    totalFee: row.total_fee,
    advanceAmount: row.advance_amount,
    balanceAmount: row.balance_amount,
    amountDue: row.amount_due,
    amountPaid: row.amount_paid,
    currency: row.currency || 'AED',
    issueDate: row.issue_date || '',
    dueDate: row.due_date || '',
    status: row.status,
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPlacement(row) {
  return {
    id: row.id,
    submissionId: row.submission_id,
    anonymousCode: row.anonymous_code || '',
    recruitmentRequestId: row.recruitment_request_id,
    requestReference: row.request_reference || '',
    clientId: row.client_id,
    clientName: row.client_name || '',
    candidateId: row.candidate_id,
    candidateName: row.candidate_name || '',
    selectedAt: row.selected_at,
    offerStatus: row.offer_status,
    offerSalary: row.offer_salary || '',
    expectedJoiningDate: row.expected_joining_date || '',
    actualJoiningDate: row.actual_joining_date || '',
    feeTriggerReachedAt: row.fee_trigger_reached_at,
    status: row.status,
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRefund(row) {
  return {
    id: row.id,
    paymentId: row.payment_id,
    invoiceId: row.invoice_id,
    clientId: row.client_id,
    clientName: row.client_name || '',
    recruitmentRequestId: row.recruitment_request_id,
    amount: row.amount,
    currency: row.currency || 'AED',
    reason: row.reason || '',
    eligibilityStatus: row.eligibility_status,
    approvalStatus: row.approval_status,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    refundMethod: row.refund_method || '',
    refundReference: row.refund_reference || '',
    refundedAt: row.refunded_at,
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function notifyClientUsers(clientId, payload) {
  if (!clientId) return;
  const users = await query(
    `SELECT id FROM users WHERE role = 'client' AND client_id = $1`,
    [clientId],
  );
  await Promise.all(users.rows.map((row) => createNotification(row.id, {
    ...payload,
    kind: payload.kind || 'request',
  })));
}

async function loadAgreementForRequest(requestId, clientId) {
  const result = await query(
    `SELECT * FROM recruitment_agreements
     WHERE client_id = $1
       AND (recruitment_request_id = $2 OR recruitment_request_id IS NULL)
       AND status IN ('accepted', 'active')
     ORDER BY
       CASE WHEN recruitment_request_id = $2 THEN 0 ELSE 1 END,
       version DESC, id DESC
     LIMIT 1`,
    [clientId, requestId],
  );
  return result.rows[0] || null;
}

function feeFromAgreement(agreement, offerSalary = '') {
  const method = agreement.fee_method || 'fixed';
  const value = money(agreement.fee_value);
  if (method === 'percent_salary') {
    const salary = money(offerSalary);
    return roundMoney(salary * (value / 100));
  }
  return roundMoney(value);
}

async function createInvoiceRecord({
  clientId, requestId, placementId, agreementId, invoiceType, totalFee, advanceAmount, balanceAmount,
  amountDue, currency, dueDate, notes, createdBy,
}) {
  const inserted = await query(
    `INSERT INTO recruitment_invoices
      (client_id, recruitment_request_id, placement_id, agreement_id, invoice_reference, invoice_type,
       total_fee, advance_amount, balance_amount, amount_due, amount_paid, currency, issue_date, due_date,
       status, notes, created_by)
     VALUES ($1,$2,$3,$4,'PENDING',$5,$6,$7,$8,$9,'0',$10,$11,$12,'issued',$13,$14)
     RETURNING *`,
    [
      clientId, requestId || null, placementId || null, agreementId || null, invoiceType,
      decimalMoney(totalFee), decimalMoney(advanceAmount), decimalMoney(balanceAmount),
      decimalMoney(amountDue), currency || 'AED',
      new Date().toISOString().slice(0, 10), dueDate || '', notes || '', createdBy || null,
    ],
  );
  const row = inserted.rows[0];
  const reference = padRef(invoiceType === 'advance' ? 'RADV' : 'RINV', row.id);
  await query(
    `UPDATE recruitment_invoices SET invoice_reference = $2 WHERE id = $1`,
    [row.id, reference],
  );
  return { ...row, invoice_reference: reference };
}

async function maybeIssueFeeInvoice(placement, actorUserId) {
  const agreement = await loadAgreementForRequest(placement.recruitment_request_id, placement.client_id);
  if (!agreement) return null;
  const trigger = agreement.fee_trigger || 'joining';
  const status = placement.status;
  const triggerOk = (
    (trigger === 'selection' && ['selected_by_client', 'offer_in_progress', 'offer_sent', 'offer_accepted', 'joining_pending', 'joined', 'placement_completed'].includes(status))
    || (trigger === 'offer_acceptance' && ['offer_accepted', 'joining_pending', 'joined', 'placement_completed'].includes(status))
    || (trigger === 'joining' && ['joined', 'placement_completed'].includes(status))
  );
  if (!triggerOk) return null;

  const existing = await query(
    `SELECT id FROM recruitment_invoices
     WHERE placement_id = $1 AND invoice_type IN ('final', 'balance') AND status <> 'cancelled'`,
    [placement.id],
  );
  if (existing.rowCount) return null;

  const totalFee = feeFromAgreement(agreement, placement.offer_salary);
  let advanceCredited = 0;
  if (agreement.advance_enabled) {
    const advances = await query(
      `SELECT amount_paid, amount_due, advance_amount, status FROM recruitment_invoices
       WHERE recruitment_request_id = $1 AND invoice_type = 'advance' AND status IN ('paid', 'partially_paid', 'issued', 'awaiting_payment')`,
      [placement.recruitment_request_id],
    );
    for (const inv of advances.rows) {
      const paid = money(inv.amount_paid);
      const reserved = money(inv.advance_amount) || money(inv.amount_due);
      // Prefer what was paid; otherwise reserve the advance due so the balance is the remaining half.
      advanceCredited += paid > 0 ? paid : reserved;
    }
  }
  const balance = Math.max(0, roundMoney(totalFee - advanceCredited));
  if (balance <= 0) return null;
  const invoice = await createInvoiceRecord({
    clientId: placement.client_id,
    requestId: placement.recruitment_request_id,
    placementId: placement.id,
    agreementId: agreement.id,
    invoiceType: advanceCredited > 0 ? 'balance' : 'final',
    totalFee,
    advanceAmount: advanceCredited,
    balanceAmount: balance,
    amountDue: balance,
    currency: agreement.currency || 'AED',
    notes: `Fee trigger: ${trigger}`,
    createdBy: actorUserId,
  });
  await query(
    `UPDATE recruitment_placements SET fee_trigger_reached_at = now(), updated_at = now() WHERE id = $1`,
    [placement.id],
  );
  await notifyClientUsers(placement.client_id, {
    title: 'Recruitment invoice issued',
    body: `${invoice.invoice_reference} for ${decimalMoney(balance)} ${agreement.currency || 'AED'}`,
    link: '/client/recruitment/finance',
    kind: 'request',
  });
  return invoice;
}

/** Ensure a placement row exists for a selected submission, then try fee invoicing. */
async function ensurePlacementAndMaybeInvoice(submission, actorUserId, { offerSalary = '', expectedJoiningDate = '' } = {}) {
  let placement = await query(
    `SELECT * FROM recruitment_placements
     WHERE submission_id = $1 AND status <> 'placement_cancelled'
     ORDER BY id DESC LIMIT 1`,
    [submission.id],
  );
  if (!placement.rowCount) {
    const inserted = await query(
      `INSERT INTO recruitment_placements
        (submission_id, recruitment_request_id, client_id, candidate_id, selected_at,
         offer_status, offer_salary, expected_joining_date, status)
       VALUES ($1,$2,$3,$4,now(),'selected_by_client',$5,$6,'selected_by_client')
       RETURNING *`,
      [
        submission.id,
        submission.recruitment_request_id,
        submission.client_id,
        submission.candidate_id,
        String(offerSalary || '').trim(),
        String(expectedJoiningDate || '').trim(),
      ],
    );
    placement = inserted;
  }
  const row = placement.rows[0];
  await maybeIssueFeeInvoice(row, actorUserId).catch(() => null);
  return row;
}

export function registerRecruitmentRoutes(app, ctx) {
  const { HttpError, requirePortal, uploadDir } = ctx;

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function assertSalaryRange(minRaw, maxRaw) {
    const min = String(minRaw || '').trim();
    const max = String(maxRaw || '').trim();
    if (!min || !max) return;
    const minN = Number(min);
    const maxN = Number(max);
    if (Number.isFinite(minN) && Number.isFinite(maxN) && maxN < minN) {
      throw new HttpError(400, 'Maximum salary must be greater than or equal to minimum salary.');
    }
  }

  function assertNotPastDate(value, label) {
    const date = String(value || '').trim().slice(0, 10);
    if (!date) return;
    if (date < todayIso()) {
      throw new HttpError(400, `${label} cannot be in the past.`);
    }
  }

  async function assertCandidateAvailable(candidateId) {
    const candidate = await query('SELECT id, status, worker_id, name FROM candidates WHERE id = $1', [candidateId]);
    if (!candidate.rowCount) throw new HttpError(404, 'That candidate was not found.');
    const row = candidate.rows[0];
    if (row.status === 'placed' || row.worker_id) {
      throw new HttpError(400, `${row.name || 'That candidate'} is already hired and cannot be offered to another client.`);
    }
    return row;
  }

  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (_req, file, cb) => {
        cb(null, `${randomBytes(12).toString('hex')}${path.extname(file.originalname).toLowerCase()}`);
      },
    }),
    limits: { fileSize: 8 * 1024 * 1024 },
  });

  function requireRecruitmentRead(user) {
    requirePortal(user);
    if (!user.caps.recruitmentRead && !user.caps.candidateRead) {
      throw new HttpError(403, 'You do not have access to recruitment.');
    }
  }

  function requireRecruitmentWrite(user) {
    requirePortal(user);
    if (!user.caps.recruitmentWrite && !user.caps.candidateWrite) {
      throw new HttpError(403, 'You cannot change recruitment records.');
    }
  }

  function requireRecruitmentApprove(user) {
    requirePortal(user);
    if (!user.caps.recruitmentApprove) {
      throw new HttpError(403, 'Only an authorised reviewer can approve this.');
    }
  }

  function requireRecruitmentFinance(user) {
    requirePortal(user);
    if (!user.caps.recruitmentFinance) {
      throw new HttpError(403, 'Only finance or an administrator can change fees and refunds.');
    }
  }

  function requireClientUser(user) {
    if (!user || user.portal !== 'client' || !user.clientId) {
      throw new HttpError(401, 'Client sign-in required.');
    }
  }

  async function getRequestOr404(id, clientId = null) {
    const result = await query(
      `SELECT r.*, c.legal_name AS client_name
       FROM recruitment_requests r
       JOIN clients c ON c.id = r.client_id
       WHERE r.id = $1 ${clientId ? 'AND r.client_id = $2' : ''}`,
      clientId ? [id, clientId] : [id],
    );
    if (!result.rowCount) throw new HttpError(404, 'That recruitment request was not found.');
    return result.rows[0];
  }

  async function getSubmissionOr404(id, { clientId = null, sharedOnly = false } = {}) {
    const clauses = ['s.id = $1'];
    const params = [id];
    if (clientId) {
      params.push(clientId);
      clauses.push(`s.client_id = $${params.length}`);
    }
    if (sharedOnly) clauses.push(`s.approval_status = 'shared'`);
    const result = await query(
      `SELECT s.*,
              c.name AS candidate_name, c.email AS candidate_email, c.phone AS candidate_phone,
              c.reference AS candidate_reference, c.cv_stored, c.cv_name,
              v.title AS vacancy_title,
              r.request_reference, cl.legal_name AS client_name
       FROM recruitment_submissions s
       JOIN candidates c ON c.id = s.candidate_id
       JOIN recruitment_requests r ON r.id = s.recruitment_request_id
       JOIN clients cl ON cl.id = s.client_id
       LEFT JOIN vacancies v ON v.id = s.vacancy_id
       WHERE ${clauses.join(' AND ')}`,
      params,
    );
    if (!result.rowCount) throw new HttpError(404, 'That candidate submission was not found.');
    return result.rows[0];
  }

  // ─── Dashboard ───────────────────────────────────────────────
  app.get('/api/recruitment/overview', async (req, res) => {
    requireRecruitmentRead(req.user);
    const [requests, submissions, interviews, placements, invoices, refunds] = await Promise.all([
      query(`SELECT status, COUNT(*)::int AS count FROM recruitment_requests GROUP BY status`),
      query(`SELECT approval_status, client_status, COUNT(*)::int AS count FROM recruitment_submissions GROUP BY approval_status, client_status`),
      query(`SELECT attendance_status, COUNT(*)::int AS count FROM recruitment_interviews GROUP BY attendance_status`),
      query(`SELECT status, COUNT(*)::int AS count FROM recruitment_placements GROUP BY status`),
      query(`SELECT status, COUNT(*)::int AS count FROM recruitment_invoices GROUP BY status`),
      query(`SELECT approval_status, COUNT(*)::int AS count FROM recruitment_refunds GROUP BY approval_status`),
    ]);
    const countBy = (rows, key) => rows.reduce((acc, row) => {
      acc[row[key] || 'unknown'] = (acc[row[key] || 'unknown'] || 0) + Number(row.count || 0);
      return acc;
    }, {});
    res.json({
      requests: countBy(requests.rows, 'status'),
      submissionsByApproval: countBy(submissions.rows, 'approval_status'),
      submissionsByClient: countBy(submissions.rows, 'client_status'),
      interviews: countBy(interviews.rows, 'attendance_status'),
      placements: countBy(placements.rows, 'status'),
      invoices: countBy(invoices.rows, 'status'),
      refunds: countBy(refunds.rows, 'approval_status'),
    });
  });

  // ─── Requests (office) ───────────────────────────────────────
  app.get('/api/recruitment/requests', async (req, res) => {
    requireRecruitmentRead(req.user);
    const clauses = [];
    const params = [];
    if (req.query.status) {
      params.push(String(req.query.status));
      clauses.push(`r.status = $${params.length}`);
    }
    if (req.query.clientId) {
      params.push(Number(req.query.clientId));
      clauses.push(`r.client_id = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const result = await query(
      `SELECT r.*, c.legal_name AS client_name
       FROM recruitment_requests r
       JOIN clients c ON c.id = r.client_id
       ${where}
       ORDER BY r.updated_at DESC, r.id DESC
       LIMIT 500`,
      params,
    );
    res.json({ requests: result.rows.map(mapRequest) });
  });

  app.post('/api/recruitment/requests', async (req, res) => {
    requireRecruitmentWrite(req.user);
    const clientId = Number(req.body.clientId);
    if (!clientId) throw new HttpError(400, 'Select a client.');
    const client = await query('SELECT id FROM clients WHERE id = $1', [clientId]);
    if (!client.rowCount) throw new HttpError(404, 'That client was not found.');
    const title = String(req.body.title || req.body.jobTitle || '').trim();
    if (!title) throw new HttpError(400, 'Enter a request title.');
    assertSalaryRange(req.body.salaryMin, req.body.salaryMax);
    assertNotPastDate(req.body.requiredJoiningDate, 'Joining date');
    const status = req.body.submit ? 'submitted' : 'draft';
    const inserted = await query(
      `INSERT INTO recruitment_requests
        (client_id, request_reference, title, job_title, department, number_of_openings, location,
         employment_type, experience_required, education_required, required_skills, responsibilities,
         salary_min, salary_max, currency, working_hours, required_joining_date, job_description,
         additional_requirements, priority, status, internal_notes, assigned_to, created_by)
       VALUES ($1,'PENDING',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
       RETURNING *`,
      [
        clientId, title, String(req.body.jobTitle || title).trim(),
        String(req.body.department || '').trim(),
        Math.max(1, Number(req.body.numberOfOpenings) || 1),
        String(req.body.location || '').trim(),
        String(req.body.employmentType || '').trim(),
        String(req.body.experienceRequired || '').trim(),
        String(req.body.educationRequired || '').trim(),
        String(req.body.requiredSkills || '').trim(),
        String(req.body.responsibilities || '').trim(),
        String(req.body.salaryMin || '').trim(),
        String(req.body.salaryMax || '').trim(),
        String(req.body.currency || 'AED').trim() || 'AED',
        String(req.body.workingHours || '').trim(),
        String(req.body.requiredJoiningDate || '').trim(),
        String(req.body.jobDescription || '').trim(),
        String(req.body.additionalRequirements || '').trim(),
        String(req.body.priority || 'normal').trim() || 'normal',
        status,
        String(req.body.internalNotes || '').trim(),
        req.body.assignedTo ? Number(req.body.assignedTo) : null,
        req.user.id,
      ],
    );
    const row = inserted.rows[0];
    const reference = padRef('REQ', row.id);
    await query(`UPDATE recruitment_requests SET request_reference = $2 WHERE id = $1`, [row.id, reference]);
    await query(
      `INSERT INTO recruitment_request_status_history (request_id, from_status, to_status, notes, actor_user_id)
       VALUES ($1, '', $2, $3, $4)`,
      [row.id, status, 'Created', req.user.id],
    );
    if (status === 'submitted') {
      await notifyOfficeCap('recruitmentApprove', {
        title: 'New recruitment request',
        body: `${reference} — ${title}`,
        link: `/hr/recruitment/requests/${row.id}`,
        kind: 'request',
      }).catch(() => notifyOfficeCap('candidateWrite', {
        title: 'New recruitment request',
        body: `${reference} — ${title}`,
        link: `/hr/recruitment/requests/${row.id}`,
        kind: 'request',
      }));
    }
    const full = await getRequestOr404(row.id);
    res.status(201).json({ request: mapRequest(full) });
  });

  app.get('/api/recruitment/requests/:id', async (req, res) => {
    requireRecruitmentRead(req.user);
    await syncRequestStatusFromProgress(req.params.id, req.user.id).catch(() => {});
    const row = await getRequestOr404(req.params.id);
    const history = await query(
      `SELECT h.*, u.name AS actor_name
       FROM recruitment_request_status_history h
       LEFT JOIN users u ON u.id = h.actor_user_id
       WHERE h.request_id = $1 ORDER BY h.id DESC`,
      [row.id],
    );
    const submissions = await query(
      `SELECT s.*, c.name AS candidate_name, c.reference AS candidate_reference
       FROM recruitment_submissions s
       JOIN candidates c ON c.id = s.candidate_id
       WHERE s.recruitment_request_id = $1 ORDER BY s.id DESC`,
      [row.id],
    );
    const agreement = await loadAgreementForRequest(row.id, row.client_id);
    res.json({
      request: mapRequest(row),
      history: history.rows.map((h) => ({
        id: h.id,
        fromStatus: h.from_status,
        toStatus: h.to_status,
        notes: h.notes || '',
        actorName: h.actor_name || '',
        createdAt: h.created_at,
      })),
      submissions: submissions.rows.map((s) => ({
        id: s.id,
        anonymousCode: s.anonymous_code,
        candidateName: s.candidate_name,
        screeningStatus: s.screening_status,
        approvalStatus: s.approval_status,
        clientStatus: s.client_status,
      })),
      agreement: agreement ? mapAgreement(agreement) : null,
      statusOptions: REQUEST_STATUSES,
    });
  });

  app.patch('/api/recruitment/requests/:id', async (req, res) => {
    requireRecruitmentWrite(req.user);
    const current = await getRequestOr404(req.params.id);
    const fields = {
      title: 'title',
      jobTitle: 'job_title',
      department: 'department',
      location: 'location',
      employmentType: 'employment_type',
      experienceRequired: 'experience_required',
      educationRequired: 'education_required',
      requiredSkills: 'required_skills',
      responsibilities: 'responsibilities',
      salaryMin: 'salary_min',
      salaryMax: 'salary_max',
      currency: 'currency',
      workingHours: 'working_hours',
      requiredJoiningDate: 'required_joining_date',
      jobDescription: 'job_description',
      additionalRequirements: 'additional_requirements',
      priority: 'priority',
      internalNotes: 'internal_notes',
      changeRequestNotes: 'change_request_notes',
    };
    const sets = [];
    const params = [current.id];
    for (const [bodyKey, col] of Object.entries(fields)) {
      if (req.body[bodyKey] !== undefined) {
        params.push(String(req.body[bodyKey] ?? '').trim());
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (req.body.numberOfOpenings !== undefined) {
      params.push(Math.max(1, Number(req.body.numberOfOpenings) || 1));
      sets.push(`number_of_openings = $${params.length}`);
    }
    if (req.body.assignedTo !== undefined) {
      params.push(req.body.assignedTo ? Number(req.body.assignedTo) : null);
      sets.push(`assigned_to = $${params.length}`);
    }
    if (sets.length) {
      sets.push('updated_at = now()');
      await query(`UPDATE recruitment_requests SET ${sets.join(', ')} WHERE id = $1`, params);
    }
    if (req.body.status) {
      const next = String(req.body.status);
      if (!REQUEST_STATUSES.includes(next)) throw new HttpError(400, 'Unknown request status.');
      if (['approved', 'rejected', 'changes_requested'].includes(next)) requireRecruitmentApprove(req.user);
      await pushRequestStatus(current.id, next, req.user.id, String(req.body.statusNotes || '').trim());
      if (next === 'changes_requested' || next === 'approved' || next === 'rejected') {
        await notifyClientUsers(current.client_id, {
          title: `Request ${next.replace(/_/g, ' ')}`,
          body: current.request_reference,
          link: `/client/recruitment/requests/${current.id}`,
          kind: 'request',
        });
      }
    }
    const updated = await getRequestOr404(current.id);
    await writeAudit({
      actorId: req.user.id,
      action: 'recruitment.request.update',
      entityType: 'recruitment_request',
      entityId: current.id,
      after: mapRequest(updated),
    });
    res.json({ request: mapRequest(updated) });
  });

  // ─── Vacancy from request ────────────────────────────────────
  app.post('/api/recruitment/requests/:id/vacancy', async (req, res) => {
    requireRecruitmentWrite(req.user);
    const request = await getRequestOr404(req.params.id);
    if (!['approved', 'vacancy_published', 'sourcing', 'candidates_submitted', 'interviews'].includes(request.status)) {
      throw new HttpError(400, 'Approve the request before publishing a vacancy.');
    }
    const visibility = String(req.body.visibility || 'internal');
    const title = String(req.body.title || request.job_title || request.title).trim();
    const inserted = await query(
      `INSERT INTO vacancies
        (title, trade, location, description, status, employment_type, salary, openings,
         client_id, recruitment_request_id, vacancy_reference, visibility, application_deadline,
         published_at, assigned_to)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PENDING',$11,$12,$13,$14)
       RETURNING *`,
      [
        title,
        String(req.body.trade || request.department || '').trim(),
        String(req.body.location || request.location || '').trim(),
        String(req.body.description || request.job_description || request.responsibilities || '').trim(),
        visibility === 'internal' ? 'open' : 'open',
        String(req.body.employmentType || request.employment_type || '').trim(),
        String(req.body.salary || [request.salary_min, request.salary_max].filter(Boolean).join(' - ')).trim(),
        String(req.body.openings || request.number_of_openings || '1'),
        request.client_id,
        request.id,
        visibility,
        String(req.body.applicationDeadline || '').trim(),
        visibility === 'internal' ? null : new Date().toISOString(),
        req.body.assignedTo ? Number(req.body.assignedTo) : request.assigned_to,
      ],
    );
    const vac = inserted.rows[0];
    const reference = padRef('VAC', vac.id);
    await query(
      `UPDATE vacancies SET vacancy_reference = $2,
         published_at = CASE WHEN $3 = 'internal' THEN published_at ELSE COALESCE(published_at, now()) END
       WHERE id = $1`,
      [vac.id, reference, visibility],
    );
    await query(
      `UPDATE recruitment_requests SET vacancy_id = $2, updated_at = now() WHERE id = $1`,
      [request.id, vac.id],
    );
    // Post to the website now (same path as saving a vacancy) — not only on close/reopen or restart.
    const savedVacancy = await query('SELECT * FROM vacancies WHERE id = $1', [vac.id]);
    if (savedVacancy.rowCount) {
      setImmediate(() => {
        publishVacancy(savedVacancy.rows[0]).catch((error) => {
          console.error(`Vacancy ${vac.id} website sync failed: ${error.message}`);
        });
      });
    }
    await pushRequestStatus(request.id, 'vacancy_published', req.user.id, `Vacancy ${reference}`);
    await writeAudit({
      actorId: req.user.id,
      action: 'recruitment.vacancy.create',
      entityType: 'vacancy',
      entityId: vac.id,
      after: { reference, requestId: request.id },
    });
    res.status(201).json({
      vacancy: {
        id: vac.id,
        vacancyReference: reference,
        title,
        visibility,
        status: 'open',
        recruitmentRequestId: request.id,
      },
    });
  });

  // ─── Submissions ─────────────────────────────────────────────
  app.get('/api/recruitment/submissions', async (req, res) => {
    requireRecruitmentRead(req.user);
    const clauses = [];
    const params = [];
    if (req.query.requestId) {
      params.push(Number(req.query.requestId));
      clauses.push(`s.recruitment_request_id = $${params.length}`);
    }
    if (req.query.approvalStatus) {
      params.push(String(req.query.approvalStatus));
      clauses.push(`s.approval_status = $${params.length}`);
    }
    if (req.query.clientStatus) {
      params.push(String(req.query.clientStatus));
      clauses.push(`s.client_status = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const result = await query(
      `SELECT s.*,
              c.name AS candidate_name, c.email AS candidate_email, c.phone AS candidate_phone,
              c.reference AS candidate_reference, c.cv_stored, c.cv_name,
              v.title AS vacancy_title, r.request_reference, cl.legal_name AS client_name
       FROM recruitment_submissions s
       JOIN candidates c ON c.id = s.candidate_id
       JOIN recruitment_requests r ON r.id = s.recruitment_request_id
       JOIN clients cl ON cl.id = s.client_id
       LEFT JOIN vacancies v ON v.id = s.vacancy_id
       ${where}
       ORDER BY s.updated_at DESC, s.id DESC
       LIMIT 500`,
      params,
    );
    res.json({ submissions: result.rows.map(mapSubmissionOffice) });
  });

  app.post('/api/recruitment/submissions', async (req, res) => {
    requireRecruitmentWrite(req.user);
    const requestId = Number(req.body.recruitmentRequestId || req.body.requestId);
    const candidateId = Number(req.body.candidateId);
    if (!requestId || !candidateId) throw new HttpError(400, 'Candidate and request are required.');
    const request = await getRequestOr404(requestId);
    const cand = await assertCandidateAvailable(candidateId);
    const profile = asJson(req.body.anonymousProfile, {
      experience: cand.experience || '',
      education: cand.education || '',
      skills: String(req.body.skills || cand.trade || '').trim(),
      previousIndustries: '',
      location: cand.location || '',
      availability: '',
      expectedSalary: cand.expected_salary || '',
      recruiterSummary: String(req.body.recruiterSummary || '').trim(),
    });
    const inserted = await query(
      `INSERT INTO recruitment_submissions
        (candidate_id, vacancy_id, recruitment_request_id, client_id, submission_reference, anonymous_code,
         anonymous_profile, screening, screening_status, approval_status, created_by)
       VALUES ($1,$2,$3,$4,'PENDING','PENDING',$5::jsonb,$6::jsonb,$7,'draft',$8)
       RETURNING *`,
      [
        candidateId,
        req.body.vacancyId ? Number(req.body.vacancyId) : request.vacancy_id,
        requestId,
        request.client_id,
        JSON.stringify(profile),
        JSON.stringify(asJson(req.body.screening, {})),
        String(req.body.screeningStatus || 'shortlisted_internally'),
        req.user.id,
      ],
    );
    const row = inserted.rows[0];
    const code = padRef('CAND', row.id);
    const submissionRef = padRef('SUB', row.id);
    await query(
      `UPDATE recruitment_submissions
       SET anonymous_code = $2, submission_reference = $3 WHERE id = $1`,
      [row.id, code, submissionRef],
    );
    await pushRequestStatus(requestId, 'candidates_submitted', req.user.id, `Submission ${submissionRef}`);
    const full = await getSubmissionOr404(row.id);
    res.status(201).json({ submission: mapSubmissionOffice(full) });
  });

  app.get('/api/recruitment/submissions/:id', async (req, res) => {
    requireRecruitmentRead(req.user);
    const row = await getSubmissionOr404(req.params.id);
    const versions = await query(
      `SELECT * FROM recruitment_profile_versions WHERE submission_id = $1 ORDER BY version DESC`,
      [row.id],
    );
    const interviews = await query(
      `SELECT i.*, s.anonymous_code FROM recruitment_interviews i
       JOIN recruitment_submissions s ON s.id = i.submission_id
       WHERE i.submission_id = $1 ORDER BY i.round_number, i.id`,
      [row.id],
    );
    res.json({
      submission: mapSubmissionOffice(row),
      versions: versions.rows,
      interviews: interviews.rows.map((i) => mapInterview(i, { internal: true })),
    });
  });

  app.patch('/api/recruitment/submissions/:id', async (req, res) => {
    requireRecruitmentWrite(req.user);
    const current = await getSubmissionOr404(req.params.id);
    const sets = [];
    const params = [current.id];
    if (req.body.anonymousProfile !== undefined) {
      params.push(JSON.stringify(asJson(req.body.anonymousProfile)));
      sets.push(`anonymous_profile = $${params.length}::jsonb`);
    }
    if (req.body.screening !== undefined) {
      params.push(JSON.stringify(asJson(req.body.screening)));
      sets.push(`screening = $${params.length}::jsonb`);
    }
    if (req.body.screeningStatus !== undefined) {
      params.push(String(req.body.screeningStatus));
      sets.push(`screening_status = $${params.length}`);
    }
    if (req.body.redactionNotes !== undefined) {
      params.push(String(req.body.redactionNotes || ''));
      sets.push(`redaction_notes = $${params.length}`);
    }
    if (req.body.redactionStatus !== undefined) {
      params.push(String(req.body.redactionStatus));
      sets.push(`redaction_status = $${params.length}`);
    }
    // Legacy clients may still send pending_approval — treat as share-with-client.
    const wantShare = req.body.approvalStatus === 'pending_approval'
      || req.body.approvalStatus === 'shared'
      || req.body.shareWithClient === true;
    if (wantShare) {
      const profile = asJson(req.body.anonymousProfile !== undefined ? req.body.anonymousProfile : current.anonymous_profile);
      const hasContent = Boolean(
        profile.summary
        || profile.recruiterSummary
        || profile.skills
        || profile.skillsText
        || (Array.isArray(profile.skills) && profile.skills.length)
        || profile.experience
        || profile.experienceText
        || (Array.isArray(profile.experience) && profile.experience.length)
        || current.redacted_cv_stored,
      );
      if (!hasContent) {
        throw new HttpError(400, 'Fill the anonymous profile (or scan the CV) before sharing with the client.');
      }
      if (!sets.some((s) => s.startsWith('redaction_status'))) {
        params.push('not_required');
        sets.push(`redaction_status = $${params.length}`);
      }
      params.push('shared');
      sets.push(`approval_status = $${params.length}`);
      params.push(req.user.id);
      sets.push(`approved_by = $${params.length}`);
      sets.push('approved_at = now()');
      sets.push('shared_at = now()');
      params.push('awaiting_review');
      sets.push(`client_status = $${params.length}`);
    }
    if (sets.length) {
      sets.push('updated_at = now()');
      await query(`UPDATE recruitment_submissions SET ${sets.join(', ')} WHERE id = $1`, params);
    }
    if (wantShare && current.approval_status !== 'shared') {
      await notifyClientUsers(current.client_id, {
        title: 'New candidate profile shared',
        body: `${current.anonymous_code}`,
        link: `/client/recruitment/requests/${current.recruitment_request_id}`,
        kind: 'request',
      }).catch(() => {});
      await syncRequestStatusFromProgress(current.recruitment_request_id, req.user.id).catch(() => {});
    }
    const full = await getSubmissionOr404(current.id);
    res.json({ submission: mapSubmissionOffice(full) });
  });

  app.post('/api/recruitment/submissions/:id/redacted-cv', upload.single('file'), async (req, res) => {
    requireRecruitmentWrite(req.user);
    const current = await getSubmissionOr404(req.params.id);
    if (!req.file) throw new HttpError(400, 'Upload a redacted CV file.');
    const safeName = `${current.anonymous_code || padRef('CAND', current.id)}-Profile${path.extname(req.file.originalname) || '.pdf'}`;
    await query(
      `UPDATE recruitment_submissions
       SET redacted_cv_stored = $2, redacted_cv_name = $3, redaction_status = 'ready_for_review', updated_at = now()
       WHERE id = $1`,
      [current.id, req.file.filename, safeName],
    );
    await logActivity({
      actorUserId: req.user.id,
      clientId: current.client_id,
      entityType: 'recruitment_submission',
      entityId: current.id,
      action: 'redacted_cv_upload',
      newValue: { file: req.file.filename, name: safeName },
    });
    const full = await getSubmissionOr404(current.id);
    res.json({ submission: mapSubmissionOffice(full) });
  });

  app.post('/api/recruitment/submissions/:id/parse-cv', async (req, res) => {
    requireRecruitmentWrite(req.user);
    const current = await getSubmissionOr404(req.params.id);
    const stored = current.cv_stored || '';
    if (!stored) throw new HttpError(400, 'No original CV is available to scan.');
    const filePath = path.join(uploadDir, stored);
    if (!fs.existsSync(filePath)) throw new HttpError(404, 'CV file is missing on the server.');
    let parsed;
    try {
      parsed = await parseCvFile(filePath);
    } catch (err) {
      throw new HttpError(400, err.message || 'Could not scan this CV.');
    }
    const existing = asJson(current.anonymous_profile);
    const merged = toAnonymousShareProfile(parsed.profile, {
      location: existing.location || parsed.profile.location || '',
      availability: existing.availability || '',
      expectedSalary: existing.expectedSalary || '',
      previousIndustries: existing.previousIndustries || '',
      recruiterSummary: parsed.profile.summary || existing.recruiterSummary || '',
    });
    // Structured lists for the editor + string fallbacks for older forms / client cards.
    merged.skillsList = parsed.profile.skills;
    merged.experienceList = parsed.profile.experience;
    merged.educationList = parsed.profile.education;
    merged.languages = parsed.profile.languages;
    merged.certifications = parsed.profile.certifications;
    merged.yearsExperience = parsed.profile.yearsExperience || existing.yearsExperience || '';
    merged.summary = parsed.profile.summary || merged.summary;
    merged.experience = parsed.profile.experienceText || merged.experienceText || '';
    merged.education = parsed.profile.educationText || merged.educationText || '';
    merged.skills = parsed.profile.skillsText
      || (Array.isArray(parsed.profile.skills) ? parsed.profile.skills.join(', ') : '')
      || merged.skillsText
      || '';
    merged.projects = Array.isArray(parsed.profile.projects) && parsed.profile.projects.length
      ? parsed.profile.projects
      : (parsed.profile.projectsText || '');
    await query(
      `UPDATE recruitment_submissions
       SET anonymous_profile = $2::jsonb, redaction_status = 'not_required', updated_at = now()
       WHERE id = $1`,
      [current.id, JSON.stringify(merged)],
    );
    await logActivity({
      actorUserId: req.user.id,
      clientId: current.client_id,
      entityType: 'recruitment_submission',
      entityId: current.id,
      action: 'cv_parse',
      newValue: { chars: parsed.meta.chars, warning: parsed.meta.warning || '' },
    });
    const full = await getSubmissionOr404(current.id);
    res.json({
      submission: mapSubmissionOffice(full),
      parsed: merged,
      meta: parsed.meta,
    });
  });

  app.post('/api/recruitment/submissions/:id/approve', async (req, res) => {
    // Share with client — no agreement gate; recruitment write or approve may share.
    requireRecruitmentWrite(req.user);
    const current = await getSubmissionOr404(req.params.id);
    await assertCandidateAvailable(current.candidate_id);
    const profile = asJson(current.anonymous_profile);
    const hasContent = Boolean(
      profile.summary
      || profile.recruiterSummary
      || profile.skills
      || (Array.isArray(profile.skills) && profile.skills.length)
      || profile.experience
      || (Array.isArray(profile.experience) && profile.experience.length)
      || current.redacted_cv_stored,
    );
    if (!hasContent) {
      throw new HttpError(400, 'Anonymous profile is empty. Scan the CV or fill fields before sharing.');
    }
    const versionCount = await query(
      `SELECT COALESCE(MAX(version), 0)::int AS v FROM recruitment_profile_versions WHERE submission_id = $1`,
      [current.id],
    );
    const version = (versionCount.rows[0]?.v || 0) + 1;
    await query(
      `INSERT INTO recruitment_profile_versions
        (submission_id, version, anonymous_profile, redacted_cv_stored, redacted_cv_name, approved_by, approved_at)
       VALUES ($1,$2,$3::jsonb,$4,$5,$6,now())`,
      [
        current.id, version, JSON.stringify(asJson(current.anonymous_profile)),
        current.redacted_cv_stored, current.redacted_cv_name, req.user.id,
      ],
    );
    await query(
      `UPDATE recruitment_submissions
       SET approval_status = 'shared',
           redaction_status = CASE WHEN redacted_cv_stored IS NULL OR redacted_cv_stored = '' THEN 'not_required' ELSE 'approved' END,
           approved_by = $2, approved_at = now(),
           shared_at = now(), client_status = 'awaiting_review', updated_at = now()
       WHERE id = $1`,
      [current.id, req.user.id],
    );
    await notifyClientUsers(current.client_id, {
      title: 'New candidate profile shared',
      body: `${current.anonymous_code} for ${current.request_reference}`,
      link: `/client/recruitment/requests/${current.recruitment_request_id}`,
      kind: 'request',
    });
    await writeAudit({
      actorId: req.user.id,
      action: 'recruitment.submission.share',
      entityType: 'recruitment_submission',
      entityId: current.id,
      after: { anonymousCode: current.anonymous_code },
    });
    await syncRequestStatusFromProgress(current.recruitment_request_id, req.user.id).catch(() => {});
    const full = await getSubmissionOr404(current.id);
    res.json({ submission: mapSubmissionOffice(full) });
  });

  app.post('/api/recruitment/submissions/:id/reject-profile', async (req, res) => {
    requireRecruitmentApprove(req.user);
    await query(
      `UPDATE recruitment_submissions
       SET approval_status = 'rejected', redaction_notes = $2, updated_at = now()
       WHERE id = $1`,
      [req.params.id, String(req.body.reason || '').trim()],
    );
    const full = await getSubmissionOr404(req.params.id);
    res.json({ submission: mapSubmissionOffice(full) });
  });

  app.get('/api/recruitment/submissions/:id/redacted-cv', async (req, res) => {
    const isClient = req.user?.portal === 'client';
    let row;
    if (isClient) {
      requireClientUser(req.user);
      row = await getSubmissionOr404(req.params.id, { clientId: req.user.clientId, sharedOnly: true });
      await query(
        `INSERT INTO recruitment_profile_access_log (submission_id, client_id, actor_user_id, action)
         VALUES ($1, $2, $3, 'download_redacted_cv')`,
        [row.id, req.user.clientId, req.user.id],
      );
      if (!row.viewed_at) {
        await query(
          `UPDATE recruitment_submissions SET viewed_at = now(), client_status = CASE WHEN client_status = 'awaiting_review' THEN 'viewed' ELSE client_status END, updated_at = now() WHERE id = $1`,
          [row.id],
        );
      }
    } else {
      requireRecruitmentRead(req.user);
      row = await getSubmissionOr404(req.params.id);
    }
    if (!row.redacted_cv_stored) throw new HttpError(404, 'No redacted CV is available.');
    const filePath = path.join(uploadDir, row.redacted_cv_stored);
    if (!fs.existsSync(filePath)) throw new HttpError(404, 'Redacted CV file is missing.');
    res.download(filePath, row.redacted_cv_name || `${row.anonymous_code}-Profile.pdf`);
  });

  app.get('/api/recruitment/submissions/:id/original-cv', async (req, res) => {
    requireRecruitmentRead(req.user);
    if (req.user.portal === 'client') throw new HttpError(403, 'Original CVs are not available to clients.');
    const row = await getSubmissionOr404(req.params.id);
    if (!row.cv_stored) throw new HttpError(404, 'No original CV is stored for this candidate.');
    const filePath = path.join(uploadDir, row.cv_stored);
    if (!fs.existsSync(filePath)) throw new HttpError(404, 'Original CV file is missing.');
    res.download(filePath, row.cv_name || 'cv.pdf');
  });

  async function loadInterviewDetail(id) {
    const result = await query(
      `SELECT i.*, s.anonymous_code, s.candidate_id, s.client_id, s.recruitment_request_id,
              c.name AS candidate_name, c.email AS candidate_email,
              r.request_reference, r.job_title AS request_title, r.title AS job_title,
              cl.legal_name AS client_name
       FROM recruitment_interviews i
       JOIN recruitment_submissions s ON s.id = i.submission_id
       JOIN candidates c ON c.id = s.candidate_id
       JOIN recruitment_requests r ON r.id = s.recruitment_request_id
       JOIN clients cl ON cl.id = s.client_id
       WHERE i.id = $1`,
      [id],
    );
    return result.rows[0] || null;
  }

  // ─── Interviews ──────────────────────────────────────────────
  app.get('/api/recruitment/interviews', async (req, res) => {
    requireRecruitmentRead(req.user);
    const result = await query(
      `SELECT i.*, s.anonymous_code, s.candidate_id, c.name AS candidate_name, c.email AS candidate_email,
              r.request_reference, r.job_title AS request_title, r.title AS job_title,
              cl.legal_name AS client_name
       FROM recruitment_interviews i
       JOIN recruitment_submissions s ON s.id = i.submission_id
       JOIN candidates c ON c.id = s.candidate_id
       JOIN recruitment_requests r ON r.id = s.recruitment_request_id
       JOIN clients cl ON cl.id = s.client_id
       ORDER BY COALESCE(i.scheduled_at, i.created_at) DESC
       LIMIT 500`,
    );
    res.json({ interviews: result.rows.map((row) => mapInterview(row, { internal: true })) });
  });

  app.post('/api/recruitment/interviews', async (req, res) => {
    const isClient = req.user?.portal === 'client';
    let submission;
    if (isClient) {
      requireClientUser(req.user);
      submission = await getSubmissionOr404(req.body.submissionId, {
        clientId: req.user.clientId,
        sharedOnly: true,
      });
    } else {
      requireRecruitmentWrite(req.user);
      submission = await getSubmissionOr404(req.body.submissionId);
    }
    const rounds = await query(
      `SELECT COALESCE(MAX(round_number), 0)::int AS n FROM recruitment_interviews WHERE submission_id = $1`,
      [submission.id],
    );
    const roundNumber = (rounds.rows[0]?.n || 0) + 1;
    const interviewType = String(req.body.interviewType || 'online').toLowerCase() === 'physical'
      ? 'physical'
      : 'online';
    assertNotPastDate(req.body.preferredDate, 'Interview date');
    assertNotPastDate(req.body.scheduledAt, 'Interview date');
    const inserted = await query(
      `INSERT INTO recruitment_interviews
        (submission_id, interview_reference, round_number, interview_type, scheduled_at, timezone,
         location, meeting_platform, meeting_link, interviewer_name, interviewer_designation,
         instructions, notes, preferred_date, preferred_time, created_by)
       VALUES ($1,'PENDING',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       RETURNING *`,
      [
        submission.id, roundNumber, interviewType,
        req.body.scheduledAt || null,
        String(req.body.timezone || 'Asia/Dubai'),
        String(req.body.location || '').trim(),
        String(req.body.meetingPlatform || '').trim(),
        String(req.body.meetingLink || '').trim(),
        String(req.body.interviewerName || '').trim(),
        String(req.body.interviewerDesignation || '').trim(),
        String(req.body.instructions || '').trim(),
        String(req.body.notes || '').trim(),
        String(req.body.preferredDate || '').trim(),
        String(req.body.preferredTime || '').trim(),
        req.user.id,
      ],
    );
    const row = inserted.rows[0];
    const reference = padRef('INT', row.id);
    await query(`UPDATE recruitment_interviews SET interview_reference = $2 WHERE id = $1`, [row.id, reference]);
    await query(
      `UPDATE recruitment_submissions
       SET client_status = 'interview_requested', screening_status = 'interview_scheduled', updated_at = now()
       WHERE id = $1`,
      [submission.id],
    );
    await pushRequestStatus(submission.recruitment_request_id, 'interviews', req.user.id, reference);
    if (isClient) {
      await notifyOfficeCap('recruitmentWrite', {
        title: 'Interview requested',
        body: `${submission.anonymous_code} — ${interviewType}`,
        link: `/hr/recruitment/interviews`,
        kind: 'request',
      }).catch(() => {});
    } else {
      await notifyClientUsers(submission.client_id, {
        title: 'Interview coordination update',
        body: reference,
        link: `/client/recruitment/requests/${submission.recruitment_request_id}`,
        kind: 'request',
      });
    }
    const full = await loadInterviewDetail(row.id);
    res.status(201).json({ interview: mapInterview(full, { internal: !isClient }) });
  });

  app.patch('/api/recruitment/interviews/:id', async (req, res) => {
    const isClient = req.user?.portal === 'client';
    const found = await query(
      `SELECT i.*, s.client_id, s.anonymous_code, s.recruitment_request_id, s.id AS submission_id,
              s.candidate_id
       FROM recruitment_interviews i
       JOIN recruitment_submissions s ON s.id = i.submission_id
       WHERE i.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That interview was not found.');
    const current = found.rows[0];
    if (isClient) {
      requireClientUser(req.user);
      if (current.client_id !== req.user.clientId) throw new HttpError(404, 'That interview was not found.');
    } else {
      requireRecruitmentWrite(req.user);
    }

    const sets = [];
    const params = [current.id];
    const allowClient = new Set([
      'clientConfirmation', 'attendanceStatus', 'feedback', 'result', 'notes',
    ]);
    const mapCols = {
      scheduledAt: 'scheduled_at',
      timezone: 'timezone',
      location: 'location',
      meetingPlatform: 'meeting_platform',
      meetingLink: 'meeting_link',
      interviewerName: 'interviewer_name',
      interviewerDesignation: 'interviewer_designation',
      instructions: 'instructions',
      notes: 'notes',
      preferredDate: 'preferred_date',
      preferredTime: 'preferred_time',
      candidateConfirmation: 'candidate_confirmation',
      clientConfirmation: 'client_confirmation',
      attendanceStatus: 'attendance_status',
      result: 'result',
      internalNotes: 'internal_notes',
    };
    for (const [bodyKey, col] of Object.entries(mapCols)) {
      if (req.body[bodyKey] === undefined) continue;
      if (isClient && !allowClient.has(bodyKey)) continue;
      if (bodyKey === 'internalNotes' && isClient) continue;
      params.push(String(req.body[bodyKey] ?? '').trim());
      sets.push(`${col} = $${params.length}`);
    }
    if (req.body.feedback !== undefined) {
      params.push(JSON.stringify(asJson(req.body.feedback)));
      sets.push(`feedback = $${params.length}::jsonb`);
    }

    if (req.body.clientConfirmation === 'confirmed' || req.body.candidateConfirmation === 'confirmed') {
      const clientConf = req.body.clientConfirmation || current.client_confirmation;
      const candConf = req.body.candidateConfirmation || current.candidate_confirmation;
      if (clientConf === 'confirmed' && candConf === 'confirmed') {
        params.push('both_confirmed');
        sets.push(`attendance_status = $${params.length}`);
      }
    }

    if (sets.length) {
      sets.push('updated_at = now()');
      await query(`UPDATE recruitment_interviews SET ${sets.join(', ')} WHERE id = $1`, params);
    }

    if (req.body.result === 'selected' || req.body.decision === 'selected') {
      await query(
        `UPDATE recruitment_submissions SET client_status = 'selected', updated_at = now() WHERE id = $1`,
        [current.submission_id],
      );
      const sub = await query('SELECT * FROM recruitment_submissions WHERE id = $1', [current.submission_id]);
      if (sub.rowCount) {
        await ensurePlacementAndMaybeInvoice(sub.rows[0], req.user.id).catch(() => null);
        await pushRequestStatus(sub.rows[0].recruitment_request_id, 'candidate_selected', req.user.id, sub.rows[0].anonymous_code).catch(() => {});
        await syncRequestStatusFromProgress(sub.rows[0].recruitment_request_id, req.user.id).catch(() => {});
      }
    } else if (req.body.result === 'rejected' || req.body.decision === 'rejected') {
      await query(
        `UPDATE recruitment_submissions SET client_status = 'not_selected', updated_at = now() WHERE id = $1`,
        [current.submission_id],
      );
    } else if (req.body.result || req.body.feedback) {
      await query(
        `UPDATE recruitment_submissions SET client_status = 'interview_completed', updated_at = now() WHERE id = $1`,
        [current.submission_id],
      );
    }

    const notifyCandidate = !isClient && (
      req.body.notifyCandidate === true
      || req.body.notifyCandidate === '1'
      || req.body.notifyCandidate === 'true'
    );

    let mailMeta = null;
    if (notifyCandidate) {
      const detail = await loadInterviewDetail(current.id);
      if (!detail) throw new HttpError(404, 'That interview was not found.');
      if (!detail.scheduled_at && !(req.body.scheduledAt || detail.preferred_date)) {
        throw new HttpError(400, 'Set a scheduled date/time before emailing the candidate.');
      }
      try {
        mailMeta = await emailCandidateInterviewInvite({
          interview: detail,
          candidate: { name: detail.candidate_name, email: detail.candidate_email },
          request: {
            id: detail.recruitment_request_id,
            client_id: detail.client_id,
            job_title: detail.request_title || detail.job_title,
            title: detail.job_title,
          },
        });
      } catch (err) {
        if (err.code === 'NO_CANDIDATE_EMAIL' || err.code === 'SMTP_NOT_CONFIGURED' || err.code === 'MAIL_FAILED') {
          throw new HttpError(400, err.message);
        }
        throw err;
      }
    }

    const updated = await loadInterviewDetail(current.id);
    res.json({
      interview: mapInterview(updated, { internal: !isClient }),
      candidateEmailed: Boolean(mailMeta?.ok),
      candidateEmail: mailMeta?.to || null,
    });
  });

  app.post('/api/recruitment/interviews/:id/email-candidate', async (req, res) => {
    requireRecruitmentWrite(req.user);
    if (req.user.portal === 'client') throw new HttpError(403, 'Only office staff can email candidates.');
    const detail = await loadInterviewDetail(req.params.id);
    if (!detail) throw new HttpError(404, 'That interview was not found.');
    if (!detail.scheduled_at && !detail.preferred_date) {
      throw new HttpError(400, 'Set a scheduled date/time before emailing the candidate.');
    }
    try {
      const mailed = await emailCandidateInterviewInvite({
        interview: detail,
        candidate: { name: detail.candidate_name, email: detail.candidate_email },
        request: {
          id: detail.recruitment_request_id,
          client_id: detail.client_id,
          job_title: detail.request_title || detail.job_title,
          title: detail.job_title,
        },
      });
      const updated = await loadInterviewDetail(detail.id);
      res.json({
        ok: true,
        candidateEmail: mailed.to,
        interview: mapInterview(updated, { internal: true }),
      });
    } catch (err) {
      if (err.code === 'NO_CANDIDATE_EMAIL' || err.code === 'SMTP_NOT_CONFIGURED' || err.code === 'MAIL_FAILED') {
        throw new HttpError(400, err.message);
      }
      throw err;
    }
  });

  // ─── Client review actions ───────────────────────────────────
  app.post('/api/recruitment/submissions/:id/client-action', async (req, res) => {
    requireClientUser(req.user);
    const row = await getSubmissionOr404(req.params.id, {
      clientId: req.user.clientId,
      sharedOnly: true,
    });
    const action = String(req.body.action || '').trim();
    const allowed = {
      shortlist: 'shortlisted',
      reject: 'rejected',
      interview: 'interview_requested',
      select: 'selected',
      more_info: 'viewed',
    };
    if (!allowed[action]) throw new HttpError(400, 'Unknown client action.');
    await query(
      `UPDATE recruitment_submissions
       SET client_status = $2,
           client_feedback = COALESCE(NULLIF($3, ''), client_feedback),
           client_reject_reason = CASE WHEN $2 = 'rejected' THEN $4 ELSE client_reject_reason END,
           viewed_at = COALESCE(viewed_at, now()),
           updated_at = now()
       WHERE id = $1`,
      [
        row.id,
        allowed[action],
        String(req.body.feedback || '').trim(),
        String(req.body.reason || '').trim(),
      ],
    );
    await query(
      `INSERT INTO recruitment_profile_access_log (submission_id, client_id, actor_user_id, action)
       VALUES ($1, $2, $3, $4)`,
      [row.id, req.user.clientId, req.user.id, `client_${action}`],
    );
    await notifyOfficeCap('recruitmentWrite', {
      title: `Client ${action}`,
      body: `${row.anonymous_code} — ${row.request_reference}`,
      link: `/hr/recruitment/submissions/${row.id}`,
      kind: 'request',
    }).catch(() => {});
    if (action === 'select') {
      await ensurePlacementAndMaybeInvoice(row, req.user.id, {
        offerSalary: req.body.offerSalary,
        expectedJoiningDate: req.body.expectedJoiningDate,
      });
      await pushRequestStatus(row.recruitment_request_id, 'candidate_selected', req.user.id, row.anonymous_code);
      await syncRequestStatusFromProgress(row.recruitment_request_id, req.user.id).catch(() => {});
    }
    const full = await getSubmissionOr404(row.id, { clientId: req.user.clientId, sharedOnly: true });
    res.json({ submission: mapSubmissionClient(full) });
  });

  // ─── Placements ──────────────────────────────────────────────
  app.get('/api/recruitment/placements', async (req, res) => {
    requireRecruitmentRead(req.user);
    const result = await query(
      `SELECT p.*, s.anonymous_code, r.request_reference, cl.legal_name AS client_name, c.name AS candidate_name
       FROM recruitment_placements p
       JOIN recruitment_submissions s ON s.id = p.submission_id
       JOIN recruitment_requests r ON r.id = p.recruitment_request_id
       JOIN clients cl ON cl.id = p.client_id
       JOIN candidates c ON c.id = p.candidate_id
       ORDER BY p.updated_at DESC
       LIMIT 500`,
    );
    res.json({ placements: result.rows.map(mapPlacement) });
  });

  app.patch('/api/recruitment/placements/:id', async (req, res) => {
    requireRecruitmentWrite(req.user);
    const found = await query('SELECT * FROM recruitment_placements WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That placement was not found.');
    const current = found.rows[0];
    const sets = [];
    const params = [current.id];
    const mapCols = {
      offerStatus: 'offer_status',
      offerSalary: 'offer_salary',
      expectedJoiningDate: 'expected_joining_date',
      actualJoiningDate: 'actual_joining_date',
      status: 'status',
      notes: 'notes',
    };
    for (const [bodyKey, col] of Object.entries(mapCols)) {
      if (req.body[bodyKey] === undefined) continue;
      params.push(String(req.body[bodyKey] ?? '').trim());
      sets.push(`${col} = $${params.length}`);
    }
    if (req.body.identityReveal) {
      requireRecruitmentApprove(req.user);
      const agreement = await loadAgreementForRequest(current.recruitment_request_id, current.client_id);
      if (!agreement || !['accepted', 'active'].includes(agreement.status)) {
        throw new HttpError(400, 'Agreement must be accepted before revealing candidate identity.');
      }
      await query(
        `UPDATE recruitment_submissions SET identity_revealed = 1, updated_at = now() WHERE id = $1`,
        [current.submission_id],
      );
    }
    if (sets.length) {
      sets.push('updated_at = now()');
      await query(`UPDATE recruitment_placements SET ${sets.join(', ')} WHERE id = $1`, params);
    }
    const updated = await query(
      `SELECT p.*, s.anonymous_code, r.request_reference, cl.legal_name AS client_name, c.name AS candidate_name
       FROM recruitment_placements p
       JOIN recruitment_submissions s ON s.id = p.submission_id
       JOIN recruitment_requests r ON r.id = p.recruitment_request_id
       JOIN clients cl ON cl.id = p.client_id
       JOIN candidates c ON c.id = p.candidate_id
       WHERE p.id = $1`,
      [current.id],
    );
    const placement = updated.rows[0];
    if (['offer_accepted', 'joined', 'placement_completed', 'selected_by_client'].includes(placement.status)) {
      await maybeIssueFeeInvoice(placement, req.user.id);
    }
    await syncRequestStatusFromProgress(placement.recruitment_request_id, req.user.id);
    res.json({ placement: mapPlacement(placement) });
  });

  // ─── Agreements ──────────────────────────────────────────────
  app.get('/api/recruitment/agreements', async (req, res) => {
    if (req.user?.portal === 'client') {
      requireClientUser(req.user);
      const result = await query(
        `SELECT a.*, c.legal_name AS client_name FROM recruitment_agreements a
         JOIN clients c ON c.id = a.client_id
         WHERE a.client_id = $1 ORDER BY a.id DESC`,
        [req.user.clientId],
      );
      return res.json({ agreements: result.rows.map(mapAgreement) });
    }
    // Fee agreements: recruitment read/finance only (not bare candidateRead / payroll).
    requirePortal(req.user);
    if (!req.user.caps.recruitmentRead && !req.user.caps.recruitmentFinance) {
      throw new HttpError(403, 'You do not have access to recruitment fees.');
    }
    const result = await query(
      `SELECT a.*, c.legal_name AS client_name FROM recruitment_agreements a
       JOIN clients c ON c.id = a.client_id
       ORDER BY a.id DESC LIMIT 500`,
    );
    res.json({ agreements: result.rows.map(mapAgreement) });
  });

  app.get('/api/recruitment/agreements/:id/pdf', async (req, res) => {
    let row;
    if (req.user?.portal === 'client') {
      requireClientUser(req.user);
      const found = await query(
        `SELECT a.*, c.legal_name AS client_name, c.trn, c.trade_licence, c.registered_address, c.address, c.owner_name
         FROM recruitment_agreements a
         JOIN clients c ON c.id = a.client_id
         WHERE a.id = $1 AND a.client_id = $2`,
        [req.params.id, req.user.clientId],
      );
      if (!found.rowCount) throw new HttpError(404, 'That agreement was not found.');
      row = found.rows[0];
    } else {
      requireRecruitmentRead(req.user);
      const found = await query(
        `SELECT a.*, c.legal_name AS client_name, c.trn, c.trade_licence, c.registered_address, c.address, c.owner_name
         FROM recruitment_agreements a
         JOIN clients c ON c.id = a.client_id
         WHERE a.id = $1`,
        [req.params.id],
      );
      if (!found.rowCount) throw new HttpError(404, 'That agreement was not found.');
      row = found.rows[0];
    }
    const settings = await getSettings();
    const buffer = await buildRecruitmentAgreementPdf({
      agreement: mapAgreement(row),
      client: {
        legalName: row.client_name,
        trn: row.trn,
        tradeLicence: row.trade_licence,
        registeredAddress: row.registered_address || row.address,
        ownerName: row.owner_name,
      },
      company: companyFromSettings(settings),
    });
    const download = String(req.query.download || '') === '1' || String(req.query.disposition || '') === 'attachment';
    sendPdf(res, buffer, {
      filename: `${row.agreement_reference || `agreement-${row.id}`}.pdf`,
      download,
    });
  });

  app.post('/api/recruitment/agreements', async (req, res) => {
    requireRecruitmentFinance(req.user);
    const clientId = Number(req.body.clientId);
    if (!clientId) throw new HttpError(400, 'Select a client.');
    const inserted = await query(
      `INSERT INTO recruitment_agreements
        (client_id, recruitment_request_id, agreement_reference, version, fee_method, fee_value, currency,
         fee_trigger, advance_enabled, advance_percentage, refund_policy, protection_period_days,
         terms_text, status, created_by)
       VALUES ($1,$2,'PENDING',1,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending_acceptance',$12)
       RETURNING *`,
      [
        clientId,
        req.body.recruitmentRequestId ? Number(req.body.recruitmentRequestId) : null,
        String(req.body.feeMethod || 'fixed'),
        decimalMoney(req.body.feeValue || 0),
        String(req.body.currency || 'AED'),
        String(req.body.feeTrigger || 'joining'),
        req.body.advanceEnabled ? 1 : 0,
        String(req.body.advancePercentage || '50'),
        String(req.body.refundPolicy || 'refund_if_no_selection'),
        Number(req.body.protectionPeriodDays) || 365,
        String(req.body.termsText || '').trim(),
        req.user.id,
      ],
    );
    const row = inserted.rows[0];
    const reference = padRef('AGR', row.id);
    await query(`UPDATE recruitment_agreements SET agreement_reference = $2 WHERE id = $1`, [row.id, reference]);
    if (req.body.advanceEnabled && req.body.recruitmentRequestId) {
      const pct = money(req.body.advancePercentage || 50) / 100;
      const total = money(req.body.feeValue || 0);
      const advance = roundMoney(total * pct);
      await createInvoiceRecord({
        clientId,
        requestId: Number(req.body.recruitmentRequestId),
        agreementId: row.id,
        invoiceType: 'advance',
        totalFee: total,
        advanceAmount: advance,
        balanceAmount: roundMoney(total - advance),
        amountDue: advance,
        currency: req.body.currency || 'AED',
        notes: 'Refundable advance (subject to accepted terms)',
        createdBy: req.user.id,
      });
    }
    await notifyClientUsers(clientId, {
      title: 'Recruitment agreement ready',
      body: reference,
      link: '/client/recruitment/finance',
      kind: 'request',
    });
    const full = await query(
      `SELECT a.*, c.legal_name AS client_name FROM recruitment_agreements a
       JOIN clients c ON c.id = a.client_id WHERE a.id = $1`,
      [row.id],
    );
    res.status(201).json({ agreement: mapAgreement(full.rows[0]) });
  });

  app.post('/api/recruitment/agreements/:id/accept', async (req, res) => {
    requireClientUser(req.user);
    const found = await query(
      `SELECT * FROM recruitment_agreements WHERE id = $1 AND client_id = $2`,
      [req.params.id, req.user.clientId],
    );
    if (!found.rowCount) throw new HttpError(404, 'That agreement was not found.');
    await query(
      `UPDATE recruitment_agreements
       SET status = 'accepted', accepted_by = $2, accepted_at = now(), updated_at = now()
       WHERE id = $1`,
      [req.params.id, req.user.id],
    );
    await logActivity({
      actorUserId: req.user.id,
      clientId: req.user.clientId,
      entityType: 'recruitment_agreement',
      entityId: req.params.id,
      action: 'accepted',
    });
    const full = await query(
      `SELECT a.*, c.legal_name AS client_name FROM recruitment_agreements a
       JOIN clients c ON c.id = a.client_id WHERE a.id = $1`,
      [req.params.id],
    );
    res.json({ agreement: mapAgreement(full.rows[0]) });
  });

  async function agreementOr404(id) {
    const found = await query(`SELECT * FROM recruitment_agreements WHERE id = $1`, [id]);
    if (!found.rowCount) throw new HttpError(404, 'That agreement was not found.');
    return found.rows[0];
  }

  // Edit an agreement only while the client has not accepted it yet.
  app.patch('/api/recruitment/agreements/:id', async (req, res) => {
    requireRecruitmentFinance(req.user);
    const row = await agreementOr404(req.params.id);
    if (row.status === 'accepted') {
      throw new HttpError(400, 'The client has already accepted this agreement, so it can no longer be edited. Create a new agreement instead.');
    }
    const text = (key, current) => (req.body[key] !== undefined ? String(req.body[key] ?? '').trim() : current);
    const feeValue = req.body.feeValue !== undefined ? decimalMoney(req.body.feeValue || 0) : row.fee_value;
    if (money(feeValue) < 0) throw new HttpError(400, 'The fee cannot be negative.');
    await query(
      `UPDATE recruitment_agreements SET
         fee_method = $2, fee_value = $3, currency = $4, fee_trigger = $5, advance_enabled = $6,
         advance_percentage = $7, refund_policy = $8, protection_period_days = $9, terms_text = $10,
         recruitment_request_id = $11, updated_at = now()
       WHERE id = $1`,
      [
        row.id,
        text('feeMethod', row.fee_method),
        feeValue,
        text('currency', row.currency) || 'AED',
        text('feeTrigger', row.fee_trigger),
        req.body.advanceEnabled !== undefined ? (req.body.advanceEnabled ? 1 : 0) : row.advance_enabled,
        text('advancePercentage', row.advance_percentage),
        text('refundPolicy', row.refund_policy),
        req.body.protectionPeriodDays !== undefined ? (Number(req.body.protectionPeriodDays) || 365) : row.protection_period_days,
        text('termsText', row.terms_text),
        req.body.recruitmentRequestId !== undefined
          ? (req.body.recruitmentRequestId ? Number(req.body.recruitmentRequestId) : null)
          : row.recruitment_request_id,
      ],
    );
    await logActivity({
      actorUserId: req.user.id, clientId: row.client_id, entityType: 'recruitment_agreement', entityId: row.id, action: 'updated',
    }).catch(() => {});
    const full = await query(
      `SELECT a.*, c.legal_name AS client_name FROM recruitment_agreements a
       JOIN clients c ON c.id = a.client_id WHERE a.id = $1`,
      [row.id],
    );
    res.json({ agreement: mapAgreement(full.rows[0]) });
  });

  // Delete an agreement the client has not accepted. Its unpaid advance invoice is cancelled with it.
  app.delete('/api/recruitment/agreements/:id', async (req, res) => {
    requireRecruitmentFinance(req.user);
    const row = await agreementOr404(req.params.id);
    if (row.status === 'accepted') {
      throw new HttpError(400, 'The client has already accepted this agreement, so it cannot be deleted.');
    }
    const paid = await query(
      `SELECT invoice_reference FROM recruitment_invoices
       WHERE agreement_id = $1 AND CAST(amount_paid AS DECIMAL(20,4)) > 0 LIMIT 1`,
      [row.id],
    );
    if (paid.rowCount) {
      throw new HttpError(400, `Invoice ${paid.rows[0].invoice_reference} for this agreement already has a payment, so the agreement cannot be deleted.`);
    }
    await query(
      `UPDATE recruitment_invoices SET status = 'cancelled', updated_at = now() WHERE agreement_id = $1 AND status <> 'cancelled'`,
      [row.id],
    );
    await query(`DELETE FROM recruitment_agreements WHERE id = $1`, [row.id]);
    await logActivity({
      actorUserId: req.user.id, clientId: row.client_id, entityType: 'recruitment_agreement', entityId: row.id, action: 'deleted',
    }).catch(() => {});
    res.json({ ok: true });
  });

  // Delete a recruitment invoice that has no payments.
  app.delete('/api/recruitment/invoices/:id', async (req, res) => {
    requireRecruitmentFinance(req.user);
    const found = await query(`SELECT * FROM recruitment_invoices WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
    const inv = found.rows[0];
    const payments = await query(`SELECT COUNT(*)::int AS count FROM recruitment_payments WHERE invoice_id = $1`, [inv.id]);
    if (money(inv.amount_paid) > 0.001 || payments.rows[0].count) {
      throw new HttpError(400, 'This invoice already has payments recorded, so it cannot be deleted. Issue a refund instead.');
    }
    await query(`DELETE FROM recruitment_invoices WHERE id = $1`, [inv.id]);
    await logActivity({
      actorUserId: req.user.id, clientId: inv.client_id, entityType: 'recruitment_invoice', entityId: inv.id, action: 'deleted',
    }).catch(() => {});
    res.json({ ok: true });
  });

  // ─── Invoices / payments ─────────────────────────────────────
  app.get('/api/recruitment/invoices', async (req, res) => {
    if (req.user?.portal === 'client') {
      requireClientUser(req.user);
      const result = await query(
        `SELECT i.*, c.legal_name AS client_name FROM recruitment_invoices i
         JOIN clients c ON c.id = i.client_id
         WHERE i.client_id = $1 ORDER BY i.id DESC`,
        [req.user.clientId],
      );
      return res.json({ invoices: result.rows.map(mapInvoice) });
    }
    // Fee invoices: recruitment read/finance only (not bare candidateRead / payroll).
    requirePortal(req.user);
    if (!req.user.caps.recruitmentRead && !req.user.caps.recruitmentFinance) {
      throw new HttpError(403, 'You do not have access to recruitment fees.');
    }
    const result = await query(
      `SELECT i.*, c.legal_name AS client_name FROM recruitment_invoices i
       JOIN clients c ON c.id = i.client_id
       ORDER BY i.id DESC LIMIT 500`,
    );
    res.json({ invoices: result.rows.map(mapInvoice) });
  });

  app.get('/api/recruitment/invoices/:id/pdf', async (req, res) => {
    let row;
    if (req.user?.portal === 'client') {
      requireClientUser(req.user);
      const found = await query(
        `SELECT i.*, c.legal_name AS client_name, c.trn, c.registered_address, c.address
         FROM recruitment_invoices i
         JOIN clients c ON c.id = i.client_id
         WHERE i.id = $1 AND i.client_id = $2`,
        [req.params.id, req.user.clientId],
      );
      if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
      row = found.rows[0];
    } else {
      requireRecruitmentRead(req.user);
      const found = await query(
        `SELECT i.*, c.legal_name AS client_name, c.trn, c.registered_address, c.address
         FROM recruitment_invoices i
         JOIN clients c ON c.id = i.client_id
         WHERE i.id = $1`,
        [req.params.id],
      );
      if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
      row = found.rows[0];
    }
    const settings = await getSettings();
    const buffer = await buildRecruitmentInvoicePdf({
      invoice: mapInvoice(row),
      client: {
        legalName: row.client_name,
        trn: row.trn,
        address: row.registered_address || row.address,
      },
      company: companyFromSettings(settings),
    });
    const download = String(req.query.download || '') === '1' || String(req.query.disposition || '') === 'attachment';
    sendPdf(res, buffer, {
      filename: `${row.invoice_reference || `recruitment-invoice-${row.id}`}.pdf`,
      download,
    });
  });

  app.post('/api/recruitment/invoices/:id/payments', async (req, res) => {
    // Only EGBE office finance may mark recruitment invoices paid.
    if (req.user?.portal === 'client') {
      throw new HttpError(403, 'EGBE must confirm payment before an invoice can be marked paid.');
    }
    requireRecruitmentFinance(req.user);
    const found = await query('SELECT * FROM recruitment_invoices WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
    const invoice = found.rows[0];
    if (['paid', 'cancelled', 'void'].includes(String(invoice.status || ''))) {
      throw new HttpError(400, 'This invoice cannot accept further payments.');
    }
    const remaining = roundMoney(money(invoice.amount_due) - money(invoice.amount_paid));
    const amount = roundMoney(req.body.amount);
    if (amount <= 0) throw new HttpError(400, 'Enter a payment amount.');
    if (amount > remaining + 0.001) {
      throw new HttpError(400, `The payment (${amount.toFixed(2)}) is more than the outstanding balance (${remaining.toFixed(2)}).`);
    }
    const verify = req.body.verify !== false;
    const payment = await query(
      `INSERT INTO recruitment_payments
        (invoice_id, client_id, amount, currency, payment_method, transaction_reference, payment_date,
         verification_status, verified_by, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING *`,
      [
        invoice.id, invoice.client_id, decimalMoney(amount), invoice.currency || 'AED',
        String(req.body.paymentMethod || '').trim(),
        String(req.body.transactionReference || '').trim(),
        String(req.body.paymentDate || new Date().toISOString().slice(0, 10)),
        verify ? 'verified' : 'pending',
        verify ? req.user.id : null,
        String(req.body.notes || '').trim(),
      ],
    );
    const paid = roundMoney(money(invoice.amount_paid) + amount);
    const due = money(invoice.amount_due);
    let status = 'partially_paid';
    if (paid + 0.001 >= due) status = 'paid';
    await query(
      `UPDATE recruitment_invoices
       SET amount_paid = $2, status = $3, updated_at = now()
       WHERE id = $1`,
      [invoice.id, decimalMoney(paid), status],
    );
    await notifyClientUsers(invoice.client_id, {
      title: status === 'paid' ? 'Recruitment payment recorded' : 'Partial recruitment payment recorded',
      body: invoice.invoice_reference,
      link: '/client/recruitment/finance',
      kind: 'request',
    });
    res.status(201).json({
      payment: {
        id: payment.rows[0].id,
        amount: payment.rows[0].amount,
        verificationStatus: payment.rows[0].verification_status,
      },
      invoiceStatus: status,
    });
  });

  // ─── Refunds ─────────────────────────────────────────────────
  app.get('/api/recruitment/refunds', async (req, res) => {
    if (req.user?.portal === 'client') {
      requireClientUser(req.user);
      const result = await query(
        `SELECT r.*, c.legal_name AS client_name FROM recruitment_refunds r
         JOIN clients c ON c.id = r.client_id WHERE r.client_id = $1 ORDER BY r.id DESC`,
        [req.user.clientId],
      );
      return res.json({ refunds: result.rows.map(mapRefund) });
    }
    requireRecruitmentRead(req.user);
    const result = await query(
      `SELECT r.*, c.legal_name AS client_name FROM recruitment_refunds r
       JOIN clients c ON c.id = r.client_id ORDER BY r.id DESC LIMIT 500`,
    );
    res.json({ refunds: result.rows.map(mapRefund) });
  });

  app.post('/api/recruitment/requests/:id/close-no-selection', async (req, res) => {
    const isClient = req.user?.portal === 'client';
    let request;
    if (isClient) {
      requireClientUser(req.user);
      request = await getRequestOr404(req.params.id, req.user.clientId);
    } else {
      requireRecruitmentWrite(req.user);
      request = await getRequestOr404(req.params.id);
    }
    const selected = await query(
      `SELECT id FROM recruitment_submissions
       WHERE recruitment_request_id = $1 AND client_status = 'selected'`,
      [request.id],
    );
    if (selected.rowCount) {
      throw new HttpError(400, 'A candidate is already selected on this request.');
    }
    await pushRequestStatus(request.id, 'closed_no_selection', req.user.id, String(req.body.reason || 'No selection'));
    const agreement = await loadAgreementForRequest(request.id, request.client_id);
    let refund = null;
    if (agreement?.advance_enabled && agreement.refund_policy === 'refund_if_no_selection') {
      const advanceInv = await query(
        `SELECT * FROM recruitment_invoices
         WHERE recruitment_request_id = $1 AND invoice_type = 'advance' AND status = 'paid'
         ORDER BY id DESC LIMIT 1`,
        [request.id],
      );
      if (advanceInv.rowCount) {
        const inv = advanceInv.rows[0];
        const existing = await query(
          `SELECT id FROM recruitment_refunds
           WHERE invoice_id = $1 AND approval_status NOT IN ('rejected', 'cancelled')`,
          [inv.id],
        );
        if (!existing.rowCount) {
          const created = await query(
            `INSERT INTO recruitment_refunds
              (invoice_id, client_id, recruitment_request_id, amount, currency, reason,
               eligibility_status, approval_status, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,'eligible','requested',$7)
             RETURNING *`,
            [
              inv.id, request.client_id, request.id, inv.amount_paid || inv.amount_due,
              inv.currency, String(req.body.reason || 'No candidate selected after interview process'),
              req.user.id,
            ],
          );
          refund = created.rows[0];
          await notifyOfficeCap('recruitmentFinance', {
            title: 'Advance refund requested',
            body: request.request_reference,
            link: '/hr/recruitment/finance',
            kind: 'advance',
          }).catch(() => {});
        }
      }
    }
    res.json({
      request: mapRequest(await getRequestOr404(request.id)),
      refund: refund ? mapRefund({ ...refund, client_name: request.client_name }) : null,
    });
  });

  app.post('/api/recruitment/refunds/:id/decide', async (req, res) => {
    requireRecruitmentFinance(req.user);
    const found = await query('SELECT * FROM recruitment_refunds WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That refund was not found.');
    const current = found.rows[0];
    if (['refunded', 'rejected'].includes(current.approval_status)) {
      throw new HttpError(400, 'This refund has already been decided.');
    }
    const approve = Boolean(req.body.approve);
    if (!approve) {
      await query(
        `UPDATE recruitment_refunds
         SET approval_status = 'rejected', notes = $2, approved_by = $3, approved_at = now(), updated_at = now()
         WHERE id = $1`,
        [current.id, String(req.body.reason || '').trim(), req.user.id],
      );
    } else {
      await query(
        `UPDATE recruitment_refunds
         SET approval_status = 'refunded', eligibility_status = 'eligible',
             refund_method = $2, refund_reference = $3, refunded_at = now(),
             approved_by = $4, approved_at = now(), notes = $5, updated_at = now()
         WHERE id = $1`,
        [
          current.id,
          String(req.body.refundMethod || '').trim(),
          String(req.body.refundReference || '').trim(),
          req.user.id,
          String(req.body.notes || '').trim(),
        ],
      );
      if (current.invoice_id) {
        await query(
          `UPDATE recruitment_invoices SET status = 'refunded', updated_at = now() WHERE id = $1`,
          [current.invoice_id],
        );
      }
      if (current.recruitment_request_id) {
        await pushRequestStatus(current.recruitment_request_id, 'refunded', req.user.id, 'Advance refunded');
      }
      await notifyClientUsers(current.client_id, {
        title: 'Advance refund completed',
        body: decimalMoney(current.amount),
        link: '/client/recruitment/finance',
        kind: 'advance',
      });
    }
    const full = await query(
      `SELECT r.*, c.legal_name AS client_name FROM recruitment_refunds r
       JOIN clients c ON c.id = r.client_id WHERE r.id = $1`,
      [current.id],
    );
    res.json({ refund: mapRefund(full.rows[0]) });
  });

  // ─── Client portal request APIs ──────────────────────────────
  app.get('/api/client/recruitment/overview', async (req, res) => {
    requireClientUser(req.user);
    const clientId = req.user.clientId;
    const [requests, submissions, interviews, invoices, refunds] = await Promise.all([
      query(`SELECT status, COUNT(*)::int AS count FROM recruitment_requests WHERE client_id = $1 GROUP BY status`, [clientId]),
      query(`SELECT client_status, COUNT(*)::int AS count FROM recruitment_submissions WHERE client_id = $1 AND approval_status = 'shared' GROUP BY client_status`, [clientId]),
      query(
        `SELECT i.attendance_status, COUNT(*)::int AS count
         FROM recruitment_interviews i
         JOIN recruitment_submissions s ON s.id = i.submission_id
         WHERE s.client_id = $1 GROUP BY i.attendance_status`,
        [clientId],
      ),
      query(`SELECT status, COUNT(*)::int AS count FROM recruitment_invoices WHERE client_id = $1 GROUP BY status`, [clientId]),
      query(`SELECT approval_status, COUNT(*)::int AS count FROM recruitment_refunds WHERE client_id = $1 GROUP BY approval_status`, [clientId]),
    ]);
    const pack = (rows, key) => rows.reduce((acc, row) => {
      acc[row[key]] = Number(row.count || 0);
      return acc;
    }, {});
    res.json({
      requests: pack(requests.rows, 'status'),
      submissions: pack(submissions.rows, 'client_status'),
      interviews: pack(interviews.rows, 'attendance_status'),
      invoices: pack(invoices.rows, 'status'),
      refunds: pack(refunds.rows, 'approval_status'),
    });
  });

  app.get('/api/client/recruitment/requests', async (req, res) => {
    requireClientUser(req.user);
    const result = await query(
      `SELECT r.*, c.legal_name AS client_name FROM recruitment_requests r
       JOIN clients c ON c.id = r.client_id
       WHERE r.client_id = $1 ORDER BY r.updated_at DESC`,
      [req.user.clientId],
    );
    res.json({
      requests: result.rows.map((row) => {
        const mapped = mapRequest(row);
        delete mapped.internalNotes;
        return mapped;
      }),
    });
  });

  app.post('/api/client/recruitment/requests', async (req, res) => {
    requireClientUser(req.user);
    const clientRow = await query('SELECT * FROM clients WHERE id = $1', [req.user.clientId]);
    if (!clientRow.rowCount) throw new HttpError(404, 'Your company profile was not found.');
    const docs = await query(
      `SELECT * FROM client_documents WHERE client_id = $1 ORDER BY created_at DESC, id DESC`,
      [req.user.clientId],
    );
    const client = clientRow.rows[0];
    const verified = (client.compliance_status || '') === 'verified';
    const fieldsOk = Boolean(
      String(client.owner_name || '').trim()
      && String(client.trade_licence || '').trim()
      && String(client.trn || '').trim()
      && String(client.registered_address || client.address || '').trim(),
    );
    const types = new Set(docs.rows.map((doc) => doc.type));
    const docsOk = types.has('trade_licence') && types.has('trn_certificate');
    if (!verified && !(fieldsOk && docsOk)) {
      throw new HttpError(
        403,
        'Complete your company profile and KYC documents (or wait for EGBE verification) before submitting a hiring request.',
      );
    }
    const title = String(req.body.title || req.body.jobTitle || '').trim();
    if (!title) throw new HttpError(400, 'Enter a request title.');
    assertSalaryRange(req.body.salaryMin, req.body.salaryMax);
    assertNotPastDate(req.body.requiredJoiningDate, 'Joining date');
    const status = req.body.submit ? 'submitted' : 'draft';
    const inserted = await query(
      `INSERT INTO recruitment_requests
        (client_id, request_reference, title, job_title, department, number_of_openings, location,
         employment_type, experience_required, education_required, required_skills, responsibilities,
         salary_min, salary_max, currency, working_hours, required_joining_date, job_description,
         additional_requirements, priority, status, created_by)
       VALUES ($1,'PENDING',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       RETURNING *`,
      [
        req.user.clientId, title, String(req.body.jobTitle || title).trim(),
        String(req.body.department || '').trim(),
        Math.max(1, Number(req.body.numberOfOpenings) || 1),
        String(req.body.location || '').trim(),
        String(req.body.employmentType || '').trim(),
        String(req.body.experienceRequired || '').trim(),
        String(req.body.educationRequired || '').trim(),
        String(req.body.requiredSkills || '').trim(),
        String(req.body.responsibilities || '').trim(),
        String(req.body.salaryMin || '').trim(),
        String(req.body.salaryMax || '').trim(),
        String(req.body.currency || 'AED').trim() || 'AED',
        String(req.body.workingHours || '').trim(),
        String(req.body.requiredJoiningDate || '').trim(),
        String(req.body.jobDescription || '').trim(),
        String(req.body.additionalRequirements || '').trim(),
        String(req.body.priority || 'normal').trim() || 'normal',
        status,
        req.user.id,
      ],
    );
    const row = inserted.rows[0];
    const reference = padRef('REQ', row.id);
    await query(`UPDATE recruitment_requests SET request_reference = $2 WHERE id = $1`, [row.id, reference]);
    await query(
      `INSERT INTO recruitment_request_status_history (request_id, from_status, to_status, notes, actor_user_id)
       VALUES ($1, '', $2, 'Client created', $3)`,
      [row.id, status, req.user.id],
    );
    if (status === 'submitted') {
      await notifyOfficeCap('recruitmentApprove', {
        title: 'New client recruitment request',
        body: `${reference} — ${title}`,
        link: `/hr/recruitment/requests/${row.id}`,
        kind: 'request',
      }).catch(() => {});
    }
    const mapped = mapRequest(await getRequestOr404(row.id, req.user.clientId));
    delete mapped.internalNotes;
    res.status(201).json({ request: mapped });
  });

  app.get('/api/client/recruitment/requests/:id', async (req, res) => {
    requireClientUser(req.user);
    const row = await getRequestOr404(req.params.id, req.user.clientId);
    const submissions = await query(
      `SELECT s.*, c.name AS candidate_name, c.email AS candidate_email, c.phone AS candidate_phone,
              v.title AS vacancy_title, r.request_reference
       FROM recruitment_submissions s
       JOIN candidates c ON c.id = s.candidate_id
       JOIN recruitment_requests r ON r.id = s.recruitment_request_id
       LEFT JOIN vacancies v ON v.id = s.vacancy_id
       WHERE s.recruitment_request_id = $1 AND s.client_id = $2 AND s.approval_status = 'shared'
       ORDER BY s.shared_at DESC`,
      [row.id, req.user.clientId],
    );
    const interviews = await query(
      `SELECT i.*, s.anonymous_code
       FROM recruitment_interviews i
       JOIN recruitment_submissions s ON s.id = i.submission_id
       WHERE s.recruitment_request_id = $1 AND s.client_id = $2
       ORDER BY i.id DESC`,
      [row.id, req.user.clientId],
    );
    const agreement = await loadAgreementForRequest(row.id, row.client_id);
    const invoices = await query(
      `SELECT * FROM recruitment_invoices
       WHERE client_id = $1 AND (recruitment_request_id = $2 OR recruitment_request_id IS NULL)
       ORDER BY id DESC LIMIT 50`,
      [row.client_id, row.id],
    );
    const contracts = await query(
      `SELECT id, type, reference, status, start_date, end_date, headcount
       FROM contracts WHERE client_id = $1 ORDER BY id DESC LIMIT 20`,
      [row.client_id],
    );
    const jobOrders = await query(
      `SELECT id, trade, status, headcount, site_id, start_date, request_ref, day_count
       FROM job_orders WHERE client_id = $1 ORDER BY id DESC LIMIT 20`,
      [row.client_id],
    );
    const mapped = mapRequest(row);
    delete mapped.internalNotes;
    res.json({
      request: mapped,
      submissions: submissions.rows.map(mapSubmissionClient),
      interviews: interviews.rows.map((i) => mapInterview(i)),
      agreement: agreement ? mapAgreement(agreement) : null,
      invoices: invoices.rows.map(mapInvoice),
      contracts: contracts.rows.map((c) => ({
        id: c.id,
        type: c.type || '',
        reference: c.reference || '',
        status: c.status || '',
        startDate: c.start_date || '',
        endDate: c.end_date || '',
        headcount: c.headcount,
      })),
      jobOrders: jobOrders.rows.map((j) => ({
        id: j.id,
        reference: j.request_ref || `JO-${String(j.id).padStart(5, '0')}`,
        title: j.trade || '',
        status: j.status || '',
        headcountNeeded: j.headcount,
        siteId: j.site_id,
        startDate: j.start_date || '',
        endDate: '',
      })),
    });
  });

  app.patch('/api/client/recruitment/requests/:id', async (req, res) => {
    requireClientUser(req.user);
    const current = await getRequestOr404(req.params.id, req.user.clientId);
    if (!['draft', 'changes_requested'].includes(current.status)) {
      throw new HttpError(400, 'This request can no longer be edited.');
    }
    const fields = [
      ['title', 'title'], ['jobTitle', 'job_title'], ['department', 'department'],
      ['location', 'location'], ['employmentType', 'employment_type'],
      ['experienceRequired', 'experience_required'], ['educationRequired', 'education_required'],
      ['requiredSkills', 'required_skills'], ['responsibilities', 'responsibilities'],
      ['salaryMin', 'salary_min'], ['salaryMax', 'salary_max'], ['currency', 'currency'],
      ['workingHours', 'working_hours'], ['requiredJoiningDate', 'required_joining_date'],
      ['jobDescription', 'job_description'], ['additionalRequirements', 'additional_requirements'],
      ['priority', 'priority'],
    ];
    const sets = [];
    const params = [current.id];
    for (const [bodyKey, col] of fields) {
      if (req.body[bodyKey] !== undefined) {
        params.push(String(req.body[bodyKey] ?? '').trim());
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (req.body.numberOfOpenings !== undefined) {
      params.push(Math.max(1, Number(req.body.numberOfOpenings) || 1));
      sets.push(`number_of_openings = $${params.length}`);
    }
    if (sets.length) {
      sets.push('updated_at = now()');
      await query(`UPDATE recruitment_requests SET ${sets.join(', ')} WHERE id = $1`, params);
    }
    if (req.body.submit) {
      await pushRequestStatus(current.id, 'submitted', req.user.id, 'Client submitted');
      await notifyOfficeCap('recruitmentApprove', {
        title: 'Client updated recruitment request',
        body: current.request_reference,
        link: `/hr/recruitment/requests/${current.id}`,
        kind: 'request',
      }).catch(() => {});
    }
    const mapped = mapRequest(await getRequestOr404(current.id, req.user.clientId));
    delete mapped.internalNotes;
    res.json({ request: mapped });
  });

  // Client withdraws their own request: drafts are removed, submitted ones are cancelled (office keeps the record).
  app.delete('/api/client/recruitment/requests/:id', async (req, res) => {
    requireClientUser(req.user);
    const current = await getRequestOr404(req.params.id, req.user.clientId);
    if (current.status === 'draft') {
      await query(`UPDATE vacancies SET recruitment_request_id = NULL WHERE recruitment_request_id = $1`, [current.id]);
      await query(`DELETE FROM recruitment_requests WHERE id = $1`, [current.id]);
      return res.json({ ok: true, removed: true });
    }
    if (!['submitted', 'under_review', 'changes_requested'].includes(current.status)) {
      throw new HttpError(400, 'EGBE is already working on this request, so it can no longer be cancelled here. Please contact your EGBE account manager.');
    }
    const subs = await query(`SELECT COUNT(*)::int AS count FROM recruitment_submissions WHERE recruitment_request_id = $1`, [current.id]);
    if (subs.rows[0].count) {
      throw new HttpError(400, 'Candidates have already been shared for this request. Please contact your EGBE account manager to cancel it.');
    }
    await pushRequestStatus(current.id, 'cancelled', req.user.id, 'Cancelled by client');
    await notifyOfficeCap('recruitmentApprove', {
      title: 'Client cancelled a recruitment request',
      body: current.request_reference,
      link: `/hr/recruitment/requests/${current.id}`,
      kind: 'request',
    }).catch(() => {});
    res.json({ ok: true, cancelled: true });
  });

  // Office deletes a request that has no candidates, placements or live invoices yet.
  app.delete('/api/recruitment/requests/:id', async (req, res) => {
    requireRecruitmentWrite(req.user);
    const current = await getRequestOr404(req.params.id);
    const [subs, placements, invoices, accepted] = await Promise.all([
      query(`SELECT COUNT(*)::int AS count FROM recruitment_submissions WHERE recruitment_request_id = $1`, [current.id]),
      query(`SELECT COUNT(*)::int AS count FROM recruitment_placements WHERE recruitment_request_id = $1`, [current.id]),
      query(`SELECT COUNT(*)::int AS count FROM recruitment_invoices WHERE recruitment_request_id = $1 AND status <> 'cancelled'`, [current.id]),
      query(`SELECT COUNT(*)::int AS count FROM recruitment_agreements WHERE recruitment_request_id = $1 AND status = 'accepted'`, [current.id]),
    ]);
    if (placements.rows[0].count) throw new HttpError(400, 'This request has placements, so it cannot be deleted. Set its status to Cancelled or Closed instead.');
    if (subs.rows[0].count) throw new HttpError(400, `This request has ${subs.rows[0].count} candidate submission(s). Set its status to Cancelled instead, or remove the submissions first.`);
    if (invoices.rows[0].count) throw new HttpError(400, 'This request has recruitment invoices. Delete or cancel them first.');
    if (accepted.rows[0].count) throw new HttpError(400, 'The client has accepted an agreement for this request. Set its status to Cancelled instead.');
    await query(`UPDATE vacancies SET recruitment_request_id = NULL WHERE recruitment_request_id = $1`, [current.id]);
    await query(`DELETE FROM recruitment_requests WHERE id = $1`, [current.id]);
    await logActivity({
      actorUserId: req.user.id, clientId: current.client_id, entityType: 'recruitment_request', entityId: current.id, action: 'deleted',
    }).catch(() => {});
    res.json({ ok: true });
  });

  app.post('/api/client/recruitment/requests/:id/more-candidates', async (req, res) => {
    requireClientUser(req.user);
    const request = await getRequestOr404(req.params.id, req.user.clientId);
    await pushRequestStatus(request.id, 'sourcing', req.user.id, String(req.body.feedback || 'Request more candidates'));
    await notifyOfficeCap('recruitmentWrite', {
      title: 'Client requested more candidates',
      body: request.request_reference,
      link: `/hr/recruitment/requests/${request.id}`,
      kind: 'request',
    }).catch(() => {});
    res.json({ ok: true });
  });

  // ─── Reports ─────────────────────────────────────────────────
  app.get('/api/recruitment/reports/summary', async (req, res) => {
    requireRecruitmentRead(req.user);
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const canSeeFees = Boolean(req.user.caps.recruitmentFinance);
    // Separate param spaces — run independent queries
    const requests = await query(
      `SELECT status, COUNT(*)::int AS count FROM recruitment_requests
       ${from || to ? `WHERE created_at >= COALESCE(NULLIF($1,''), '1970-01-01') AND created_at <= COALESCE(NULLIF($2,''), '2999-12-31')` : ''}
       GROUP BY status`,
      from || to ? [from || '1970-01-01', to ? `${to} 23:59:59` : '2999-12-31'] : [],
    );
    const placements = await query(
      `SELECT status, COUNT(*)::int AS count FROM recruitment_placements GROUP BY status`,
    );
    let feesPaid = '0.00';
    let feesDue = '0.00';
    let refunded = '0.00';
    if (canSeeFees) {
      const fees = await query(
        `SELECT COALESCE(SUM(CAST(amount_paid AS DECIMAL(20,4))), 0) AS paid,
                COALESCE(SUM(CAST(amount_due AS DECIMAL(20,4))), 0) AS due
         FROM recruitment_invoices WHERE status <> 'cancelled'`,
      );
      const refunds = await query(
        `SELECT COALESCE(SUM(CAST(amount AS DECIMAL(20,4))), 0) AS refunded
         FROM recruitment_refunds WHERE approval_status = 'refunded'`,
      );
      feesPaid = decimalMoney(fees.rows[0]?.paid || 0);
      feesDue = decimalMoney(fees.rows[0]?.due || 0);
      refunded = decimalMoney(refunds.rows[0]?.refunded || 0);
    }
    res.json({
      requests: requests.rows,
      placements: placements.rows,
      feesPaid,
      feesDue,
      refunded,
      filters: { from, to },
    });
  });
}
