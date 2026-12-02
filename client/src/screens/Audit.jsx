import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';

export function Audit() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user.caps.staffManage || user.caps.workerEditPay) {
      api.audit().then((data) => setRows(data.entries || [])).catch((err) => setError(err.message));
    }
  }, [user]);

  if (!user.caps.staffManage && !user.caps.workerEditPay) {
    return <p className="page">You do not have access to this screen.</p>;
  }

  return (
    <section className="page">
      <p className="eyebrow">Control</p>
      <h1>Audit log</h1>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Entity</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.createdAt}</td>
                <td>{row.actorName || '—'}</td>
                <td>{row.action}</td>
                <td>{row.entityType} {row.entityId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
