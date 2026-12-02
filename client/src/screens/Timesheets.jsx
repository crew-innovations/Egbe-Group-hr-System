import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

export function Timesheets() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || 'draft';
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user.caps.attendance && !user.caps.timesheetApprove && !user.caps.timesheetLock) return;
    api.timesheets({ status }).then((data) => setRows(data.timesheets)).catch((err) => setError(err.message));
  }, [user, status]);

  if (!user.caps.attendance && !user.caps.timesheetApprove && !user.caps.timesheetLock) {
    return <p className="page">You do not have access to this screen.</p>;
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Attendance</p>
          <h1>Timesheets</h1>
          <p className="lede">Approve and lock hours that feed payroll and client invoices.</p>
        </div>
      </div>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      <div className="filters">
        <label>Status
          <select value={status} onChange={(event) => {
            const next = new URLSearchParams(params);
            next.set('status', event.target.value);
            setParams(next, { replace: true });
          }}>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="locked">Locked</option>
            <option value="">All</option>
          </select>
        </label>
        <Link to="/hr/attendance">Open attendance</Link>
      </div>
      {rows.length === 0 ? <div className="empty-card">No timesheet lines match this view.</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Date</th><th>Worker</th><th>Site</th><th>Hours</th><th>OT</th><th>Rates</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.workDate}</td>
                  <td><Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link></td>
                  <td>{row.clientName} / {row.siteName}</td>
                  <td>{row.normalHours}</td>
                  <td>{row.otHours}</td>
                  <td>{row.payRate || '—'} / {row.billRate || '—'}</td>
                  <td>
                    <span className="pill">{row.status}</span>
                    {row.warnings?.length ? <div className="hint">{row.warnings.join(' · ')}</div> : null}
                  </td>
                  <td><IconButton to={`/hr/timesheets/${row.id}`} name="edit" label={`Open ${row.workerName}`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
