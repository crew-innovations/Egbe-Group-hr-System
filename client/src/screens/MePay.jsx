import { useEffect, useState } from 'react';
import { api } from '../api';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PageSkeleton } from './Skeleton';

export function MePay() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState({ kind: 'paid', startDate: '', endDate: '', note: '' });
  const [advance, setAdvance] = useState({ amount: '', note: '' });
  const [expense, setExpense] = useState({ amount: '', note: '' });
  const [month, setMonth] = useState('');
  const [advances, setAdvances] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [ledger, setLedger] = useState(null);
  const [pdfPreview, setPdfPreview] = useState(null);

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
    setMessage('');
    try {
      await api.requestLeave(draft);
      setMessage('Leave sent to HR.');
      setDraft({ kind: 'paid', startDate: '', endDate: '', note: '' });
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (!data) return <PageSkeleton />;

  const slip = data.payslip;

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Pay & leave</p>
          <h1>Pay</h1>
          <p className="lede">Leave, advances, expenses, and branded payslip PDFs issued by office payroll.</p>
        </div>
      </div>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      <div className="filters">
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
      </div>

      <div className="facts">
        <article className="fact">
          <span>Paid leave allowed</span>
          <strong>{data.leave.paidAllowed} days</strong>
        </article>
        <article className="fact">
          <span>Paid leave taken</span>
          <strong>{data.leave.paidTaken} days</strong>
        </article>
        <article className="fact">
          <span>Unpaid leave taken</span>
          <strong>{data.leave.unpaidTaken} days</strong>
        </article>
        <article className="fact">
          <span>Basic salary</span>
          <strong>{data.pay.basic || '—'} AED</strong>
        </article>
        <article className="fact">
          <span>Allowances</span>
          <strong>
            {[
              data.pay.allowHousing && `Housing ${data.pay.allowHousing}`,
              data.pay.allowTransport && `Transport ${data.pay.allowTransport}`,
              data.pay.allowFood && `Food ${data.pay.allowFood}`,
              data.pay.allowOther && `Other ${data.pay.allowOther}`,
            ].filter(Boolean).join(' · ') || 'None set'}
          </strong>
        </article>
        <article className="fact">
          <span>This month net</span>
          <strong>{slip ? `${slip.net} ${slip.currency}` : 'Receipt not issued yet'}</strong>
        </article>
      </div>

      {slip ? (
        <div className="panel form-card">
          <div className="page-head">
            <h2>Pay receipt · {slip.period}</h2>
            <div className="actions">
              <button
                className="button button-quiet"
                type="button"
                onClick={() => setPdfPreview({
                  title: `Payslip · ${slip.period}`,
                  src: api.payslipPdfUrl(slip.id),
                  downloadHref: api.payslipPdfUrl(slip.id, { download: true }),
                })}
              >
                Preview PDF
              </button>
              <a className="button" href={api.payslipPdfUrl(slip.id, { download: true })}>Download PDF</a>
            </div>
          </div>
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
        </div>
      ) : null}

      {(data.payslips || []).length > 1 ? (
        <div className="panel">
          <h2>Earlier receipts</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Period</th><th>Net</th><th /></tr></thead>
              <tbody>
                {data.payslips.filter((row) => row.id !== slip?.id).map((row) => (
                  <tr key={row.id}>
                    <td>{row.period}</td>
                    <td>{row.net} {row.currency}</td>
                    <td className="row-actions">
                      <button
                        className="button button-quiet"
                        type="button"
                        onClick={() => setPdfPreview({
                          title: `Payslip · ${row.period}`,
                          src: api.payslipPdfUrl(row.id),
                          downloadHref: api.payslipPdfUrl(row.id, { download: true }),
                        })}
                      >
                        Preview
                      </button>
                      <a className="button button-quiet" href={api.payslipPdfUrl(row.id, { download: true })}>Download</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {ledger ? (
        <div className="panel">
          <h2>Salary ledger</h2>
          <div className="facts">
            <article className="fact"><span>Paid out</span><strong>{ledger.summary.paidOut} AED</strong></article>
            <article className="fact"><span>Recovered from salary</span><strong>{ledger.summary.recovered} AED</strong></article>
            <article className="fact"><span>Outstanding</span><strong>{ledger.summary.outstanding} AED</strong></article>
            <article className="fact"><span>Pending</span><strong>{ledger.summary.pending} AED</strong></article>
          </div>
          {ledger.entries.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>When</th><th>Entry</th><th>Amount</th><th>Status</th></tr></thead>
                <tbody>
                  {ledger.entries.slice(0, 12).map((row) => (
                    <tr key={row.id}>
                      <td>{row.date ? new Date(row.date).toLocaleDateString() : '—'}</td>
                      <td>{row.label}</td>
                      <td>{row.direction === 'in' ? '+' : '−'}{row.amount}</td>
                      <td><span className="pill">{row.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="hint">No advance or recovery entries yet.</p>}
        </div>
      ) : null}

      <form className="panel form-card" onSubmit={async (event) => {
        event.preventDefault();
        try {
          await api.requestAdvance(advance);
          setMessage('Advance requested.');
          setAdvance({ amount: '', note: '' });
          load();
          window.dispatchEvent(new Event('egbe-queues'));
        } catch (err) {
          setError(err.message);
        }
      }}>
        <h2>Request advance / loan</h2>
        <div className="grid">
          <label>Amount<input required value={advance.amount} onChange={(e) => setAdvance({ ...advance, amount: e.target.value })} /></label>
          <label>Note<input value={advance.note} onChange={(e) => setAdvance({ ...advance, note: e.target.value })} /></label>
        </div>
        <div className="actions"><button className="button" type="submit">Send advance request</button></div>
        {advances.length ? <ul className="plain">{advances.slice(0, 5).map((row) => <li key={row.id}>{row.amount} · {row.status}</li>)}</ul> : null}
      </form>

      <form className="panel form-card" onSubmit={async (event) => {
        event.preventDefault();
        try {
          await api.requestExpense(expense);
          setMessage('Expense claimed.');
          setExpense({ amount: '', note: '' });
          load();
          window.dispatchEvent(new Event('egbe-queues'));
        } catch (err) {
          setError(err.message);
        }
      }}>
        <h2>Claim expense</h2>
        <div className="grid">
          <label>Amount<input required value={expense.amount} onChange={(e) => setExpense({ ...expense, amount: e.target.value })} /></label>
          <label>Note<input value={expense.note} onChange={(e) => setExpense({ ...expense, note: e.target.value })} /></label>
        </div>
        <div className="actions"><button className="button" type="submit">Send claim</button></div>
        {expenses.length ? <ul className="plain">{expenses.slice(0, 5).map((row) => <li key={row.id}>{row.amount} · {row.status}</li>)}</ul> : null}
      </form>

      <form className="panel form-card" onSubmit={requestLeave}>
        <h2>Request leave</h2>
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
        <div className="actions"><button className="button" type="submit">Send to HR</button></div>
      </form>

      <div className="panel">
        <h2>Leave history</h2>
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
        ) : <p>No leave recorded yet.</p>}
      </div>

      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </section>
  );
}
