function formatDate(value) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
  } catch {
    return String(value).slice(0, 10);
  }
}

export function LedgerSummary({ summary, extra }) {
  const chips = [
    { key: 'credits', label: 'Credits', value: summary?.credits || '0.00' },
    { key: 'debits', label: 'Debits', value: summary?.debits || '0.00' },
    { key: 'balance', label: 'Balance', value: summary?.balance || '0.00' },
    ...(extra || []),
  ];
  return (
    <div className="stat-grid" style={{ marginBottom: '0.85rem' }}>
      {chips.map((chip) => (
        <article className="stat-card" key={chip.key}>
          <div className="stat-card-top"><span className="stat-label">{chip.label}</span></div>
          <strong className="stat-value me-stat-text">{chip.value}</strong>
        </article>
      ))}
    </div>
  );
}

export function LedgerTable({
  entries,
  empty = 'No ledger lines yet.',
  onMarkPaid,
  markPaidBusyId,
  showActions = false,
}) {
  if (!entries?.length) {
    return <div className="empty-card">{empty}</div>;
  }
  const withActions = showActions || typeof onMarkPaid === 'function';
  return (
    <div className="table-wrap ledger-table-wrap">
      <table className="ledger-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Type</th>
            <th>Reference / note</th>
            <th className="num">Credit</th>
            <th className="num">Debit</th>
            <th className="num">Balance</th>
            {withActions ? <th>Action</th> : null}
          </tr>
        </thead>
        <tbody>
          {entries.map((row) => (
            <tr key={row.id}>
              <td>{formatDate(row.date)}</td>
              <td>
                <span className="pill">{row.label || row.kind}</span>
                {row.status === 'paid' ? <span className="pill" style={{ marginLeft: '0.35rem' }}>paid</span> : null}
              </td>
              <td>
                {row.note || '—'}
                {row.period ? <div className="hint">{row.period}</div> : null}
              </td>
              <td className="num">{row.credit || '—'}</td>
              <td className="num">{row.debit || '—'}</td>
              <td className="num"><strong>{row.balance}</strong></td>
              {withActions ? (
                <td>
                  {row.canMarkPaid && onMarkPaid ? (
                    <button
                      className="button"
                      type="button"
                      disabled={markPaidBusyId === row.id}
                      onClick={() => onMarkPaid(row)}
                    >
                      {markPaidBusyId === row.id ? '…' : 'Mark paid'}
                    </button>
                  ) : row.status === 'paid' ? (
                    <span className="hint">Paid</span>
                  ) : (
                    '—'
                  )}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
