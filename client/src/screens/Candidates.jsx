import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';

function isToday(value) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

function receivedLabel(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return '1 day ago';
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)} week${days >= 14 ? 's' : ''} ago`;
  return d.toLocaleDateString('en-GB');
}

export function Candidates() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || 'all';
  const search = params.get('search') || '';
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [syncing, setSyncing] = useState(false);

  function load() {
    api.candidates('').then((data) => setRows(data.candidates || [])).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.candidateRead) return;
    load();
  }, [user.caps.candidateRead]);

  const counts = useMemo(() => {
    const base = { all: rows.length, new: 0, screening: 0, hold: 0, placed: 0, rejected: 0, today: 0 };
    for (const row of rows) {
      if (base[row.status] != null) base[row.status] += 1;
      if (isToday(row.createdAt || row.receivedAt || row.created_at)) base.today += 1;
    }
    return base;
  }, [rows]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (status !== 'all' && row.status !== status) return false;
      if (!q) return true;
      return [row.name, row.phone, row.email, row.reference, row.trade, row.vacancyTitle]
        .filter(Boolean)
        .some((part) => String(part).toLowerCase().includes(q));
    });
  }, [rows, search, status]);

  if (!user.caps.candidateRead) return <p className="page">You do not have access to this screen.</p>;

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value && value !== 'all') next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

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

  function exportCsv() {
    const lines = [
      ['Reference', 'Name', 'Phone', 'Trade', 'Vacancy', 'Status', 'Source'],
      ...visible.map((row) => [
        row.reference, row.name, row.phone || '', row.trade || '', row.vacancyTitle || '', row.status, row.wpId ? 'Website' : 'Manual',
      ]),
    ];
    const csv = lines.map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'egbe-candidates.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <ListShell
        eyebrow="Recruitment"
        title="Candidates"
        lede="Every application, from the website or added by hand, from first contact to placed or rejected."
        secondary={<button className="button button-quiet" type="button" onClick={exportCsv}>Export</button>}
        primary={user.caps.candidateWrite ? (
          <button className="button" type="button" disabled={syncing} onClick={syncFromWebsite}>
            {syncing ? 'Syncing…' : 'Sync from website'}
          </button>
        ) : null}
        stats={[
          { key: 'today', label: 'New today', value: counts.today, hint: 'Received today', tone: 'gold', icon: '✦' },
          { key: 'new', label: 'New / open', value: counts.new, hint: 'Waiting to be read', to: '/hr/candidates?status=new', tone: counts.new ? 'bad' : 'green', icon: 'N' },
          { key: 'screening', label: 'Screening', value: counts.screening, to: '/hr/candidates?status=screening', tone: 'green', icon: 'S' },
          { key: 'placed', label: 'Placed', value: counts.placed, to: '/hr/candidates?status=placed', tone: 'green', icon: '✓' },
        ]}
        tabs={[
          { value: 'new', label: 'New', count: counts.new },
          { value: 'screening', label: 'Screening', count: counts.screening },
          { value: 'hold', label: 'On hold', count: counts.hold },
          { value: 'placed', label: 'Placed', count: counts.placed },
          { value: 'rejected', label: 'Rejected', count: counts.rejected },
          { value: 'all', label: 'All', count: counts.all },
        ]}
        tab={status}
        onTab={(value) => setFilter('status', value)}
        toolbar={(
          <label>Search
            <input
              value={search}
              placeholder="Name, phone, trade, vacancy"
              onChange={(event) => setFilter('search', event.target.value)}
            />
          </label>
        )}
      >
        {error ? <p className="banner banner-bad">{error}</p> : null}
        {message ? <p className="banner">{message}</p> : null}
        {visible.length === 0 ? <div className="empty-card">No candidates match this view.</div> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Trade</th>
                  <th>Source</th>
                  <th>Stage</th>
                  <th>Vacancy</th>
                  <th>Received</th>
                  {user.caps.candidateWrite ? <th></th> : null}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link to={`/hr/candidates/${row.id}`}><strong>{row.name}</strong></Link>
                      <div className="hint">{row.phone || row.email || row.reference}</div>
                    </td>
                    <td>{row.trade || '—'}</td>
                    <td>{row.wpId ? <span className="pill">Website</span> : <span className="pill">Manual</span>}</td>
                    <td><span className={row.status === 'rejected' ? 'pill pill-bad' : row.status === 'new' ? 'pill pill-warn' : 'pill'}>{row.status}</span></td>
                    <td>{row.vacancyTitle || '—'}</td>
                    <td>{receivedLabel(row.createdAt || row.receivedAt || row.created_at)}</td>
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
      </ListShell>
    </>
  );
}
