import { useEffect, useState } from 'react';
import { api } from '../api';

export function ClientTimesheets() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.clientTimesheets().then((data) => setRows(data.timesheets || [])).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  return (
    <section className="page">
      <h1>Timesheets</h1>
      <p className="lede">Approve lines when your contract requires client sign-off before billing.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Worker</th><th>Site</th><th>Hours</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.workDate}</td>
                <td>{row.workerName}</td>
                <td>{row.siteName}</td>
                <td>{Number(row.normalHours) + Number(row.otHours)}</td>
                <td>{row.clientApproved ? 'Client OK' : row.status}</td>
                <td>
                  {!row.clientApproved ? (
                    <button className="button button-quiet" type="button" onClick={async () => {
                      await api.clientApproveTimesheet(row.id);
                      setMessage('Approved.');
                      load();
                    }}>Approve</button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
