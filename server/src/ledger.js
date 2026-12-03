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
  // Keyed rows are always idempotent — avoids ledger_entries_ref_unique races.
  const keyed = Boolean(refTypeKey && refIdKey);
  const shouldReplace = keyed || upsert;

  async function clearKeyed() {
    if (!keyed) return;
    await query(
      `DELETE FROM ledger_entries
       WHERE party_type = $1 AND party_id = $2 AND kind = $3 AND ref_type = $4 AND ref_id = $5`,
      [partyType, partyId, kind, refTypeKey, refIdKey],
    );
  }

  async function insertRow() {
    const balanceBefore = await partyBalance(partyType, partyId);
    const signed = partyType === 'client'
      ? (direction === 'debit' ? amt : -amt)
      : (direction === 'credit' ? amt : -amt);
    const balanceAfter = balanceBefore + signed;
    const inserted = await query(
      `INSERT INTO ledger_entries
        (party_type, party_id, entry_date, kind, direction, amount, balance_after,
         ref_type, ref_id, period, note, created_by)
       VALUES ($1,$2,COALESCE($3::timestamptz, now()),$4,$5,$6,$7,$8,$9,$10,$11,$12)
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

  if (shouldReplace) await clearKeyed();
  try {
    return await insertRow();
  } catch (err) {
    if (err?.code === '23505' && keyed) {
      await clearKeyed();
      return insertRow();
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
  adjustment: 'Adjustment',
};

const MARKABLE_KINDS = new Set(['profile_accrual', 'payslip', 'shift_pay']);

export async function readPartyLedger(partyType, partyId) {
  const result = await query(
    `SELECT * FROM ledger_entries
     WHERE party_type = $1 AND party_id = $2
     ORDER BY entry_date ASC, id ASC`,
    [partyType, partyId],
  );

  const paidPeriods = new Set(
    result.rows
      .filter((row) => row.kind === 'salary_payment' && row.period)
      .map((row) => String(row.period)),
  );
  const paidShiftRefs = new Set(
    result.rows
      .filter((row) => row.kind === 'shift_payment' && row.ref_id)
      .map((row) => String(row.ref_id)),
  );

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
    const isMarkable = partyType === 'worker'
      && row.direction === 'credit'
      && MARKABLE_KINDS.has(row.kind)
      && money(row.amount) > 0;
    let paid = false;
    if (row.kind === 'shift_pay') {
      paid = paidShiftRefs.has(String(row.ref_id || ''));
    } else if (period) {
      paid = paidPeriods.has(String(period));
    }
    return {
      id: row.id,
      date: row.entry_date,
      kind: row.kind,
      label: KIND_LABELS[row.kind] || row.kind,
      amount: moneyText(amt),
      direction: row.direction,
      debit: row.direction === 'debit' ? moneyText(amt) : '',
      credit: row.direction === 'credit' ? moneyText(amt) : '',
      balance: moneyText(balance),
      status: paid ? 'paid' : '',
      note: row.note || '',
      period,
      refType: row.ref_type || '',
      refId: row.ref_id || '',
      canMarkPaid: isMarkable && !paid,
    };
  });

  const entries = [...chronological].reverse();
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

/** Ensure profile accrual exists for a worker/month when basic pay is set. */
export async function ensureProfileAccrual(worker, period, createdBy = null) {
  const basic = money(worker.pay?.basic);
  if (basic <= 0 || !period) return null;
  const allowances = money(worker.pay?.allowHousing)
    + money(worker.pay?.allowTransport)
    + money(worker.pay?.allowFood)
    + money(worker.pay?.allowOther);
  const total = basic + allowances;
  const basis = worker.pay?.payBasis || 'monthly';
  return postLedgerEntry({
    partyType: 'worker',
    partyId: worker.id,
    kind: 'profile_accrual',
    direction: 'credit',
    amount: total,
    refType: 'profile',
    refId: `${worker.id}:${period}`,
    period,
    note: basis === 'monthly' ? `Monthly salary · ${period}` : `Expected ${basis} pay · ${period}`,
    createdBy,
    upsert: true,
  });
}
