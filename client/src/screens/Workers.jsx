import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';
import { Notice } from '../toast';

export function Workers() {
  const { user } = useAuth();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'all';
  const search = params.get('search') || '';
  const relationship = params.get('relationship') || '';
  const login = params.get('login') || '';
  const expiring = params.get('expiring') || '';
  const placement = params.get('placement') || '';
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const canRead = Boolean(user?.caps?.workerRead);

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  useEffect(() => {
    if (!canRead) return;
    api.workers({ search, relationship, login, expiring, placement })
      .then((data) => setRows(data.workers || []))
      .catch((err) => setError(err.message));
  }, [canRead, search, relationship, login, expiring, placement]);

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

  if (!canRead) return <p className="page">{t('common.noAccess')}</p>;

  return (
    <ListShell
      eyebrow={t('common.people')}
      title={t('workers.title')}
      lede={t('workers.lede')}
      primary={user.caps.workerEditIdentity ? <Link className="button" to="/hr/workers/new">{t('workers.add')}</Link> : null}
      secondary={<button className="button button-quiet" type="button" onClick={() => {
        const lines = [[
          t('common.name'),
          t('workers.relationship'),
          t('workers.trade'),
          t('workers.readiness'),
          t('workers.visaExpiry'),
          t('workers.placement'),
          t('workers.signIn'),
        ], ...visible.map((r) => [
          r.name,
          r.relationship === 'supplied' ? t('workers.supplied') : t('common.own'),
          r.trade || '',
          r.readiness?.status || '',
          r.visaExpiry || '',
          r.assignment || '',
          r.hasLogin ? t('common.yes') : t('common.no'),
        ])];
        const csv = lines.map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'egbe-workers.csv'; a.click(); URL.revokeObjectURL(url);
      }}>{t('common.export')}</button>}
      stats={[
        { key: 'all', label: t('workers.allWorkers'), value: counts.all, tone: 'green', icon: 'W' },
        { key: 'ready', label: t('common.ready'), value: counts.ready, to: '/hr/workers?tab=ready', tone: 'gold', icon: '✓' },
        { key: 'blocked', label: t('common.blocked'), value: counts.blocked, to: '/hr/workers?tab=blocked', tone: counts.blocked > 0 ? 'bad' : 'green', icon: '!' },
        { key: 'login', label: t('workers.noLogin'), value: counts.noLogin, to: '/hr/workers?tab=nologin', tone: counts.noLogin > 0 ? 'amber' : 'green', icon: 'L' },
      ]}
      tabs={[
        { value: 'all', label: t('common.all'), count: counts.all },
        { value: 'ready', label: t('common.ready'), count: counts.ready },
        { value: 'blocked', label: t('common.blocked'), count: counts.blocked },
        { value: 'own', label: t('common.own'), count: counts.own },
        { value: 'supplied', label: t('common.supplied'), count: counts.supplied },
        { value: 'nologin', label: t('workers.noLogin'), count: counts.noLogin },
      ]}
      tab={tab}
      onTab={(value) => setFilter('tab', value === 'all' ? '' : value)}
      toolbar={(
        <>
          <label>{t('common.search')}
            <input value={search} placeholder={t('workers.searchPh')} onChange={(e) => setFilter('search', e.target.value)} />
          </label>
          <label>{t('workers.relationship')}
            <select value={relationship} onChange={(e) => setFilter('relationship', e.target.value)}>
              <option value="">{t('common.all')}</option>
              <option value="own">{t('workers.ownEmployee')}</option>
              <option value="supplied">{t('workers.supplied')}</option>
            </select>
          </label>
          <label>{t('workers.documents')}
            <select value={expiring} onChange={(e) => setFilter('expiring', e.target.value)}>
              <option value="">{t('common.all')}</option>
              <option value="1">{t('workers.expiring90')}</option>
            </select>
          </label>
          <label>{t('workers.placementFilter')}
            <select value={placement} onChange={(e) => setFilter('placement', e.target.value)}>
              <option value="">{t('common.all')}</option>
              <option value="current">{t('common.current')}</option>
            </select>
          </label>
          <label>{t('workers.signIn')}
            <select value={login} onChange={(e) => setFilter('login', e.target.value)}>
              <option value="">{t('common.all')}</option>
              <option value="missing">{t('workers.noLogin')}</option>
            </select>
          </label>
        </>
      )}
    >
      <Notice error={error} onShown={() => setError('')} />
      {visible.length === 0 ? <div className="empty-card">{t('workers.empty')}</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('common.name')}</th>
                <th>{t('workers.relationship')}</th>
                <th>{t('workers.trade')}</th>
                <th>{t('workers.readiness')}</th>
                <th>{t('workers.visaExpiry')}</th>
                <th>{t('workers.placement')}</th>
                <th>{t('workers.signIn')}</th>
                {user.caps.workerEditIdentity ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td><Link to={`/hr/workers/${row.id}`}><strong>{row.name}</strong></Link></td>
                  <td>{row.relationship === 'supplied' ? t('workers.supplied') : t('workers.ownEmployee')}</td>
                  <td>{row.trade || '—'}</td>
                  <td>
                    <span className={row.readiness?.status === 'blocked' ? 'pill pill-bad' : 'pill'}>
                      {row.readiness?.status === 'blocked' ? t('common.blocked') : t('common.ready')}
                    </span>
                  </td>
                  <td>{row.visaExpiry || '—'}</td>
                  <td>{row.assignment || '—'}</td>
                  <td>
                    {user.caps.workerLogin ? (
                      <Link to={`/hr/workers/${row.id}/account`}>{row.hasLogin ? t('workers.account') : t('workers.createLogin')}</Link>
                    ) : (row.hasLogin ? t('workers.canSignIn') : t('workers.noLogin'))}
                  </td>
                  {user.caps.workerEditIdentity ? (
                    <td>
                      <div className="row-actions">
                        <IconButton to={`/hr/workers/${row.id}`} name="edit" label={t('workers.editLabel', { name: row.name })} />
                        <IconButton name="trash" tone="danger" label={t('workers.deleteLabel', { name: row.name })} onClick={async () => {
                          if (!window.confirm(t('workers.deleteConfirm', { name: row.name }))) return;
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
