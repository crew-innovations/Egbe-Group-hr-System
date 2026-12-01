import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

export function Candidates() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [syncing, setSyncing] = useState(false);

  function load() {
    api.candidates(status).then((data) => setRows(data.candidates)).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.candidateRead) return;
    load();
  }, [user.caps.candidateRead, status]);

  if (!user.caps.candidateRead) return <p className="page">You do not have access to this screen.</p>;

  async function syncFromWebsite() {
    setError('');
    setMessage('');
    setSyncing(true);
    try {
      const result = await api.syncCandidates();
      if (!result.configured) {
        setError(result.errors?.[0] || 'Website credentials are not set.');
      } else {
        setMessage(`Imported ${result.imported}, updated ${result.updated}.${result.errors?.length ? ` ${result.errors.length} row warning(s).` : ''}`);
        if (result.errors?.length) setError(result.errors.slice(0, 3).join(' · '));
      }
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Recruitment</p>
      <h1>Candidates</h1>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <div className="filters">
        <label>Status
          <select value={status} onChange={(event) => {
            const next = new URLSearchParams(params);
            if (event.target.value) next.set('status', event.target.value);
            else next.delete('status');
            setParams(next, { replace: true });
          }}>
            <option value="">All</option>
            <option value="new">New</option>
            <option value="screening">Screening</option>
            <option value="hold">On hold</option>
            <option value="rejected">Rejected</option>
            <option value="placed">Placed</option>
          </select>
        </label>
        {user.caps.candidateWrite ? (
          <button className="button" type="button" disabled={syncing} onClick={syncFromWebsite}>
            {syncing ? 'Syncing…' : 'Sync from website'}
          </button>
        ) : null}
      </div>
      {rows.length === 0 ? <p>No candidates match this view.</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Reference</th><th>Name</th><th>Vacancy</th><th>Trade</th><th>Status</th>{user.caps.candidateWrite ? <th></th> : null}</tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><Link to={`/hr/candidates/${row.id}`}>{row.reference}</Link></td>
                  <td>
                    {row.name}
                    {row.wpId ? <span className="pill" style={{ marginLeft: 8 }}>From website</span> : null}
                  </td>
                  <td>{row.vacancyTitle || '—'}</td>
                  <td>{row.trade || '—'}</td>
                  <td><span className={row.status === 'rejected' ? 'pill pill-bad' : 'pill'}>{row.status}</span></td>
                  {user.caps.candidateWrite ? (
                    <td>
                      <div className="row-actions">
                        <IconButton to={`/hr/candidates/${row.id}`} name="edit" label={`Edit ${row.name}`} />
                        <IconButton name="trash" tone="danger" label={`Delete ${row.name}`} onClick={async () => {
                          if (!window.confirm(`Delete ${row.name}?`)) return;
                          try {
                            await api.deleteCandidate(row.id);
                            setRows((current) => current.filter((item) => item.id !== row.id));
                          } catch (err) {
                            setError(err.message);
                          }
                        }} />
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
