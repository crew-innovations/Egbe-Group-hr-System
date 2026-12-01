import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

function monthNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function Payroll() {
  const { user } = useAuth();
  const [period, setPeriod] = useState(monthNow);
  const [rows, setRows] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [workerId, setWorkerId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load(nextPeriod = period) {
    api.payroll(nextPeriod).then((data) => {
      setRows(data.payslips || []);
      setPeriod(data.period);
    }).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.workerEditPay) return;
    load();
    api.workers().then((data) => setWorkers(data.workers || [])).catch(() => setWorkers([]));
  }, [user.caps.workerEditPay]);

  if (!user.caps.workerEditPay) return <p className="page">You do not have access to this screen.</p>;

  async function issue(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.issuePayslip({ workerId: Number(workerId), period });
      setMessage('Pay receipt issued. The worker can open it on Pay.');
      setWorkerId('');
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Payroll</p>
      <h1>Pay receipts</h1>
      <p className="lede">
        Issue monthly receipts from the worker pay profile, approved overtime hours, and unpaid leave.
        Salary and allowances are edited on the <Link to="/hr/workers">worker pay</Link> section — not here twice.
      </p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      <div className="filters">
        <label>Month
          <input type="month" value={period} onChange={(e) => { setPeriod(e.target.value); load(e.target.value); }} />
        </label>
      </div>

      <form className="panel form-card" onSubmit={issue}>
        <h2>Issue receipt</h2>
        <div className="grid">
          <label>Worker
            <select required value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
              <option value="">Choose…</option>
              {workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
            </select>
          </label>
        </div>
        <div className="actions"><button className="button" type="submit">Issue / refresh receipt</button></div>
      </form>

      {rows.length === 0 ? <p className="empty-card">No receipts for {period} yet.</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Worker</th><th>Basic</th><th>Allowances</th><th>OT</th><th>Unpaid deduct</th><th>Net</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.workerName}</td>
                  <td>{row.basic}</td>
                  <td>
                    {(
                      Number(row.allowHousing || 0)
                      + Number(row.allowTransport || 0)
                      + Number(row.allowFood || 0)
                      + Number(row.allowOther || 0)
                    ).toFixed(2)}
                  </td>
                  <td>{row.overtimePay}</td>
                  <td>{row.unpaidDeduction}</td>
                  <td><strong>{row.net}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
