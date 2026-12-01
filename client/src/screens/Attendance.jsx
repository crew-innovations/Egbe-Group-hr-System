import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

export function Attendance() {
  const { user } = useAuth();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [siteId, setSiteId] = useState('');
  const [exceptionsOnly, setExceptionsOnly] = useState(false);
  const [data, setData] = useState(null);
  const [workers, setWorkers] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [office, setOffice] = useState({ workerId: '', siteId: '', kind: 'in', workDate: '' });
  const [reason, setReason] = useState({});

  function load() {
    api.attendance({
      date,
      siteId,
      exceptions: exceptionsOnly ? '1' : '',
    }).then(setData).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.attendance) return;
    load();
  }, [user.caps.attendance, date, siteId, exceptionsOnly]);

  useEffect(() => {
    if (!user.caps.attendance) return;
    api.workers().then((payload) => setWorkers(payload.workers || [])).catch(() => setWorkers([]));
  }, [user.caps.attendance]);

  if (!user.caps.attendance) return <p className="page">You do not have access to this screen.</p>;
  if (error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (!data) return <p className="page">Opening attendance…</p>;

  async function decide(id, decision) {
    setError('');
    setMessage('');
    try {
      await api.decidePunch(id, { decision, reason: reason[id] || '' });
      setMessage(decision === 'accepted' ? 'Punch accepted.' : 'Punch rejected.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function enterOffice(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.officePunch({
        workerId: Number(office.workerId),
        siteId: Number(office.siteId),
        kind: office.kind,
        workDate: office.workDate || date,
      });
      setMessage('Office punch saved.');
      setOffice({ workerId: '', siteId: office.siteId || siteId, kind: 'in', workDate: '' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Attendance</p>
      <h1>Today’s punches</h1>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <div className="filters">
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Site
          <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            <option value="">All sites</option>
            {(data.sites || []).map((site) => (
              <option key={site.id} value={site.id}>{site.clientName} / {site.name}</option>
            ))}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={exceptionsOnly} onChange={(e) => setExceptionsOnly(e.target.checked)} />
          Exceptions only ({data.exceptions})
        </label>
        <Link to="/hr/timesheets">Open timesheets</Link>
      </div>

      <form className="panel form-card" onSubmit={enterOffice}>
        <h2>Office punch</h2>
        <div className="field-stack">
          <label>Worker
            <select required value={office.workerId} onChange={(e) => setOffice({ ...office, workerId: e.target.value })}>
              <option value="">Choose…</option>
              {workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
            </select>
          </label>
          <label>Site
            <select required value={office.siteId} onChange={(e) => setOffice({ ...office, siteId: e.target.value })}>
              <option value="">Choose…</option>
              {(data.sites || []).map((site) => (
                <option key={site.id} value={site.id}>{site.clientName} / {site.name}</option>
              ))}
            </select>
          </label>
          <label>Kind
            <select value={office.kind} onChange={(e) => setOffice({ ...office, kind: e.target.value })}>
              <option value="in">In</option>
              <option value="out">Out</option>
            </select>
          </label>
          <label>Work date<input type="date" value={office.workDate || date} onChange={(e) => setOffice({ ...office, workDate: e.target.value })} /></label>
        </div>
        <div className="form-actions">
          <button className="button" type="submit">Save office punch</button>
        </div>
      </form>

      {data.punches.length === 0 ? <p>No punches for this view.</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Photo</th><th>Worker</th><th>Site</th><th>Kind</th>
                <th>Date</th><th>Time</th><th>Location</th>
                <th>Face</th><th>Fence</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              {data.punches.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.hasPhoto
                      ? <img className="thumb" src={`/api/punches/${row.id}/photo`} alt="" />
                      : '—'}
                  </td>
                  <td><Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link></td>
                  <td>{row.clientName} / {row.siteName}</td>
                  <td>{row.kind}</td>
                  <td>{row.workDate || '—'}</td>
                  <td>{new Date(row.punchedAt).toLocaleTimeString()}</td>
                  <td>
                    {row.source === 'office'
                      ? 'Office'
                      : row.lat != null && row.lng != null
                        ? `${Number(row.lat).toFixed(5)}, ${Number(row.lng).toFixed(5)}`
                        : '—'}
                  </td>
                  <td><span className="pill">{row.faceResult}</span></td>
                  <td>{row.insideGeofence == null ? '—' : row.insideGeofence ? 'Inside' : 'Outside'}</td>
                  <td>
                    <span className={row.status === 'rejected' ? 'pill pill-bad' : row.exception && row.status === 'pending' ? 'pill pill-wait' : 'pill'}>
                      {row.status}{row.exception ? ' · exception' : ''}
                    </span>
                    {row.exceptionReason ? <div className="hint">{row.exceptionReason}</div> : null}
                  </td>
                  <td>
                    {row.exception && row.status === 'pending' ? (
                      <div className="stack">
                        <input
                          placeholder="Reason"
                          value={reason[row.id] || ''}
                          onChange={(e) => setReason({ ...reason, [row.id]: e.target.value })}
                        />
                        <div className="row-actions">
                          <button className="button" type="button" onClick={() => decide(row.id, 'accepted')}>Accept</button>
                          <button className="button button-quiet" type="button" onClick={() => decide(row.id, 'rejected')}>Reject</button>
                        </div>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
