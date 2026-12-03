import { useEffect, useState } from 'react';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { useToast } from '../toast';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PageSkeleton } from './Skeleton';

export function MePay() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState({ kind: 'paid', startDate: '', endDate: '', note: '' });
  const [advance, setAdvance] = useState({ kind: 'advance', amount: '', note: '' });
  const [expense, setExpense] = useState({ amount: '', note: '' });
  const [month, setMonth] = useState('');
  const [advances, setAdvances] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [ledger, setLedger] = useState(null);
  const [pdfPreview, setPdfPreview] = useState(null);
  const [tab, setTab] = useState('overview');

  function load(nextMonth = month) {
    api.myPay(nextMonth || undefined).then((payload) => {
      setData(payload);
      setMonth(payload.month);
    }).catch((err) => setError(err.message));
    api.myAdvances().then((payload) => setAdvances(payload.advances || [])).catch(() => setAdvances([]));
    api.myExpenses().then((payload) => setExpenses(payload.expenses || [])).catch(() => setExpenses([]));
    api.myLedger().then(setLedger).catch(() => setLedger(null));
  }

  useEffect(() => { load(); }, []);

  async function requestLeave(event) {
    event.preventDefault();
    setError('');
    try {
      await api.requestLeave(draft);
      toast.success('Leave sent to HR.');
      setDraft({ kind: 'paid', startDate: '', endDate: '', note: '' });
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  if (error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (!data) return <PageSkeleton />;

  const slip = data.payslip;

  return (
    <ListShell
      eyebrow="Pay & leave"
      title="Pay"
      lede="Leave, advances, expenses, and payslip PDFs from office payroll."
      stats={[
        { key: 'allowed', label: 'Paid leave allowed', value: data.leave.paidAllowed, tone: 'green', icon: 'L' },
        { key: 'taken', label: 'Paid taken', value: data.leave.paidTaken, tone: 'gold', icon: 'T' },
        { key: 'unpaid', label: 'Unpaid taken', value: data.leave.unpaidTaken, tone: 'green', icon: 'U' },
        { key: 'net', label: 'This month net', value: slip ? `${slip.net}` : '—', hint: slip ? slip.currency : 'No slip yet', tone: 'gold', icon: 'AED' },
      ]}
      tabs={[
        { value: 'overview', label: 'Overview' },
        { value: 'payslip', label: 'Payslip' },
        { value: 'requests', label: 'Requests' },
        { value: 'leave', label: 'Leave' },
      ]}
      tab={tab}
      onTab={setTab}
      toolbar={(
        <label>Month
          <input
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              load(e.target.value);
            }}
          />
        </label>
      )}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      {tab === 'overview' ? (
        <>
          <SectionCard title="Pay profile">
            {Number(data.pay?.basic || 0) > 0 ? (
              <div className="stat-grid">
                <article className="stat-card">
                  <div className="stat-card-top"><span className="stat-label">Basis</span></div>
                  <strong className="stat-value me-stat-text">{data.pay.payBasis || 'monthly'}</strong>
                </article>
                <article className="stat-card">
                  <div className="stat-card-top"><span className="stat-label">Basic</span></div>
                  <strong className="stat-value me-stat-text">{data.pay.basic} AED</strong>
                </article>
                <article className="stat-card">
                  <div className="stat-card-top"><span className="stat-label">Allowances</span></div>
                  <strong className="stat-value me-stat-text">
                    {[
                      data.pay.allowHousing && `H ${data.pay.allowHousing}`,
                      data.pay.allowTransport && `T ${data.pay.allowTransport}`,
                      data.pay.allowFood && `F ${data.pay.allowFood}`,
                      data.pay.allowOther && `O ${data.pay.allowOther}`,
                    ].filter(Boolean).join(' · ') || 'None'}
                  </strong>
                </article>
              </div>
            ) : (
              <p className="hint">No fixed profile pay set. Earnings come from shifts, timesheets, and payslips.</p>
            )}
          </SectionCard>
          {ledger ? (
            <SectionCard title="Money ledger">
              <div className="stat-grid">
                <article className="stat-card"><div className="stat-card-top"><span className="stat-label">Credits</span></div><strong className="stat-value me-stat-text">{ledger.summary.credits || ledger.summary.paidOut}</strong></article>
                <article className="stat-card"><div className="stat-card-top"><span className="stat-label">Debits</span></div><strong className="stat-value me-stat-text">{ledger.summary.debits || ledger.summary.recovered}</strong></article>
                <article className="stat-card"><div className="stat-card-top"><span className="stat-label">Balance</span></div><strong className="stat-value me-stat-text">{ledger.summary.balance || ledger.summary.outstanding}</strong></article>
                <article className="stat-card"><div className="stat-card-top"><span className="stat-label">Pending advances</span></div><strong className="stat-value me-stat-text">{ledger.summary.pending}</strong></article>
              </div>
              {ledger.entries.length ? (
                <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                  <table>
                    <thead><tr><th>When</th><th>Entry</th><th>Debit</th><th>Credit</th><th>Balance</th></tr></thead>
                    <tbody>
                      {ledger.entries.slice(0, 20).map((row) => (
                        <tr key={row.id}>
                          <td>{row.date ? new Date(row.date).toLocaleDateString() : '—'}</td>
                          <td>{row.label}{row.note ? ` · ${row.note}` : ''}</td>
                          <td>{row.debit || (row.direction === 'debit' ? row.amount : '')}</td>
                          <td>{row.credit || (row.direction === 'credit' ? row.amount : '')}</td>
                          <td>{row.balance || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="hint">No ledger entries yet.</p>}
            </SectionCard>
          ) : null}
        </>
      ) : null}

      {tab === 'payslip' ? (
        <SectionCard title={slip ? `Pay receipt · ${slip.period}` : 'Payslip'} actions={slip ? (
          <>
            <button className="button button-quiet" type="button" onClick={() => setPdfPreview({
              title: `Payslip · ${slip.period}`,
              src: api.payslipPdfUrl(slip.id),
              downloadHref: api.payslipPdfUrl(slip.id, { download: true }),
            })}>Preview PDF</button>
            <a className="button" href={api.payslipPdfUrl(slip.id, { download: true })}>Download</a>
          </>
        ) : null}>
          {!slip ? <div className="empty-card">Receipt not issued yet for this month.</div> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Line</th><th>Amount</th></tr></thead>
                <tbody>
                  {(slip.lines || []).map((line) => (
                    <tr key={line.label}><td>{line.label}</td><td>{line.amount}</td></tr>
                  ))}
                  <tr><td><strong>Net</strong></td><td><strong>{slip.net} {slip.currency}</strong></td></tr>
                </tbody>
              </table>
            </div>
          )}
          {(data.payslips || []).length > 1 ? (
            <div style={{ marginTop: '1rem' }}>
              <h3>Earlier receipts</h3>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Period</th><th>Net</th><th /></tr></thead>
                  <tbody>
                    {data.payslips.filter((row) => row.id !== slip?.id).map((row) => (
                      <tr key={row.id}>
                        <td>{row.period}</td>
                        <td>{row.net} {row.currency}</td>
                        <td className="row-actions">
                          <button className="button button-quiet" type="button" onClick={() => setPdfPreview({
                            title: `Payslip · ${row.period}`,
                            src: api.payslipPdfUrl(row.id),
                            downloadHref: api.payslipPdfUrl(row.id, { download: true }),
                          })}>Preview</button>
                          <a className="button button-quiet" href={api.payslipPdfUrl(row.id, { download: true })}>Download</a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </SectionCard>
      ) : null}

      {tab === 'requests' ? (
        <>
          <SectionCard title="Request advance / loan">
            <form onSubmit={async (event) => {
              event.preventDefault();
              try {
                await api.requestAdvance(advance);
                toast.success(`${advance.kind === 'loan' ? 'Loan' : 'Advance'} requested.`);
                setAdvance({ kind: 'advance', amount: '', note: '' });
                load();
                window.dispatchEvent(new Event('egbe-queues'));
              } catch (err) {
                setError(err.message);
                toast.error(err.message);
              }
            }}>
              <div className="grid">
                <label>Type
                  <select value={advance.kind} onChange={(e) => setAdvance({ ...advance, kind: e.target.value })}>
                    <option value="advance">Advance</option>
                    <option value="loan">Loan</option>
                  </select>
                </label>
                <label>Amount<input required value={advance.amount} onChange={(e) => setAdvance({ ...advance, amount: e.target.value })} /></label>
                <label>Note<input value={advance.note} onChange={(e) => setAdvance({ ...advance, note: e.target.value })} /></label>
              </div>
              <div className="form-actions"><button className="button" type="submit">Send request</button></div>
            </form>
            {advances.length ? (
              <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                <table>
                  <thead><tr><th>Type</th><th>Amount</th><th>Status</th></tr></thead>
                  <tbody>{advances.slice(0, 8).map((row) => <tr key={row.id}><td>{row.kind || 'advance'}</td><td>{row.amount}</td><td><span className="pill">{row.status}</span></td></tr>)}</tbody>
                </table>
              </div>
            ) : null}
          </SectionCard>
          <SectionCard title="Claim expense">
            <form onSubmit={async (event) => {
              event.preventDefault();
              try {
                await api.requestExpense(expense);
                toast.success('Expense claimed.');
                setExpense({ amount: '', note: '' });
                load();
                window.dispatchEvent(new Event('egbe-queues'));
              } catch (err) {
                setError(err.message);
                toast.error(err.message);
              }
            }}>
              <div className="grid">
                <label>Amount<input required value={expense.amount} onChange={(e) => setExpense({ ...expense, amount: e.target.value })} /></label>
                <label>Note<input value={expense.note} onChange={(e) => setExpense({ ...expense, note: e.target.value })} /></label>
              </div>
              <div className="form-actions"><button className="button" type="submit">Send claim</button></div>
            </form>
            {expenses.length ? (
              <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                <table>
                  <thead><tr><th>Amount</th><th>Status</th></tr></thead>
                  <tbody>{expenses.slice(0, 8).map((row) => <tr key={row.id}><td>{row.amount}</td><td><span className="pill">{row.status}</span></td></tr>)}</tbody>
                </table>
              </div>
            ) : null}
          </SectionCard>
        </>
      ) : null}

      {tab === 'leave' ? (
        <>
          <SectionCard title="Request leave">
            <form onSubmit={requestLeave}>
              <div className="grid">
                <label>Type
                  <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
                    <option value="paid">Paid</option>
                    <option value="unpaid">Unpaid</option>
                  </select>
                </label>
                <label>From<input type="date" required value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value, endDate: draft.endDate || e.target.value })} /></label>
                <label>To<input type="date" required value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} /></label>
                <label>Note<input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></label>
              </div>
              <div className="form-actions"><button className="button" type="submit">Send to HR</button></div>
            </form>
          </SectionCard>
          <SectionCard title="Leave history">
            {data.requests?.length ? (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Dates</th><th>Type</th><th>Days</th><th>Status</th></tr></thead>
                  <tbody>
                    {data.requests.map((row) => (
                      <tr key={row.id}>
                        <td>{row.startDate} → {row.endDate}</td>
                        <td>{row.kind}</td>
                        <td>{row.days}</td>
                        <td><span className="pill">{row.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <div className="empty-card">No leave recorded yet.</div>}
          </SectionCard>
        </>
      ) : null}

      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </ListShell>
  );
}
