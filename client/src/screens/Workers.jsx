import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

export function Workers() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const search = params.get('search') || '';
  const relationship = params.get('relationship') || '';
  const readiness = params.get('readiness') || '';
  const login = params.get('login') || '';
  const expiring = params.get('expiring') || '';
  const placement = params.get('placement') || '';
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  useEffect(() => {
    if (!user.caps.workerRead) return;
    api.workers({ search, relationship, readiness, login, expiring, placement })
      .then((data) => setRows(data.workers))
      .catch((err) => setError(err.message));
  }, [user.caps.workerRead, search, relationship, readiness, login, expiring, placement]);

  if (!user.caps.workerRead) return <p className="page">You do not have access to this screen.</p>;

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">People</p>
          <h1>Workers</h1>
        </div>
        {user.caps.workerEditIdentity ? <Link className="button" to="/hr/workers/new">Add worker</Link> : null}
      </div>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      <div className="filters">
        <label>Search<input value={search} placeholder="Name, trade, phone" onChange={(event) => setFilter('search', event.target.value)} /></label>
        <label>Relationship
          <select value={relationship} onChange={(event) => setFilter('relationship', event.target.value)}>
            <option value="">All</option>
            <option value="own">Own employee</option>
            <option value="supplied">Supplied</option>
          </select>
        </label>
        <label>Readiness
          <select value={readiness} onChange={(event) => setFilter('readiness', event.target.value)}>
            <option value="">All</option>
            <option value="ready">Ready</option>
            <option value="blocked">Blocked</option>
          </select>
        </label>
        <label>Sign-in
          <select value={login} onChange={(event) => setFilter('login', event.target.value)}>
            <option value="">All</option>
            <option value="missing">No login</option>
          </select>
        </label>
        <label>Documents
          <select value={expiring} onChange={(event) => setFilter('expiring', event.target.value)}>
            <option value="">All</option>
            <option value="1">Expiring in 90 days</option>
          </select>
        </label>
        <label>Placement
          <select value={placement} onChange={(event) => setFilter('placement', event.target.value)}>
            <option value="">All</option>
            <option value="current">Current</option>
          </select>
        </label>
      </div>
      {rows.length === 0 ? <p>No workers match this view.</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Name</th><th>Relationship</th><th>Trade</th><th>Readiness</th><th>Visa expiry</th><th>Current placement</th><th>Sign-in</th>{user.caps.workerEditIdentity ? <th></th> : null}</tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><Link to={`/hr/workers/${row.id}`}>{row.name}</Link></td>
                  <td>{row.relationship === 'supplied' ? 'Supplied' : 'Own employee'}</td>
                  <td>{row.trade || '—'}</td>
                  <td><span className={row.readiness.status === 'blocked' ? 'pill pill-bad' : 'pill'}>{row.readiness.status === 'blocked' ? 'Blocked' : 'Ready'}</span></td>
                  <td>{row.visaExpiry || '—'}</td>
                  <td>{row.assignment || '—'}</td>
                  <td>
                    {row.hasLogin ? 'Can sign in' : (
                      user.caps.workerLogin
                        ? <Link to={`/hr/workers/${row.id}?panel=sign-in`}>Create login</Link>
                        : 'No login'
                    )}
                  </td>
                  {user.caps.workerEditIdentity ? (
                    <td>
                      <div className="row-actions">
                        <IconButton to={`/hr/workers/${row.id}`} name="edit" label={`Edit ${row.name}`} />
                        <IconButton name="trash" tone="danger" label={`Delete ${row.name}`} onClick={async () => {
                          if (!window.confirm(`Delete ${row.name}? Their login and documents go with the profile.`)) return;
                          try {
                            await api.deleteWorker(row.id);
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
