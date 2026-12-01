import { useEffect, useState } from 'react';
import { api } from '../api';

export function MePay() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState({ kind: 'paid', startDate: '', endDate: '', note: '' });
  const [month, setMonth] = useState('');

  function load(nextMonth = month) {
    api.myPay(nextMonth || undefined).then((payload) => {
      setData(payload);
      setMonth(payload.month);
    }).catch((err) => setError(err.message));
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
  if (!data) return <p className="page">Opening pay…</p>;

  const slip = data.payslip;

  return (
    <section className="page">
      <p className="eyebrow">Pay & leave</p>
      <h1>Pay</h1>
      <p className="lede">Monthly paid leave allowance, unpaid leave taken, salary, allowances, and issued pay receipts — managed by office HR/payroll.</p>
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
          <h2>Pay receipt · {slip.period}</h2>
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

      {data.payslips?.length > 1 ? (
        <div className="panel">
          <h2>Earlier receipts</h2>
          <ul className="plain">
            {data.payslips.filter((row) => row.period !== month).map((row) => (
              <li key={row.id}>{row.period} · net {row.net} {row.currency}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
