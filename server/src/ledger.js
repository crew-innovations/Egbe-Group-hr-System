import { query } from './db.js';
import { money, moneyText } from './settings.js';

/**
 * Sign convention:
 * - Worker: credit = company owes worker (earnings/payouts); debit = worker owes company (recoveries/charges).
 *   Balance = credits − debits (positive = we owe worker).
 * - Client: debit = invoice billed (AR); credit = payment received.
 *   Balance = debits − credits (positive = client owes us).
 */

export async function partyBalance(partyType, partyId) {
  const result = await query(
    `SELECT direction, amount FROM ledger_entries
     WHERE party_type = $1 AND party_id = $2`,
    [partyType, partyId],
  );
  let balance = 0;
  for (const row of result.rows) {
    const amt = money(row.amount);
    if (partyType === 'client') {
      balance += row.direction === 'debit' ? amt : -amt;
    } else {
      balance += row.direction === 'credit' ? amt : -amt;
    }
  }
  return balance;
}

export async function postLedgerEntry({
  partyType,
  partyId,
  kind,
  direction,
  amount,
  refType = '',
  refId = '',
  period = '',
  note = '',
  createdBy = null,
  entryDate = null,
  upsert = false,
}) {
  const amt = money(amount);
  if (amt <= 0 || !partyType || !partyId || !kind || !['debit', 'credit'].includes(direction)) {
    return null;
  }

  const refTypeKey = refType || '';
  const refIdKey = refId != null && refId !== '' ? String(refId) : '';
  // Keyed rows are idempotent — UPDATE in place so ids / settled_amount stay stable.
  const keyed = Boolean(refTypeKey && refIdKey);

  async function insertRow() {
    const balanceBefore = await partyBalance(partyType, partyId);
    const signed = partyType === 'client'
      ? (direction === 'debit' ? amt : -amt)
      : (direction === 'credit' ? amt : -amt);
    const balanceAfter = balanceBefore + signed;
    const inserted = await query(
      `INSERT INTO ledger_entries
        (party_type, party_id, entry_date, kind, direction, amount, balance_after,
         ref_type, ref_id, period, note, created_by, settled_amount)
       VALUES ($1,$2,COALESCE($3::timestamptz, now()),$4,$5,$6,$7,$8,$9,$10,$11,$12,'0')
       RETURNING *`,
      [
        partyType,
        partyId,
        entryDate,
        kind,
        direction,
        moneyText(amt),
        moneyText(balanceAfter),
        refTypeKey,
        refIdKey,
        period || '',
        note || '',
        createdBy,
      ],
    );
    return inserted.rows[0];
  }

  if (keyed) {
    const existing = await query(
      `SELECT * FROM ledger_entries
       WHERE party_type = $1 AND party_id = $2 AND kind = $3 AND ref_type = $4 AND ref_id = $5
       ORDER BY id DESC LIMIT 1`,
      [partyType, partyId, kind, refTypeKey, refIdKey],
    );
    if (existing.rowCount) {
      const row = existing.rows[0];
      const settled = Math.min(amt, Math.max(0, money(row.settled_amount)));
      const updated = await query(
        `UPDATE ledger_entries SET
           direction = $2,
           amount = $3,
           settled_amount = $4,
           period = CASE WHEN $5 <> '' THEN $5 ELSE period END,
           note = CASE WHEN $6 <> '' THEN $6 ELSE note END,
           entry_date = COALESCE($7::timestamptz, entry_date),
           created_by = COALESCE($8, created_by)
         WHERE id = $1
         RETURNING *`,
        [
          row.id,
          direction,
          moneyText(amt),
          moneyText(settled),
          period || '',
          note || '',
          entryDate,
          createdBy,
        ],
      );
      return updated.rows[0];
    }
  }

  try {
    return await insertRow();
  } catch (err) {
    if (err?.code === '23505' && keyed) {
      const again = await query(
        `SELECT id FROM ledger_entries
         WHERE party_type = $1 AND party_id = $2 AND kind = $3 AND ref_type = $4 AND ref_id = $5
         ORDER BY id DESC LIMIT 1`,
        [partyType, partyId, kind, refTypeKey, refIdKey],
      );
      if (again.rowCount) {
        return postLedgerEntry({
          partyType, partyId, kind, direction, amount, refType, refId, period, note, createdBy, entryDate, upsert,
        });
      }
    }
    // Legacy upsert path for non-keyed callers that still pass upsert:true
    if (upsert && !keyed) {
      throw err;
    }
    throw err;
  }
}

export async function removeLedgerRef(partyType, partyId, kind, refType, refId) {
  await query(
    `DELETE FROM ledger_entries
     WHERE party_type = $1 AND party_id = $2 AND kind = $3 AND ref_type = $4 AND ref_id = $5`,
    [partyType, partyId, kind, refType, String(refId)],
  );
}

const KIND_LABELS = {
  profile_accrual: 'Monthly salary',
  shift_pay: 'Shift pay',
  shift_payment: 'Shift paid out',
  advance: 'Advance',
  advance_request: 'Advance requested',
  advance_repayment: 'Advance recovery',
  loan: 'Loan',
  unpaid_leave: 'Unpaid leave',
  absence: 'Absence charge',
  deduction: 'Deduction',
  payslip: 'Payslip',
  payslip_recovery: 'Advance recovery (payslip)',
  salary_payment: 'Salary paid',
  expense: 'Expense paid',
  invoice: 'Invoice billed',
  job_order_bill: 'Job order billed',
  invoice_payment: 'Payment received',
  ledger_settlement: 'Payment / settlement',
  adjustment: 'Adjustment',
};

const WORKER_SETTLE_KINDS = new Set(['profile_accrual', 'payslip', 'shift_pay', 'expense']);
const CLIENT_SETTLE_KINDS = new Set(['invoice', 'job_order_bill']);

export async function readPartyLedger(partyType, partyId) {
  const result = await query(
    `SELECT * FROM ledger_entries
     WHERE party_type = $1 AND party_id = $2
     ORDER BY entry_date ASC, id ASC`,
    [partyType, partyId],
  );

  // Shift / salary payment amounts (supports partial — use paid amount, never "any payment = full").
  const shiftPaidByRef = new Map();
  const salaryPaidByPeriod = new Map();
  const settlementPaidByAccrual = new Map();
  for (const row of result.rows) {
    if (row.kind === 'shift_payment' && row.ref_id) {
      const key = String(row.ref_id);
      shiftPaidByRef.set(key, (shiftPaidByRef.get(key) || 0) + money(row.amount));
    }
    if (row.kind === 'salary_payment' && row.period) {
      const key = String(row.period);
      salaryPaidByPeriod.set(key, (salaryPaidByPeriod.get(key) || 0) + money(row.amount));
    }
    if (row.kind === 'ledger_settlement' && row.ref_type === 'ledger_entry_pay' && row.ref_id) {
      const parentId = String(row.ref_id).split('-')[0];
      if (parentId) {
        settlementPaidByAccrual.set(
          parentId,
          (settlementPaidByAccrual.get(parentId) || 0) + money(row.amount),
        );
      }
    }
  }

  // Recompute running balance chronologically for display accuracy
  let balance = 0;
  const chronological = result.rows.map((row) => {
    const amt = money(row.amount);
    if (partyType === 'client') {
      balance += row.direction === 'debit' ? amt : -amt;
    } else {
      balance += row.direction === 'credit' ? amt : -amt;
    }
    const period = row.period || '';
    let settled = money(row.settled_amount);
    if (row.kind === 'shift_pay' && row.ref_id) {
      const paidOnShift = shiftPaidByRef.get(String(row.ref_id)) || 0;
      settled = Math.max(settled, Math.min(amt, paidOnShift));
    } else if (row.kind === 'profile_accrual' || row.kind === 'payslip') {
      const fromSettlements = settlementPaidByAccrual.get(String(row.id)) || 0;
      const fromSalary = period ? (salaryPaidByPeriod.get(String(period)) || 0) : 0;
      settled = Math.max(settled, Math.min(amt, fromSettlements), Math.min(amt, fromSalary));
    }
    settled = Math.min(amt, Math.max(0, settled));
    const remaining = Math.max(0, amt - settled);
    const canSettle = partyType === 'worker'
      ? (row.direction === 'credit' && WORKER_SETTLE_KINDS.has(row.kind) && remaining > 0.001)
      : (row.direction === 'debit' && CLIENT_SETTLE_KINDS.has(row.kind) && remaining > 0.001);
    const paid = remaining <= 0.001 && amt > 0 && (
      WORKER_SETTLE_KINDS.has(row.kind) || CLIENT_SETTLE_KINDS.has(row.kind)
    );
    return {
      id: row.id,
      date: row.entry_date,
      kind: row.kind,
      label: KIND_LABELS[row.kind] || row.kind,
      amount: moneyText(amt),
      direction: row.direction,
      signedAmount: row.direction === 'credit' ? moneyText(amt) : moneyText(-amt),
      debit: row.direction === 'debit' ? moneyText(amt) : '',
      credit: row.direction === 'credit' ? moneyText(amt) : '',
      balance: moneyText(balance),
      status: paid ? 'paid' : (settled > 0.001 ? 'partial' : ''),
      settledAmount: moneyText(settled),
      remainingAmount: moneyText(remaining),
      note: row.note || '',
      period,
      refType: row.ref_type || '',
      refId: row.ref_id || '',
      canMarkPaid: canSettle,
      canSettle,
    };
  });

  // Oldest on top → newest below (chronological)
  const entries = chronological;
  const credits = chronological
    .filter((e) => e.direction === 'credit')
    .reduce((s, e) => s + money(e.amount), 0);
  const debits = chronological
    .filter((e) => e.direction === 'debit')
    .reduce((s, e) => s + money(e.amount), 0);

  return {
    summary: {
      credits: moneyText(credits),
      debits: moneyText(debits),
      creditsSigned: `+${moneyText(credits)}`,
      debitsSigned: `-${moneyText(debits)}`,
      balance: moneyText(balance),
      // Legacy aliases for MePay / Money screens
      paidOut: moneyText(partyType === 'worker' ? credits : debits),
      recovered: moneyText(partyType === 'worker' ? debits : credits),
      outstanding: moneyText(Math.max(0, balance)),
      pending: '0',
    },
    entries,
  };
}

/** Ensure profile accrual exists for a worker/month when basic pay is set.
 *  Profile allowances are NOT accrued here — they post only after an approved claim.
 */
export async function ensureProfileAccrual(worker, period, createdBy = null) {
  const basic = money(worker.pay?.basic);
  if (basic <= 0 || !period) return null;
  const basis = worker.pay?.payBasis || 'monthly';
  return postLedgerEntry({
    partyType: 'worker',
    partyId: worker.id,
    kind: 'profile_accrual',
    direction: 'credit',
    amount: basic,
    refType: 'profile',
    refId: `${worker.id}:${period}`,
    period,
    note: basis === 'monthly' ? `Basic salary · ${period}` : `Expected ${basis} basic · ${period}`,
    createdBy,
    upsert: true,
  });
}
