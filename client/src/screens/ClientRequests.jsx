import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { statusLabel, useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { Notice } from '../toast';

const STATUS_TABS = [
  { value: 'new', label: 'New' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'quoted', label: 'Quoted' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'completed', label: 'Completed' },
  { value: 'closed', label: 'Closed' },
  { value: 'all', label: 'All' },
];

export function ClientRequests() {
  const { user } = useAuth();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const raw = params.get('status');
  const tab = !raw || raw === 'all' ? 'all' : raw;
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [syncing, setSyncing] = useState(false);

  function load() {
    api.clientRequests(tab === 'all' ? {} : { status: tab })
      .then((data) => setRows(data.requests || []))
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.clientRead) load();
  }, [user, tab]);

  // Website leads arrive on their own: check on open and every couple of minutes.
  const canSync = Boolean(user.caps.clientRead && (user.caps.clientWrite || user.caps.candidateWrite));
  useEffect(() => {
    if (!canSync) return undefined;
    let alive = true;
    const run = async () => {
      setSyncing(true);
      try {
        const result = await api.syncClientRequests();
        if (!alive) return;
        if ((result.imported || 0) + (result.updated || 0)) load();
        if (result.errors?.length && !result.cached) setError(result.errors.slice(0, 2).join(' · '));
      } catch {
        /* background check — the list still shows what is stored */
      } finally {
        if (alive) setSyncing(false);
      }
    };
    run();
    const timer = window.setInterval(run, 2 * 60 * 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [canSync, tab]);

  const counts = useMemo(() => {
    const base = { all: rows.length };
    for (const item of STATUS_TABS) {
      if (item.value === 'all') continue;
      base[item.value] = rows.filter((row) => row.status === item.value).length;
    }
    return base;
  }, [rows]);

  if (!user.caps.clientRead) {
    return <p className="page">{t('You do not have access to this screen.')}</p>;
  }

  return (
    <ListShell
      eyebrow={t('Clients')}
      title={t('Client requests')}
      lede={t('Website Employers / Request Manpower leads (EG-…). They arrive from WordPress automatically — open one to create a job order.')}
      primary={canSync ? (
        <span className="sync-status" aria-live="polite">
          <span className={syncing ? 'sync-dot is-busy' : 'sync-dot'} aria-hidden="true" />
          {syncing ? t('Checking website…') : t('Website requests update automatically')}
        </span>
      ) : null}
      tabs={STATUS_TABS.map((item) => ({
        value: item.value,
        label: t(item.label),
        count: item.value === 'all' ? undefined : counts[item.value],
      }))}
      tab={tab}
      onTab={(value) => {
        const next = new URLSearchParams(params);
        if (value === 'all') next.delete('status');
        else next.set('status', value);
        setParams(next, { replace: true });
      }}
    >
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />
      {!rows.length ? <p className="empty-card">{t('No client requests in this view.')}</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Reference')}</th>
                <th>{t('Company')}</th>
                <th>{t('Contact')}</th>
                <th>{t('Headcount')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.reference}</strong><div className="hint">{row.division || row.source}</div></td>
                  <td>{row.company || '—'}<div className="hint">{row.location || row.category}</div></td>
                  <td>{row.contactName || '—'}<div className="hint">{row.contactPhone || row.contactEmail}</div></td>
                  <td>{row.headcount || '—'}</td>
                  <td>
                    {user.caps.clientWrite ? (
                      <select
                        value={row.status}
                        onChange={async (e) => {
                          try {
                            const saved = await api.updateClientRequest(row.id, { status: e.target.value });
                            setRows((current) => current.map((item) => (item.id === row.id ? saved : item)));
                          } catch (err) {
                            setError(err.message);
                          }
                        }}
                      >
                        {STATUS_TABS.filter((item) => item.value !== 'all').map((item) => (
                          <option key={item.value} value={item.value}>{t(item.label)}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="pill">{statusLabel(t, row.status)}</span>
                    )}
                  </td>
                  <td>
                    <div className="row-actions">
                      <Link className="button button-quiet" to={`/hr/job-orders?new=1&requestRef=${encodeURIComponent(row.reference)}`}>
                        {t('Job order')}
                      </Link>
                      {user.caps.clientWrite && !row.jobOrderId ? (
                        <button
                          className="button button-quiet button-danger-quiet"
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`Delete request ${row.reference} from ${row.company || 'this company'}? It will be removed from this list and will not come back from the website sync.`)) return;
                            try {
                              await api.deleteClientRequest(row.id);
                              setRows((current) => current.filter((item) => item.id !== row.id));
                              setMessage(`Request ${row.reference} deleted.`);
                            } catch (err) {
                              setError(err.message);
                            }
                          }}
                        >
                          {t('Delete')}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}
