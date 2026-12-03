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

  if (upsert && refType && refId) {
    await query(
      `DELETE FROM ledger_entries
       WHERE party_type = $1 AND party_id = $2 AND kind = $3 AND ref_type = $4 AND ref_id = $5`,
      [partyType, partyId, kind, refType, String(refId)],
    );
  }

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
      refType || '',
      refId != null && refId !== '' ? String(refId) : '',
      period || '',
      note || '',
      createdBy,
    ],
  );
  return inserted.rows[0];
}

export async function removeLedgerRef(partyType, partyId, kind, refType, refId) {
  await query(
    `DELETE FROM ledger_entries
     WHERE party_type = $1 AND party_id = $2 AND kind = $3 AND ref_type = $4 AND ref_id = $5`,
    [partyType, partyId, kind, refType, String(refId)],
  );
}

const KIND_LABELS = {
  profile_accrual: 'Profile pay accrual',
  shift_pay: 'Shift pay owed',
  shift_payment: 'Shift payment',
  advance: 'Advance paid out',
  advance_request: 'Advance requested',
  advance_repayment: 'Advance recovery',
  loan: 'Loan',
  unpaid_leave: 'Unpaid leave charge',
  absence: 'Absence charge',
  deduction: 'Deduction',
  payslip: 'Payslip net',
  payslip_recovery: 'Payslip advance recovery',
  expense: 'Expense reimbursement',
  invoice: 'Invoice billed',
  invoice_payment: 'Invoice payment',
  adjustment: 'Adjustment',
};

export async function readPartyLedger(partyType, partyId) {
  const result = await query(
    `SELECT * FROM ledger_entries
     WHERE party_type = $1 AND party_id = $2
     ORDER BY entry_date ASC, id ASC`,
    [partyType, partyId],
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
      status: '',
      note: row.note || '',
      period: row.period || '',
      refType: row.ref_type || '',
      refId: row.ref_id || '',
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
    note: `Expected ${basis} pay · ${period}`,
    createdBy,
    upsert: true,
  });
}
