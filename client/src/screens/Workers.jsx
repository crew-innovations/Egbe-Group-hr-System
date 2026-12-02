import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';

export function Workers() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'all';
  const search = params.get('search') || '';
  const relationship = params.get('relationship') || '';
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
    // Load broad set; tabs filter client-side like agents.
    api.workers({ search, relationship, login, expiring, placement })
      .then((data) => setRows(data.workers || []))
      .catch((err) => setError(err.message));
  }, [user.caps.workerRead, search, relationship, login, expiring, placement]);

  const counts = useMemo(() => {
    const base = { all: rows.length, ready: 0, blocked: 0, own: 0, supplied: 0, noLogin: 0, placed: 0 };
    for (const row of rows) {
      if (row.readiness?.status === 'blocked') base.blocked += 1;
      else base.ready += 1;
      if (row.relationship === 'supplied') base.supplied += 1;
      else base.own += 1;
      if (!row.hasLogin) base.noLogin += 1;
      if (row.assignment) base.placed += 1;
    }
    return base;
  }, [rows]);

  const visible = useMemo(() => rows.filter((row) => {
    if (tab === 'ready' && row.readiness?.status === 'blocked') return false;
    if (tab === 'blocked' && row.readiness?.status !== 'blocked') return false;
    if (tab === 'own' && row.relationship === 'supplied') return false;
    if (tab === 'supplied' && row.relationship !== 'supplied') return false;
    if (tab === 'nologin' && row.hasLogin) return false;
    return true;
  }), [rows, tab]);

  if (!user.caps.workerRead) return <p className="page">You do not have access to this screen.</p>;

  return (
    <ListShell
      eyebrow="People"
      title="Workers"
      lede="Own employees and supplied workers — identity, readiness, placements, and logins."
      primary={user.caps.workerEditIdentity ? <Link className="button" to="/hr/workers/new">Add worker</Link> : null}
      secondary={<button className="button button-quiet" type="button" onClick={() => {
        const lines = [['Name', 'Relationship', 'Trade', 'Readiness', 'Visa', 'Placement', 'Login'], ...visible.map((r) => [
          r.name,
          r.relationship === 'supplied' ? 'Supplied' : 'Own',
          r.trade || '',
          r.readiness?.status || '',
          r.visaExpiry || '',
          r.assignment || '',
          r.hasLogin ? 'Yes' : 'No',
        ])];
        const csv = lines.map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'egbe-workers.csv'; a.click(); URL.revokeObjectURL(url);
      }}>Export</button>}
      stats={[
        { key: 'all', label: 'All workers', value: counts.all, tone: 'green', icon: 'W' },
        { key: 'ready', label: 'Ready', value: counts.ready, to: '/hr/workers?tab=ready', tone: 'gold', icon: '✓' },
        { key: 'blocked', label: 'Blocked', value: counts.blocked, to: '/hr/workers?tab=blocked', tone: 'green', icon: '!' },
        { key: 'login', label: 'No login', value: counts.noLogin, to: '/hr/workers?tab=nologin', tone: 'green', icon: 'L' },
      ]}
      tabs={[
        { value: 'all', label: 'All', count: counts.all },
        { value: 'ready', label: 'Ready', count: counts.ready },
        { value: 'blocked', label: 'Blocked', count: counts.blocked },
        { value: 'own', label: 'Own', count: counts.own },
        { value: 'supplied', label: 'Supplied', count: counts.supplied },
        { value: 'nologin', label: 'No login', count: counts.noLogin },
      ]}
      tab={tab}
      onTab={(value) => setFilter('tab', value === 'all' ? '' : value)}
      toolbar={(
        <>
          <label>Search
            <input value={search} placeholder="Name, trade, phone" onChange={(e) => setFilter('search', e.target.value)} />
          </label>
          <label>Relationship
            <select value={relationship} onChange={(e) => setFilter('relationship', e.target.value)}>
              <option value="">All</option>
              <option value="own">Own employee</option>
              <option value="supplied">Supplied</option>
            </select>
          </label>
          <label>Documents
            <select value={expiring} onChange={(e) => setFilter('expiring', e.target.value)}>
              <option value="">All</option>
              <option value="1">Expiring in 90 days</option>
            </select>
          </label>
          <label>Placement
            <select value={placement} onChange={(e) => setFilter('placement', e.target.value)}>
              <option value="">All</option>
              <option value="current">Current</option>
            </select>
          </label>
          <label>Sign-in
            <select value={login} onChange={(e) => setFilter('login', e.target.value)}>
              <option value="">All</option>
              <option value="missing">No login</option>
            </select>
          </label>
        </>
      )}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {visible.length === 0 ? <div className="empty-card">No workers match this view.</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Relationship</th>
                <th>Trade</th>
                <th>Readiness</th>
                <th>Visa expiry</th>
                <th>Current placement</th>
                <th>Sign-in</th>
                {user.caps.workerEditIdentity ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td><Link to={`/hr/workers/${row.id}`}><strong>{row.name}</strong></Link></td>
                  <td>{row.relationship === 'supplied' ? 'Supplied' : 'Own employee'}</td>
                  <td>{row.trade || '—'}</td>
                  <td>
                    <span className={row.readiness?.status === 'blocked' ? 'pill pill-bad' : 'pill'}>
                      {row.readiness?.status === 'blocked' ? 'Blocked' : 'Ready'}
                    </span>
                  </td>
                  <td>{row.visaExpiry || '—'}</td>
                  <td>{row.assignment || '—'}</td>
                  <td>
                    {user.caps.workerLogin ? (
                      <Link to={`/hr/workers/${row.id}/account`}>{row.hasLogin ? 'Account' : 'Create login'}</Link>
                    ) : (row.hasLogin ? 'Can sign in' : 'No login')}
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
    </ListShell>
  );
}
