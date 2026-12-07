import { useEffect, useMemo, useRef, useState } from 'react';

function formatDate(value) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
  } catch {
    return String(value).slice(0, 10);
  }
}

function toDateInput(value) {
  if (!value) return '';
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  try {
    return new Date(value).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

function formatMoney(value) {
  const n = Number(String(value ?? '').replace(/,/g, ''));
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(2);
}

function signedLabel(row) {
  if (row.signedAmount != null && row.signedAmount !== '') {
    const n = Number(row.signedAmount);
    if (Number.isFinite(n)) {
      return n > 0 ? `+${Math.abs(n).toFixed(2)}` : `-${Math.abs(n).toFixed(2)}`;
    }
    return String(row.signedAmount);
  }
  if (row.direction === 'credit' && row.credit) return `+${row.credit}`;
  if (row.direction === 'debit' && row.debit) return `-${row.debit}`;
  if (row.credit) return `+${row.credit}`;
  if (row.debit) return `-${row.debit}`;
  return '—';
}

function signedClass(row) {
  if (row.direction === 'credit' || (row.credit && !row.debit)) return 'ledger-amt-plus';
  if (row.direction === 'debit' || (row.debit && !row.credit)) return 'ledger-amt-minus';
  const n = Number(row.signedAmount);
  if (Number.isFinite(n) && n > 0) return 'ledger-amt-plus';
  if (Number.isFinite(n) && n < 0) return 'ledger-amt-minus';
  return '';
}

export function LedgerSummary({ summary, extra }) {
  const chips = [
    { key: 'credits', label: 'Credits (+)', value: summary?.creditsSigned || (summary?.credits ? `+${summary.credits}` : '+0.00'), tone: 'plus' },
    { key: 'debits', label: 'Debits (−)', value: summary?.debitsSigned || (summary?.debits ? `-${summary.debits}` : '-0.00'), tone: 'minus' },
    { key: 'balance', label: 'Balance', value: summary?.balance || '0.00', tone: 'balance' },
    ...(extra || []).map((item) => ({ ...item, tone: item.tone || 'balance' })),
  ];
  return (
    <div className="stat-grid ledger-summary-grid" style={{ marginBottom: '0.85rem' }}>
      {chips.map((chip) => (
        <article className="stat-card" key={chip.key} title={chip.hint || undefined}>
          <div className="stat-card-top"><span className="stat-label">{chip.label}</span></div>
          <strong className={`stat-value me-stat-text ${chip.tone === 'plus' ? 'ledger-amt-plus' : chip.tone === 'minus' ? 'ledger-amt-minus' : ''}`}>
            {chip.value}
          </strong>
          {chip.hint ? <small className="stat-hint">{chip.hint}</small> : null}
        </article>
      ))}
    </div>
  );
}

function LedgerEntryModal({
  entry,
  busy,
  canManage,
  onClose,
  onSettle,
  onSave,
  onDelete,
}) {
  const remaining = Number(entry?.remainingAmount ?? entry?.amount ?? 0);
  const canSettle = Boolean(entry?.canSettle || entry?.canMarkPaid);
  const [tab, setTab] = useState(canSettle ? 'pay' : 'edit');
  const [mode, setMode] = useState('partial');
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [draft, setDraft] = useState({
    amount: entry?.amount || '',
    direction: entry?.direction || 'credit',
    note: entry?.note || '',
    period: entry?.period || '',
    date: toDateInput(entry?.date),
    settledAmount: entry?.settledAmount || '0.00',
  });

  useEffect(() => {
    setTab(canSettle ? 'pay' : 'edit');
    setMode('partial');
    setPayAmount('');
    setPayNote('');
    setDraft({
      amount: entry?.amount || '',
      direction: entry?.direction || 'credit',
      note: entry?.note || '',
      period: entry?.period || '',
      date: toDateInput(entry?.date),
      settledAmount: entry?.settledAmount || '0.00',
    });
  }, [entry?.id]);

  if (!entry) return null;

  const payNow = mode === 'full' ? remaining : Number(payAmount || 0);
  const afterPay = Math.max(0, remaining - (Number.isFinite(payNow) ? payNow : 0));

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-card ledger-entry-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Ledger entry"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div className="ledger-modal-title">
            <p className="eyebrow">{entry.label || entry.kind}</p>
            <h2>Ledger entry</h2>
            <p className="hint">{formatDate(entry.date)}{entry.note ? ` · ${entry.note}` : ''}</p>
          </div>
          <button className="button button-quiet" type="button" onClick={onClose}>Close</button>
        </div>

        <div className="ledger-modal-body">
          <div className="filter-tabs ledger-modal-tabs">
            {canSettle ? (
              <button type="button" className={`filter-tab${tab === 'pay' ? ' is-on' : ''}`} onClick={() => setTab('pay')}>
                Pay
              </button>
            ) : null}
            {canManage ? (
              <button type="button" className={`filter-tab${tab === 'edit' ? ' is-on' : ''}`} onClick={() => setTab('edit')}>
                Edit
              </button>
            ) : null}
          </div>

          <div className="ledger-modal-summary">
            <div>
              <span>Amount</span>
              <strong className={signedClass(entry)}>{signedLabel(entry)}</strong>
            </div>
            <div>
              <span>Paid</span>
              <strong>{formatMoney(entry.settledAmount)}</strong>
            </div>
            <div>
              <span>Remaining</span>
              <strong>{formatMoney(remaining)}</strong>
            </div>
          </div>

          {tab === 'pay' && canSettle ? (
            <div className="ledger-modal-form">
              <div className="filter-tabs">
                <button
                  type="button"
                  className={`filter-tab${mode === 'full' ? ' is-on' : ''}`}
                  onClick={() => { setMode('full'); setPayAmount(formatMoney(remaining)); }}
                >
                  Fully paid
                </button>
                <button
                  type="button"
                  className={`filter-tab${mode === 'partial' ? ' is-on' : ''}`}
                  onClick={() => { setMode('partial'); setPayAmount(''); }}
                >
                  Partially paid
                </button>
              </div>

              {mode === 'partial' ? (
                <label className="ledger-field">Amount paid now
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={remaining}
                    value={payAmount}
                    placeholder={`e.g. 40000 of ${formatMoney(remaining)}`}
                    onChange={(e) => setPayAmount(e.target.value)}
                    autoFocus
                  />
                </label>
              ) : (
                <p className="hint">Full remaining of AED {formatMoney(remaining)} will be marked paid.</p>
              )}

              <div className="ledger-pay-preview">
                <div><span>Paying now</span><strong>{formatMoney(payNow)}</strong></div>
                <div><span>Remaining after</span><strong className="ledger-amt-minus">{formatMoney(afterPay)}</strong></div>
              </div>

              <label className="ledger-field">Note (optional)
                <input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Payment reference" />
              </label>

              <div className="form-actions">
                <button
                  className="button"
                  type="button"
                  disabled={busy || !(payNow > 0) || payNow > remaining + 0.009}
                  onClick={() => onSettle({ mode, amount: payNow, note: payNote })}
                >
                  {busy ? 'Saving…' : mode === 'partial' ? 'Record partial payment' : 'Mark fully paid'}
                </button>
              </div>
            </div>
          ) : null}

          {tab === 'edit' && canManage ? (
            <div className="ledger-modal-form">
              <div className="ledger-form-grid">
                <label className="ledger-field">Amount
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={draft.amount}
                    onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                  />
                </label>
                <label className="ledger-field">Type
                  <select
                    value={draft.direction}
                    onChange={(e) => setDraft({ ...draft, direction: e.target.value })}
                  >
                    <option value="credit">Credit (+)</option>
                    <option value="debit">Debit (−)</option>
                  </select>
                </label>
                <label className="ledger-field">Date
                  <input
                    type="date"
                    value={draft.date}
                    onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                  />
                </label>
                <label className="ledger-field">Period
                  <input
                    type="month"
                    value={draft.period}
                    onChange={(e) => setDraft({ ...draft, period: e.target.value })}
                  />
                </label>
                <label className="ledger-field">Already paid
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={draft.settledAmount}
                    onChange={(e) => setDraft({ ...draft, settledAmount: e.target.value })}
                  />
                </label>
                <label className="ledger-field ledger-field-wide">Note
                  <input
                    value={draft.note}
                    onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                    placeholder="Reference / note"
                  />
                </label>
              </div>
              <p className="hint">
                Changing <strong>Already paid</strong> updates related payment lines and remaining
                (e.g. salary 200,000 with paid 50,000 → partial, remaining 150,000).
              </p>
              <div className="form-actions ledger-modal-actions">
                <button
                  className="button"
                  type="button"
                  disabled={busy || !(Number(draft.amount) > 0)}
                  onClick={() => onSave(draft)}
                >
                  {busy ? 'Saving…' : 'Save changes'}
                </button>
                <button
                  className="button button-quiet"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm('Delete this ledger entry? Balances will be recalculated.')) return;
                    onDelete();
                  }}
                >
                  Delete entry
                </button>
              </div>
            </div>
          ) : null}

          {!canSettle && !canManage ? (
            <p className="hint">You can view this line, but you cannot change it.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function LedgerTable({
  entries,
  empty = 'No ledger lines yet.',
  onSettle,
  onSave,
  onDelete,
  settleBusy = false,
  canManage = false,
  summary,
}) {
  const [active, setActive] = useState(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries]);

  const rows = useMemo(() => entries || [], [entries]);

  if (!rows.length) {
    return <div className="empty-card">{empty}</div>;
  }

  return (
    <>
      <div className="table-wrap ledger-table-wrap" ref={wrapRef}>
        <table className="ledger-table ledger-table-simple">
          <thead>
            <tr>
              <th>Date</th>
              <th>What</th>
              <th className="num">Amount</th>
              <th className="num">Remaining</th>
              <th className="num">Balance</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const settleable = row.canSettle || row.canMarkPaid || row.status === 'partial' || row.status === 'paid';
              const remaining = settleable ? formatMoney(row.remainingAmount ?? row.amount) : '—';
              return (
                <tr
                  key={row.id}
                  className={`ledger-row-click${active?.id === row.id ? ' is-selected' : ''}`}
                  onClick={() => setActive(row)}
                  title="Open entry"
                >
                  <td className="ledger-date">{formatDate(row.date)}</td>
                  <td>
                    <div className="ledger-what">
                      <strong>{row.label || row.kind}</strong>
                      {row.status === 'paid' ? <span className="pill">paid</span> : null}
                      {row.status === 'partial' ? <span className="pill pill-warn">partial</span> : null}
                    </div>
                    <div className="hint">{row.note || '—'}{row.period ? ` · ${row.period}` : ''}</div>
                    {row.status === 'partial' ? (
                      <div className="hint">Paid {formatMoney(row.settledAmount)} · left {formatMoney(row.remainingAmount)}</div>
                    ) : null}
                  </td>
                  <td className={`num ledger-amt ${signedClass(row)}`}>
                    <strong>{signedLabel(row)}</strong>
                  </td>
                  <td className="num">
                    {settleable ? (
                      <strong className={Number(row.remainingAmount) > 0.001 ? 'ledger-amt-minus' : ''}>
                        {remaining}
                      </strong>
                    ) : '—'}
                  </td>
                  <td className="num"><strong>{row.balance}</strong></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {summary ? (
        <div className="ledger-totals">
          <div>
            <span>Credits (+)</span>
            <strong className="ledger-amt-plus">{summary.creditsSigned || `+${summary.credits || '0.00'}`}</strong>
          </div>
          <div>
            <span>Debits (−)</span>
            <strong className="ledger-amt-minus">{summary.debitsSigned || `-${summary.debits || '0.00'}`}</strong>
          </div>
          <div>
            <span>Balance</span>
            <strong>{summary.balance || '0.00'}</strong>
          </div>
        </div>
      ) : null}

      {active ? (
        <LedgerEntryModal
          entry={active}
          busy={settleBusy}
          canManage={canManage}
          onClose={() => setActive(null)}
          onSettle={async (payload) => {
            if (!onSettle) return;
            await onSettle(active, payload);
            setActive(null);
          }}
          onSave={async (draft) => {
            if (!onSave) return;
            await onSave(active, draft);
            setActive(null);
          }}
          onDelete={async () => {
            if (!onDelete) return;
            await onDelete(active);
            setActive(null);
          }}
        />
      ) : null}
    </>
  );
}
