import fs from 'node:fs';
import path from 'node:path';
import { query } from './db.js';
import { writeAudit } from './audit.js';
import { amountInWords } from './letters.js';
import {
  ensureProfileAccrual, postLedgerEntry, readPartyLedger, removeLedgerRef,
} from './ledger.js';
import { notifyOfficeCap, notifyWorkerUsers } from './notify.js';
import { findRateForDay } from './attendance.js';
import {
  buildInvoicePdf, buildPayslipPdf, sendPdf, PRORATA_FORMAT, proRataDivisor, proRataLineAmount,
} from './pdfDocs.js';
import {
  getSettings, saveSettings, publicSettings, companyFromSettings, money, moneyText, monthBounds, inclusiveDays,
} from './settings.js';
import { resetMailTransporter, verifySmtpConnection } from './mail.js';
import { addDays, readinessOf as readinessOfFn, readyAllowed } from './rules.js';

/** `$a,$b,...` placeholder list for IN (...) clauses; yields NULL for an empty list. */
function inPlaceholders(count, start = 1) {
  if (!count) return 'NULL';
  return Array.from({ length: count }, (_, i) => `$${start + i}`).join(',');
}

const ALLOWANCE_KINDS = {
  housing: { amountKey: 'allowHousing', enabledKey: 'allowHousingEnabled', label: 'Housing allowance' },
  transport: { amountKey: 'allowTransport', enabledKey: 'allowTransportEnabled', label: 'Transport allowance' },
  food: { amountKey: 'allowFood', enabledKey: 'allowFoodEnabled', label: 'Food allowance' },
  other: { amountKey: 'allowOther', enabledKey: 'allowOtherEnabled', label: 'Other allowance' },
};

/**
 * Next free INV-YYYY-NNNN number. Uses the highest number already issued this year (not a row count),
 * so deleting an invoice never makes the next one collide with an existing number.
 */
async function nextInvoiceNumber() {
  const prefix = `INV-${new Date().getFullYear()}-`;
  const rows = await query(`SELECT number FROM invoices WHERE number LIKE $1`, [`${prefix}%`]);
  let max = 0;
  for (const row of rows.rows) {
    const n = Number(String(row.number).slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

/** Rejects a hand-typed invoice number that is already used, with a message people can act on. */
async function assertInvoiceNumberFree(number) {
  const taken = await query(`SELECT id FROM invoices WHERE number = $1`, [number]);
  if (taken.rowCount) {
    const err = new Error(`Invoice number ${number} is already used. Leave the number blank to get the next free one, or type a different number.`);
    err.status = 409;
    throw err;
  }
}

export function registerMoneyRoutes(app, ctx) {
  const {
    HttpError, requirePortal, requireWorker, ownWorker, mapWorker, visibleWorkerRows,
    readinessOf, isScoped, siteAllowed, storeDocFile, uploadDir,
  } = ctx;

  function isSuppliedWorker(worker) {
    return String(worker?.identity?.relationship || worker?.relationship || '').toLowerCase() === 'supplied';
  }

  async function approvedAllowanceAmounts(workerId, period) {
    const result = await query(
      `SELECT kind, amount FROM allowance_claims
       WHERE worker_id = $1 AND period = $2 AND status = 'approved'`,
      [workerId, period],
    );
    const out = { housing: 0, transport: 0, food: 0, other: 0 };
    for (const row of result.rows) {
      if (Object.prototype.hasOwnProperty.call(out, row.kind)) out[row.kind] = money(row.amount);
    }
    return out;
  }

  function workerRelationship(row) {
    const raw = row.relationship || row.worker_relationship || row.identity?.relationship || '';
    return String(raw).toLowerCase() === 'supplied' ? 'supplied' : 'own';
  }

  function publicAllowanceClaim(row) {
    return {
      id: row.id,
      workerId: row.worker_id,
      workerName: row.worker_name || '',
      relationship: workerRelationship(row),
      kind: row.kind,
      kindLabel: ALLOWANCE_KINDS[row.kind]?.label || row.kind,
      period: row.period,
      amount: row.amount,
      note: row.note || '',
      proofStored: row.proof_stored || '',
      proofName: row.proof_name || '',
      hasProof: Boolean(row.proof_stored),
      status: row.status,
      reason: row.reason || '',
      createdAt: row.created_at,
      decidedAt: row.decided_at || null,
    };
  }

  function publicAdvance(row) {
    return {
      id: row.id,
      workerId: row.worker_id,
      workerName: row.worker_name || '',
      relationship: workerRelationship(row),
      kind: row.kind === 'loan' ? 'loan' : 'advance',
      amount: row.amount,
      earnedBasis: row.earned_basis,
      note: row.note || '',
      status: row.status,
      reason: row.reason || '',
      createdAt: row.created_at,
      paidAt: row.paid_at || null,
    };
  }

  function suppliedPeriodBounds(mode, periodKey) {
    const key = String(periodKey || '').trim();
    if (mode === 'daily') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new HttpError(400, 'Use a date (YYYY-MM-DD) for daily supplied pay.');
      return { periodKey: key, from: key, to: key };
    }
    if (mode === 'weekly') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new HttpError(400, 'Use the week start date (YYYY-MM-DD, Monday) for weekly supplied pay.');
      const start = new Date(`${key}T12:00:00`);
      if (Number.isNaN(start.getTime())) throw new HttpError(400, 'Invalid week start date.');
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      const to = end.toISOString().slice(0, 10);
      return { periodKey: key, from: key, to };
    }
    const { month, from, to } = monthBounds(key);
    return { periodKey: month, from, to };
  }

  function shiftHours(startTime, endTime, dayHours) {
    const parse = (value) => {
      const parts = String(value || '').split(':').map(Number);
      if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
      return parts[0] + parts[1] / 60;
    };
    const a = parse(startTime);
    const b = parse(endTime);
    if (a == null || b == null) return dayHours;
    let hours = b - a;
    if (hours <= 0) hours += 24;
    return Math.max(0.5, hours);
  }

  function publicDeduction(row) {
    return {
      id: row.id,
      workerId: row.worker_id,
      workerName: row.worker_name || '',
      category: row.category,
      amount: row.amount,
      period: row.period || '',
      note: row.note || '',
      carryForward: Boolean(row.carry_forward),
      consentRef: row.consent_ref || '',
      status: row.status,
      createdBy: row.created_by || null,
      confirmedBy: row.confirmed_by || null,
      createdAt: row.created_at,
    };
  }

  function publicExpense(row) {
    return {
      id: row.id,
      workerId: row.worker_id,
      workerName: row.worker_name || '',
      relationship: workerRelationship(row),
      siteId: row.site_id,
      clientId: row.client_id,
      amount: row.amount,
      note: row.note || '',
      receiptPath: row.receipt_path || '',
      receiptName: row.receipt_name || '',
      hasReceipt: Boolean(row.receipt_path),
      status: row.status,
      reason: row.reason || '',
      createdAt: row.created_at,
      paidAt: row.paid_at || null,
    };
  }

  function publicRun(row) {
    return {
      id: row.id,
      period: row.period,
      runType: row.run_type,
      status: row.status,
      preparerId: row.preparer_id,
      hrBy: row.hr_by,
      financeBy: row.finance_by,
      directorBy: row.director_by,
      lockedBy: row.locked_by,
      paidAt: row.paid_at,
      wpsOnTime: row.wps_on_time,
      notes: row.notes || '',
      createdAt: row.created_at,
    };
  }

  function publicInvoice(row) {
    return {
      id: row.id,
      clientId: row.client_id,
      clientName: row.client_name || '',
      number: row.number,
      status: row.status,
      subtotal: row.subtotal,
      vat: row.vat,
      total: row.total,
      paidTotal: row.paid_total,
      balance: moneyText(money(row.total) - money(row.paid_total)),
      notes: row.notes || '',
      period: row.period || '',
      format: row.invoice_format || 'standard',
      deduction: row.deduction || '0',
      issuedAt: row.issued_at,
      createdAt: row.created_at,
    };
  }

  async function earnedApproved(workerId) {
    const lines = await query(
      `SELECT normal_hours, ot_hours, pay_rate FROM timesheet_lines
       WHERE worker_id = $1 AND status IN ('approved', 'locked')`,
      [workerId],
    );
    return lines.rows.reduce((sum, row) => {
      const hours = Number(row.normal_hours || 0) + Number(row.ot_hours || 0);
      return sum + hours * money(row.pay_rate);
    }, 0);
  }

  const legalDeductions = new Set([
    'advance_recovery', 'loan_recovery', 'accommodation', 'transport', 'damage', 'fine', 'other_legal',
  ]);

  async function backfillWorkerLedger(workerId) {
    const existing = await query(
      `SELECT COUNT(*)::int AS count FROM ledger_entries WHERE party_type = 'worker' AND party_id = $1`,
      [workerId],
    );
    if (existing.rows[0].count > 0) return;

    const [advances, deductions, slips, expenses, shifts] = await Promise.all([
      query(`SELECT * FROM advances WHERE worker_id = $1 ORDER BY id`, [workerId]),
      query(`SELECT * FROM deductions WHERE worker_id = $1 ORDER BY id`, [workerId]),
      query(`SELECT * FROM payslips WHERE worker_id = $1 ORDER BY id`, [workerId]),
      query(`SELECT * FROM expense_claims WHERE worker_id = $1 ORDER BY id`, [workerId]),
      query(
        `SELECT * FROM roster_shifts
         WHERE worker_id = $1
           AND pay_amount IS NOT NULL AND pay_amount <> ''
           AND COALESCE(assignment_status, 'pending') = 'accepted'
         ORDER BY id`,
        [workerId],
      ),
    ]);

    for (const row of advances.rows) {
      if (row.paid_at || ['recovering', 'closed', 'recovered'].includes(row.status)) {
        await postLedgerEntry({
          partyType: 'worker', partyId: workerId, kind: 'advance', direction: 'debit',
          amount: row.amount, refType: 'advance', refId: row.id, note: row.note || 'Advance paid out',
          entryDate: row.paid_at || row.created_at, upsert: true,
        });
      }
    }
    for (const row of deductions.rows) {
      if (!['active', 'applied', 'pending_confirm'].includes(row.status)) continue;
      const isRecovery = String(row.category || '').includes('recovery');
      await postLedgerEntry({
        partyType: 'worker', partyId: workerId,
        kind: isRecovery ? 'advance_repayment' : (row.category === 'loan_recovery' ? 'loan' : 'deduction'),
        direction: 'debit',
        amount: row.amount, refType: 'deduction', refId: row.id, period: row.period || '',
        note: row.note || row.category, entryDate: row.created_at, upsert: true,
      });
    }
    const workerForBackfill = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    const hasBasicBackfill = workerForBackfill.rowCount
      && money(mapWorker(workerForBackfill.rows[0]).pay?.basic) > 0;
    for (const row of slips.rows) {
      if (money(row.advance_recovery) > 0) {
        await postLedgerEntry({
          partyType: 'worker', partyId: workerId, kind: 'payslip_recovery', direction: 'debit',
          amount: row.advance_recovery, refType: 'payslip_recovery', refId: row.id, period: row.period,
          note: `Payslip recovery · ${row.period}`, entryDate: row.issued_at || row.created_at, upsert: true,
        });
      }
      // Monthly salary uses profile accrual; do not also credit payslip net.
      if (!hasBasicBackfill && money(row.net) > 0) {
        await postLedgerEntry({
          partyType: 'worker', partyId: workerId, kind: 'payslip', direction: 'credit',
          amount: row.net, refType: 'payslip', refId: row.id, period: row.period,
          note: `Payslip net · ${row.period}`, entryDate: row.issued_at || row.created_at, upsert: true,
        });
      }
      if (money(row.unpaid_deduction) > 0) {
        await postLedgerEntry({
          partyType: 'worker', partyId: workerId, kind: 'unpaid_leave', direction: 'debit',
          amount: row.unpaid_deduction, refType: 'payslip_leave', refId: row.id, period: row.period,
          note: `Unpaid leave · ${row.period}`, entryDate: row.issued_at || row.created_at, upsert: true,
        });
      }
    }
    for (const row of expenses.rows) {
      if (row.status !== 'paid') continue;
      await postLedgerEntry({
        partyType: 'worker', partyId: workerId, kind: 'expense', direction: 'credit',
        amount: row.amount, refType: 'expense', refId: row.id, note: row.note || 'Expense paid',
        entryDate: row.paid_at || row.created_at, upsert: true,
      });
    }
    for (const row of shifts.rows) {
      const period = String(row.work_date || '').slice(0, 7);
      await postLedgerEntry({
        partyType: 'worker', partyId: workerId, kind: 'shift_pay', direction: 'credit',
        amount: row.pay_amount, refType: 'roster_shift', refId: row.id, period,
        note: `Shift ${row.work_date} · added to pay`, entryDate: row.created_at, upsert: true,
      });
      if (money(row.paid_amount) > 0) {
        await postLedgerEntry({
          partyType: 'worker', partyId: workerId, kind: 'shift_payment', direction: 'debit',
          amount: row.paid_amount, refType: 'roster_shift_pay', refId: row.id, period,
          note: `Shift payment ${row.work_date} · deducted from pay`,
          entryDate: row.paid_at || row.created_at, upsert: true,
        });
      }
    }
  }

  async function backfillClientLedger(clientId) {
    const existing = await query(
      `SELECT COUNT(*)::int AS count FROM ledger_entries WHERE party_type = 'client' AND party_id = $1`,
      [clientId],
    );
    // New invoices/payments post live; only seed an empty client ledger once.
    if (existing.rows[0].count > 0) return;
    const invoices = await query(
      `SELECT * FROM invoices WHERE client_id = $1 AND status = 'final' ORDER BY id`,
      [clientId],
    );
    for (const inv of invoices.rows) {
      const joLines = await query(
        `SELECT * FROM invoice_lines
         WHERE invoice_id = $1 AND COALESCE(job_order_id, 0) > 0
         ORDER BY id`,
        [inv.id],
      );
      if (joLines.rowCount) {
        // Prefer per–job-order debit lines; drop a rolled-up invoice debit if present.
        await removeLedgerRef('client', clientId, 'invoice', 'invoice', inv.id);
        for (const line of joLines.rows) {
          await postLedgerEntry({
            partyType: 'client', partyId: clientId, kind: 'job_order_bill', direction: 'debit',
            amount: line.amount, refType: 'job_order', refId: line.job_order_id,
            note: line.description || `Job order bill · ${inv.number}`,
            entryDate: inv.issued_at || inv.created_at, upsert: true,
          });
        }
      } else {
        await postLedgerEntry({
          partyType: 'client', partyId: clientId, kind: 'invoice', direction: 'debit',
          amount: inv.total, refType: 'invoice', refId: inv.id,
          note: `Invoice ${inv.number}`, entryDate: inv.issued_at || inv.created_at, upsert: true,
        });
      }
      const payments = await query(
        `SELECT * FROM invoice_payments WHERE invoice_id = $1 ORDER BY id`,
        [inv.id],
      );
      for (const pay of payments.rows) {
        await postLedgerEntry({
          partyType: 'client', partyId: clientId, kind: 'invoice_payment', direction: 'credit',
          amount: pay.amount, refType: 'invoice_payment', refId: pay.id,
          note: pay.note || `Payment · ${inv.number}`, entryDate: pay.paid_at, upsert: true,
        });
      }
    }
  }

  async function buildWorkerLedger(workerId, periodIn) {
    await backfillWorkerLedger(workerId);
    const period = String(periodIn || '').trim() || new Date().toISOString().slice(0, 7);
    const worker = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (worker.rowCount) {
      const mapped = mapWorker(worker.rows[0]);
      // Monthly salary from profile posts once per month when basic is set (own or supplied).
      if (money(mapped.pay?.basic) > 0) {
        await ensureProfileAccrual(mapped, period);
      }
    }
    const ledger = await readPartyLedger('worker', workerId);
    const pendingAdv = await query(
      `SELECT COALESCE(SUM(CAST(amount AS numeric)),0)::float AS total FROM advances
       WHERE worker_id = $1 AND status IN ('requested','supervisor_ok','hr_ok','recovering','finance_paid')`,
      [workerId],
    );
    ledger.summary.pending = moneyText(pendingAdv.rows[0].total || 0);
    return ledger;
  }

  async function buildClientLedger(clientId) {
    await backfillClientLedger(clientId);
    return readPartyLedger('client', clientId);
  }

  app.get('/api/payroll/profile-pay', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot open payroll.');
    const workers = await visibleWorkerRows(req.user, { light: true, withSteps: false });
    const period = new Date().toISOString().slice(0, 7);
    const rows = [];
    for (const worker of workers) {
      const pay = worker.pay || {};
      const basic = money(pay.basic);
      const siteRates = Array.isArray(pay.siteRates) ? pay.siteRates : [];
      if (basic > 0) await ensureProfileAccrual(worker, period, req.user.id);
      rows.push({
        workerId: worker.id,
        workerName: worker.name,
        trade: worker.identity?.trade || '',
        basic: basic > 0 ? moneyText(basic) : '',
        allowHousing: moneyText(pay.allowHousing),
        allowTransport: moneyText(pay.allowTransport),
        allowFood: moneyText(pay.allowFood),
        allowOther: moneyText(pay.allowOther),
        // Caps only — allowances credit the account after claim approval.
        grossMonthly: basic > 0 ? moneyText(basic) : '',
        payBasis: pay.payBasis || (basic > 0 ? 'monthly' : ''),
        hasProfilePay: basic > 0,
        siteRateCount: siteRates.length,
        siteRates,
        iban: pay.iban || '',
        wpsId: pay.wpsId || '',
        warning: basic <= 0 ? 'Optional — no fixed profile pay' : '',
      });
    }
    rows.sort((a, b) => a.workerName.localeCompare(b.workerName));
    res.json({ workers: rows, period });
  });

  app.get('/api/payroll/balances', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot open payroll.');
    const period = String(req.query.period || '').trim() || new Date().toISOString().slice(0, 7);
    const { month, from, to, daysInMonth } = monthBounds(period);
    const settings = await getSettings();
    const dayHours = Number(settings.standardDayHours || 8) || 8;
    const workers = await visibleWorkerRows(req.user, { light: true, withSteps: false });
    const rows = [];
    for (const worker of workers) {
      const pay = worker.pay || {};
      const rate = await resolveWorkerRate(worker, from, to);
      const ts = await query(
        `SELECT work_date, normal_hours, ot_hours FROM timesheet_lines
         WHERE worker_id = $1 AND work_date >= $2 AND work_date <= $3 AND status = 'locked'`,
        [worker.id, from, to],
      );
      const workedDays = new Set(ts.rows.map((line) => line.work_date)).size;
      const totalHours = ts.rows.reduce((sum, line) => sum + Number(line.normal_hours || 0) + Number(line.ot_hours || 0), 0);
      let earned = rate.amount;
      if (rate.basis === 'daily') earned = rate.amount * workedDays;
      else if (rate.basis === 'hourly') earned = rate.amount * totalHours;
      const approvedAllow = await approvedAllowanceAmounts(worker.id, month);
      earned += approvedAllow.housing + approvedAllow.transport + approvedAllow.food + approvedAllow.other;

      const paid = await query(
        `SELECT COALESCE(SUM(net::numeric),0)::float AS paid,
                COALESCE(SUM(COALESCE(advance_recovery,'0')::numeric),0)::float AS recovered
         FROM payslips WHERE worker_id = $1 AND period = $2`,
        [worker.id, month],
      );
      const advances = await query(
        `SELECT COALESCE(SUM(amount::numeric),0)::float AS open
         FROM advances WHERE worker_id = $1 AND status IN ('recovering','finance_paid','hr_approved','requested')`,
        [worker.id],
      );
      const paidNet = Number(paid.rows[0]?.paid || 0);
      const recovered = Number(paid.rows[0]?.recovered || 0);
      const advancesOpen = Number(advances.rows[0]?.open || 0);
      const stillToPay = Math.max(0, earned - paidNet);
      rows.push({
        workerId: worker.id,
        workerName: worker.name,
        trade: worker.identity?.trade || '',
        payBasis: rate.basis,
        rate: moneyText(rate.amount),
        siteId: rate.siteId,
        siteOverride: rate.siteName || '',
        workedDays,
        dayHours,
        daysInMonth,
        earned: moneyText(earned),
        paid: moneyText(paidNet),
        advanceRecovered: moneyText(recovered),
        advancesOpen: moneyText(advancesOpen),
        stillToPay: moneyText(stillToPay),
        paidStatus: paidNet > 0 ? (stillToPay <= 0.009 ? 'paid' : 'partial') : (earned > 0 ? 'unpaid' : 'none'),
      });
    }
    rows.sort((a, b) => a.workerName.localeCompare(b.workerName));
    res.json({ period: month, workers: rows });
  });

  app.get('/api/workers/:id/ledger', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot open money ledgers.');
    }
    const found = await query('SELECT id, name FROM workers WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That worker was not found.');
    const period = String(req.query.period || '').trim() || new Date().toISOString().slice(0, 7);
    const ledger = await buildWorkerLedger(found.rows[0].id, period);
    res.json({ workerId: found.rows[0].id, workerName: found.rows[0].name, partyType: 'worker', period, ...ledger });
  });

  app.get('/api/clients/:id/ledger', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot open client ledgers.');
    }
    const found = await query('SELECT id, legal_name FROM clients WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That client was not found.');
    const ledger = await buildClientLedger(found.rows[0].id);
    res.json({
      clientId: found.rows[0].id,
      clientName: found.rows[0].legal_name,
      partyType: 'client',
      ...ledger,
    });
  });

  app.get('/api/finance/workers', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot open finance.');
    }
    const relationship = String(req.query.relationship || 'own').toLowerCase() === 'supplied' ? 'supplied' : 'own';
    const period = String(req.query.period || '').trim() || new Date().toISOString().slice(0, 7);
    const workers = (await visibleWorkerRows(req.user, { light: true, withSteps: false }))
      .filter((worker) => {
        const rel = String(worker.identity?.relationship || '').toLowerCase() === 'supplied' ? 'supplied' : 'own';
        return rel === relationship;
      });
    const ids = workers.map((worker) => worker.id);
    const [balances, advances] = ids.length
      ? await Promise.all([
        query(
          `SELECT party_id,
             COALESCE(SUM(CASE WHEN direction = 'credit' THEN CAST(amount AS numeric) ELSE 0 END), 0)::float AS credits,
             COALESCE(SUM(CASE WHEN direction = 'debit' THEN CAST(amount AS numeric) ELSE 0 END), 0)::float AS debits
           FROM ledger_entries
           WHERE party_type = 'worker' AND party_id IN (${inPlaceholders(ids.length)})
           GROUP BY party_id`,
          [...ids],
        ),
        query(
          `SELECT worker_id,
             COALESCE(SUM(CAST(amount AS numeric)), 0)::float AS total,
             COUNT(*)::int AS count
           FROM advances
           WHERE worker_id IN (${inPlaceholders(ids.length)})
             AND status IN ('requested','supervisor_ok','hr_ok','recovering','finance_paid')
           GROUP BY worker_id`,
          [...ids],
        ),
      ])
      : [{ rows: [] }, { rows: [] }];
    const balMap = new Map(balances.rows.map((row) => [Number(row.party_id), row]));
    const advMap = new Map(advances.rows.map((row) => [Number(row.worker_id), row]));
    const rows = workers.map((worker) => {
      const bal = balMap.get(worker.id) || { credits: 0, debits: 0 };
      const adv = advMap.get(worker.id) || { total: 0, count: 0 };
      const credits = Number(bal.credits || 0);
      const debits = Number(bal.debits || 0);
      return {
        id: worker.id,
        name: worker.name,
        relationship,
        trade: worker.identity?.trade || '',
        basic: money(worker.pay?.basic) > 0 ? moneyText(worker.pay.basic) : '',
        balance: moneyText(credits - debits),
        credits: moneyText(credits),
        debits: moneyText(debits),
        advancesOpen: moneyText(adv.total || 0),
        advancesCount: adv.count || 0,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    res.json({ relationship, period, workers: rows });
  });

  app.get('/api/finance/clients', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot open client finance.');
    }
    const [clients, invoices, balances] = await Promise.all([
      query(`SELECT id, legal_name, status FROM clients ORDER BY legal_name`),
      query(
        `SELECT client_id, total, paid_total
         FROM invoices WHERE status = 'final'`,
      ),
      query(
        `SELECT party_id,
           COALESCE(SUM(CASE WHEN direction = 'debit' THEN CAST(amount AS numeric) ELSE 0 END), 0)::float AS debits,
           COALESCE(SUM(CASE WHEN direction = 'credit' THEN CAST(amount AS numeric) ELSE 0 END), 0)::float AS credits
         FROM ledger_entries
         WHERE party_type = 'client'
         GROUP BY party_id`,
      ),
    ]);
    const byClient = new Map();
    for (const inv of invoices.rows) {
      const balance = money(inv.total) - money(inv.paid_total);
      const bag = byClient.get(inv.client_id) || { openAr: 0, openInvoices: 0 };
      if (balance > 0.001) {
        bag.openAr += balance;
        bag.openInvoices += 1;
      }
      byClient.set(inv.client_id, bag);
    }
    const balMap = new Map(balances.rows.map((row) => [Number(row.party_id), row]));
    const rows = clients.rows.map((client) => {
      const bal = balMap.get(client.id) || { credits: 0, debits: 0 };
      const bag = byClient.get(client.id) || { openAr: 0, openInvoices: 0 };
      const credits = Number(bal.credits || 0);
      const debits = Number(bal.debits || 0);
      return {
        id: client.id,
        name: client.legal_name,
        status: client.status || '',
        balance: moneyText(debits - credits),
        openAr: moneyText(bag.openAr),
        openInvoices: bag.openInvoices,
        credits: moneyText(credits),
        debits: moneyText(debits),
      };
    });
    res.json({ clients: rows });
  });

  app.get('/api/me/ledger', async (req, res) => {
    const worker = await ownWorker(req.user);
    const ledger = await buildWorkerLedger(worker.id);
    res.json({ workerId: worker.id, workerName: worker.name, partyType: 'worker', ...ledger });
  });

  app.post('/api/workers/:id/ledger/absence', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay && !req.user.caps.attendance) {
      throw new HttpError(403, 'You cannot post absence charges.');
    }
    const amount = money(req.body.amount);
    if (amount <= 0) throw new HttpError(400, 'Enter an absence charge amount.');
    const found = await query('SELECT id, name FROM workers WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That worker was not found.');
    const note = String(req.body.note || 'Absence charge').trim();
    const period = String(req.body.period || new Date().toISOString().slice(0, 7));
    await postLedgerEntry({
      partyType: 'worker',
      partyId: found.rows[0].id,
      kind: 'absence',
      direction: 'debit',
      amount,
      refType: 'absence',
      refId: `${found.rows[0].id}:${Date.now()}`,
      period,
      note,
      createdBy: req.user.id,
    });
    res.status(201).json(await buildWorkerLedger(found.rows[0].id));
  });

  app.get('/api/settings', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.staffManage && !req.user.caps.workerEditPay && !req.user.caps.clientWrite) {
      throw new HttpError(403, 'You cannot open settings.');
    }
    res.json(publicSettings(await getSettings()));
  });

  app.patch('/api/settings', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.staffManage && !req.user.caps.clientWrite) {
      throw new HttpError(403, 'You cannot change settings.');
    }
    const before = await getSettings();
    const body = req.body || {};
    let patch = body;
    if (!req.user.caps.staffManage) {
      const allowedKeys = [
        'companyLegalName', 'companyTradeName', 'companyTagline', 'companyAddress', 'companyTrn', 'companyVat',
        'companyPhone', 'companyEmail', 'companyWebsite', 'bankName', 'bankAccountName', 'bankIban', 'bankAccountNumber', 'bankSwift',
        'signInByTime', 'signInRuleFrom', 'signInRuleTo',
      ];
      patch = {};
      for (const key of allowedKeys) {
        if (body[key] !== undefined) patch[key] = body[key];
      }
    } else {
      // Coerce SMTP fields when staffManage saves Settings.
      if (body.smtpPort !== undefined) patch = { ...patch, smtpPort: Number(body.smtpPort) || 587 };
      if (body.smtpSecure !== undefined) {
        patch = {
          ...patch,
          smtpSecure: body.smtpSecure === true || String(body.smtpSecure).toLowerCase() === 'true' || body.smtpSecure === 1,
        };
      }
      if (body.smtpHost !== undefined) patch = { ...patch, smtpHost: String(body.smtpHost || '').trim() };
      if (body.smtpUser !== undefined) patch = { ...patch, smtpUser: String(body.smtpUser || '').trim() };
      if (body.smtpPass !== undefined) patch = { ...patch, smtpPass: String(body.smtpPass || '') };
      if (body.mailFrom !== undefined) patch = { ...patch, mailFrom: String(body.mailFrom || '').trim() };
    }
    const saved = await saveSettings(patch);
    resetMailTransporter();
    const auditAfter = { ...saved, smtpPass: saved.smtpPass ? '[set]' : '' };
    const auditBefore = { ...before, smtpPass: before.smtpPass ? '[set]' : '' };
    await writeAudit({
      actorId: req.user.id, action: 'settings.update', entityType: 'hr_settings', entityId: '1',
      before: auditBefore, after: auditAfter,
    });
    res.json(publicSettings(saved));
  });

  app.post('/api/settings/smtp-test', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.staffManage) throw new HttpError(403, 'You cannot test email settings.');
    await verifySmtpConnection();
    res.json({ ok: true, message: 'SMTP connection verified.' });
  });

  // --- Advances ---
  app.get('/api/advances', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot manage advances.');
    }
    const result = await query(
      `SELECT a.*, w.name AS worker_name, COALESCE(w.identity->>'relationship', 'own') AS relationship
       FROM advances a
       JOIN workers w ON w.id = a.worker_id ORDER BY a.created_at DESC, a.id DESC`,
    );
    res.json({ advances: result.rows.map(publicAdvance) });
  });

  app.post('/api/advances', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot create advances.');
    }
    const workerId = Number(req.body.workerId);
    if (!workerId) throw new HttpError(400, 'Choose a worker.');
    const found = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (!found.rowCount) throw new HttpError(404, 'That worker was not found.');
    const worker = mapWorker(found.rows[0]);
    const amount = money(req.body.amount);
    if (amount <= 0) throw new HttpError(400, 'Enter an amount.');
    const kind = req.body.kind === 'loan' ? 'loan' : 'advance';
    const settings = await getSettings();
    const capPercent = Number(settings.deductionCapPercent || 50);
    const wage = money(worker.pay?.basic);
    const earned = wage > 0 ? wage : await earnedApproved(worker.id);
    const cap = earned * (capPercent / 100);
    if (kind === 'advance' && earned > 0 && amount > cap + 0.001) {
      throw new HttpError(
        400,
        `Advances are capped at ${capPercent}% of wage/earnings (max AED ${moneyText(cap)}).`,
      );
    }
    const note = String(req.body.note || '').trim() || (kind === 'loan' ? 'Loan' : 'Advance');
    const markPaid = req.body.markPaid !== false;
    const created = await query(
      `INSERT INTO advances (worker_id, amount, earned_basis, note, requested_by, status, finance_by, paid_at, decided_at, kind)
       VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $6 = 'recovering' THEN now() ELSE NULL END,
               CASE WHEN $6 = 'recovering' THEN now() ELSE NULL END, $8)
       RETURNING *`,
      [
        workerId,
        moneyText(amount),
        moneyText(money(worker.pay?.basic)),
        note,
        req.user.id,
        markPaid ? 'recovering' : 'hr_ok',
        markPaid ? req.user.id : null,
        kind,
      ],
    );
    const recovery = money(req.body.recoveryAmount) > 0 ? money(req.body.recoveryAmount) : amount;
    if (markPaid) {
      await query(
        `INSERT INTO deductions (worker_id, category, amount, period, note, consent_ref, status, created_by)
         VALUES ($1,$2,$3,'',$4,'advance:'||$5,'active',$6)`,
        [
          workerId,
          kind === 'loan' ? 'loan_recovery' : 'advance_recovery',
          moneyText(recovery),
          `Recovery of ${kind === 'loan' ? 'loan' : 'advance'} #${created.rows[0].id}`,
          created.rows[0].id,
          req.user.id,
        ],
      );
      await postLedgerEntry({
        partyType: 'worker', partyId: workerId, kind,
        direction: 'debit', amount, refType: 'advance', refId: created.rows[0].id,
        note, createdBy: req.user.id, upsert: true,
      });
    }
    await writeAudit({
      actorId: req.user.id, action: 'advance.create', entityType: 'advance', entityId: created.rows[0].id,
      after: { workerId, amount: moneyText(amount), markPaid, kind },
    });
    res.status(201).json(publicAdvance({ ...created.rows[0], worker_name: worker.name }));
  });

  app.post('/api/me/advances', async (req, res) => {
    const worker = await ownWorker(req.user);
    const amount = money(req.body.amount);
    if (amount <= 0) throw new HttpError(400, 'Enter an amount.');
    const kind = req.body.kind === 'loan' ? 'loan' : 'advance';
    const earned = await earnedApproved(worker.id);
    const wage = money(worker.pay?.basic) || earned;
    const settings = await getSettings();
    const capPercent = Number(settings.deductionCapPercent || 50);
    const basis = wage || earned;
    const cap = basis * (capPercent / 100);
    if (kind === 'advance' && basis > 0 && amount > cap + 0.001) {
      throw new HttpError(
        400,
        `Advances are capped at ${capPercent}% of wage/earnings (max AED ${moneyText(cap)}).`,
      );
    }
    if (!worker.deduction_consent_at && !worker.deductionConsentAt) {
      // Soft: allow request but note consent missing for HR review
    }
    const note = String(req.body.note || '').trim() || (kind === 'loan' ? 'Loan request' : 'Advance request');
    const relationship = isSuppliedWorker(worker) ? 'supplied' : 'own';
    const created = await query(
      `INSERT INTO advances (worker_id, amount, earned_basis, note, requested_by, kind)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [worker.id, moneyText(amount), moneyText(wage || earned), note, req.user.id, kind],
    );
    await notifyOfficeCap('requestManage', {
      title: kind === 'loan' ? 'Loan requested' : 'Advance requested',
      body: `${worker.name} (${relationship}) requested AED ${moneyText(amount)} (${kind}).`,
      link: `/hr/finance?tab=${relationship}&queue=advances`,
      kind: 'advance',
    });
    res.status(201).json(publicAdvance({
      ...created.rows[0],
      worker_name: worker.name,
      relationship,
    }));
  });

  app.get('/api/me/advances', async (req, res) => {
    const worker = await ownWorker(req.user);
    const result = await query(
      `SELECT a.*, w.name AS worker_name FROM advances a JOIN workers w ON w.id = a.worker_id
       WHERE a.worker_id = $1 ORDER BY a.created_at DESC`,
      [worker.id],
    );
    res.json({
      earned: moneyText(await earnedApproved(worker.id)),
      advances: result.rows.map(publicAdvance),
    });
  });

  app.post('/api/advances/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot decide advances.');
    }
    const found = await query(
      `SELECT a.*, w.name AS worker_name FROM advances a JOIN workers w ON w.id = a.worker_id WHERE a.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That advance was not found.');
    const row = found.rows[0];
    if (row.requested_by === req.user.id) throw new HttpError(403, 'You cannot approve your own advance.');
    const action = String(req.body.status || '');
    let status = row.status;
    const reason = String(req.body.reason || '').trim();
    if (action === 'refused') {
      if (!reason) throw new HttpError(400, 'Enter a reason.');
      if (!['requested', 'supervisor_ok', 'hr_ok'].includes(row.status)) {
        throw new HttpError(400, `This advance is already ${String(row.status).replace(/_/g, ' ')} and can't be refused now.`);
      }
      status = 'refused';
      await query(
        `UPDATE advances SET status='refused', reason=$2, decided_at=now() WHERE id=$1`,
        [row.id, reason],
      );
    } else if (action === 'supervisor_ok' && row.status === 'requested') {
      status = 'supervisor_ok';
      await query(`UPDATE advances SET status='supervisor_ok', supervisor_by=$2 WHERE id=$1`, [row.id, req.user.id]);
    } else if (action === 'hr_ok' && ['requested', 'supervisor_ok'].includes(row.status)) {
      status = 'hr_ok';
      await query(`UPDATE advances SET status='hr_ok', hr_by=$2 WHERE id=$1`, [row.id, req.user.id]);
    } else if (action === 'finance_paid' && ['hr_ok', 'supervisor_ok', 'requested'].includes(row.status)) {
      if (!req.user.caps.workerEditPay && !req.user.caps.clientWrite) {
        throw new HttpError(403, 'Finance or payroll must mark the advance paid.');
      }
      status = 'recovering';
      await query(
        `UPDATE advances SET status='recovering', finance_by=$2, paid_at=now(), decided_at=now() WHERE id=$1`,
        [row.id, req.user.id],
      );
      const kind = row.kind === 'loan' ? 'loan' : 'advance';
      await query(
        `INSERT INTO deductions (worker_id, category, amount, period, note, consent_ref, status, created_by)
         VALUES ($1,$2,$3,'', $4, 'advance:'||$5, 'active', $6)`,
        [
          row.worker_id,
          kind === 'loan' ? 'loan_recovery' : 'advance_recovery',
          row.amount,
          `Recovery of ${kind} #${row.id}`,
          row.id,
          req.user.id,
        ],
      );
      await postLedgerEntry({
        partyType: 'worker', partyId: row.worker_id, kind, direction: 'debit',
        amount: row.amount, refType: 'advance', refId: row.id,
        note: row.note || `${kind === 'loan' ? 'Loan' : 'Advance'} #${row.id} paid out`,
        createdBy: req.user.id, upsert: true,
      });
    } else {
      throw new HttpError(400, 'That advance step is not allowed from the current status.');
    }
    await notifyWorkerUsers(row.worker_id, {
      title: status === 'refused' ? 'Request refused' : 'Request updated',
      body: status === 'refused' ? reason : `Your ${row.kind === 'loan' ? 'loan' : 'advance'} is now ${status.replace(/_/g, ' ')}.`,
      link: '/me/pay',
      kind: 'advance',
    });
    const saved = await query(
      `SELECT a.*, w.name AS worker_name FROM advances a JOIN workers w ON w.id = a.worker_id WHERE a.id = $1`,
      [row.id],
    );
    res.json(publicAdvance(saved.rows[0]));
  });

  // --- Deductions ---
  app.get('/api/deductions', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot manage deductions.');
    const result = await query(
      `SELECT d.*, w.name AS worker_name FROM deductions d
       JOIN workers w ON w.id = d.worker_id ORDER BY d.created_at DESC`,
    );
    res.json({ deductions: result.rows.map(publicDeduction), categories: [...legalDeductions] });
  });

  app.post('/api/deductions', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot create deductions.');
    const workerId = Number(req.body.workerId);
    const category = String(req.body.category || '');
    if (category === 'recruitment_fee') throw new HttpError(400, 'Recruitment fees cannot be deducted from a worker.');
    if (!legalDeductions.has(category)) throw new HttpError(400, 'Choose a legal deduction category.');
    const amount = money(req.body.amount);
    if (!workerId || amount <= 0) throw new HttpError(400, 'Choose a worker and amount.');
    const worker = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (!worker.rowCount) throw new HttpError(404, 'That worker was not found.');
    if (!worker.rows[0].deduction_consent_at && !req.body.consentRef) {
      throw new HttpError(400, 'Store written consent on the worker before the first deduction.');
    }
    const mappedWorker = mapWorker(worker.rows[0]);
    const settings = await getSettings();
    const capPercent = Number(settings.deductionCapPercent || 50);
    const wage = money(mappedWorker.pay?.basic);
    const cap = wage * (capPercent / 100);
    if (wage > 0 && amount > cap + 0.001) {
      throw new HttpError(
        400,
        `Deductions are capped at ${capPercent}% of wage (max AED ${moneyText(cap)}).`,
      );
    }
    if (req.body.consentAt) {
      await query('UPDATE workers SET deduction_consent_at = now() WHERE id = $1', [workerId]);
    }
    const created = await query(
      `INSERT INTO deductions (worker_id, category, amount, period, note, carry_forward, consent_ref, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending_confirm',$8) RETURNING *`,
      [
        workerId, category, moneyText(amount), String(req.body.period || '').trim(),
        String(req.body.note || '').trim(), Boolean(req.body.carryForward),
        String(req.body.consentRef || '').trim(), req.user.id,
      ],
    );
    await writeAudit({
      actorId: req.user.id, action: 'deduction.create', entityType: 'deduction', entityId: created.rows[0].id,
      after: created.rows[0],
    });
    res.status(201).json(publicDeduction({ ...created.rows[0], worker_name: worker.rows[0].name }));
  });

  app.post('/api/deductions/:id/confirm', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot confirm deductions.');
    const found = await query(
      `SELECT d.*, w.name AS worker_name FROM deductions d
       JOIN workers w ON w.id = d.worker_id WHERE d.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That deduction was not found.');
    const row = found.rows[0];
    if (row.status !== 'pending_confirm') throw new HttpError(400, 'Only pending deductions can be confirmed.');
    if (row.created_by === req.user.id && req.user.role !== 'administrator') {
      throw new HttpError(403, 'A second person must confirm this deduction.');
    }
    await query(
      `UPDATE deductions SET status='active', confirmed_by=$2, confirmed_at=now() WHERE id=$1`,
      [row.id, req.user.id],
    );
    await postLedgerEntry({
      partyType: 'worker',
      partyId: row.worker_id,
      kind: String(row.category || '').includes('recovery')
        ? (row.category === 'loan_recovery' ? 'loan' : 'advance_repayment')
        : 'deduction',
      direction: 'debit',
      amount: row.amount,
      refType: 'deduction',
      refId: row.id,
      period: row.period || '',
      note: row.note || row.category,
      createdBy: req.user.id,
      upsert: true,
    });
    await writeAudit({
      actorId: req.user.id, action: 'deduction.confirm', entityType: 'deduction', entityId: row.id,
      before: { status: row.status }, after: { status: 'active' },
    });
    const saved = await query(
      `SELECT d.*, w.name AS worker_name FROM deductions d
       JOIN workers w ON w.id = d.worker_id WHERE d.id = $1`,
      [row.id],
    );
    res.json(publicDeduction(saved.rows[0]));
  });

  // --- Expenses ---
  app.get('/api/expenses', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot manage expenses.');
    }
    const result = await query(
      `SELECT e.*, w.name AS worker_name, COALESCE(w.identity->>'relationship', 'own') AS relationship
       FROM expense_claims e
       JOIN workers w ON w.id = e.worker_id ORDER BY e.created_at DESC`,
    );
    res.json({ expenses: result.rows.map(publicExpense) });
  });

  app.post('/api/me/expenses', async (req, res) => {
    const worker = await ownWorker(req.user);
    const amount = money(req.body.amount);
    if (amount <= 0) throw new HttpError(400, 'Enter an expense amount.');
    const receiptName = String(req.body.fileName || req.body.receiptName || '').trim();
    const receiptPath = storeDocFile
      ? (storeDocFile(receiptName, req.body.fileData) || String(req.body.receiptPath || '').trim())
      : String(req.body.receiptPath || '').trim();
    const created = await query(
      `INSERT INTO expense_claims (worker_id, site_id, client_id, amount, note, receipt_path, receipt_name, requested_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        worker.id,
        req.body.siteId ? Number(req.body.siteId) : null,
        req.body.clientId ? Number(req.body.clientId) : null,
        moneyText(amount),
        String(req.body.note || '').trim(),
        receiptPath,
        receiptName,
        req.user.id,
      ],
    );
    const relationship = isSuppliedWorker(worker) ? 'supplied' : 'own';
    await notifyOfficeCap('requestManage', {
      title: 'Expense claim',
      body: `${worker.name} (${relationship}) claimed AED ${moneyText(amount)}.`,
      link: `/hr/finance?tab=${relationship}&queue=expenses`,
      kind: 'expense',
    });
    res.status(201).json(publicExpense({
      ...created.rows[0],
      worker_name: worker.name,
      relationship,
    }));
  });

  app.get('/api/expenses/:id/receipt', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const found = await query('SELECT * FROM expense_claims WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That expense was not found.');
    const row = found.rows[0];
    const own = req.user.caps.me && Number(req.user.workerId) === Number(row.worker_id);
    if (!own && !req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(404, 'That expense was not found.');
    }
    if (!row.receipt_path || !uploadDir) throw new HttpError(404, 'No receipt uploaded.');
    const file = path.resolve(uploadDir, path.basename(row.receipt_path));
    if (!file.startsWith(`${uploadDir}${path.sep}`) || !fs.existsSync(file)) {
      throw new HttpError(404, 'That receipt was not found.');
    }
    res.download(file, row.receipt_name || 'receipt');
  });

  app.get('/api/me/expenses', async (req, res) => {
    const worker = await ownWorker(req.user);
    const result = await query(
      `SELECT e.*, w.name AS worker_name FROM expense_claims e JOIN workers w ON w.id = e.worker_id
       WHERE e.worker_id = $1 ORDER BY e.created_at DESC`,
      [worker.id],
    );
    res.json({ expenses: result.rows.map(publicExpense) });
  });

  app.post('/api/expenses/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot decide expenses.');
    }
    const found = await query(
      `SELECT e.*, w.name AS worker_name FROM expense_claims e JOIN workers w ON w.id = e.worker_id WHERE e.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That expense was not found.');
    const row = found.rows[0];
    if (row.requested_by === req.user.id) throw new HttpError(403, 'You cannot approve your own expense.');
    const status = req.body.status === 'paid' ? 'paid' : req.body.status === 'refused' ? 'refused' : '';
    if (!status) throw new HttpError(400, 'Approve (paid) or refuse this expense.');
    const reason = String(req.body.reason || '').trim();
    if (status === 'refused' && !reason) throw new HttpError(400, 'Enter a reason.');
    if (row.status !== 'requested') {
      throw new HttpError(400, `This expense was already ${row.status === 'paid' ? 'paid' : row.status}. It can't be decided again.`);
    }
    await query(
      `UPDATE expense_claims SET status=$2, reason=$3, decided_by=$4, decided_at=now(),
         paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE paid_at END
       WHERE id=$1`,
      [row.id, status, reason, req.user.id],
    );
    if (status === 'paid') {
      await postLedgerEntry({
        partyType: 'worker', partyId: row.worker_id, kind: 'expense', direction: 'credit',
        amount: row.amount, refType: 'expense', refId: row.id,
        note: row.note || 'Expense reimbursement', createdBy: req.user.id, upsert: true,
      });
    }
    await notifyWorkerUsers(row.worker_id, {
      title: status === 'paid' ? 'Expense paid' : 'Expense refused',
      body: status === 'paid' ? `Your claim of AED ${row.amount} was paid.` : reason,
      link: '/me/pay',
      kind: 'expense',
    });
    const saved = await query(
      `SELECT e.*, w.name AS worker_name FROM expense_claims e JOIN workers w ON w.id = e.worker_id WHERE e.id = $1`,
      [row.id],
    );
    res.json(publicExpense(saved.rows[0]));
  });

  // --- Allowance claims (own employees) ---
  app.get('/api/allowance-claims', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot manage allowance claims.');
    }
    const status = String(req.query.status || '').trim();
    const result = status
      ? await query(
        `SELECT c.*, w.name AS worker_name, COALESCE(w.identity->>'relationship', 'own') AS relationship
         FROM allowance_claims c
         JOIN workers w ON w.id = c.worker_id WHERE c.status = $1
         ORDER BY c.created_at DESC, c.id DESC`,
        [status],
      )
      : await query(
        `SELECT c.*, w.name AS worker_name, COALESCE(w.identity->>'relationship', 'own') AS relationship
         FROM allowance_claims c
         JOIN workers w ON w.id = c.worker_id ORDER BY c.created_at DESC, c.id DESC`,
      );
    res.json({ claims: result.rows.map(publicAllowanceClaim) });
  });

  app.get('/api/me/allowance-claims', async (req, res) => {
    const worker = await ownWorker(req.user);
    const period = monthBounds(req.query.period).month;
    const pay = worker.pay || {};
    const enabled = Object.entries(ALLOWANCE_KINDS)
      .filter(([, meta]) => Boolean(pay[meta.enabledKey]))
      .map(([kind, meta]) => ({
        kind,
        label: meta.label,
        cap: moneyText(pay[meta.amountKey]),
        enabled: true,
      }));
    const result = await query(
      `SELECT c.*, w.name AS worker_name FROM allowance_claims c
       JOIN workers w ON w.id = c.worker_id
       WHERE c.worker_id = $1 AND c.period = $2
       ORDER BY c.id DESC`,
      [worker.id, period],
    );
    res.json({
      period,
      enabled,
      claims: result.rows.map(publicAllowanceClaim),
    });
  });

  app.post('/api/me/allowance-claims', async (req, res) => {
    const worker = await ownWorker(req.user);
    if (isSuppliedWorker(worker)) {
      throw new HttpError(400, 'Allowance claims are for own employees.');
    }
    const kind = String(req.body.kind || '').trim();
    const meta = ALLOWANCE_KINDS[kind];
    if (!meta) throw new HttpError(400, 'Choose a valid allowance type.');
    const pay = worker.pay || {};
    if (!pay[meta.enabledKey]) {
      throw new HttpError(400, `${meta.label} is not enabled by HR for claims.`);
    }
    const period = monthBounds(req.body.period).month;
    const amount = money(req.body.amount);
    const cap = money(pay[meta.amountKey]);
    if (amount <= 0) throw new HttpError(400, 'Enter a claim amount.');
    if (cap > 0 && amount > cap + 0.001) {
      throw new HttpError(400, `Claim cannot exceed the HR cap of AED ${moneyText(cap)}.`);
    }
    const proofName = String(req.body.fileName || '').trim();
    const proofStored = storeDocFile ? storeDocFile(proofName, req.body.fileData) : '';
    if (!proofStored) throw new HttpError(400, 'Upload proof for this allowance claim.');
    const existing = await query(
      `SELECT id FROM allowance_claims
       WHERE worker_id = $1 AND kind = $2 AND period = $3 AND status IN ('requested','approved')`,
      [worker.id, kind, period],
    );
    if (existing.rowCount) {
      throw new HttpError(409, 'You already have an open or approved claim for this allowance this month.');
    }
    const created = await query(
      `INSERT INTO allowance_claims
         (worker_id, kind, period, amount, note, proof_stored, proof_name, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'requested') RETURNING *`,
      [worker.id, kind, period, moneyText(amount), String(req.body.note || '').trim(), proofStored, proofName],
    );
    await notifyOfficeCap('requestManage', {
      title: 'Allowance claim',
      body: `${worker.name} claimed ${meta.label} AED ${moneyText(amount)} for ${period}.`,
      link: '/hr/finance?tab=own&queue=allowances',
      kind: 'allowance',
    });
    res.status(201).json(publicAllowanceClaim({ ...created.rows[0], worker_name: worker.name }));
  });

  app.post('/api/allowance-claims/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot decide allowance claims.');
    }
    const found = await query(
      `SELECT c.*, w.name AS worker_name FROM allowance_claims c
       JOIN workers w ON w.id = c.worker_id WHERE c.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That claim was not found.');
    const row = found.rows[0];
    if (row.status !== 'requested') throw new HttpError(409, 'This claim was already decided.');
    const status = req.body.status === 'approved' ? 'approved' : req.body.status === 'refused' ? 'refused' : '';
    if (!status) throw new HttpError(400, 'Approve or refuse this claim.');
    const reason = String(req.body.reason || '').trim();
    if (status === 'refused' && !reason) throw new HttpError(400, 'Enter a reason.');
    await query(
      `UPDATE allowance_claims SET status=$2, reason=$3, decided_by=$4, decided_at=now() WHERE id=$1`,
      [row.id, status, reason, req.user.id],
    );
    if (status === 'approved' && money(row.amount) > 0) {
      const label = ALLOWANCE_KINDS[row.kind]?.label || row.kind;
      await postLedgerEntry({
        partyType: 'worker',
        partyId: row.worker_id,
        kind: 'allowance_claim',
        direction: 'credit',
        amount: row.amount,
        refType: 'allowance_claim',
        refId: row.id,
        period: row.period,
        note: `${label} approved · ${row.period}`,
        createdBy: req.user.id,
        upsert: true,
      });
    }
    await writeAudit({
      actorId: req.user.id, action: status === 'approved' ? 'allowance.approve' : 'allowance.refuse',
      entityType: 'allowance_claim', entityId: row.id,
      before: { status: row.status }, after: { status, amount: row.amount, period: row.period, kind: row.kind },
    });
    await notifyWorkerUsers(row.worker_id, {
      title: status === 'approved' ? 'Allowance approved' : 'Allowance refused',
      body: status === 'approved'
        ? `Your ${ALLOWANCE_KINDS[row.kind]?.label || row.kind} claim for ${row.period} was approved and added to your ledger.`
        : reason,
      link: '/me/pay',
      kind: 'allowance',
    });
    const saved = await query(
      `SELECT c.*, w.name AS worker_name FROM allowance_claims c
       JOIN workers w ON w.id = c.worker_id WHERE c.id = $1`,
      [row.id],
    );
    res.json(publicAllowanceClaim(saved.rows[0]));
  });

  app.get('/api/allowance-claims/:id/proof', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const found = await query('SELECT * FROM allowance_claims WHERE id = $1', [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That claim was not found.');
    const row = found.rows[0];
    const own = req.user.caps.me && Number(req.user.workerId) === Number(row.worker_id);
    if (!own && !req.user.caps.requestManage && !req.user.caps.workerEditPay) {
      throw new HttpError(404, 'That claim was not found.');
    }
    if (!row.proof_stored || !uploadDir) throw new HttpError(404, 'No proof uploaded.');
    const file = path.resolve(uploadDir, path.basename(row.proof_stored));
    if (!file.startsWith(`${uploadDir}${path.sep}`) || !fs.existsSync(file)) {
      throw new HttpError(404, 'That proof file was not found.');
    }
    res.download(file, row.proof_name || 'proof');
  });

  // --- Payroll runs ---
  async function resolveWorkerRate(worker, from, to) {
    const pay = worker.pay || {};
    let amount = money(pay.basic);
    let basis = ['daily', 'hourly', 'monthly'].includes(pay.payBasis) ? pay.payBasis : 'monthly';
    let siteId = null;
    let siteName = '';
    const placement = await query(
      `SELECT p.site_id, s.name AS site_name
       FROM placements p
       LEFT JOIN sites s ON s.id = p.site_id
       WHERE p.worker_id = $1
         AND p.status IN ('current', 'planned')
         AND (p.end_date IS NULL OR p.end_date = '' OR p.end_date >= $2)
         AND (p.start_date IS NULL OR p.start_date = '' OR p.start_date <= $3)
       ORDER BY CASE WHEN p.status = 'current' THEN 0 ELSE 1 END, p.id DESC
       LIMIT 1`,
      [worker.id, from, to],
    );
    if (placement.rowCount) {
      siteId = placement.rows[0].site_id;
      siteName = placement.rows[0].site_name || '';
      const override = (Array.isArray(pay.siteRates) ? pay.siteRates : [])
        .find((row) => Number(row.siteId) === Number(siteId) && money(row.amount) > 0);
      if (override) {
        amount = money(override.amount);
        basis = ['daily', 'hourly', 'monthly'].includes(override.payBasis) ? override.payBasis : basis;
      }
    }
    return { amount, basis, siteId, siteName };
  }

  async function buildRunLines(period, runType = 'monthly') {
    const settings = await getSettings();
    const { month, from, to, daysInMonth } = monthBounds(period);
    const dayHours = Number(settings.standardDayHours || 8) || 8;
    // OT multiplier 1.25 for weekday OT on basic hourly.
    const otMultiplier = 1.25;
    // Monthly gratuity provision ≈ 21 days' basic / 30 / 12 (first-5-years limited-contract style accrual).
    const gratuityFactor = (21 / 30) / 12;
    const workers = await query(`SELECT * FROM workers ORDER BY name`);
    const lines = [];
    for (const row of workers.rows) {
      const worker = mapWorker(row);
      if (isSuppliedWorker(worker)) continue;
      const pay = worker.pay || {};
      const contract = worker.contract || {};
      const rate = await resolveWorkerRate(worker, from, to);
      const rateAmount = rate.amount;
      const basis = rate.basis;
      // Allowances enter pay/ledger only after the worker claims and HR approves.
      const approvedAllow = await approvedAllowanceAmounts(worker.id, month);
      const allowHousing = approvedAllow.housing;
      const allowTransport = approvedAllow.transport;
      const allowFood = approvedAllow.food;
      const allowOther = approvedAllow.other;

      if (runType === 'final') {
        const lastDay = String(contract.contractEnd || contract.lastDay || '').trim();
        if (!lastDay) continue;
        const end = new Date(`${lastDay}T12:00:00`);
        const now = new Date();
        const daysSince = Math.floor((now - end) / 86400000);
        // Final settlement only within 14 days of last working day (or last day still upcoming this period).
        if (Number.isNaN(end.getTime())) continue;
        if (daysSince > 14 && lastDay < from) continue;
        if (lastDay > to && daysSince < 0 && lastDay.slice(0, 7) !== month) continue;
      }

      const ts = await query(
        `SELECT work_date, normal_hours, ot_hours, status FROM timesheet_lines
         WHERE worker_id = $1 AND work_date >= $2 AND work_date <= $3 AND status = 'locked'`,
        [worker.id, from, to],
      );
      const workedDays = new Set(ts.rows.map((line) => line.work_date)).size;
      const totalHours = ts.rows.reduce((sum, line) => sum + Number(line.normal_hours || 0) + Number(line.ot_hours || 0), 0);
      let basic = rateAmount;
      if (basis === 'daily') basic = rateAmount * Math.max(workedDays, 0);
      else if (basis === 'hourly') basic = rateAmount * totalHours;
      const basicHourly = basis === 'hourly'
        ? rateAmount
        : basis === 'daily'
          ? rateAmount / Math.max(1, dayHours)
          : rateAmount / Math.max(1, daysInMonth * dayHours);
      let overtimePay = 0;
      for (const line of ts.rows) {
        overtimePay += Number(line.ot_hours || 0) * basicHourly * otMultiplier;
      }
      const leave = await query(
        `SELECT kind, start_date, end_date FROM leave_requests
         WHERE worker_id = $1 AND status = 'approved' AND start_date <= $3 AND end_date >= $2`,
        [worker.id, from, to],
      );
      let unpaidDays = 0;
      let paidLeaveDays = 0;
      for (const item of leave.rows) {
        const a = item.start_date > from ? item.start_date : from;
        const b = item.end_date < to ? item.end_date : to;
        const days = inclusiveDays(a, b);
        if (item.kind === 'unpaid') unpaidDays += days;
        else paidLeaveDays += days;
      }
      const daily = basis === 'daily'
        ? rateAmount
        : basis === 'hourly'
          ? rateAmount * dayHours
          : (daysInMonth ? rateAmount / daysInMonth : 0);
      const unpaidDeduction = daily * unpaidDays;
      // Monthly basic already covers paid leave; only add leave pay for daily/hourly.
      const leavePay = basis === 'monthly' ? 0 : daily * paidLeaveDays;
      const deductions = await query(
        `SELECT category, amount FROM deductions
         WHERE worker_id = $1 AND status = 'active'
           AND (period = '' OR period = $2 OR period IS NULL)`,
        [worker.id, month],
      );
      // Prefer recovery deductions (created when advance/loan is paid out) — do not also sum recovering advances.
      let advanceRecovery = 0;
      let otherDeductions = 0;
      for (const d of deductions.rows) {
        if (d.category === 'advance_recovery' || d.category === 'loan_recovery') {
          advanceRecovery += money(d.amount);
        } else {
          otherDeductions += money(d.amount);
        }
      }
      // Accepted shift pay in this period is added to pay; amounts already paid on shifts are subtracted.
      const shifts = await query(
        `SELECT id, pay_amount, paid_amount, work_date FROM roster_shifts
         WHERE worker_id = $1
           AND work_date >= $2 AND work_date <= $3
           AND COALESCE(assignment_status, 'pending') = 'accepted'
           AND pay_amount IS NOT NULL AND pay_amount <> ''`,
        [worker.id, from, to],
      );
      let shiftPay = 0;
      let shiftAlreadyPaid = 0;
      for (const shift of shifts.rows) {
        shiftPay += money(shift.pay_amount);
        shiftAlreadyPaid += Math.min(money(shift.paid_amount), money(shift.pay_amount));
      }
      const gratuityProvision = (basis === 'monthly' ? rateAmount : daily * daysInMonth) * gratuityFactor;
      const gross = basic + allowHousing + allowTransport + allowFood + allowOther + overtimePay + leavePay + shiftPay;
      const net = Math.max(0, gross - unpaidDeduction - otherDeductions - advanceRecovery - shiftAlreadyPaid);
      const wpsOk = Boolean(String(pay.wpsId || '').trim() && String(pay.iban || '').trim());
      if (runType === 'final') {
        // Always include leavers with a contract end in/near period even if zero hours.
      } else if (rateAmount <= 0 && ts.rows.length === 0 && shiftPay <= 0 && advanceRecovery <= 0 && otherDeductions <= 0) {
        continue;
      }
      lines.push({
        workerId: worker.id,
        workerName: worker.name,
        basic: moneyText(basic),
        payBasis: basis,
        rateAmount: moneyText(rateAmount),
        siteId: rate.siteId,
        siteName: rate.siteName,
        workedDays,
        paidLeaveDays,
        unpaidDays,
        daysPaid: Math.max(0, workedDays + paidLeaveDays - unpaidDays),
        allowHousing: moneyText(allowHousing),
        allowTransport: moneyText(allowTransport),
        allowFood: moneyText(allowFood),
        allowOther: moneyText(allowOther),
        overtimePay: moneyText(overtimePay),
        leavePay: moneyText(leavePay),
        shiftPay: moneyText(shiftPay),
        shiftAlreadyPaid: moneyText(shiftAlreadyPaid),
        advanceRecovery: moneyText(advanceRecovery),
        otherDeductions: moneyText(otherDeductions),
        unpaidDeduction: moneyText(unpaidDeduction),
        gratuityProvision: moneyText(gratuityProvision),
        gross: moneyText(gross),
        net: moneyText(net),
        wpsOk,
        iban: pay.iban || '',
        wpsId: pay.wpsId || '',
        routingCode: pay.routingCode || pay.bankRouting || '',
        trade: worker.identity?.trade || '',
        department: worker.contract?.division || worker.identity?.department || '',
        email: worker.identity?.email || worker.loginEmail || '',
      });
    }
    return { month, lines };
  }

  async function buildSuppliedPayPreview(mode, periodKey) {
    const settings = await getSettings();
    const dayHours = Number(settings.standardDayHours || 8) || 8;
    const bounds = suppliedPeriodBounds(mode, periodKey);
    const shifts = await query(
      `SELECT r.*, w.name AS worker_name, w.identity, w.pay, s.name AS site_name
       FROM roster_shifts r
       JOIN workers w ON w.id = r.worker_id
       JOIN sites s ON s.id = r.site_id
       WHERE r.worker_id IS NOT NULL
         AND r.work_date >= $1 AND r.work_date <= $2
         AND (r.paid_at IS NULL)
       ORDER BY w.name, r.work_date, r.id`,
      [bounds.from, bounds.to],
    );
    const paidIds = await query(`SELECT shift_ids FROM supplied_pay_lines`);
    const already = new Set();
    for (const row of paidIds.rows) {
      const ids = Array.isArray(row.shift_ids) ? row.shift_ids : [];
      ids.forEach((id) => already.add(Number(id)));
    }
    const byWorker = new Map();
    for (const row of shifts.rows) {
      const worker = mapWorker({
        id: row.worker_id,
        name: row.worker_name,
        identity: row.identity,
        pay: row.pay,
      });
      if (!isSuppliedWorker(worker)) continue;
      if (already.has(Number(row.id))) continue;
      const rate = await resolveWorkerRate(worker, bounds.from, bounds.to);
      const hours = shiftHours(row.start_time, row.end_time, dayHours);
      let suggested = money(row.pay_amount);
      if (suggested <= 0) {
        if (rate.basis === 'hourly') suggested = rate.amount * hours;
        else if (rate.basis === 'daily') suggested = rate.amount;
        else suggested = rate.amount / Math.max(1, 30);
      }
      if (!byWorker.has(worker.id)) {
        byWorker.set(worker.id, {
          workerId: worker.id,
          workerName: worker.name,
          payBasis: rate.basis,
          rateAmount: moneyText(rate.amount),
          shiftIds: [],
          shiftCount: 0,
          hours: 0,
          suggestedAmount: 0,
          shifts: [],
        });
      }
      const bucket = byWorker.get(worker.id);
      bucket.shiftIds.push(row.id);
      bucket.shiftCount += 1;
      bucket.hours += hours;
      bucket.suggestedAmount += suggested;
      bucket.shifts.push({
        id: row.id,
        workDate: row.work_date,
        siteName: row.site_name,
        hours,
        amount: moneyText(suggested),
      });
    }
    const lines = [...byWorker.values()].map((row) => ({
      ...row,
      hours: Math.round(row.hours * 100) / 100,
      suggestedAmount: moneyText(row.suggestedAmount),
      amount: moneyText(row.suggestedAmount),
    }));
    return { mode, periodKey: bounds.periodKey, from: bounds.from, to: bounds.to, lines };
  }

  app.get('/api/supplied-pay/preview', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot run supplied pay.');
    const mode = ['daily', 'weekly', 'monthly'].includes(req.query.mode) ? req.query.mode : 'weekly';
    const preview = await buildSuppliedPayPreview(mode, req.query.period || monthBounds().month);
    res.json(preview);
  });

  app.post('/api/supplied-pay/pay', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot run supplied pay.');
    const mode = ['daily', 'weekly', 'monthly'].includes(req.body.mode) ? req.body.mode : 'weekly';
    const preview = await buildSuppliedPayPreview(mode, req.body.period);
    if (!preview.lines.length) throw new HttpError(400, 'No unpaid supplied shifts in that period.');
    const overrides = new Map(
      (Array.isArray(req.body.lines) ? req.body.lines : [])
        .map((line) => [Number(line.workerId), money(line.amount)]),
    );
    const existing = await query(
      `SELECT id FROM supplied_pay_batches WHERE period_mode = $1 AND period_key = $2`,
      [mode, preview.periodKey],
    );
    let batchId;
    if (existing.rowCount) {
      batchId = existing.rows[0].id;
      await query(
        `UPDATE supplied_pay_batches SET status='paid', note=$2, created_by=$3 WHERE id=$1`,
        [batchId, String(req.body.note || '').trim(), req.user.id],
      );
    } else {
      const created = await query(
        `INSERT INTO supplied_pay_batches (period_mode, period_key, status, note, created_by)
         VALUES ($1,$2,'paid',$3,$4) RETURNING id`,
        [mode, preview.periodKey, String(req.body.note || '').trim(), req.user.id],
      );
      batchId = created.rows[0].id;
    }
    const paidLines = [];
    for (const line of preview.lines) {
      const amount = overrides.has(line.workerId) ? overrides.get(line.workerId) : money(line.suggestedAmount);
      if (amount <= 0) continue;
      const slip = await query(
        `INSERT INTO payslips (
           worker_id, period, currency, basic, allow_housing, allow_transport, allow_food, allow_other,
           overtime_pay, unpaid_deduction, advance_recovery, other_deductions, gross, net, lines, status, issued_by, issued_at
         ) VALUES ($1,$2,'AED',$3,'0','0','0','0','0','0','0','0',$3,$3,$4::jsonb,'issued',$5,now())
         ON DUPLICATE KEY UPDATE
           basic = VALUES(basic), gross = VALUES(gross), net = VALUES(net), lines = VALUES(lines),
           status = 'issued', issued_by = VALUES(issued_by), issued_at = now()
         RETURNING id`,
        [
          line.workerId,
          preview.periodKey,
          moneyText(amount),
          JSON.stringify([
            { label: `Supplied ${mode} pay`, amount: moneyText(amount) },
            { label: 'Shifts', amount: String(line.shiftCount) },
          ]),
          req.user.id,
        ],
      );
      await query(
        `INSERT INTO supplied_pay_lines
           (batch_id, worker_id, amount, shift_ids, shift_count, hours, suggested_amount, payslip_id)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)
         ON DUPLICATE KEY UPDATE
           amount = VALUES(amount),
           shift_ids = VALUES(shift_ids),
           shift_count = VALUES(shift_count),
           hours = VALUES(hours),
           suggested_amount = VALUES(suggested_amount),
           payslip_id = VALUES(payslip_id)`,
        [
          batchId, line.workerId, moneyText(amount), JSON.stringify(line.shiftIds),
          line.shiftCount, line.hours, line.suggestedAmount, slip.rows[0].id,
        ],
      );
      for (const shiftId of line.shiftIds) {
        await query(
          `UPDATE roster_shifts SET paid_amount=$2, paid_at=now(), pay_note=$3 WHERE id=$1`,
          [shiftId, moneyText(amount / Math.max(1, line.shiftCount)), `Supplied ${mode} batch #${batchId}`],
        );
      }
      // Debit settles prior shift_pay credits (company paid the worker).
      await postLedgerEntry({
        partyType: 'worker', partyId: line.workerId, kind: 'shift_payment', direction: 'debit',
        amount, refType: 'supplied_pay_batch', refId: `${batchId}:${line.workerId}`,
        period: preview.periodKey, note: `Supplied ${mode} pay ${preview.periodKey}`,
        createdBy: req.user.id, upsert: true,
      });
      paidLines.push({
        workerId: line.workerId,
        workerName: line.workerName,
        amount: moneyText(amount),
        shiftCount: line.shiftCount,
        payslipId: slip.rows[0].id,
      });
    }
    await writeAudit({
      actorId: req.user.id, action: 'supplied_pay.pay', entityType: 'supplied_pay_batch', entityId: batchId,
      after: { mode, periodKey: preview.periodKey, lines: paidLines.length },
    });
    res.status(201).json({
      batchId,
      mode,
      periodKey: preview.periodKey,
      lines: paidLines,
    });
  });

  app.get('/api/payroll/runs', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot open payroll.');
    const result = await query(`SELECT * FROM payroll_runs ORDER BY period DESC, id DESC`);
    res.json({ runs: result.rows.map(publicRun) });
  });

  app.post('/api/payroll/runs', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot prepare payroll.');
    const runType = req.body.runType === 'final' ? 'final' : 'monthly';
    if (runType === 'final') {
      // Final settlement gate: only workers with contract end within 14 days of today or in period.
    }
    const { month, lines } = await buildRunLines(req.body.period, runType);
    if (runType === 'final' && !lines.length) {
      throw new HttpError(400, 'No workers due for final settlement (contract end within 14 days / period).');
    }
    const created = await query(
      `INSERT INTO payroll_runs (period, run_type, status, preparer_id, notes)
       VALUES ($1,$2,'draft',$3,$4)
       ON DUPLICATE KEY UPDATE
         status = 'draft', preparer_id = VALUES(preparer_id), notes = VALUES(notes),
         hr_by = NULL, finance_by = NULL, director_by = NULL, locked_by = NULL, paid_at = NULL
       RETURNING *`,
      [month, runType, req.user.id, String(req.body.notes || '').trim()],
    );
    const run = created.rows[0];
    await query(`DELETE FROM payroll_run_lines WHERE run_id = $1`, [run.id]);
    for (const line of lines) {
      await query(
        `INSERT INTO payroll_run_lines (
           run_id, worker_id, basic, allow_housing, allow_transport, allow_food, allow_other,
           overtime_pay, leave_pay, advance_recovery, other_deductions, unpaid_deduction,
           gratuity_provision, gross, net, wps_ok
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          run.id, line.workerId, line.basic, line.allowHousing, line.allowTransport, line.allowFood,
          line.allowOther, line.overtimePay, line.leavePay, line.advanceRecovery, line.otherDeductions,
          line.unpaidDeduction, line.gratuityProvision, line.gross, line.net, line.wpsOk,
        ],
      );
    }
    await writeAudit({
      actorId: req.user.id, action: 'payroll.calculate', entityType: 'payroll_run', entityId: run.id, after: { month, count: lines.length },
    });
    res.status(201).json({ run: publicRun(run), lines });
  });

  app.get('/api/payroll/runs/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot open payroll.');
    const found = await query(`SELECT * FROM payroll_runs WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That pay run was not found.');
    const lines = await query(
      `SELECT l.*, w.name AS worker_name FROM payroll_run_lines l
       JOIN workers w ON w.id = l.worker_id WHERE l.run_id = $1 ORDER BY w.name`,
      [found.rows[0].id],
    );
    const settings = await getSettings();
    const wpsFail = lines.rows.filter((row) => !row.wps_ok).length;
    const wpsReady = wpsFail === 0;
    const run = found.rows[0];
    const [y, m] = String(run.period).split('-').map(Number);
    const prevMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    const prior = await query(
      `SELECT worker_id, net FROM payslips WHERE period = $1`,
      [prevMonth],
    );
    const priorByWorker = new Map(prior.rows.map((row) => [row.worker_id, row.net]));
    const paidPrior = await query(
      `SELECT COUNT(*)::int AS count FROM payroll_runs
       WHERE period = $1 AND status = 'paid' AND COALESCE(wps_on_time, false) = true`,
      [prevMonth],
    );
    const priorRuns = await query(
      `SELECT COUNT(*)::int AS count FROM payroll_runs WHERE period = $1 AND status IN ('locked','paid')`,
      [prevMonth],
    );
    const onTimePercent = priorRuns.rows[0].count
      ? Math.round((paidPrior.rows[0].count / priorRuns.rows[0].count) * 100)
      : null;
    res.json({
      run: publicRun(run),
      lines: lines.rows.map((row) => ({
        id: row.id,
        workerId: row.worker_id,
        workerName: row.worker_name,
        basic: row.basic,
        allowHousing: row.allow_housing,
        allowTransport: row.allow_transport,
        allowFood: row.allow_food,
        allowOther: row.allow_other,
        overtimePay: row.overtime_pay,
        leavePay: row.leave_pay,
        advanceRecovery: row.advance_recovery,
        otherDeductions: row.other_deductions,
        unpaidDeduction: row.unpaid_deduction,
        gratuityProvision: row.gratuity_provision,
        gross: row.gross,
        net: row.net,
        wpsOk: row.wps_ok,
        priorNet: priorByWorker.has(row.worker_id) ? priorByWorker.get(row.worker_id) : null,
        netDelta: priorByWorker.has(row.worker_id)
          ? moneyText(money(row.net) - money(priorByWorker.get(row.worker_id)))
          : null,
      })),
      priorPeriod: prevMonth,
      wpsOnTimeTarget: settings.wpsOnTimePercent,
      wpsReady,
      wpsFailCount: wpsFail,
      priorOnTimePercent: onTimePercent,
    });
  });

  app.post('/api/payroll/runs/:id/advance', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay && req.user.role !== 'administrator') {
      throw new HttpError(403, 'You cannot advance this pay run.');
    }
    const found = await query(`SELECT * FROM payroll_runs WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That pay run was not found.');
    const run = found.rows[0];
    const step = String(req.body.step || '');
    const map = {
      hr_checked: { from: ['draft'], field: 'hr_by', status: 'hr_checked' },
      finance_approved: { from: ['hr_checked'], field: 'finance_by', status: 'finance_approved' },
      director_approved: { from: ['finance_approved'], field: 'director_by', status: 'director_approved' },
      // Lock only after at least one approval hop — preparer cannot self-lock a draft.
      locked: { from: ['director_approved', 'finance_approved', 'hr_checked'], field: 'locked_by', status: 'locked' },
      approve: { from: ['hr_checked', 'finance_approved', 'director_approved'], field: 'locked_by', status: 'locked' },
      paid: { from: ['locked'], field: null, status: 'paid' },
    };
    const effectiveStep = step === 'approve' ? 'locked' : step;
    const rule = map[step];
    if (!rule || !rule.from.includes(run.status)) throw new HttpError(400, 'That approval step is not allowed.');
    const isAdmin = req.user.role === 'administrator';
    if (!isAdmin && Number(run.preparer_id) === Number(req.user.id) && ['hr_checked', 'finance_approved', 'director_approved', 'locked', 'approve'].includes(step)) {
      throw new HttpError(403, 'The person who prepared this pay run cannot approve or lock it.');
    }
    if (effectiveStep === 'locked') {
      const wpsGaps = await query(
        `SELECT COUNT(*)::int AS count FROM payroll_run_lines WHERE run_id = $1 AND COALESCE(wps_ok, false) = false`,
        [run.id],
      );
      if (wpsGaps.rows[0].count > 0) {
        throw new HttpError(
          400,
          `Cannot lock: ${wpsGaps.rows[0].count} worker(s) are missing WPS ID or bank/IBAN route.`,
        );
      }
    }
    if (effectiveStep === 'locked') {
      const lines = await query(
        `SELECT l.*, w.name, w.pay FROM payroll_run_lines l JOIN workers w ON w.id = l.worker_id WHERE l.run_id = $1`,
        [run.id],
      );
      for (const line of lines.rows) {
        const slipLines = [
          { label: 'Basic salary', amount: line.basic },
          { label: 'Housing allowance', amount: line.allow_housing },
          { label: 'Transport allowance', amount: line.allow_transport },
          { label: 'Food allowance', amount: line.allow_food },
          { label: 'Other allowance', amount: line.allow_other },
          { label: 'Overtime', amount: line.overtime_pay },
          { label: 'Leave pay', amount: line.leave_pay },
          { label: 'Advance recovery', amount: moneyText(-money(line.advance_recovery)) },
          { label: 'Other deductions', amount: moneyText(-money(line.other_deductions)) },
          { label: 'Unpaid leave deduction', amount: moneyText(-money(line.unpaid_deduction)) },
        ];
        await query(
          `INSERT INTO payslips (
             worker_id, period, basic, allow_housing, allow_transport, allow_food, allow_other,
             overtime_pay, unpaid_deduction, advance_recovery, other_deductions, gross, net, lines, status, issued_by, issued_at, run_id
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'issued',$15,now(),$16)
           ON DUPLICATE KEY UPDATE
             basic = VALUES(basic), allow_housing = VALUES(allow_housing), allow_transport = VALUES(allow_transport),
             allow_food = VALUES(allow_food), allow_other = VALUES(allow_other), overtime_pay = VALUES(overtime_pay),
             unpaid_deduction = VALUES(unpaid_deduction), advance_recovery = VALUES(advance_recovery),
             other_deductions = VALUES(other_deductions), gross = VALUES(gross), net = VALUES(net),
             lines = VALUES(lines), status = 'issued', issued_by = VALUES(issued_by), issued_at = now(), run_id = VALUES(run_id)`,
          [
            line.worker_id, run.period, line.basic, line.allow_housing, line.allow_transport, line.allow_food,
            line.allow_other, line.overtime_pay, line.unpaid_deduction, line.advance_recovery, line.other_deductions,
            line.gross, line.net, JSON.stringify(slipLines), req.user.id, run.id,
          ],
        );
        await notifyWorkerUsers(line.worker_id, {
          title: 'Pay receipt ready',
          body: `Your ${run.period} pay receipt is available. Net ${line.net} AED.`,
          link: '/me/pay',
          kind: 'pay',
        });
        const slip = await query(
          `SELECT id FROM payslips WHERE worker_id = $1 AND period = $2`,
          [line.worker_id, run.period],
        );
        const slipId = slip.rows[0]?.id || `${line.worker_id}-${run.period}`;
        const lockWorker = await query('SELECT * FROM workers WHERE id = $1', [line.worker_id]);
        const lockMapped = lockWorker.rowCount ? mapWorker(lockWorker.rows[0]) : null;
        const hasBasic = lockMapped && money(lockMapped.pay?.basic) > 0;
        if (lockMapped) {
          await ensureProfileAccrual(lockMapped, run.period, req.user.id);
        }
        // Monthly salary uses profile accrual; do not also credit payslip net.
        if (!hasBasic && money(line.net) > 0) {
          await postLedgerEntry({
            partyType: 'worker', partyId: line.worker_id, kind: 'payslip', direction: 'credit',
            amount: line.net, refType: 'payslip', refId: slipId, period: run.period,
            note: `Payslip net · ${run.period}`, createdBy: req.user.id, upsert: true,
          });
        }
        if (money(line.advance_recovery) > 0) {
          await postLedgerEntry({
            partyType: 'worker', partyId: line.worker_id, kind: 'payslip_recovery', direction: 'debit',
            amount: line.advance_recovery, refType: 'payslip_recovery', refId: slipId, period: run.period,
            note: `Payslip recovery · ${run.period}`, createdBy: req.user.id, upsert: true,
          });
        }
        if (money(line.unpaid_deduction) > 0) {
          await postLedgerEntry({
            partyType: 'worker', partyId: line.worker_id, kind: 'unpaid_leave', direction: 'debit',
            amount: line.unpaid_deduction, refType: 'payslip_leave', refId: slipId, period: run.period,
            note: `Unpaid leave · ${run.period}`, createdBy: req.user.id, upsert: true,
          });
        }
      }
      await query(
        `UPDATE advances SET status = 'closed' WHERE status = 'recovering'
           AND worker_id IN (SELECT worker_id FROM payroll_run_lines WHERE run_id = $1)`,
        [run.id],
      );
      await query(
        `UPDATE deductions SET status = 'applied' WHERE status = 'active'
           AND (period = '' OR period = $2)
           AND worker_id IN (SELECT worker_id FROM payroll_run_lines WHERE run_id = $1)`,
        [run.id, run.period],
      );
    }
    if (step === 'paid') {
      await query(`UPDATE payroll_runs SET status='paid', paid_at=now(), wps_on_time=$2 WHERE id=$1`, [
        run.id,
        true,
      ]);
      // Mark linked payslips as paid so Accounts / worker statements show salary as paid out.
      await query(
        `UPDATE payslips SET status = 'paid'
         WHERE run_id = $1 OR (period = $2 AND worker_id IN (
           SELECT worker_id FROM payroll_run_lines WHERE run_id = $1
         ))`,
        [run.id, run.period],
      );
      const paidLines = await query(
        `SELECT worker_id, net FROM payroll_run_lines WHERE run_id = $1`,
        [run.id],
      );
      for (const line of paidLines.rows) {
        if (money(line.net) <= 0) continue;
        await postLedgerEntry({
          partyType: 'worker', partyId: line.worker_id, kind: 'salary_payment', direction: 'debit',
          amount: line.net, refType: 'salary_payment', refId: `${line.worker_id}:${run.period}`,
          period: run.period, note: `Salary paid · ${run.period}`, createdBy: req.user.id, upsert: true,
        });
      }
      await writeAudit({
        actorId: req.user.id,
        action: 'payroll.mark_paid',
        entityType: 'payroll_run',
        entityId: run.id,
        after: { period: run.period, status: 'paid' },
      });
    } else if (step === 'approve' || effectiveStep === 'locked') {
      await query(
        `UPDATE payroll_runs
         SET status='locked',
             hr_by = COALESCE(hr_by, $2),
             finance_by = COALESCE(finance_by, $2),
             director_by = COALESCE(director_by, $2),
             locked_by = $2,
             wps_on_time = COALESCE(wps_on_time, true)
         WHERE id = $1`,
        [run.id, req.user.id],
      );
    } else {
      await query(
        `UPDATE payroll_runs SET status=$2, ${rule.field}=$3, wps_on_time=COALESCE(wps_on_time, true) WHERE id=$1`,
        [run.id, rule.status, req.user.id],
      );
    }
    const saved = await query(`SELECT * FROM payroll_runs WHERE id = $1`, [run.id]);
    res.json(publicRun(saved.rows[0]));
  });

  app.get('/api/payroll/runs/:id/wps', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot download WPS.');
    const found = await query(`SELECT * FROM payroll_runs WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That pay run was not found.');
    const run = found.rows[0];
    if (!['locked', 'paid'].includes(run.status)) throw new HttpError(400, 'Lock the pay run before downloading WPS.');
    const lines = await query(
      `SELECT l.*, w.name, w.pay FROM payroll_run_lines l JOIN workers w ON w.id = l.worker_id WHERE l.run_id = $1`,
      [run.id],
    );
    const { from, to, daysInMonth } = monthBounds(run.period);
    // UAE WPS Salary Information File (SIF) style rows for bank/MOL upload validation.
    const header = [
      'EmployeeUniqueId',
      'RoutingCode',
      'EmployeeAccount',
      'PayStartDate',
      'PayEndDate',
      'DaysInPeriodForFixed',
      'IncomeFixed',
      'IncomeVariable',
      'DaysLeave',
      'IncomeLeaveEncashment',
      'DaysPaid',
      'HousingAllowance',
      'TransportAllowance',
      'OtherAllowance',
      'OvertimeAllowance',
      'NetSalary',
      'EmployeeName',
    ].join(',');
    const rows = [
      header,
      ...lines.rows.map((row) => {
        const pay = row.pay || {};
        const fixed = money(row.basic);
        const variable = money(row.overtime_pay) + money(row.leave_pay);
        return [
          pay.wpsId || '',
          pay.routingCode || pay.bankRouting || '',
          pay.iban || '',
          from.replace(/-/g, ''),
          to.replace(/-/g, ''),
          daysInMonth,
          moneyText(fixed),
          moneyText(variable),
          '0',
          '0.00',
          daysInMonth,
          row.allow_housing,
          row.allow_transport,
          moneyText(money(row.allow_food) + money(row.allow_other)),
          row.overtime_pay,
          row.net,
          `"${String(row.name).replace(/"/g, '')}"`,
        ].join(',');
      }),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="wps-sif-${run.period}.csv"`);
    res.send(rows.join('\n'));
  });

  async function issueWorkerPayslip(workerId, period, createdBy, { markPaid = false } = {}) {
    const built = await buildRunLines(period);
    const line = built.lines.find((item) => item.workerId === workerId);
    if (!line) throw new HttpError(400, 'No payables for that worker in this period.');
    const slipLines = [
      { label: 'Basic salary', amount: line.basic },
      { label: 'Housing allowance', amount: line.allowHousing },
      { label: 'Transport allowance', amount: line.allowTransport },
      { label: 'Food allowance', amount: line.allowFood },
      { label: 'Other allowance', amount: line.allowOther },
      { label: 'Overtime', amount: line.overtimePay },
      { label: 'Leave pay', amount: line.leavePay },
      { label: 'Shift pay (added to pay)', amount: line.shiftPay || '0.00' },
      { label: 'Shift already paid (deducted)', amount: moneyText(-money(line.shiftAlreadyPaid)) },
      { label: 'Advance recovery', amount: moneyText(-money(line.advanceRecovery)) },
      { label: 'Other deductions', amount: moneyText(-money(line.otherDeductions)) },
      { label: 'Unpaid leave deduction', amount: moneyText(-money(line.unpaidDeduction)) },
    ];
    const status = markPaid ? 'paid' : 'issued';
    const saved = await query(
      `INSERT INTO payslips (
         worker_id, period, basic, allow_housing, allow_transport, allow_food, allow_other,
         overtime_pay, unpaid_deduction, advance_recovery, other_deductions, gross, net, lines, status, issued_by, issued_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,now())
       ON DUPLICATE KEY UPDATE
         basic = VALUES(basic), allow_housing = VALUES(allow_housing), allow_transport = VALUES(allow_transport),
         allow_food = VALUES(allow_food), allow_other = VALUES(allow_other), overtime_pay = VALUES(overtime_pay),
         unpaid_deduction = VALUES(unpaid_deduction), advance_recovery = VALUES(advance_recovery),
         other_deductions = VALUES(other_deductions), gross = VALUES(gross), net = VALUES(net),
         lines = VALUES(lines), status = VALUES(status), issued_by = VALUES(issued_by), issued_at = now()
       RETURNING *`,
      [
        workerId, period, line.basic, line.allowHousing, line.allowTransport, line.allowFood, line.allowOther,
        line.overtimePay, line.unpaidDeduction, line.advanceRecovery, line.otherDeductions, line.gross, line.net,
        JSON.stringify(slipLines), status, createdBy,
      ],
    );
    const slipId = saved.rows[0].id;
    const workerRow = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (workerRow.rowCount) {
      await ensureProfileAccrual(mapWorker(workerRow.rows[0]), period, createdBy);
    }
    // Keep profile/shift ledger lines as the pay account; do not re-credit payslip net when basic is set.
    const hasBasic = workerRow.rowCount && money(mapWorker(workerRow.rows[0]).pay?.basic) > 0;
    if (!hasBasic && money(line.net) > 0) {
      await postLedgerEntry({
        partyType: 'worker', partyId: workerId, kind: 'payslip', direction: 'credit',
        amount: line.net, refType: 'payslip', refId: slipId, period,
        note: `Payslip net · ${period}`, createdBy, upsert: true,
      });
    }
    if (money(line.advanceRecovery) > 0) {
      await postLedgerEntry({
        partyType: 'worker', partyId: workerId, kind: 'payslip_recovery', direction: 'debit',
        amount: line.advanceRecovery, refType: 'payslip_recovery', refId: slipId, period,
        note: `Payslip recovery · ${period}`, createdBy, upsert: true,
      });
      await query(
        `UPDATE advances SET status = 'closed' WHERE worker_id = $1 AND status = 'recovering'`,
        [workerId],
      );
    }
    await query(
      `UPDATE deductions SET status = 'applied' WHERE worker_id = $1 AND status = 'active'
         AND (period = '' OR period IS NULL OR period = $2)`,
      [workerId, period],
    );
    if (markPaid && money(line.net) > 0) {
      await postLedgerEntry({
        partyType: 'worker', partyId: workerId, kind: 'salary_payment', direction: 'debit',
        amount: line.net, refType: 'salary_payment', refId: `${workerId}:${period}`, period,
        note: `Salary paid · ${period}`, createdBy, upsert: true,
      });
      // Settle accepted shifts in this period against pay (mark roster + shift_pay lines settled).
      const periodShifts = await query(
        `SELECT id, pay_amount, paid_amount FROM roster_shifts
         WHERE worker_id = $1
           AND work_date >= $2 AND work_date <= $3
           AND COALESCE(assignment_status, 'pending') = 'accepted'
           AND pay_amount IS NOT NULL AND pay_amount <> ''`,
        [workerId, monthBounds(period).from, monthBounds(period).to],
      );
      for (const shift of periodShifts.rows) {
        const due = money(shift.pay_amount);
        if (due <= 0) continue;
        await query(
          `UPDATE roster_shifts SET paid_amount = $2, paid_at = now(), pay_note = $3 WHERE id = $1`,
          [shift.id, moneyText(due), `Included in salary paid · ${period}`],
        );
        // Salary payment debit already includes unpaid shift pay — only mark the shift credit settled.
        // Drop any prior per-shift payment debit so we do not double-subtract from pay.
        await removeLedgerRef('worker', workerId, 'shift_payment', 'roster_shift_pay', shift.id).catch(() => {});
        await query(
          `UPDATE ledger_entries SET settled_amount = amount
           WHERE party_type = 'worker' AND party_id = $1 AND kind = 'shift_pay'
             AND ref_type = 'roster_shift' AND ref_id = $2`,
          [workerId, String(shift.id)],
        ).catch(() => {});
      }
      if (hasBasic) {
        await query(
          `UPDATE ledger_entries SET settled_amount = amount
           WHERE party_type = 'worker' AND party_id = $1 AND kind = 'profile_accrual' AND period = $2`,
          [workerId, period],
        ).catch(() => {});
      }
    }
    await notifyWorkerUsers(workerId, {
      title: markPaid ? 'Salary paid' : 'Pay receipt ready',
      body: markPaid
        ? `Your ${period} salary of AED ${line.net} was marked paid.`
        : `Your ${period} pay receipt is available. Net ${line.net} AED.`,
      link: '/me/pay',
      kind: 'pay',
    });
    return {
      id: slipId,
      workerId,
      period,
      net: saved.rows[0].net,
      currency: 'AED',
      lines: slipLines,
      status: saved.rows[0].status,
      issuedAt: saved.rows[0].issued_at,
      markedPaid: markPaid,
    };
  }

  // Keep simple issue as alias into a draft run publish for one worker
  app.post('/api/payroll/issue-one', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot issue payslips.');
    const workerId = Number(req.body.workerId);
    const period = monthBounds(req.body.period || req.body.month).month;
    if (!workerId) throw new HttpError(400, 'Choose a worker.');
    const slip = await issueWorkerPayslip(workerId, period, req.user.id, {
      markPaid: Boolean(req.body.markPaid),
    });
    res.status(201).json(slip);
  });

  app.post('/api/payroll/mark-paid', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot mark salary paid.');
    const workerId = Number(req.body.workerId);
    const period = monthBounds(req.body.period || req.body.month).month;
    const entryId = req.body.entryId ? Number(req.body.entryId) : null;
    if (!workerId) throw new HttpError(400, 'Choose a worker.');

    if (entryId) {
      const entry = await query(
        `SELECT * FROM ledger_entries WHERE id = $1 AND party_type = 'worker' AND party_id = $2`,
        [entryId, workerId],
      );
      if (!entry.rowCount) throw new HttpError(404, 'That ledger line was not found.');
      const row = entry.rows[0];
      if (row.kind === 'shift_pay') {
        const shift = await query(`SELECT * FROM roster_shifts WHERE id = $1 AND worker_id = $2`, [row.ref_id, workerId]);
        if (!shift.rowCount) throw new HttpError(404, 'That shift was not found.');
        const amount = money(row.amount);
        await query(
          `UPDATE roster_shifts SET paid_amount = $2, paid_at = now(), pay_note = $3 WHERE id = $1`,
          [shift.rows[0].id, moneyText(amount), `Marked paid from ledger`],
        );
        await postLedgerEntry({
          partyType: 'worker', partyId: workerId, kind: 'shift_payment', direction: 'debit',
          amount, refType: 'roster_shift_pay', refId: shift.rows[0].id,
          note: `Shift payment ${shift.rows[0].work_date}`, createdBy: req.user.id, upsert: true,
        });
        await query(
          `UPDATE ledger_entries SET settled_amount = $2 WHERE id = $1`,
          [row.id, moneyText(amount)],
        );
        const ledger = await buildWorkerLedger(workerId, period);
        return res.json({ ok: true, kind: 'shift', ledger });
      }
    }

    const slip = await issueWorkerPayslip(workerId, period, req.user.id, { markPaid: true });
    const ledger = await buildWorkerLedger(workerId, period);
    res.json({ ok: true, kind: 'salary', slip, ledger });
  });

  app.post('/api/ledger/:partyType/:partyId/entries/:entryId/settle', async (req, res) => {
    requirePortal(req.user);
    const partyType = String(req.params.partyType || '');
    let partyId = Number(req.params.partyId);
    const entryId = Number(req.params.entryId);
    if (!['worker', 'client'].includes(partyType) || !partyId || !entryId) {
      throw new HttpError(400, 'Choose a ledger entry.');
    }
    if (partyType === 'worker' && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot settle worker ledger lines.');
    }
    if (partyType === 'client' && !req.user.caps.clientWrite && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot settle client ledger lines.');
    }

    let found = await query(
      `SELECT * FROM ledger_entries WHERE id = $1 AND party_type = $2 AND party_id = $3`,
      [entryId, partyType, partyId],
    );
    // Fallback if the UI still holds a stale id after an older delete+insert upsert.
    if (!found.rowCount) {
      found = await query(
        `SELECT * FROM ledger_entries WHERE id = $1 AND party_type = $2`,
        [entryId, partyType],
      );
      if (found.rowCount && Number(found.rows[0].party_id) === partyId) {
        // ok
      } else if (req.body.refType && req.body.refId != null && req.body.kind) {
        found = await query(
          `SELECT * FROM ledger_entries
           WHERE party_type = $1 AND party_id = $2 AND kind = $3 AND ref_type = $4 AND ref_id = $5
           ORDER BY id DESC LIMIT 1`,
          [partyType, partyId, String(req.body.kind), String(req.body.refType), String(req.body.refId)],
        );
      } else {
        found = { rowCount: 0, rows: [] };
      }
    }
    if (!found.rowCount) throw new HttpError(404, 'That ledger line was not found. Refresh the ledger and try again.');
    const row = found.rows[0];
    partyId = Number(row.party_id);
    const total = money(row.amount);
    const already = money(row.settled_amount);
    const remaining = Math.max(0, total - already);
    if (remaining <= 0.001) throw new HttpError(400, 'This line is already fully settled.');

    const mode = String(req.body.mode || 'full').toLowerCase() === 'partial' ? 'partial' : 'full';
    let payAmount = mode === 'partial' ? money(req.body.amount) : remaining;
    if (payAmount <= 0) throw new HttpError(400, 'Enter how much is paid.');
    if (payAmount > remaining + 0.009) {
      throw new HttpError(400, `Paid amount cannot exceed the remaining AED ${moneyText(remaining)}.`);
    }
    // Keep partials strictly below full remaining so "remaining" stays visible.
    if (mode === 'partial' && payAmount + 0.009 >= remaining) {
      payAmount = remaining;
    } else {
      payAmount = Math.min(payAmount, remaining);
    }
    const nextSettled = Number((already + payAmount).toFixed(2));
    const note = String(req.body.note || '').trim()
      || `${mode === 'partial' ? 'Partial' : 'Full'} settlement · ${row.note || row.kind}`;

    if (partyType === 'worker') {
      if (row.direction !== 'credit') throw new HttpError(400, 'Only amounts owed to the worker can be settled here.');
      if (row.kind === 'shift_pay' && row.ref_id) {
        const shift = await query(`SELECT * FROM roster_shifts WHERE id = $1 AND worker_id = $2`, [row.ref_id, partyId]);
        if (shift.rowCount) {
          const nextPaid = money(shift.rows[0].paid_amount) + payAmount;
          await query(
            `UPDATE roster_shifts SET paid_amount = $2, paid_at = now(), pay_note = $3 WHERE id = $1`,
            [shift.rows[0].id, moneyText(nextPaid), note],
          );
          await postLedgerEntry({
            partyType: 'worker', partyId, kind: 'shift_payment', direction: 'debit',
            amount: nextPaid, refType: 'roster_shift_pay', refId: shift.rows[0].id,
            note: `Shift payment ${shift.rows[0].work_date}`, createdBy: req.user.id, upsert: true,
          });
        }
      } else {
        await postLedgerEntry({
          partyType: 'worker', partyId, kind: 'ledger_settlement', direction: 'debit',
          amount: payAmount, refType: 'ledger_entry_pay', refId: `${entryId}-${Date.now()}`,
          period: row.period || '', note, createdBy: req.user.id,
        });
        if (row.kind === 'profile_accrual' || row.kind === 'payslip') {
          if (mode === 'full' || nextSettled + 0.001 >= total) {
            await issueWorkerPayslip(partyId, row.period || monthBounds().month, req.user.id, { markPaid: true }).catch(() => {});
          }
        }
      }
    } else {
      if (row.direction !== 'debit') throw new HttpError(400, 'Only billed amounts can be settled for a client.');
      let invoiceId = null;
      if (row.kind === 'invoice' && row.ref_id) invoiceId = Number(row.ref_id);
      else if (row.kind === 'job_order_bill' && row.ref_id) {
        const line = await query(
          `SELECT invoice_id FROM invoice_lines WHERE job_order_id = $1 ORDER BY id DESC LIMIT 1`,
          [Number(row.ref_id)],
        );
        if (line.rowCount) invoiceId = line.rows[0].invoice_id;
      }
      if (invoiceId) {
        const inv = await query(`SELECT * FROM invoices WHERE id = $1 AND client_id = $2`, [invoiceId, partyId]);
        if (!inv.rowCount) throw new HttpError(404, 'Linked invoice was not found.');
        if (inv.rows[0].status !== 'final') {
          await query(`UPDATE invoices SET status='final', issued_at=COALESCE(issued_at, now()), finalized_by=$2 WHERE id=$1`, [
            invoiceId, req.user.id,
          ]);
        }
        const payment = await query(
          `INSERT INTO invoice_payments (invoice_id, amount, method, cheque_date, note, recorded_by)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [
            invoiceId, moneyText(payAmount),
            ['transfer', 'cheque', 'cash'].includes(req.body.method) ? req.body.method : 'transfer',
            String(req.body.chequeDate || '').trim(),
            note, req.user.id,
          ],
        );
        const paid = money(inv.rows[0].paid_total) + payAmount;
        await query(`UPDATE invoices SET paid_total = $2 WHERE id = $1`, [invoiceId, moneyText(paid)]);
        await postLedgerEntry({
          partyType: 'client', partyId, kind: 'invoice_payment', direction: 'credit',
          amount: payAmount, refType: 'invoice_payment', refId: payment.rows[0].id,
          note, createdBy: req.user.id, upsert: true,
        });
      } else {
        await postLedgerEntry({
          partyType: 'client', partyId, kind: 'ledger_settlement', direction: 'credit',
          amount: payAmount, refType: 'ledger_entry_pay', refId: `${entryId}-${Date.now()}`,
          note, createdBy: req.user.id,
        });
      }
    }

    await query(
      `UPDATE ledger_entries SET settled_amount = $2 WHERE id = $1`,
      [row.id, moneyText(nextSettled)],
    );

    const ledger = partyType === 'worker'
      ? await buildWorkerLedger(partyId, row.period || monthBounds().month)
      : await buildClientLedger(partyId);
    res.json({
      ok: true,
      paidAmount: moneyText(payAmount),
      settledAmount: moneyText(nextSettled),
      remainingAmount: moneyText(Math.max(0, total - nextSettled)),
      ledger,
    });
  });

  async function syncLinkedSettlements({
    partyType,
    partyId,
    accrualId,
    settledAmount,
    period = '',
    note = '',
    createdBy = null,
  }) {
    const target = Math.max(0, money(settledAmount));
    const linked = await query(
      `SELECT id FROM ledger_entries
       WHERE party_type = $1 AND party_id = $2
         AND kind = 'ledger_settlement'
         AND ref_type = 'ledger_entry_pay'
         AND split_part(ref_id, '-', 1) = $3`,
      [partyType, partyId, String(accrualId)],
    );
    for (const linkedRow of linked.rows) {
      await query(`DELETE FROM ledger_entries WHERE id = $1`, [linkedRow.id]);
    }
    let wrotePayment = false;
    if (period) {
      const salaryPays = await query(
        `SELECT id, amount FROM ledger_entries
         WHERE party_type = $1 AND party_id = $2 AND kind = 'salary_payment' AND period = $3
         ORDER BY id ASC`,
        [partyType, partyId, period],
      );
      if (salaryPays.rowCount) {
        // Keep one salary_payment row aligned to the edited paid total (or remove if cleared).
        const keepId = salaryPays.rows[0].id;
        for (const pay of salaryPays.rows.slice(1)) {
          await query(`DELETE FROM ledger_entries WHERE id = $1`, [pay.id]);
        }
        if (target > 0.001) {
          await query(
            `UPDATE ledger_entries SET amount = $2, note = CASE WHEN $3 <> '' THEN $3 ELSE note END WHERE id = $1`,
            [keepId, moneyText(target), note || ''],
          );
          wrotePayment = true;
        } else {
          await query(`DELETE FROM ledger_entries WHERE id = $1`, [keepId]);
        }
      }
    }
    if (!wrotePayment && target > 0.001) {
      await postLedgerEntry({
        partyType,
        partyId,
        kind: 'ledger_settlement',
        direction: partyType === 'worker' ? 'debit' : 'credit',
        amount: target,
        refType: 'ledger_entry_pay',
        refId: `${accrualId}-edit`,
        period: period || '',
        note: note || 'Adjusted payment',
        createdBy,
      });
    }
    await query(
      `UPDATE ledger_entries SET settled_amount = $2 WHERE id = $1`,
      [accrualId, moneyText(target)],
    );
  }

  function assertLedgerPartyAccess(req, partyType) {
    if (partyType === 'worker' && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot edit worker ledger lines.');
    }
    if (partyType === 'client' && !req.user.caps.clientWrite && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot edit client ledger lines.');
    }
  }

  async function loadPartyLedger(partyType, partyId, periodHint = '') {
    if (partyType === 'worker') {
      return buildWorkerLedger(partyId, periodHint || monthBounds().month);
    }
    return buildClientLedger(partyId);
  }

  app.patch('/api/ledger/:partyType/:partyId/entries/:entryId', async (req, res) => {
    requirePortal(req.user);
    const partyType = String(req.params.partyType || '');
    const partyId = Number(req.params.partyId);
    const entryId = Number(req.params.entryId);
    if (!['worker', 'client'].includes(partyType) || !partyId || !entryId) {
      throw new HttpError(400, 'Choose a ledger entry.');
    }
    assertLedgerPartyAccess(req, partyType);
    let found = await query(
      `SELECT * FROM ledger_entries WHERE id = $1 AND party_type = $2 AND party_id = $3`,
      [entryId, partyType, partyId],
    );
    if (!found.rowCount && req.body.refType && req.body.refId != null && req.body.kind) {
      found = await query(
        `SELECT * FROM ledger_entries
         WHERE party_type = $1 AND party_id = $2 AND kind = $3 AND ref_type = $4 AND ref_id = $5
         ORDER BY id DESC LIMIT 1`,
        [partyType, partyId, String(req.body.kind), String(req.body.refType), String(req.body.refId)],
      );
    }
    if (!found.rowCount) throw new HttpError(404, 'That ledger line was not found. Refresh the ledger and try again.');
    const row = found.rows[0];
    const direction = ['debit', 'credit'].includes(String(req.body.direction || ''))
      ? String(req.body.direction)
      : row.direction;
    const amount = req.body.amount !== undefined ? money(req.body.amount) : money(row.amount);
    if (amount <= 0) throw new HttpError(400, 'Enter an amount greater than zero.');
    const note = req.body.note !== undefined ? String(req.body.note || '').trim() : (row.note || '');
    const period = req.body.period !== undefined ? String(req.body.period || '').trim() : (row.period || '');
    const kind = req.body.kind !== undefined ? String(req.body.kind || '').trim() || row.kind : row.kind;
    let settled = money(row.settled_amount);
    const settledChanged = req.body.settledAmount !== undefined && req.body.settledAmount !== '';
    if (settledChanged) {
      settled = money(req.body.settledAmount);
    }
    settled = Math.min(amount, Math.max(0, settled));
    const entryDate = req.body.date ? String(req.body.date).trim() : null;
    const amountChanged = req.body.amount !== undefined && Math.abs(amount - money(row.amount)) > 0.001;

    // Editing a settlement / salary payment line: keep the parent accrual in sync.
    if (
      (row.kind === 'ledger_settlement' && row.ref_type === 'ledger_entry_pay' && row.ref_id)
      || row.kind === 'salary_payment'
    ) {
      await query(
        `UPDATE ledger_entries SET
           kind = $2,
           direction = $3,
           amount = $4,
           settled_amount = $5,
           note = $6,
           period = $7,
           entry_date = COALESCE($8::timestamptz, entry_date)
         WHERE id = $1`,
        [
          row.id,
          kind,
          direction,
          moneyText(amount),
          moneyText(0),
          note,
          period,
          entryDate || null,
        ],
      );

      let parentId = 0;
      if (row.kind === 'ledger_settlement') {
        parentId = Number(String(row.ref_id).split('-')[0]) || 0;
      } else if (period) {
        const parent = await query(
          `SELECT id FROM ledger_entries
           WHERE party_type = $1 AND party_id = $2 AND kind IN ('profile_accrual', 'payslip')
             AND period = $3 AND direction = 'credit'
           ORDER BY id DESC LIMIT 1`,
          [partyType, partyId, period],
        );
        if (parent.rowCount) parentId = parent.rows[0].id;
      }

      if (parentId) {
        const paid = await query(
          `SELECT COALESCE(SUM(amount), 0) AS paid
           FROM ledger_entries
           WHERE party_type = $1 AND party_id = $2
             AND (
               (kind = 'ledger_settlement' AND ref_type = 'ledger_entry_pay' AND split_part(ref_id, '-', 1) = $3)
               OR (kind = 'salary_payment' AND period = $4 AND $4 <> '')
             )`,
          [partyType, partyId, String(parentId), period || row.period || ''],
        );
        const parent = await query(`SELECT amount FROM ledger_entries WHERE id = $1`, [parentId]);
        const parentAmount = parent.rowCount ? money(parent.rows[0].amount) : 0;
        const nextSettled = Math.min(parentAmount, Math.max(0, money(paid.rows[0].paid)));
        await query(
          `UPDATE ledger_entries SET settled_amount = $2 WHERE id = $1`,
          [parentId, moneyText(nextSettled)],
        );
      }

      const ledger = await loadPartyLedger(partyType, partyId, period || row.period || '');
      return res.json({ ok: true, ledger });
    }

    await query(
      `UPDATE ledger_entries SET
         kind = $2,
         direction = $3,
         amount = $4,
         settled_amount = $5,
         note = $6,
         period = $7,
         entry_date = COALESCE($8::timestamptz, entry_date)
       WHERE id = $1`,
      [
        row.id,
        kind,
        direction,
        moneyText(amount),
        moneyText(settled),
        note,
        period,
        entryDate || null,
      ],
    );

    // Editing paid amount on a salary / payslip accrual: rewrite related payment lines.
    if (
      partyType === 'worker'
      && (row.kind === 'profile_accrual' || row.kind === 'payslip')
      && (settledChanged || amountChanged)
    ) {
      await syncLinkedSettlements({
        partyType,
        partyId,
        accrualId: row.id,
        settledAmount: settled,
        period: period || row.period || '',
        note: note || `Partial payment AED ${moneyText(settled)}`,
        createdBy: req.user.id,
      });
    }

    const ledger = await loadPartyLedger(partyType, partyId, period || row.period || '');
    res.json({ ok: true, ledger });
  });

  app.delete('/api/ledger/:partyType/:partyId/entries/:entryId', async (req, res) => {
    requirePortal(req.user);
    const partyType = String(req.params.partyType || '');
    const partyId = Number(req.params.partyId);
    const entryId = Number(req.params.entryId);
    if (!['worker', 'client'].includes(partyType) || !partyId || !entryId) {
      throw new HttpError(400, 'Choose a ledger entry.');
    }
    assertLedgerPartyAccess(req, partyType);
    const found = await query(
      `SELECT id, period FROM ledger_entries WHERE id = $1 AND party_type = $2 AND party_id = $3`,
      [entryId, partyType, partyId],
    );
    if (!found.rowCount) throw new HttpError(404, 'That ledger line was not found.');
    await query(`DELETE FROM ledger_entries WHERE id = $1`, [entryId]);
    const ledger = await loadPartyLedger(partyType, partyId, found.rows[0].period || '');
    res.json({ ok: true, ledger });
  });

  // --- Invoices ---
  async function assertClientBillable(clientRow, extraTotal = 0, actor = null) {
    if (!clientRow) throw new HttpError(404, 'That client was not found.');
    // Administrator acts as director override for credit-stop (docs §5).
    if (clientRow.status === 'credit_stop' && actor?.role !== 'administrator') {
      throw new HttpError(400, 'Client is on credit stop — cannot invoice (director/admin override required).');
    }
    const open = await query(
      `SELECT COALESCE(SUM(CAST(total AS numeric) - CAST(paid_total AS numeric)),0)::float AS bal
       FROM invoices WHERE client_id = $1 AND status = 'final'`,
      [clientRow.id],
    );
    const openBal = Number(open.rows[0].bal || 0) + money(extraTotal);
    const limit = money(clientRow.credit_limit);
    if (limit > 0 && openBal > limit) {
      throw new HttpError(400, `Open AR AED ${moneyText(openBal)} exceeds credit limit AED ${moneyText(limit)}.`);
    }
  }

  app.get('/api/invoices', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You cannot open invoices.');
    const result = await query(
      `SELECT i.*, c.legal_name AS client_name FROM invoices i
       JOIN clients c ON c.id = i.client_id ORDER BY i.created_at DESC`,
    );
    res.json({ invoices: result.rows.map(publicInvoice) });
  });

  app.get('/api/invoices/aged', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You cannot open invoices.');
    const result = await query(
      `SELECT i.*, c.legal_name AS client_name,
         GREATEST(0, EXTRACT(DAY FROM (now() - COALESCE(i.issued_at, i.created_at))))::int AS age_days
       FROM invoices i
       JOIN clients c ON c.id = i.client_id
       WHERE i.status = 'final' AND CAST(i.total AS numeric) > CAST(i.paid_total AS numeric)
       ORDER BY age_days DESC`,
    );
    const buckets = { d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
    const rows = result.rows.map((row) => {
      const balance = money(row.total) - money(row.paid_total);
      const age = Number(row.age_days || 0);
      if (age <= 30) buckets.d0_30 += balance;
      else if (age <= 60) buckets.d31_60 += balance;
      else if (age <= 90) buckets.d61_90 += balance;
      else buckets.d90_plus += balance;
      return { ...publicInvoice(row), ageDays: age, balance: moneyText(balance) };
    });
    res.json({
      buckets: {
        d0_30: moneyText(buckets.d0_30),
        d31_60: moneyText(buckets.d31_60),
        d61_90: moneyText(buckets.d61_90),
        d90_plus: moneyText(buckets.d90_plus),
      },
      invoices: rows,
    });
  });

  app.get('/api/reports/margin', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot open margin reports.');
    }
    const { from, to, month } = monthBounds(req.query.period);
    const result = await query(
      `SELECT c.id AS client_id, c.legal_name AS client_name,
         t.site_id, s.name AS site_name, t.contract_id,
         COALESCE(SUM(il.amount::numeric),0)::float AS bill,
         COALESCE(SUM(il.pay_cost::numeric),0)::float AS pay_cost
       FROM invoice_lines il
       JOIN invoices i ON i.id = il.invoice_id
       JOIN clients c ON c.id = i.client_id
       LEFT JOIN timesheet_lines t ON t.id = il.timesheet_line_id
       LEFT JOIN sites s ON s.id = t.site_id
       WHERE i.status = 'final'
         AND COALESCE(i.issued_at, i.created_at) >= $1
         AND COALESCE(i.issued_at, i.created_at) < DATE_ADD($2, INTERVAL 1 DAY)
       GROUP BY c.id, c.legal_name, t.site_id, s.name, t.contract_id
       ORDER BY c.legal_name`,
      [from, to],
    );
    // Loaded cost ≈ pay cost + monthly gratuity provision factor on pay (21/30/12).
    const gratuityFactor = (21 / 30) / 12;
    res.json({
      period: month,
      rows: result.rows.map((row) => {
        const payCost = Number(row.pay_cost || 0);
        const loadedCost = payCost + (payCost * gratuityFactor);
        return {
          clientId: row.client_id,
          clientName: row.client_name,
          siteId: row.site_id,
          siteName: row.site_name || '—',
          contractId: row.contract_id,
          bill: moneyText(row.bill),
          payCost: moneyText(payCost),
          loadedCost: moneyText(loadedCost),
          margin: moneyText(Number(row.bill || 0) - loadedCost),
        };
      }),
    });
  });

  app.post('/api/invoices', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot create invoices.');
    }
    const clientId = Number(req.body.clientId);
    if (!clientId) throw new HttpError(400, 'Choose a client.');
    const client = await query(`SELECT * FROM clients WHERE id = $1`, [clientId]);
    if (!client.rowCount) throw new HttpError(404, 'That client was not found.');
    await assertClientBillable(client.rows[0], 0, req.user);
    const { from, to } = monthBounds(req.body.period);
    const lines = await query(
      `SELECT t.*, w.name AS worker_name, w.identity
       FROM timesheet_lines t
       JOIN workers w ON w.id = t.worker_id
       WHERE t.client_id = $1 AND t.status = 'locked' AND t.work_date >= $2 AND t.work_date <= $3
         AND t.billed_invoice_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM invoice_lines il WHERE il.timesheet_line_id = t.id)`,
      [clientId, from, to],
    );
    const contract = await query(
      `SELECT * FROM contracts WHERE client_id = $1 ORDER BY id DESC LIMIT 1`,
      [clientId],
    );
    const needsClientApproval = Boolean(contract.rows[0]?.timesheet_approval);
    const invoiceLines = [];
    for (const row of lines.rows) {
      if (!row.bill_rate) continue;
      if (needsClientApproval && !row.client_approved) continue;
      const hours = Number(row.normal_hours || 0) + Number(row.ot_hours || 0);
      const amount = hours * money(row.bill_rate);
      const payCost = hours * money(row.pay_rate);
      invoiceLines.push({
        timesheetLineId: row.id,
        description: `${row.worker_name} · ${row.work_date}`,
        hours,
        billRate: row.bill_rate,
        amount: moneyText(amount),
        payCost: moneyText(payCost),
      });
    }
    if (req.body.fixedFee && money(req.body.fixedFee) < 0) throw new HttpError(400, 'The fixed fee cannot be negative.');
    if (req.body.vat !== undefined && req.body.vat !== '' && money(req.body.vat) < 0) throw new HttpError(400, 'VAT cannot be negative.');
    if (req.body.fixedFee) {
      invoiceLines.push({
        timesheetLineId: null,
        description: String(req.body.fixedDescription || 'Fixed fee'),
        hours: 0,
        billRate: moneyText(req.body.fixedFee),
        amount: moneyText(req.body.fixedFee),
        payCost: '0.00',
      });
    } else if (!invoiceLines.length && contract.rows[0] && ['fixed', 'monthly', 'fm'].includes(String(contract.rows[0].type || '').toLowerCase())) {
      const fee = money(req.body.contractFee || contract.rows[0].fixed_fee || 0);
      if (fee > 0) {
        invoiceLines.push({
          timesheetLineId: null,
          description: `Contract ${contract.rows[0].type} fee · ${monthBounds(req.body.period).month}`,
          hours: 0,
          billRate: moneyText(fee),
          amount: moneyText(fee),
          payCost: '0.00',
        });
      }
    }
    if (!invoiceLines.length) {
      if (needsClientApproval && lines.rows.length) {
        throw new HttpError(400, 'No billable lines — waiting for client timesheet approval on locked hours.');
      }
      throw new HttpError(400, 'No unbilled locked hours (or fixed fee) for this client period.');
    }
    const subtotal = invoiceLines.reduce((sum, line) => sum + money(line.amount), 0);
    const settingsVat = await getSettings();
    const vatRate = Number(settingsVat.vatPercent || 5) / 100;
    const vat = req.body.vat !== undefined && req.body.vat !== ''
      ? money(req.body.vat)
      : money(subtotal * vatRate);
    const total = subtotal + vat;
    const number = await nextInvoiceNumber();
    const periodMonth = monthBounds(req.body.period).month;
    const created = await query(
      `INSERT INTO invoices (client_id, number, status, subtotal, vat, total, paid_total, notes, period, created_by)
       VALUES ($1,$2,'draft',$3,$4,$5,'0',$6,$7,$8) RETURNING *`,
      [clientId, number, moneyText(subtotal), moneyText(vat), moneyText(total), String(req.body.notes || '').trim(), periodMonth, req.user.id],
    );
    for (const line of invoiceLines) {
      await query(
        `INSERT INTO invoice_lines (invoice_id, timesheet_line_id, description, hours, bill_rate, amount, pay_cost)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [created.rows[0].id, line.timesheetLineId, line.description, line.hours, line.billRate, line.amount, line.payCost],
      );
    }
    res.status(201).json(publicInvoice({ ...created.rows[0], client_name: client.rows[0].legal_name }));
  });

  async function buildJobOrderInvoiceLines(clientId, from, to) {
    const settings = await getSettings();
    const dayHours = Number(settings.standardDayHours || 8) || 8;
    const orders = await query(
      `SELECT * FROM job_orders WHERE client_id = $1 AND status IN ('open','rostered','closed','filled') ORDER BY id`,
      [clientId],
    );
    if (!orders.rowCount) return { lines: [], jobOrderSummaries: [], usedJo: false };
    const usedKeys = new Set();
    const billed = await query(
      `SELECT source_key FROM invoice_lines WHERE source_key <> ''`,
    );
    billed.rows.forEach((row) => usedKeys.add(row.source_key));
    const invoiceLines = [];
    const summaries = new Map();
    for (const order of orders.rows) {
      const shifts = await query(
        `SELECT r.*, w.name AS worker_name, w.identity, w.pay
         FROM roster_shifts r
         JOIN workers w ON w.id = r.worker_id
         WHERE r.worker_id IS NOT NULL
           AND r.work_date >= $1 AND r.work_date <= $2
           AND (
             r.job_order_id = $3
             OR (r.job_order_id IS NULL AND r.notes LIKE $4 AND r.site_id = $5)
           )
         ORDER BY r.work_date, w.name, r.id`,
        [from, to, order.id, `%Job order #${order.id}%`, order.site_id || 0],
      );
      const workerIds = new Set();
      for (const shift of shifts.rows) {
        const sourceKey = `jo:${order.id}:w:${shift.worker_id}:d:${shift.work_date}`;
        if (usedKeys.has(sourceKey)) continue;
        usedKeys.add(sourceKey);
        workerIds.add(shift.worker_id);
        const worker = mapWorker({
          id: shift.worker_id,
          name: shift.worker_name,
          identity: shift.identity,
          pay: shift.pay,
        });
        const ts = await query(
          `SELECT * FROM timesheet_lines
           WHERE worker_id = $1 AND site_id = $2 AND work_date = $3 AND status = 'locked'
             AND billed_invoice_id IS NULL
             AND NOT EXISTS (SELECT 1 FROM invoice_lines il WHERE il.timesheet_line_id = timesheet_lines.id)
           LIMIT 1`,
          [shift.worker_id, shift.site_id, shift.work_date],
        );
        let hours = dayHours;
        let billRate = 0;
        let payCost = 0;
        let timesheetLineId = null;
        if (ts.rowCount && money(ts.rows[0].bill_rate) > 0) {
          const row = ts.rows[0];
          hours = Number(row.normal_hours || 0) + Number(row.ot_hours || 0);
          billRate = money(row.bill_rate);
          payCost = hours * money(row.pay_rate);
          timesheetLineId = row.id;
        } else {
          const rate = await findRateForDay(worker, shift.site_id, shift.work_date);
          billRate = money(rate?.bill_normal);
          const payRate = money(rate?.pay_normal);
          if (billRate <= 0) continue;
          // Contract bill_normal is hourly → charge a standard day for the worker-day.
          hours = dayHours;
          payCost = payRate * dayHours;
        }
        const amount = hours * billRate;
        if (amount <= 0) continue;
        invoiceLines.push({
          timesheetLineId,
          jobOrderId: order.id,
          sourceKey,
          description: `JO#${order.id} · ${shift.worker_name} · ${shift.work_date}`,
          hours,
          billRate: moneyText(billRate),
          amount: moneyText(amount),
          payCost: moneyText(payCost),
        });
      }
      if (workerIds.size) {
        summaries.set(order.id, {
          jobOrderId: order.id,
          trade: order.trade || '',
          headcount: order.headcount,
          workersSupplied: workerIds.size,
          lineCount: [...invoiceLines].filter((line) => line.jobOrderId === order.id).length,
        });
      }
    }
    return {
      lines: invoiceLines,
      jobOrderSummaries: [...summaries.values()],
      usedJo: invoiceLines.length > 0,
    };
  }

  async function buildHoursFallbackLines(clientId, from, to) {
    const lines = await query(
      `SELECT t.*, w.name AS worker_name
       FROM timesheet_lines t
       JOIN workers w ON w.id = t.worker_id
       WHERE t.client_id = $1 AND t.status = 'locked' AND t.work_date >= $2 AND t.work_date <= $3
         AND t.billed_invoice_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM invoice_lines il WHERE il.timesheet_line_id = t.id)`,
      [clientId, from, to],
    );
    const invoiceLines = [];
    const skippedNoRate = [];
    for (const row of lines.rows) {
      if (!row.bill_rate || money(row.bill_rate) <= 0) {
        skippedNoRate.push({
          timesheetLineId: row.id,
          workerName: row.worker_name,
          workDate: row.work_date,
          reason: 'No bill rate on the locked timesheet line.',
        });
        continue;
      }
      const hours = Number(row.normal_hours || 0) + Number(row.ot_hours || 0);
      const amount = hours * money(row.bill_rate);
      invoiceLines.push({
        timesheetLineId: row.id,
        jobOrderId: null,
        sourceKey: `ts:${row.id}`,
        description: `${row.worker_name} · ${row.work_date}`,
        hours,
        billRate: moneyText(row.bill_rate),
        amount: moneyText(amount),
        payCost: moneyText(hours * money(row.pay_rate)),
      });
    }
    return { lines: invoiceLines, skippedNoRate };
  }

  async function handleInvoicePrefill(req, res) {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot generate invoices.');
    }
    const clientId = Number(req.query.clientId || req.body?.clientId);
    if (!clientId) throw new HttpError(400, 'Choose a client.');
    const client = await query(`SELECT * FROM clients WHERE id = $1`, [clientId]);
    if (!client.rowCount) throw new HttpError(404, 'That client was not found.');
    const { from, to, month } = monthBounds(req.query.period || req.body?.period);
    const jo = await buildJobOrderInvoiceLines(clientId, from, to);
    const hoursFallback = jo.usedJo ? { lines: [], skippedNoRate: [] } : await buildHoursFallbackLines(clientId, from, to);
    const invoiceLines = jo.usedJo ? jo.lines : hoursFallback.lines;
    const subtotal = invoiceLines.reduce((sum, line) => sum + money(line.amount), 0);
    const warnings = [];
    if (hoursFallback.skippedNoRate.length) {
      warnings.push(
        `${hoursFallback.skippedNoRate.length} locked timesheet line(s) were skipped — no bill rate. Fix the rate card / timesheet before billing.`,
      );
    }
    if (!invoiceLines.length) {
      warnings.push('No unbilled billable lines for this client period.');
    }
    res.json({
      clientId,
      clientName: client.rows[0].legal_name,
      period: month,
      trn: client.rows[0].trn || '',
      address: client.rows[0].address || '',
      paymentTerms: client.rows[0].payment_terms || '',
      billingMode: jo.usedJo ? 'job_orders' : 'hours',
      jobOrders: jo.jobOrderSummaries,
      lines: invoiceLines,
      skippedNoRate: hoursFallback.skippedNoRate,
      warnings,
      subtotal: moneyText(subtotal),
      vat: '0.00',
      total: moneyText(subtotal),
    });
  }

  app.get('/api/invoices/prefill', handleInvoicePrefill);
  app.post('/api/invoices/prefill', handleInvoicePrefill);

  app.post('/api/invoices/generate', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot generate invoices.');
    }
    const clientId = Number(req.body.clientId);
    if (!clientId) throw new HttpError(400, 'Choose a client.');
    const client = await query(`SELECT * FROM clients WHERE id = $1`, [clientId]);
    if (!client.rowCount) throw new HttpError(404, 'That client was not found.');
    await assertClientBillable(client.rows[0], req.body.total, req.user);

    const { from, to, month } = monthBounds(req.body.period);
    const invoiceFormat = req.body.format === PRORATA_FORMAT ? PRORATA_FORMAT : 'standard';
    const proRata = invoiceFormat === PRORATA_FORMAT;
    const genSettings = proRata ? await getSettings() : {};
    const divisor = proRataDivisor(genSettings);
    let invoiceLines = Array.isArray(req.body.lines) ? req.body.lines : [];
    if (!invoiceLines.length && proRata) throw new HttpError(400, 'Add at least one employee line.');
    if (!invoiceLines.length) {
      const jo = await buildJobOrderInvoiceLines(clientId, from, to);
      if (jo.usedJo) invoiceLines = jo.lines;
      else {
        const hoursFallback = await buildHoursFallbackLines(clientId, from, to);
        invoiceLines = hoursFallback.lines;
      }
    }

    invoiceLines = invoiceLines
      .map((line) => ({
        timesheetLineId: line.timesheetLineId || null,
        jobOrderId: line.jobOrderId || null,
        sourceKey: String(line.sourceKey || '').trim(),
        description: String(line.description || '').trim() || 'Line',
        hours: Number(line.hours || 0),
        billRate: moneyText(line.billRate),
        // Pro-rata template: amount = duty days × (monthly ÷ divisor, cut to 2 decimals), computed here.
        amount: moneyText(proRata && Number(line.hours || 0) > 0 && money(line.billRate) > 0
          ? proRataLineAmount(line.hours, money(line.billRate), divisor)
          : line.amount !== undefined && line.amount !== ''
            ? line.amount
            : Number(line.hours || 0) * money(line.billRate)),
        payCost: moneyText(line.payCost || 0),
      }))
      .filter((line) => money(line.amount) > 0 || line.description);

    if (!invoiceLines.length) throw new HttpError(400, 'Add at least one invoice line.');
    const negativeLine = invoiceLines.find((line) => {
      if (money(line.billRate) < 0 || money(line.amount) < 0) return true;
      if (proRata) return line.hours <= 0 || line.hours > 31;
      return line.hours < 0;
    });
    if (negativeLine) {
      throw new HttpError(
        400,
        proRata
          ? `"${negativeLine.description}" needs duty days between 1 and 31, with a non-negative rate and amount.`
          : `"${negativeLine.description}" has a negative days/hours, rate or amount. Please enter positive numbers.`,
      );
    }
    if (req.body.vat !== undefined && req.body.vat !== '' && money(req.body.vat) < 0) {
      throw new HttpError(400, 'VAT cannot be negative.');
    }

    // Refuse already-billed timesheet lines (requirements: billed once).
    const timesheetIds = invoiceLines.map((line) => Number(line.timesheetLineId)).filter(Boolean);
    if (timesheetIds.length) {
      const billed = await query(
        `SELECT id, billed_invoice_id FROM timesheet_lines
         WHERE id IN (${inPlaceholders(timesheetIds.length)}) AND billed_invoice_id IS NOT NULL`,
        [...timesheetIds],
      );
      if (billed.rowCount) {
        throw new HttpError(400, 'One or more timesheet lines are already billed on another invoice.');
      }
      const reserved = await query(
        `SELECT timesheet_line_id FROM invoice_lines
         WHERE timesheet_line_id IN (${inPlaceholders(timesheetIds.length)})`,
        [...timesheetIds],
      );
      if (reserved.rowCount) {
        throw new HttpError(400, 'One or more timesheet lines are already on another draft invoice.');
      }
    }

    const subtotal = invoiceLines.reduce((sum, line) => sum + money(line.amount), 0);
    // Standard: VAT only when explicitly entered. Pro-rata template: blank VAT means the VAT % from settings.
    const vatEntered = req.body.vat !== undefined && req.body.vat !== '';
    const vatPercent = Number.isFinite(Number(genSettings.vatPercent)) ? Number(genSettings.vatPercent) : 5;
    const vat = vatEntered
      ? money(req.body.vat)
      : proRata ? Math.round(subtotal * vatPercent) / 100 : 0;
    const deduction = proRata ? Math.max(0, money(req.body.deduction)) : 0;
    const total = Math.max(0, subtotal + vat - deduction);

    const typedNumber = String(req.body.number || '').trim();
    if (typedNumber) await assertInvoiceNumberFree(typedNumber);
    const number = typedNumber || await nextInvoiceNumber();

    const created = await query(
      `INSERT INTO invoices (
         client_id, number, status, subtotal, vat, total, paid_total, notes, period, created_by, invoice_format, deduction
       ) VALUES ($1,$2,'draft',$3,$4,$5,'0',$6,$7,$8,$9,$10) RETURNING *`,
      [
        clientId, number, moneyText(subtotal), moneyText(vat), moneyText(total),
        String(req.body.notes || '').trim(), month, req.user.id, invoiceFormat, moneyText(deduction),
      ],
    );

    for (const line of invoiceLines) {
      await query(
        `INSERT INTO invoice_lines (
           invoice_id, timesheet_line_id, description, hours, bill_rate, amount, pay_cost, job_order_id, source_key
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          created.rows[0].id,
          line.timesheetLineId || null,
          line.description,
          line.hours,
          line.billRate,
          line.amount,
          line.payCost,
          line.jobOrderId || null,
          line.sourceKey || '',
        ],
      );
    }

    await writeAudit({
      actorId: req.user.id,
      action: 'invoice.generate',
      entityType: 'invoice',
      entityId: created.rows[0].id,
      after: { number, total: moneyText(total), period: month, format: invoiceFormat },
    });

    res.status(201).json(publicInvoice({ ...created.rows[0], client_name: client.rows[0].legal_name }));
  });

  app.get('/api/invoices/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You cannot open invoices.');
    const found = await query(
      `SELECT i.*, c.legal_name AS client_name FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
    const lines = await query(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY id`, [req.params.id]);
    const payments = await query(`SELECT * FROM invoice_payments WHERE invoice_id = $1 ORDER BY id`, [req.params.id]);
    const margin = lines.rows.reduce((sum, row) => sum + money(row.amount) - money(row.pay_cost), 0);
    res.json({
      ...publicInvoice(found.rows[0]),
      lines: lines.rows.map((row) => ({
        id: row.id,
        timesheetLineId: row.timesheet_line_id,
        jobOrderId: row.job_order_id || null,
        sourceKey: row.source_key || '',
        description: row.description,
        hours: row.hours,
        billRate: row.bill_rate,
        amount: row.amount,
        payCost: row.pay_cost,
      })),
      payments: payments.rows.map((row) => ({
        id: row.id,
        amount: row.amount,
        method: row.method,
        chequeDate: row.cheque_date,
        note: row.note,
        paidAt: row.paid_at,
      })),
      margin: moneyText(margin),
    });
  });

  app.post('/api/invoices/:id/finalise', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite && req.user.role !== 'administrator') {
      throw new HttpError(403, 'Finance must finalise invoices.');
    }
    const found = await query(`SELECT * FROM invoices WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
    if (found.rows[0].status !== 'draft') throw new HttpError(400, 'Only drafts can be finalised.');
    if (found.rows[0].created_by === req.user.id && req.user.role !== 'administrator') {
      throw new HttpError(403, 'A second person must finalise this invoice.');
    }
    const rateEditor = await query(
      `SELECT COUNT(*)::int AS count FROM rate_cards r
       JOIN contracts c ON c.id = r.contract_id
       WHERE c.client_id = $1 AND r.created_by = $2`,
      [found.rows[0].client_id, req.user.id],
    );
    if (rateEditor.rows[0].count > 0 && req.user.role !== 'administrator') {
      throw new HttpError(403, 'The person who edits rate cards cannot finalise this client’s invoice.');
    }
    const client = await query(`SELECT * FROM clients WHERE id = $1`, [found.rows[0].client_id]);
    if (client.rowCount && client.rows[0].po_required) {
      const notes = String(found.rows[0].notes || '');
      if (!/po\s*[:#-]?\s*\w+/i.test(notes) && !String(req.body.poNumber || '').trim()) {
        throw new HttpError(400, 'This client requires a PO reference in the invoice notes before finalise.');
      }
    }
    if (client.rowCount && client.rows[0].status === 'credit_stop') {
      throw new HttpError(400, 'Client is on credit stop — cannot finalise.');
    }

    // UAE rule: tax invoice within 14 days of supply (§1 / §9).
    const supplyDates = await query(
      `SELECT COALESCE(t.work_date, NULLIF(substring(il.description from '(\\d{4}-\\d{2}-\\d{2})'), '')) AS work_date
       FROM invoice_lines il
       LEFT JOIN timesheet_lines t ON t.id = il.timesheet_line_id
       WHERE il.invoice_id = $1`,
      [req.params.id],
    );
    const workDates = supplyDates.rows
      .map((row) => String(row.work_date || '').slice(0, 10))
      .filter((value) => /^\d{4}-\d{2}(-\d{2})?$/.test(value))
      .map((value) => (value.length === 7 ? `${value}-28` : value))
      .sort();
    if (workDates.length) {
      const latestWorkDate = workDates[workDates.length - 1];
      const daysSinceWork = Math.floor(
        (Date.now() - new Date(`${latestWorkDate}T12:00:00`).getTime()) / 86400000,
      );
      const allowLate = Boolean(req.body?.confirmLateIssue) || req.user.role === 'administrator';
      if (daysSinceWork > 14 && !allowLate) {
        throw new HttpError(
          400,
          `Latest supply date is ${latestWorkDate} (${daysSinceWork} days ago). UAE tax invoices should be issued within 14 days. Confirm late issue to continue, or ask an administrator.`,
        );
      }
    }

    await query(
      `UPDATE invoices SET status='final', issued_at=now(), finalized_by=$2 WHERE id=$1`,
      [req.params.id, req.user.id],
    );
    // Mark timesheet lines billed once (requirements Module K).
    await query(
      `UPDATE timesheet_lines
       SET billed_invoice_id = $1
       WHERE id IN (
         SELECT timesheet_line_id FROM invoice_lines
         WHERE invoice_id = $1 AND timesheet_line_id IS NOT NULL
       )`,
      [req.params.id],
    );
    const full = await query(
      `SELECT i.*, c.legal_name AS client_name FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.id = $1`,
      [req.params.id],
    );
    const inv = full.rows[0];
    await postLedgerEntry({
      partyType: 'client', partyId: inv.client_id, kind: 'invoice', direction: 'debit',
      amount: inv.total, refType: 'invoice', refId: inv.id,
      note: `Invoice ${inv.number}`, createdBy: req.user.id, upsert: true,
    });
    res.json(publicInvoice(inv));
  });

  app.delete('/api/invoices/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite && req.user.role !== 'administrator') {
      throw new HttpError(403, 'You cannot delete invoices.');
    }
    const found = await query(`SELECT * FROM invoices WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
    if (found.rows[0].status === 'final' && req.user.role !== 'administrator') {
      throw new HttpError(400, 'Final invoices cannot be deleted. Ask an administrator.');
    }
    const invoiceRow = found.rows[0];
    const paymentRows = await query(`SELECT id FROM invoice_payments WHERE invoice_id = $1`, [req.params.id]);
    const joRows = await query(
      `SELECT DISTINCT job_order_id FROM invoice_lines WHERE invoice_id = $1 AND COALESCE(job_order_id, 0) > 0`,
      [req.params.id],
    );
    await query(`UPDATE timesheet_lines SET billed_invoice_id = NULL WHERE billed_invoice_id = $1`, [req.params.id]);
    await query(`DELETE FROM invoice_payments WHERE invoice_id = $1`, [req.params.id]);
    await query(`DELETE FROM invoice_lines WHERE invoice_id = $1`, [req.params.id]);
    await query(`DELETE FROM invoices WHERE id = $1`, [req.params.id]);
    // Keep the client's statement in step: drop this invoice's debit and its payment credits.
    await removeLedgerRef('client', invoiceRow.client_id, 'invoice', 'invoice', invoiceRow.id).catch(() => {});
    for (const pay of paymentRows.rows) {
      await removeLedgerRef('client', invoiceRow.client_id, 'invoice_payment', 'invoice_payment', pay.id).catch(() => {});
    }
    // Job orders billed only on this invoice become billable again.
    for (const jo of joRows.rows) {
      const stillBilled = await query(
        `SELECT 1 FROM invoice_lines WHERE job_order_id = $1 LIMIT 1`,
        [jo.job_order_id],
      );
      if (stillBilled.rowCount) continue;
      await query(`UPDATE job_orders SET billing_status = 'unbilled' WHERE id = $1`, [jo.job_order_id]);
      await removeLedgerRef('client', invoiceRow.client_id, 'job_order_bill', 'job_order', jo.job_order_id).catch(() => {});
    }
    await writeAudit({
      actorId: req.user.id,
      action: 'invoice.delete',
      entityType: 'invoice',
      entityId: req.params.id,
      before: { number: found.rows[0].number, status: found.rows[0].status },
    });
    res.json({ ok: true });
  });

  // Edit an invoice. Drafts: anyone who may bill. Final: administrators only, and only before any payment.
  app.patch('/api/invoices/:id', async (req, res) => {
    requirePortal(req.user);
    const isAdmin = req.user.role === 'administrator';
    if (!req.user.caps.clientWrite && !req.user.caps.workerEditPay && !isAdmin) {
      throw new HttpError(403, 'You cannot edit invoices.');
    }
    const found = await query(`SELECT * FROM invoices WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
    const inv = found.rows[0];
    if (inv.status !== 'draft') {
      if (!isAdmin) throw new HttpError(400, 'Only draft invoices can be edited. Ask an administrator to change a final invoice.');
      if (money(inv.paid_total) > 0.001) {
        throw new HttpError(400, 'This invoice already has payments recorded, so it can no longer be edited.');
      }
    }
    const existing = await query(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY id`, [inv.id]);
    const byId = new Map(existing.rows.map((row) => [String(row.id), row]));
    const hasJobOrderLines = existing.rows.some((row) => Number(row.job_order_id) > 0);
    if (inv.status !== 'draft' && hasJobOrderLines && Array.isArray(req.body.lines)) {
      throw new HttpError(400, 'The lines of a final job-order invoice cannot be edited. Delete it and bill the job orders again.');
    }

    const format = req.body.format !== undefined
      ? (req.body.format === PRORATA_FORMAT ? PRORATA_FORMAT : 'standard')
      : (inv.invoice_format || 'standard');
    const proRata = format === PRORATA_FORMAT;
    const settings = await getSettings();
    const divisor = proRataDivisor(settings);

    let lines = null;
    if (Array.isArray(req.body.lines)) {
      lines = req.body.lines.map((line) => {
        const prev = line.id ? byId.get(String(line.id)) : null;
        const hours = Number(line.hours || 0);
        const billRate = money(line.billRate);
        const amount = proRata && hours > 0 && billRate > 0
          ? proRataLineAmount(hours, billRate, divisor)
          : line.amount !== undefined && line.amount !== '' ? money(line.amount) : hours * billRate;
        return {
          prev,
          description: String(line.description || '').trim() || 'Line',
          hours,
          billRate,
          amount,
          payCost: prev ? prev.pay_cost : moneyText(line.payCost || 0),
        };
      }).filter((line) => line.amount > 0 || line.description);
      if (!lines.length) throw new HttpError(400, 'Keep at least one invoice line.');
      const negative = lines.find((line) => {
        if (line.billRate < 0 || line.amount < 0) return true;
        if (proRata) return line.hours <= 0 || line.hours > 31;
        return line.hours < 0;
      });
      if (negative) {
        throw new HttpError(
          400,
          proRata
            ? `"${negative.description}" needs duty days between 1 and 31, with a non-negative rate and amount.`
            : `"${negative.description}" has a negative days/hours, rate or amount. Please enter positive numbers.`,
        );
      }
    }
    const subtotal = lines
      ? lines.reduce((sum, line) => sum + line.amount, 0)
      : existing.rows.reduce((sum, row) => sum + money(row.amount), 0);
    let vat = money(inv.vat);
    if (req.body.vat !== undefined) {
      if (req.body.vat === '' || req.body.vat === null) {
        const vatPercent = Number.isFinite(Number(settings.vatPercent)) ? Number(settings.vatPercent) : 5;
        vat = proRata ? Math.round(subtotal * vatPercent) / 100 : 0;
      } else {
        vat = money(req.body.vat);
        if (vat < 0) throw new HttpError(400, 'VAT cannot be negative.');
      }
    }
    const deduction = proRata
      ? Math.max(0, money(req.body.deduction !== undefined ? req.body.deduction : inv.deduction))
      : 0;
    const total = Math.max(0, subtotal + vat - deduction);

    const typedNumber = req.body.number !== undefined ? String(req.body.number || '').trim() : '';
    const number = typedNumber && typedNumber !== inv.number ? typedNumber : inv.number;
    if (number !== inv.number) await assertInvoiceNumberFree(number);
    const period = req.body.period !== undefined && String(req.body.period || '').trim()
      ? monthBounds(req.body.period).month
      : inv.period;
    const notes = req.body.notes !== undefined ? String(req.body.notes || '').trim() : (inv.notes || '');

    await query(
      `UPDATE invoices SET number = $2, subtotal = $3, vat = $4, total = $5, notes = $6, period = $7,
         invoice_format = $8, deduction = $9
       WHERE id = $1`,
      [inv.id, number, moneyText(subtotal), moneyText(vat), moneyText(total), notes, period, format, moneyText(deduction)],
    );

    if (lines) {
      const keptIds = new Set(lines.filter((line) => line.prev).map((line) => String(line.prev.id)));
      for (const row of existing.rows) {
        if (keptIds.has(String(row.id))) continue;
        if (row.timesheet_line_id) {
          await query(`UPDATE timesheet_lines SET billed_invoice_id = NULL WHERE id = $1 AND billed_invoice_id = $2`, [row.timesheet_line_id, inv.id]);
        }
        await query(`DELETE FROM invoice_lines WHERE id = $1`, [row.id]);
      }
      for (const line of lines) {
        if (line.prev) {
          await query(
            `UPDATE invoice_lines SET description = $2, hours = $3, bill_rate = $4, amount = $5 WHERE id = $1`,
            [line.prev.id, line.description, line.hours, moneyText(line.billRate), moneyText(line.amount)],
          );
        } else {
          await query(
            `INSERT INTO invoice_lines (invoice_id, timesheet_line_id, description, hours, bill_rate, amount, pay_cost, job_order_id, source_key)
             VALUES ($1,NULL,$2,$3,$4,$5,$6,NULL,'')`,
            [inv.id, line.description, line.hours, moneyText(line.billRate), moneyText(line.amount), line.payCost],
          );
        }
      }
    }

    // A final invoice is already on the client's statement: keep that charge equal to the new total.
    if (inv.status !== 'draft' && !hasJobOrderLines) {
      await postLedgerEntry({
        partyType: 'client', partyId: inv.client_id, kind: 'invoice', direction: 'debit',
        amount: moneyText(total), refType: 'invoice', refId: inv.id,
        note: `Invoice ${number}`, entryDate: inv.issued_at || inv.created_at, createdBy: req.user.id, upsert: true,
      });
    }

    await writeAudit({
      actorId: req.user.id,
      action: 'invoice.update',
      entityType: 'invoice',
      entityId: inv.id,
      before: { number: inv.number, total: inv.total, vat: inv.vat, period: inv.period },
      after: { number, total: moneyText(total), vat: moneyText(vat), period },
    });
    const full = await query(
      `SELECT i.*, c.legal_name AS client_name FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.id = $1`,
      [inv.id],
    );
    res.json(publicInvoice(full.rows[0]));
  });

  app.delete('/api/payslips/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot delete payslips.');
    const found = await query(`SELECT * FROM payslips WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That payslip was not found.');
    const slip = found.rows[0];
    await query(`DELETE FROM payslips WHERE id = $1`, [slip.id]);
    await writeAudit({
      actorId: req.user.id,
      action: 'payslip.delete',
      entityType: 'payslip',
      entityId: slip.id,
      before: { workerId: slip.worker_id, period: slip.period, net: slip.net, status: slip.status },
    });
    res.json({ ok: true });
  });

  app.delete('/api/job-orders/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite && !req.user.caps.roster) {
      throw new HttpError(403, 'You cannot delete job orders.');
    }
    const found = await query(`SELECT * FROM job_orders WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That job order was not found.');
    const order = found.rows[0];
    const billed = await query(
      `SELECT i.number FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id WHERE il.job_order_id = $1 LIMIT 1`,
      [order.id],
    );
    if (billed.rowCount) {
      throw new HttpError(400, `This job order is billed on invoice ${billed.rows[0].number}. Delete that invoice first, or close the job order instead.`);
    }
    const shifts = await query(`SELECT COUNT(*)::int AS count FROM roster_shifts WHERE job_order_id = $1`, [order.id]);
    if (shifts.rows[0].count) {
      throw new HttpError(400, `This job order has ${shifts.rows[0].count} rostered shift(s). Remove them from the roster first, or close the job order instead.`);
    }
    await query(`UPDATE client_requests SET job_order_id = NULL WHERE job_order_id = $1`, [order.id]);
    await removeLedgerRef('client', order.client_id, 'job_order_bill', 'job_order', order.id).catch(() => {});
    await query(`DELETE FROM job_orders WHERE id = $1`, [order.id]);
    await writeAudit({
      actorId: req.user.id,
      action: 'job_order.delete',
      entityType: 'job_order',
      entityId: order.id,
      before: { clientId: order.client_id, trade: order.trade, status: order.status },
    });
    res.json({ ok: true });
  });

  // Worker edits / cancels their own advance while nobody has acted on it yet.
  app.patch('/api/me/advances/:id', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query(`SELECT * FROM advances WHERE id = $1 AND worker_id = $2`, [req.params.id, worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'That request was not found.');
    if (found.rows[0].status !== 'requested') throw new HttpError(400, 'HR has already acted on this request, so it can no longer be changed.');
    const amount = req.body.amount !== undefined ? money(req.body.amount) : money(found.rows[0].amount);
    if (amount <= 0) throw new HttpError(400, 'Enter an amount.');
    const kind = req.body.kind !== undefined ? (req.body.kind === 'loan' ? 'loan' : 'advance') : (found.rows[0].kind || 'advance');
    if (kind === 'advance') {
      const settings = await getSettings();
      const capPercent = Number(settings.deductionCapPercent || 50);
      const basis = money(worker.pay?.basic) || await earnedApproved(worker.id);
      const cap = basis * (capPercent / 100);
      if (basis > 0 && amount > cap + 0.001) {
        throw new HttpError(400, `Advances are capped at ${capPercent}% of wage/earnings (max AED ${moneyText(cap)}).`);
      }
    }
    const note = req.body.note !== undefined ? String(req.body.note || '').trim() : found.rows[0].note;
    const saved = await query(
      `UPDATE advances SET amount = $2, note = $3, kind = $4 WHERE id = $1 RETURNING *`,
      [found.rows[0].id, moneyText(amount), note, kind],
    );
    res.json(publicAdvance({ ...saved.rows[0], worker_name: worker.name }));
  });

  app.delete('/api/me/advances/:id', async (req, res) => {
    const worker = await ownWorker(req.user);
    const found = await query(`SELECT * FROM advances WHERE id = $1 AND worker_id = $2`, [req.params.id, worker.id]);
    if (!found.rowCount) throw new HttpError(404, 'That request was not found.');
    if (found.rows[0].status !== 'requested') throw new HttpError(400, 'HR has already acted on this request, so it can no longer be cancelled.');
    await query(`DELETE FROM advances WHERE id = $1`, [found.rows[0].id]);
    res.json({ ok: true });
  });

  // Office removes an advance request that never moved money (requested or refused).
  app.delete('/api/advances/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.requestManage && !req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot delete advances.');
    const found = await query(`SELECT * FROM advances WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That advance was not found.');
    if (!['requested', 'supervisor_ok', 'hr_ok', 'refused'].includes(found.rows[0].status)) {
      throw new HttpError(400, 'This advance has already been paid, so it cannot be deleted. Record a deduction or adjustment instead.');
    }
    await query(`DELETE FROM advances WHERE id = $1`, [found.rows[0].id]);
    await writeAudit({
      actorId: req.user.id, action: 'advance.delete', entityType: 'advance', entityId: found.rows[0].id,
      before: { workerId: found.rows[0].worker_id, amount: found.rows[0].amount, status: found.rows[0].status },
    });
    res.json({ ok: true });
  });

  app.post('/api/invoices/:id/payments', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite) {
      throw new HttpError(403, 'You cannot record payments.');
    }
    const found = await query(`SELECT * FROM invoices WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
    if (found.rows[0].status !== 'final') throw new HttpError(400, 'Finalise the invoice before recording payment.');
    const amount = money(req.body.amount);
    if (amount <= 0) throw new HttpError(400, 'Enter a payment amount.');
    const balanceDue = Math.max(0, money(found.rows[0].total) - money(found.rows[0].paid_total));
    if (balanceDue <= 0.001) throw new HttpError(400, 'This invoice is already fully paid.');
    if (amount > balanceDue + 0.005) {
      throw new HttpError(
        400,
        `The payment (AED ${amount.toFixed(2)}) is more than the balance due (AED ${balanceDue.toFixed(2)}). Enter AED ${balanceDue.toFixed(2)} or less.`,
      );
    }
    const method = ['transfer', 'cheque', 'cash', 'pdc'].includes(req.body.method) ? req.body.method : 'transfer';
    const payment = await query(
      `INSERT INTO invoice_payments (
         invoice_id, amount, method, cheque_date, note, recorded_by,
         reference, pdc_cheque_no, pdc_bank, pdc_due_date
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        req.params.id, moneyText(amount),
        method,
        String(req.body.chequeDate || req.body.pdcDueDate || '').trim(),
        String(req.body.note || '').trim(),
        req.user.id,
        String(req.body.reference || '').trim(),
        String(req.body.pdcChequeNo || '').trim(),
        String(req.body.pdcBank || '').trim(),
        String(req.body.pdcDueDate || '').trim(),
      ],
    );
    const paid = money(found.rows[0].paid_total) + amount;
    const total = money(found.rows[0].total);
    const fullyPaid = paid + 0.001 >= total;
    await query(
      `UPDATE invoices SET paid_total = $2 WHERE id = $1`,
      [req.params.id, moneyText(Math.min(paid, Math.max(total, paid)))],
    );
    await postLedgerEntry({
      partyType: 'client', partyId: found.rows[0].client_id, kind: 'invoice_payment', direction: 'credit',
      amount, refType: 'invoice_payment', refId: payment.rows[0].id,
      note: String(req.body.note || '').trim() || `Payment received on invoice #${found.rows[0].number}`,
      createdBy: req.user.id, upsert: true,
    });
    await writeAudit({
      actorId: req.user.id,
      action: 'invoice.payment',
      entityType: 'invoice',
      entityId: found.rows[0].id,
      after: { amount: moneyText(amount), paidTotal: moneyText(paid), fullyPaid },
    });
    const full = await query(
      `SELECT i.*, c.legal_name AS client_name FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.id = $1`,
      [req.params.id],
    );
    const invoice = publicInvoice(full.rows[0]);
    res.status(201).json({
      ...invoice,
      payment: {
        id: payment.rows[0].id,
        amount: payment.rows[0].amount,
        method: payment.rows[0].method,
        fullyPaid,
      },
    });
  });

  // --- Branded PDF payslips & invoices ---
  function workerPayMeta(workerRow) {
    const pay = workerRow.pay || {};
    const identity = workerRow.identity || {};
    const trade = workerRow.trade || identity.trade || '';
    return {
      name: workerRow.name,
      email: workerRow.email || identity.email || '',
      trade,
      designation: trade,
      department: workerRow.department || identity.department || pay.department || 'Workforce',
      bankName: pay.bankName || pay.bank || '',
      paymentMode: pay.paymentMode || 'Bank Transfer',
      wpsId: pay.wpsId || '',
      iban: pay.iban || '',
      employeeId: pay.wpsId || workerRow.employeeId || String(workerRow.id),
    };
  }

  async function loadPayslipForPdf(id, user) {
    const found = await query(
      `SELECT p.*, w.name AS worker_name, w.pay, w.identity
       FROM payslips p JOIN workers w ON w.id = p.worker_id
       WHERE p.id = $1`,
      [id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That payslip was not found.');
    const row = found.rows[0];
    if (user.portal === 'me') {
      const worker = await ownWorker(user);
      if (worker.id !== row.worker_id) throw new HttpError(403, 'That payslip is not yours.');
    } else {
      requirePortal(user);
      if (!user.caps.workerEditPay && !user.caps.workerRead) {
        throw new HttpError(403, 'You cannot open payslips.');
      }
    }
    return row;
  }

  async function loadInvoiceForPdf(id, user) {
    const found = await query(
      `SELECT i.*, c.legal_name AS client_name, c.trn, c.address, c.registered_address, c.payment_terms
       FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.id = $1`,
      [id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That invoice was not found.');
    const row = found.rows[0];
    if (user.portal === 'client') {
      if (!user.clientId || user.clientId !== row.client_id) {
        throw new HttpError(403, 'That invoice is not yours.');
      }
    } else {
      requirePortal(user);
      if (!user.caps.clientRead) throw new HttpError(403, 'You cannot open invoices.');
    }
    const lines = await query(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY id`, [id]);
    return { invoice: row, lines: lines.rows };
  }

  async function handlePayslipPrefill(req, res) {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot generate payslips.');
    const workerId = Number(req.query.workerId || req.body?.workerId);
    const period = monthBounds(req.query.period || req.body?.period).month;
    if (!workerId) throw new HttpError(400, 'Choose a worker.');
    const workerFound = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (!workerFound.rowCount) throw new HttpError(404, 'That worker was not found.');
    const worker = mapWorker(workerFound.rows[0]);
    const built = await buildRunLines(period);
    const line = built.lines.find((item) => item.workerId === workerId);
    const pay = worker.pay || {};
    const approvedAllow = line ? null : await approvedAllowanceAmounts(workerId, period);
    const draft = line || {
      workerId,
      basic: moneyText(pay.basic),
      allowHousing: moneyText(approvedAllow.housing),
      allowTransport: moneyText(approvedAllow.transport),
      allowFood: moneyText(approvedAllow.food),
      allowOther: moneyText(approvedAllow.other),
      overtimePay: '0.00',
      leavePay: '0.00',
      advanceRecovery: '0.00',
      otherDeductions: '0.00',
      unpaidDeduction: '0.00',
      gross: moneyText(
        money(pay.basic) + approvedAllow.housing + approvedAllow.transport
        + approvedAllow.food + approvedAllow.other,
      ),
      net: moneyText(
        money(pay.basic) + approvedAllow.housing + approvedAllow.transport
        + approvedAllow.food + approvedAllow.other,
      ),
    };
    res.json({
      workerId,
      workerName: worker.name,
      period,
      wpsId: pay.wpsId || '',
      basic: draft.basic,
      allowHousing: draft.allowHousing,
      allowTransport: draft.allowTransport,
      allowFood: draft.allowFood,
      allowOther: draft.allowOther,
      overtimePay: draft.overtimePay,
      leavePay: draft.leavePay || '0.00',
      advanceRecovery: draft.advanceRecovery,
      otherDeductions: draft.otherDeductions,
      unpaidDeduction: draft.unpaidDeduction,
      gross: draft.gross,
      net: draft.net,
    });
  }

  app.get('/api/payslips/prefill', handlePayslipPrefill);
  app.post('/api/payslips/prefill', handlePayslipPrefill);

  app.post('/api/payslips/generate', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay) throw new HttpError(403, 'You cannot generate payslips.');
    const workerId = Number(req.body.workerId);
    const period = monthBounds(req.body.period).month;
    if (!workerId) throw new HttpError(400, 'Choose a worker.');
    const workerFound = await query('SELECT * FROM workers WHERE id = $1', [workerId]);
    if (!workerFound.rowCount) throw new HttpError(404, 'That worker was not found.');
    const worker = mapWorker(workerFound.rows[0]);

    const basic = money(req.body.basic);
    const allowHousing = money(req.body.allowHousing);
    const allowTransport = money(req.body.allowTransport);
    const allowFood = money(req.body.allowFood);
    const allowOther = money(req.body.allowOther);
    const overtimePay = money(req.body.overtimePay);
    const leavePay = money(req.body.leavePay);
    const advanceRecovery = money(req.body.advanceRecovery);
    const otherDeductions = money(req.body.otherDeductions);
    const unpaidDeduction = money(req.body.unpaidDeduction);
    const gross = basic + allowHousing + allowTransport + allowFood + allowOther + overtimePay + leavePay;
    const net = Math.max(0, gross - advanceRecovery - otherDeductions - unpaidDeduction);
    const issue = req.body.issue !== false;
    // Block empty AED 0.00 issues; allow shift/OT/allowance-only payslips with no basic.
    if (issue && gross <= 0) {
      throw new HttpError(400, 'Cannot issue a payslip with nothing to pay.');
    }
    const settings = await getSettings();
    const capPercent = Number(settings.deductionCapPercent || 50);
    const wage = money(worker.pay?.basic) || basic || gross;
    const cap = wage * (capPercent / 100);
    // Cap voluntary "other" deductions only — unpaid leave is not earned wage.
    if (wage > 0 && otherDeductions > cap + 0.001) {
      throw new HttpError(
        400,
        `Deductions are capped at ${capPercent}% of wage (max AED ${moneyText(cap)}).`,
      );
    }
    const status = issue ? 'issued' : 'draft';
    const slipLines = Array.isArray(req.body.lines) && req.body.lines.length
      ? req.body.lines.map((line) => ({ label: String(line.label || ''), amount: moneyText(line.amount) }))
      : [
        { label: 'Basic salary', amount: moneyText(basic) },
        { label: 'Housing allowance', amount: moneyText(allowHousing) },
        { label: 'Transport allowance', amount: moneyText(allowTransport) },
        { label: 'Food allowance', amount: moneyText(allowFood) },
        { label: 'Other allowance', amount: moneyText(allowOther) },
        { label: 'Overtime', amount: moneyText(overtimePay) },
        { label: 'Leave pay', amount: moneyText(leavePay) },
        { label: 'Advance recovery', amount: moneyText(-advanceRecovery) },
        { label: 'Other deductions', amount: moneyText(-otherDeductions) },
        { label: 'Unpaid leave deduction', amount: moneyText(-unpaidDeduction) },
      ];

    const saved = await query(
      `INSERT INTO payslips (
         worker_id, period, basic, allow_housing, allow_transport, allow_food, allow_other,
         overtime_pay, unpaid_deduction, advance_recovery, other_deductions, gross, net, lines, status, issued_by, issued_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,now())
       ON DUPLICATE KEY UPDATE
         basic = VALUES(basic), allow_housing = VALUES(allow_housing), allow_transport = VALUES(allow_transport),
         allow_food = VALUES(allow_food), allow_other = VALUES(allow_other), overtime_pay = VALUES(overtime_pay),
         unpaid_deduction = VALUES(unpaid_deduction), advance_recovery = VALUES(advance_recovery),
         other_deductions = VALUES(other_deductions), gross = VALUES(gross), net = VALUES(net),
         lines = VALUES(lines), status = VALUES(status), issued_by = VALUES(issued_by), issued_at = now()
       RETURNING *`,
      [
        workerId, period,
        moneyText(basic), moneyText(allowHousing), moneyText(allowTransport), moneyText(allowFood), moneyText(allowOther),
        moneyText(overtimePay), moneyText(unpaidDeduction), moneyText(advanceRecovery), moneyText(otherDeductions),
        moneyText(gross), moneyText(net), JSON.stringify(slipLines), status, req.user.id,
      ],
    );

    if (issue) {
      const slipId = saved.rows[0].id;
      const hasBasic = money(worker.pay?.basic) > 0 || basic > 0;
      await ensureProfileAccrual(worker, period, req.user.id);
      if (!hasBasic && net > 0) {
        await postLedgerEntry({
          partyType: 'worker', partyId: workerId, kind: 'payslip', direction: 'credit',
          amount: moneyText(net), refType: 'payslip', refId: slipId, period,
          note: `Payslip net · ${period}`, createdBy: req.user.id, upsert: true,
        });
      } else if (hasBasic) {
        // Drop any prior payslip credit so monthly salary is not double-counted.
        await removeLedgerRef('worker', workerId, 'payslip', 'payslip', slipId).catch(() => {});
      }
      if (advanceRecovery > 0) {
        await postLedgerEntry({
          partyType: 'worker', partyId: workerId, kind: 'payslip_recovery', direction: 'debit',
          amount: moneyText(advanceRecovery), refType: 'payslip_recovery', refId: slipId, period,
          note: `Payslip recovery · ${period}`, createdBy: req.user.id, upsert: true,
        });
        await query(
          `UPDATE advances SET status = 'closed' WHERE worker_id = $1 AND status = 'recovering'`,
          [workerId],
        );
      }
      if (unpaidDeduction > 0) {
        await postLedgerEntry({
          partyType: 'worker', partyId: workerId, kind: 'unpaid_leave', direction: 'debit',
          amount: moneyText(unpaidDeduction), refType: 'payslip_leave', refId: slipId, period,
          note: `Unpaid leave · ${period}`, createdBy: req.user.id, upsert: true,
        });
      }
      await query(
        `UPDATE deductions SET status = 'applied' WHERE worker_id = $1 AND status = 'active'
           AND (period = '' OR period IS NULL OR period = $2)`,
        [workerId, period],
      );
      await notifyWorkerUsers(workerId, {
        title: 'Pay receipt ready',
        body: `Your ${period} pay receipt is available. Net ${moneyText(net)} AED.`,
        link: '/me/pay',
        kind: 'pay',
      });
    }

    await writeAudit({
      actorId: req.user.id,
      action: 'payslip.generate',
      entityType: 'payslip',
      entityId: saved.rows[0].id,
      after: { period, net: moneyText(net), status },
    });

    res.status(201).json({
      id: saved.rows[0].id,
      workerId,
      workerName: worker.name,
      period,
      basic: moneyText(basic),
      allowHousing: moneyText(allowHousing),
      allowTransport: moneyText(allowTransport),
      allowFood: moneyText(allowFood),
      allowOther: moneyText(allowOther),
      overtimePay: moneyText(overtimePay),
      leavePay: moneyText(leavePay),
      advanceRecovery: moneyText(advanceRecovery),
      otherDeductions: moneyText(otherDeductions),
      unpaidDeduction: moneyText(unpaidDeduction),
      gross: moneyText(gross),
      net: moneyText(net),
      currency: 'AED',
      lines: slipLines,
      status,
      issuedAt: saved.rows[0].issued_at,
    });
  });

  app.get('/api/payslips/:id/pdf', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const row = await loadPayslipForPdf(req.params.id, req.user);
    const settings = await getSettings();
    const buffer = await buildPayslipPdf({
      company: companyFromSettings(settings),
      worker: workerPayMeta({
        name: row.worker_name,
        id: row.worker_id,
        identity: row.identity || {},
        pay: row.pay || {},
      }),
      payslip: row,
    });
    const download = String(req.query.download || '') === '1' || String(req.query.disposition || '') === 'attachment';
    sendPdf(res, buffer, { filename: `payslip-${row.period}-${row.id}.pdf`, download });
  });

  app.get('/api/invoices/:id/pdf', async (req, res) => {
    if (!req.user) throw new HttpError(401, 'Sign in required.');
    const { invoice, lines } = await loadInvoiceForPdf(req.params.id, req.user);
    const settings = await getSettings();
    const buffer = await buildInvoicePdf({
      invoice: { ...invoice, period: invoice.period || '' },
      client: {
        legalName: invoice.client_name,
        trn: invoice.trn,
        address: invoice.registered_address || invoice.address,
        registeredAddress: invoice.registered_address || invoice.address,
        paymentTerms: invoice.payment_terms,
      },
      company: companyFromSettings(settings),
      lines,
      settings,
    });
    const download = String(req.query.download || '') === '1' || String(req.query.disposition || '') === 'attachment';
    sendPdf(res, buffer, { filename: `${invoice.number || `invoice-${invoice.id}`}.pdf`, download });
  });

  // --- Operational money / supply trails (not a GL) ---
  app.get('/api/accounts/summary', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead && !req.user.caps.workerEditPay) {
      throw new HttpError(403, 'You cannot open accounts.');
    }
    const clients = await query(
      `SELECT c.id, c.legal_name,
         (SELECT COUNT(*)::int FROM placements p WHERE p.client_id = c.id AND p.status = 'current') AS headcount,
         (SELECT COALESCE(SUM(t.normal_hours + t.ot_hours),0)::float FROM timesheet_lines t
           WHERE t.client_id = c.id AND t.status = 'locked') AS locked_hours,
         (SELECT COALESCE(SUM(i.total::numeric),0)::float FROM invoices i
           WHERE i.client_id = c.id AND i.status = 'final') AS billed,
         (SELECT COALESCE(SUM(i.paid_total::numeric),0)::float FROM invoices i
           WHERE i.client_id = c.id AND i.status = 'final') AS paid,
         (SELECT COALESCE(SUM(i.total::numeric - i.paid_total::numeric),0)::float FROM invoices i
           WHERE i.client_id = c.id AND i.status = 'final') AS open_ar
       FROM clients c
       WHERE c.status <> 'prospect'
       ORDER BY c.legal_name`,
    );
    const workers = await query(
      `SELECT w.id, w.name, w.identity->>'relationship' AS relationship,
         (SELECT COALESCE(SUM(p.net::numeric),0)::float FROM payslips p WHERE p.worker_id = w.id) AS paid_net,
         (SELECT COALESCE(SUM(a.amount::numeric),0)::float FROM advances a
           WHERE a.worker_id = w.id AND a.status IN ('recovering','finance_paid')) AS advances_open,
         (SELECT COALESCE(SUM(d.amount::numeric),0)::float FROM deductions d
           WHERE d.worker_id = w.id AND d.status = 'active') AS deductions_active,
         (SELECT COUNT(*)::int FROM placements pl WHERE pl.worker_id = w.id AND pl.status = 'current') AS current_placements
       FROM workers w
       ORDER BY w.name
       LIMIT 500`,
    );
    const billedTotal = clients.rows.reduce((sum, row) => sum + Number(row.billed || 0), 0);
    const paidTotal = clients.rows.reduce((sum, row) => sum + Number(row.paid || 0), 0);
    const openArTotal = clients.rows.reduce((sum, row) => sum + Number(row.open_ar || 0), 0);
    const advancesTotal = workers.rows.reduce((sum, row) => sum + Number(row.advances_open || 0), 0);
    const payOutTotal = workers.rows.reduce((sum, row) => sum + Number(row.paid_net || 0), 0);

    const seriesResult = await query(
      `WITH RECURSIVE months AS (
         SELECT DATE_FORMAT(CURRENT_DATE, '%Y-%m-01') AS month_start, 0 AS n
         UNION ALL
         SELECT DATE_SUB(month_start, INTERVAL 1 MONTH), n + 1
         FROM months
         WHERE n < 11
       )
       SELECT DATE_FORMAT(m.month_start, '%Y-%m') AS period,
         COALESCE((
           SELECT SUM(CAST(i.total AS DECIMAL(20,4))) FROM invoices i
           WHERE i.status = 'final' AND DATE_FORMAT(i.created_at, '%Y-%m') = DATE_FORMAT(m.month_start, '%Y-%m')
         ), 0) AS billed,
         COALESCE((
           SELECT SUM(CAST(i.paid_total AS DECIMAL(20,4))) FROM invoices i
           WHERE i.status = 'final' AND DATE_FORMAT(i.created_at, '%Y-%m') = DATE_FORMAT(m.month_start, '%Y-%m')
         ), 0) AS received,
         COALESCE((
           SELECT SUM(CAST(p.net AS DECIMAL(20,4))) FROM payslips p
           WHERE p.period = DATE_FORMAT(m.month_start, '%Y-%m')
         ), 0) AS pay_cost
       FROM months m
       ORDER BY m.month_start`,
    );

    const pendingMoney = await query(
      `SELECT
         (SELECT COUNT(*)::int FROM advances WHERE status IN ('requested','hr_approved')) AS pending_advances,
         (SELECT COUNT(*)::int FROM expense_claims WHERE status IN ('requested','submitted','manager_approved')) AS pending_expenses`,
    );

    res.json({
      totals: {
        billed: moneyText(billedTotal),
        received: moneyText(paidTotal),
        openAr: moneyText(openArTotal),
        advancesOpen: moneyText(advancesTotal),
        payOut: moneyText(payOutTotal),
        pendingAdvances: pendingMoney.rows[0]?.pending_advances || 0,
        pendingExpenses: pendingMoney.rows[0]?.pending_expenses || 0,
      },
      series: seriesResult.rows.map((row) => ({
        period: row.period,
        billed: Number(row.billed || 0),
        received: Number(row.received || 0),
        payCost: Number(row.pay_cost || 0),
      })),
      clients: clients.rows.map((row) => ({
        id: row.id,
        legalName: row.legal_name,
        suppliedHeadcount: row.headcount,
        lockedHours: Number(Number(row.locked_hours || 0).toFixed(2)),
        billed: moneyText(row.billed),
        paid: moneyText(row.paid),
        openAr: moneyText(row.open_ar),
      })),
      workers: workers.rows.map((row) => ({
        id: row.id,
        name: row.name,
        relationship: row.relationship || '',
        paidNet: moneyText(row.paid_net),
        advancesOpen: moneyText(row.advances_open),
        deductionsActive: moneyText(row.deductions_active),
        currentPlacements: row.current_placements,
      })),
    });
  });

  app.get('/api/accounts/clients/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You cannot open accounts.');
    const client = await query(`SELECT * FROM clients WHERE id = $1`, [req.params.id]);
    if (!client.rowCount) throw new HttpError(404, 'That client was not found.');
    const placements = await query(
      `SELECT p.*, w.name AS worker_name, s.name AS site_name
       FROM placements p
       JOIN workers w ON w.id = p.worker_id
       LEFT JOIN sites s ON s.id = p.site_id
       WHERE p.client_id = $1
       ORDER BY p.status, w.name`,
      [req.params.id],
    );
    const invoices = await query(
      `SELECT * FROM invoices WHERE client_id = $1 ORDER BY created_at DESC`,
      [req.params.id],
    );
    const ledger = await buildClientLedger(client.rows[0].id);
    res.json({
      client: { id: client.rows[0].id, legalName: client.rows[0].legal_name },
      ledger,
      placements: placements.rows.map((row) => ({
        id: row.id,
        workerName: row.worker_name,
        siteName: row.site_name || '',
        status: row.status,
        start: row.start || row.start_date || '',
        end: row.end || row.end_date || '',
      })),
      invoices: invoices.rows.map(publicInvoice),
    });
  });

  app.get('/api/accounts/workers/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.workerEditPay && !req.user.caps.workerRead) {
      throw new HttpError(403, 'You cannot open worker accounts.');
    }
    const worker = await query(`SELECT id, name FROM workers WHERE id = $1`, [req.params.id]);
    if (!worker.rowCount) throw new HttpError(404, 'That worker was not found.');
    const slips = await query(
      `SELECT * FROM payslips WHERE worker_id = $1 ORDER BY period DESC`,
      [req.params.id],
    );
    const advances = await query(
      `SELECT * FROM advances WHERE worker_id = $1 ORDER BY created_at DESC`,
      [req.params.id],
    );
    const deductions = await query(
      `SELECT * FROM deductions WHERE worker_id = $1 ORDER BY created_at DESC`,
      [req.params.id],
    );
    const placements = await query(
      `SELECT p.*, c.legal_name AS client_name, s.name AS site_name
       FROM placements p
       LEFT JOIN clients c ON c.id = p.client_id
       LEFT JOIN sites s ON s.id = p.site_id
       WHERE p.worker_id = $1
       ORDER BY p.id DESC`,
      [req.params.id],
    );
    const fullWorker = await query('SELECT * FROM workers WHERE id = $1', [req.params.id]);
    const pay = fullWorker.rows[0]?.pay || {};
    const period = new Date().toISOString().slice(0, 7);
    if (money(pay.basic) > 0) {
      await ensureProfileAccrual(mapWorker(fullWorker.rows[0]), period, req.user.id);
    }
    const ledger = await buildWorkerLedger(worker.rows[0].id);
    res.json({
      worker: {
        id: worker.rows[0].id,
        name: worker.rows[0].name,
        payBasis: pay.payBasis || '',
        basic: pay.basic || '',
        hasProfilePay: money(pay.basic) > 0,
      },
      ledger,
      payslips: slips.rows.map((row) => ({
        id: row.id, period: row.period, net: row.net, gross: row.gross, status: row.status,
      })),
      advances: advances.rows.map(publicAdvance),
      deductions: deductions.rows.map(publicDeduction),
      placements: placements.rows.map((row) => ({
        id: row.id,
        clientName: row.client_name || row.client || '',
        siteName: row.site_name || row.site || '',
        status: row.status,
      })),
    });
  });

  // --- Job orders ---
  async function nextJoContractReference() {
    const year = new Date().getFullYear();
    const prefix = `CTR-${year}-`;
    const found = await query(
      `SELECT reference FROM contracts WHERE reference LIKE $1 ORDER BY reference DESC LIMIT 1`,
      [`${prefix}%`],
    );
    let seq = 1;
    if (found.rowCount) {
      const tail = String(found.rows[0].reference || '').slice(prefix.length);
      const n = Number(tail);
      if (Number.isFinite(n)) seq = n + 1;
    }
    return `${prefix}${String(seq).padStart(4, '0')}`;
  }

  function publicJobOrder(row) {
    const dayCount = Math.max(1, Number(row.day_count || 1));
    const startDate = row.start_date || '';
    const endDate = startDate ? addDays(startDate, dayCount - 1) : '';
    return {
      id: row.id,
      ref: `JO-${String(row.id).padStart(5, '0')}`,
      clientId: row.client_id,
      clientName: row.client_name || '',
      contractId: row.contract_id,
      contractReference: row.contract_reference || '',
      contractStatus: row.contract_status || '',
      siteId: row.site_id,
      siteName: row.site_name || '',
      trade: row.trade,
      headcount: row.headcount,
      dayCount,
      clientBillAmount: row.client_bill_amount || '',
      billingStatus: row.billing_status || 'unbilled',
      startDate,
      endDate,
      status: row.status,
      requestRef: row.request_ref,
      clientRequestRef: row.client_request_ref || row.request_ref || '',
      notes: row.notes || '',
      workersSupplied: Number(row.workers_supplied || 0),
      createdAt: row.created_at,
    };
  }

  const JOB_ORDER_LIST_SQL = `SELECT j.*, c.legal_name AS client_name, s.name AS site_name,
         ct.reference AS contract_reference, ct.status AS contract_status,
         (SELECT COUNT(DISTINCT rs.worker_id)::int FROM roster_shifts rs
          WHERE rs.job_order_id = j.id AND rs.worker_id IS NOT NULL) AS workers_supplied
       FROM job_orders j
       JOIN clients c ON c.id = j.client_id
       LEFT JOIN sites s ON s.id = j.site_id
       LEFT JOIN contracts ct ON ct.id = j.contract_id`;

  app.get('/api/job-orders', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You cannot open job orders.');
    const clientId = req.query.clientId ? Number(req.query.clientId) : null;
    const result = clientId
      ? await query(`${JOB_ORDER_LIST_SQL} WHERE j.client_id = $1 ORDER BY j.created_at DESC`, [clientId])
      : await query(`${JOB_ORDER_LIST_SQL} ORDER BY j.created_at DESC`);
    res.json({ orders: result.rows.map(publicJobOrder) });
  });

  app.get('/api/job-orders/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientRead) throw new HttpError(403, 'You cannot open job orders.');
    const found = await query(
      `SELECT j.*, c.legal_name AS client_name, s.name AS site_name,
              ct.reference AS contract_reference, ct.status AS contract_status
       FROM job_orders j
       JOIN clients c ON c.id = j.client_id
       LEFT JOIN sites s ON s.id = j.site_id
       LEFT JOIN contracts ct ON ct.id = j.contract_id
       WHERE j.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That job order was not found.');
    const order = found.rows[0];
    const crew = order.site_id
      ? await query(
        `SELECT ranked.id, ranked.name, ranked.identity, ranked.placement_status
         FROM (
           SELECT w.id, w.name, w.identity, p.status AS placement_status,
                  ROW_NUMBER() OVER (PARTITION BY w.id ORDER BY p.id DESC) AS rn
           FROM placements p
           JOIN workers w ON w.id = p.worker_id
           WHERE p.site_id = $1 AND p.status IN ('current', 'planned')
         ) ranked
         WHERE ranked.rn = 1
         ORDER BY ranked.id`,
        [order.site_id],
      )
      : { rows: [] };
    const dayCount = Math.max(1, Number(order.day_count || 1));
    const endDate = order.start_date ? addDays(order.start_date, dayCount - 1) : '';
    const shifts = order.site_id && order.start_date
      ? await query(
        `SELECT rs.id, rs.work_date, rs.start_time, rs.end_time, rs.worker_id, rs.pay_amount,
                rs.assignment_status, rs.job_order_id, w.name AS worker_name
         FROM roster_shifts rs
         LEFT JOIN workers w ON w.id = rs.worker_id
         WHERE rs.job_order_id = $1
            OR (rs.job_order_id IS NULL AND rs.site_id = $2 AND rs.work_date >= $3 AND rs.work_date <= $4
                AND rs.notes LIKE $5)
         ORDER BY rs.work_date, rs.start_time, rs.id`,
        [order.id, order.site_id, order.start_date, endDate || order.start_date, `%Job order #${order.id}%`],
      )
      : { rows: [] };
    const workers = await visibleWorkerRows(req.user, { light: true, withSteps: true });
    const readyWorkers = workers.filter((row) => {
      const ready = (readinessOf || readinessOfFn)(row);
      return ready.status === 'ready' && readyAllowed(row);
    });
    res.json({
      order: publicJobOrder(order),
      crew: crew.rows.map((row) => ({
        id: row.id,
        name: row.name,
        trade: row.identity?.trade || '',
        status: row.placement_status,
      })),
      workers: readyWorkers.map((row) => ({
        id: row.id,
        name: row.name,
        trade: row.identity?.trade || '',
        relationship: String(row.identity?.relationship || 'own').toLowerCase() === 'supplied' ? 'supplied' : 'own',
        readiness: 'ready',
      })),
      shifts: shifts.rows.map((row) => ({
        id: row.id,
        workDate: row.work_date,
        startTime: row.start_time,
        endTime: row.end_time,
        workerId: row.worker_id,
        workerName: row.worker_name || '',
        payAmount: row.pay_amount || '',
        assignmentStatus: row.assignment_status || (row.worker_id ? 'pending' : 'open'),
        jobOrderId: row.job_order_id || order.id,
      })),
    });
  });

  app.patch('/api/job-orders/:id', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite && !req.user.caps.roster) {
      throw new HttpError(403, 'You cannot edit job orders.');
    }
    const found = await query(
      `SELECT j.*, c.legal_name AS client_name, s.name AS site_name
       FROM job_orders j
       JOIN clients c ON c.id = j.client_id
       LEFT JOIN sites s ON s.id = j.site_id
       WHERE j.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That job order was not found.');
    const row = found.rows[0];
    const status = req.body.status !== undefined
      ? (['open', 'rostered', 'active', 'closed', 'cancelled'].includes(String(req.body.status))
        ? String(req.body.status)
        : row.status)
      : row.status;
    const updated = await query(
      `UPDATE job_orders SET
         trade = $2, headcount = $3, start_date = $4, site_id = $5, notes = $6, status = $7,
         client_request_ref = $8, request_ref = $8, day_count = $9, client_bill_amount = $10,
         billing_status = $11
       WHERE id = $1
       RETURNING *`,
      [
        row.id,
        req.body.trade !== undefined ? String(req.body.trade || '').trim() : row.trade,
        req.body.headcount !== undefined ? Math.max(1, Number(req.body.headcount || 1)) : row.headcount,
        req.body.startDate !== undefined ? String(req.body.startDate || '').trim() : row.start_date,
        req.body.siteId !== undefined ? (req.body.siteId ? Number(req.body.siteId) : null) : row.site_id,
        req.body.notes !== undefined ? String(req.body.notes || '').trim() : (row.notes || ''),
        status,
        req.body.clientRequestRef !== undefined || req.body.requestRef !== undefined
          ? String(req.body.clientRequestRef || req.body.requestRef || '').trim()
          : (row.client_request_ref || row.request_ref || ''),
        req.body.dayCount !== undefined ? Math.max(1, Number(req.body.dayCount || 1)) : Math.max(1, Number(row.day_count || 1)),
        req.body.clientBillAmount !== undefined
          ? moneyText(req.body.clientBillAmount || 0)
          : (row.client_bill_amount || ''),
        req.body.billingStatus !== undefined
          && ['unbilled', 'billed'].includes(String(req.body.billingStatus))
          ? String(req.body.billingStatus)
          : (row.billing_status || 'unbilled'),
      ],
    );
    const joined = await query(
      `SELECT j.*, c.legal_name AS client_name, s.name AS site_name
       FROM job_orders j
       JOIN clients c ON c.id = j.client_id
       LEFT JOIN sites s ON s.id = j.site_id
       WHERE j.id = $1`,
      [updated.rows[0].id],
    );
    res.json({ order: publicJobOrder(joined.rows[0]) });
  });

  app.post('/api/job-orders/:id/contract', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.contractWrite) throw new HttpError(403, 'You cannot create a contract.');
    const found = await query(
      `SELECT j.*, c.legal_name AS client_name, c.compliance_status, c.owner_name,
              s.name AS site_name, ct.reference AS contract_reference, ct.status AS contract_status
       FROM job_orders j
       JOIN clients c ON c.id = j.client_id
       LEFT JOIN sites s ON s.id = j.site_id
       LEFT JOIN contracts ct ON ct.id = j.contract_id
       WHERE j.id = $1`,
      [req.params.id],
    );
    if (!found.rowCount) throw new HttpError(404, 'That job order was not found.');
    const order = found.rows[0];
    if (order.contract_id) {
      return res.json({
        id: order.contract_id,
        reference: order.contract_reference || '',
        status: order.contract_status || 'draft',
        alreadyLinked: true,
        jobOrderId: order.id,
      });
    }

    const dayCount = Math.max(1, Number(order.day_count || 1));
    const startDate = String(order.start_date || '').trim();
    const endDate = startDate ? addDays(startDate, dayCount - 1) : '';
    const reference = String(req.body.reference || '').trim() || await nextJoContractReference();
    const noteParts = [
      `From ${`JO-${String(order.id).padStart(5, '0')}`}`,
      order.trade ? `Trade: ${order.trade}` : '',
      order.site_name ? `Site: ${order.site_name}` : '',
      order.client_bill_amount ? `Agreed bill: AED ${order.client_bill_amount}` : '',
    ].filter(Boolean);
    const created = await query(
      `INSERT INTO contracts (
         client_id, type, start_date, end_date, timesheet_approval, reference, status, headcount, duration_days,
         primary_site_id, work_location_note, monthly_value, currency, payment_terms_override,
         client_signatory, egbe_signatory, renewal_notice_days
       ) VALUES ($1,'project',$2,$3,false,$4,'draft',$5,$6,$7,$8,$9,'AED','',$10,'',90)
       RETURNING *`,
      [
        order.client_id,
        startDate,
        endDate,
        reference,
        Math.max(1, Number(order.headcount || 1)),
        dayCount,
        order.site_id || null,
        noteParts.join(' · '),
        String(order.client_bill_amount || '').trim(),
        String(order.owner_name || '').trim(),
      ],
    );
    await query(`UPDATE job_orders SET contract_id = $2 WHERE id = $1`, [order.id, created.rows[0].id]);
    if (order.trade) {
      await query(
        `INSERT INTO rate_cards (
           contract_id, trade, effective_from, effective_to,
           bill_normal, bill_ot, bill_night, bill_holiday,
           pay_normal, pay_ot, pay_night, pay_holiday
         ) VALUES ($1,$2,$3,$4,'','','','','','','','')`,
        [created.rows[0].id, order.trade, startDate || new Date().toISOString().slice(0, 10), endDate || ''],
      ).catch(() => {});
    }
    res.status(201).json({
      id: created.rows[0].id,
      reference: created.rows[0].reference,
      status: created.rows[0].status,
      alreadyLinked: false,
      jobOrderId: order.id,
      clientId: order.client_id,
      clientName: order.client_name || '',
      type: created.rows[0].type,
      startDate: created.rows[0].start_date || '',
      endDate: created.rows[0].end_date || '',
      durationDays: Number(created.rows[0].duration_days || 0),
      headcount: Number(created.rows[0].headcount || 0),
      monthlyValue: created.rows[0].monthly_value || '',
      primarySiteId: created.rows[0].primary_site_id || null,
    });
  });

  app.post('/api/job-orders', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite && !req.user.caps.roster) {
      throw new HttpError(403, 'You cannot create job orders.');
    }
    const clientId = Number(req.body.clientId);
    if (!clientId) throw new HttpError(400, 'Choose a client.');
    const contractId = req.body.contractId ? Number(req.body.contractId) : null;
    if (contractId) {
      const contract = await query(
        'SELECT id FROM contracts WHERE id = $1 AND client_id = $2',
        [contractId, clientId],
      );
      if (!contract.rowCount) {
        throw new HttpError(400, 'That contract does not belong to the selected company.');
      }
    }
    const requestRef = String(req.body.requestRef || req.body.clientRequestRef || '').trim();
    const dayCount = Math.max(1, Number(req.body.dayCount || 1));
    const billAmount = req.body.clientBillAmount !== undefined && req.body.clientBillAmount !== ''
      ? moneyText(req.body.clientBillAmount)
      : '';
    const created = await query(
      `INSERT INTO job_orders (
         client_id, contract_id, site_id, trade, headcount, start_date, status,
         request_ref, client_request_ref, notes, created_by, day_count, client_bill_amount, billing_status
       ) VALUES ($1,$2,$3,$4,$5,$6,'open',$7,$7,$8,$9,$10,$11,'unbilled') RETURNING *`,
      [
        clientId,
        contractId,
        req.body.siteId ? Number(req.body.siteId) : null,
        String(req.body.trade || '').trim(),
        Math.max(1, Number(req.body.headcount || 1)),
        String(req.body.startDate || '').trim(),
        requestRef,
        String(req.body.notes || '').trim(),
        req.user.id,
        dayCount,
        billAmount,
      ],
    );
    res.status(201).json(publicJobOrder({
      ...created.rows[0],
      client_name: '',
      site_name: '',
    }));
  });

  app.post('/api/job-orders/:id/roster', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.roster) throw new HttpError(403, 'You cannot roster from a job order.');
    const found = await query(`SELECT * FROM job_orders WHERE id = $1`, [req.params.id]);
    if (!found.rowCount) throw new HttpError(404, 'That job order was not found.');
    const order = found.rows[0];
    if (!order.site_id || !order.start_date) throw new HttpError(400, 'Job order needs a site and start date.');
    const dayCount = Math.max(1, Number(order.day_count || 1));
    const headcount = Math.max(1, Number(order.headcount || 1));
    const mode = String(req.body.mode || '').toLowerCase() === 'different' ? 'different' : 'same';
    const startTime = String(req.body.startTime || '08:00').trim() || '08:00';
    const endTime = String(req.body.endTime || '17:00').trim() || '17:00';
    const dates = Array.from({ length: dayCount }, (_, i) => addDays(order.start_date, i));

    /** @type {{ workDate: string, workerId: number, payPerDay: string }[]} */
    const assignments = [];
    if (mode === 'same') {
      const workers = Array.isArray(req.body.workers) ? req.body.workers : [];
      if (workers.length !== headcount) {
        throw new HttpError(400, `Select exactly ${headcount} worker(s) for this order.`);
      }
      for (const item of workers) {
        const workerId = Number(item.workerId);
        const payPerDay = money(item.payPerDay);
        if (!workerId) throw new HttpError(400, 'Each slot needs a worker.');
        if (payPerDay <= 0) throw new HttpError(400, 'Enter pay per day for each worker.');
        for (const workDate of dates) {
          assignments.push({ workDate, workerId, payPerDay: moneyText(payPerDay) });
        }
      }
    } else {
      const days = Array.isArray(req.body.days) ? req.body.days : [];
      if (days.length !== dayCount) {
        throw new HttpError(400, `Provide crew for all ${dayCount} day(s).`);
      }
      for (const day of days) {
        const workDate = String(day.date || '').trim();
        if (!dates.includes(workDate)) throw new HttpError(400, `Unexpected date ${workDate}.`);
        const workers = Array.isArray(day.workers) ? day.workers : [];
        if (workers.length !== headcount) {
          throw new HttpError(400, `Select ${headcount} worker(s) for ${workDate}.`);
        }
        for (const item of workers) {
          const workerId = Number(item.workerId);
          const payPerDay = money(item.payPerDay);
          if (!workerId) throw new HttpError(400, `Each slot on ${workDate} needs a worker.`);
          if (payPerDay <= 0) throw new HttpError(400, `Enter pay per day for workers on ${workDate}.`);
          assignments.push({ workDate, workerId, payPerDay: moneyText(payPerDay) });
        }
      }
    }

    const created = [];
    const notified = new Set();
    for (const item of assignments) {
      const foundWorker = await query('SELECT * FROM workers WHERE id = $1', [item.workerId]);
      if (!foundWorker.rowCount) throw new HttpError(400, `Worker #${item.workerId} was not found.`);
      const mapped = mapWorker(foundWorker.rows[0]);
      // Steps may be empty on light map — reload steps via onboarding table if present on worker object.
      const steps = await query(
        `SELECT step_key, done FROM onboarding_steps WHERE worker_id = $1`,
        [item.workerId],
      );
      mapped.steps = steps.rows.map((row) => ({ key: row.step_key, done: row.done }));
      const deploy = (readinessOf || readinessOfFn)(mapped);
      if (deploy.status !== 'ready' || !readyAllowed(mapped)) {
        throw new HttpError(400, `${mapped.name || `Worker #${item.workerId}`} is not ready to deploy.`);
      }
      const shift = await query(
        `INSERT INTO roster_shifts (
           site_id, work_date, start_time, end_time, worker_id, notes, created_by,
           job_order_id, pay_amount, assignment_status, reject_reason
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending','') RETURNING id`,
        [
          order.site_id, item.workDate, startTime, endTime, item.workerId,
          `Job order #${order.id}`, req.user.id, order.id, item.payPerDay,
        ],
      );
      created.push({
        workerId: item.workerId,
        workDate: item.workDate,
        payAmount: item.payPerDay,
        shiftId: shift.rows[0].id,
      });
      if (!notified.has(item.workerId)) {
        notified.add(item.workerId);
        notifyWorkerUsers(item.workerId, {
          title: 'Shift assigned — accept needed',
          body: `Job order #${order.id}: review and accept your shift(s).`,
          link: '/me/shifts',
          kind: 'roster',
        }).catch(() => {});
      }
    }
    await query(`UPDATE job_orders SET status = 'rostered' WHERE id = $1`, [order.id]);
    res.json({ mode, assigned: created, pendingApproval: true });
  });

  app.post('/api/invoices/from-job-orders', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.clientWrite) {
      throw new HttpError(403, 'You cannot generate invoices.');
    }
    const clientId = Number(req.body.clientId);
    if (!clientId) throw new HttpError(400, 'Choose a client.');
    const client = await query(`SELECT * FROM clients WHERE id = $1`, [clientId]);
    if (!client.rowCount) throw new HttpError(404, 'That client was not found.');
    await assertClientBillable(client.rows[0], 0, req.user);

    let ids = Array.isArray(req.body.jobOrderIds)
      ? req.body.jobOrderIds.map(Number).filter(Boolean)
      : [];
    const orders = ids.length
      ? await query(
        `SELECT * FROM job_orders WHERE client_id = $1 AND id IN (${inPlaceholders(ids.length, 2)}) ORDER BY id`,
        [clientId, ...ids],
      )
      : await query(
        `SELECT * FROM job_orders
         WHERE client_id = $1 AND COALESCE(billing_status, 'unbilled') = 'unbilled'
           AND status IN ('open','rostered','active','closed','filled')
         ORDER BY id`,
        [clientId],
      );
    if (!orders.rowCount) throw new HttpError(400, 'No unbilled job orders to invoice.');

    const lines = [];
    for (const order of orders.rows) {
      const amount = money(order.client_bill_amount);
      if (amount <= 0) {
        throw new HttpError(400, `Job order #${order.id} needs a client bill amount before invoicing.`);
      }
      const sourceKey = `jo-bill:${order.id}`;
      const used = await query(`SELECT id FROM invoice_lines WHERE source_key = $1 LIMIT 1`, [sourceKey]);
      if (used.rowCount) continue;
      const workers = await query(
        `SELECT COUNT(DISTINCT worker_id)::int AS count FROM roster_shifts
         WHERE job_order_id = $1 AND worker_id IS NOT NULL`,
        [order.id],
      );
      const workerCount = Number(workers.rows[0].count || 0);
      if (workerCount <= 0) {
        throw new HttpError(
          400,
          `Job order #${order.id} has no workers assigned. Assign workers before invoicing.`,
        );
      }
      const dayCount = Math.max(1, Number(order.day_count || 1));
      const workDate = String(order.work_date || order.start_date || '').slice(0, 10);
      lines.push({
        jobOrderId: order.id,
        sourceKey,
        description: `JO#${order.id} · ${order.trade || 'Manpower'} · ${workDate || `${dayCount} day(s)`}`,
        hours: dayCount,
        billRate: moneyText(amount),
        amount: moneyText(amount),
        payCost: '0.00',
      });
    }
    if (!lines.length) throw new HttpError(400, 'Those job orders are already invoiced.');

    const subtotal = lines.reduce((sum, line) => sum + money(line.amount), 0);
    await assertClientBillable(client.rows[0], subtotal, req.user);
    const settings = await getSettings();
    const vatRate = Number(settings.vatPercent || 5) / 100;
    const vat = Math.round(subtotal * vatRate * 100) / 100;
    const total = Math.round((subtotal + vat) * 100) / 100;
    const typedNumber = String(req.body.number || '').trim();
    if (typedNumber) await assertInvoiceNumberFree(typedNumber);
    const number = typedNumber || await nextInvoiceNumber();
    const joPeriod = monthBounds(req.body.period).month;
    const created = await query(
      `INSERT INTO invoices (client_id, number, status, subtotal, vat, total, paid_total, notes, period, created_by, issued_at, finalized_by)
       VALUES ($1,$2,'final',$3,$4,$5,'0',$6,$7,$8,now(),$8) RETURNING *`,
      [
        clientId, number, moneyText(subtotal), moneyText(vat), moneyText(total),
        String(req.body.notes || 'Job order billing').trim(), joPeriod, req.user.id,
      ],
    );
    for (const line of lines) {
      await query(
        `INSERT INTO invoice_lines (
           invoice_id, timesheet_line_id, description, hours, bill_rate, amount, pay_cost, job_order_id, source_key
         ) VALUES ($1,NULL,$2,$3,$4,$5,$6,$7,$8)`,
        [
          created.rows[0].id, line.description, line.hours, line.billRate, line.amount, line.payCost,
          line.jobOrderId, line.sourceKey,
        ],
      );
      await query(
        `UPDATE job_orders SET billing_status = 'billed' WHERE id = $1`,
        [line.jobOrderId],
      );
      await postLedgerEntry({
        partyType: 'client',
        partyId: clientId,
        kind: 'job_order_bill',
        direction: 'debit',
        amount: line.amount,
        refType: 'job_order',
        refId: line.jobOrderId,
        note: `${line.description} · ${number}`,
        createdBy: req.user.id,
        upsert: true,
      });
    }
    res.status(201).json(publicInvoice({
      ...created.rows[0],
      client_name: client.rows[0].legal_name,
    }));
  });

  // --- Client portal ---
  app.get('/api/client/home', async (req, res) => {
    if (!req.user || req.user.portal !== 'client') throw new HttpError(401, 'Client sign-in required.');
    const clientId = req.user.clientId;
    if (!clientId) throw new HttpError(403, 'No company is linked to this login.');
    const invoices = await query(
      `SELECT i.*, c.legal_name AS client_name FROM invoices i
       JOIN clients c ON c.id = i.client_id WHERE i.client_id = $1 ORDER BY i.created_at DESC`,
      [clientId],
    );
    const timesheets = await query(
      `SELECT COUNT(*)::int AS count FROM timesheet_lines
       WHERE client_id = $1 AND status = 'locked'`,
      [clientId],
    );
    res.json({
      clientId,
      invoiceCount: invoices.rowCount,
      lockedTimesheets: timesheets.rows[0].count,
      openBalance: moneyText(invoices.rows.reduce((sum, row) => sum + money(row.total) - money(row.paid_total), 0)),
    });
  });

  app.get('/api/client/invoices', async (req, res) => {
    if (!req.user || req.user.portal !== 'client') throw new HttpError(401, 'Client sign-in required.');
    const clientId = req.user.clientId;
    const result = await query(
      `SELECT i.*, c.legal_name AS client_name FROM invoices i
       JOIN clients c ON c.id = i.client_id
       WHERE i.client_id = $1 AND i.status IN ('final','draft')
       ORDER BY i.created_at DESC`,
      [clientId],
    );
    res.json({ invoices: result.rows.map(publicInvoice) });
  });

  app.get('/api/client/timesheets', async (req, res) => {
    if (!req.user || req.user.portal !== 'client') throw new HttpError(401, 'Client sign-in required.');
    const clientId = req.user.clientId;
    const result = await query(
      `SELECT t.*, w.name AS worker_name, s.name AS site_name
       FROM timesheet_lines t
       JOIN workers w ON w.id = t.worker_id
       JOIN sites s ON s.id = t.site_id
       WHERE t.client_id = $1 AND t.status IN ('approved','locked')
       ORDER BY t.work_date DESC LIMIT 200`,
      [clientId],
    );
    res.json({
      timesheets: result.rows.map((row) => ({
        id: row.id,
        workerName: row.worker_name,
        siteName: row.site_name,
        workDate: row.work_date,
        normalHours: row.normal_hours,
        otHours: row.ot_hours,
        billRate: row.bill_rate,
        status: row.status,
        clientApproved: Boolean(row.client_approved),
      })),
    });
  });

  app.post('/api/client/timesheets/:id/approve', async (req, res) => {
    if (!req.user || req.user.portal !== 'client') throw new HttpError(401, 'Client sign-in required.');
    const found = await query(`SELECT * FROM timesheet_lines WHERE id = $1`, [req.params.id]);
    if (!found.rowCount || found.rows[0].client_id !== req.user.clientId) {
      throw new HttpError(404, 'That timesheet was not found.');
    }
    await query(`UPDATE timesheet_lines SET client_approved = true WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  });

  app.get('/api/audit', async (req, res) => {
    requirePortal(req.user);
    if (!req.user.caps.staffManage) {
      throw new HttpError(403, 'You cannot open the audit log.');
    }
    const clauses = [];
    const params = [];
    const action = String(req.query.action || '').trim();
    const entityType = String(req.query.entityType || '').trim();
    const actor = String(req.query.actor || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    if (action) {
      params.push(`%${action}%`);
      clauses.push(`a.action LIKE $${params.length}`);
    }
    if (entityType) {
      params.push(entityType);
      clauses.push(`a.entity_type = $${params.length}`);
    }
    if (actor) {
      params.push(`%${actor}%`);
      clauses.push(`COALESCE(u.name, '') LIKE $${params.length}`);
    }
    if (from) {
      params.push(from);
      clauses.push(`a.created_at::date >= $${params.length}::date`);
    }
    if (to) {
      params.push(to);
      clauses.push(`a.created_at::date <= $${params.length}::date`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(Math.min(500, Math.max(1, Number(req.query.limit) || 200)));
    const result = await query(
      `SELECT a.*, u.name AS actor_name FROM audit_log a
       LEFT JOIN users u ON u.id = a.actor_id
       ${where}
       ORDER BY a.created_at DESC LIMIT $${params.length}`,
      params,
    );
    res.json({
      entries: result.rows.map((row) => ({
        id: row.id,
        actorId: row.actor_id,
        actorName: row.actor_name || '',
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        before: row.before_data,
        after: row.after_data,
        createdAt: row.created_at,
      })),
    });
  });

  // silence unused if needed
  void isScoped;
  void siteAllowed;
  void requireWorker;
}
