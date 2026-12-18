import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { ListTabs } from '../components/ListShell';
import { IconButton } from '../icons';
import { Notice, useToast } from '../toast';

const labels = {
  phone: 'Phone',
  address: 'Address',
  emergencyName: 'Emergency contact',
  emergencyPhone: 'Emergency phone',
  skills: 'Skills',
};

const filters = [
  { id: 'pending', label: 'Waiting' },
  { id: 'decided', label: 'Decided' },
  { id: 'all', label: 'All' },
];

export function Requests() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [reasons, setReasons] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.requests().then((data) => setRows(data.requests)).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.requestManage) load();
  }, [user.caps.requestManage]);

  if (!user.caps.requestManage) return <p className="page">You do not have access to this screen.</p>;

  const visible = rows.filter((row) => {
    if (filter === 'pending') return row.status === 'pending';
    if (filter === 'decided') return row.status !== 'pending';
    return true;
  });

  async function remove(row) {
    if (!window.confirm(`Delete this change request from ${row.workerName}?`)) return;
    setError('');
    try {
      await api.deleteRequest(row.id);
      setMessage('Request deleted.');
      toast.success('Request deleted.');
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function decide(row, status) {
    setError('');
    setMessage('');
    try {
      await api.decideRequest(row.id, { status, reason: reasons[row.id] || '' });
      const note = status === 'approved' ? 'Approved. The worker profile now uses these details.' : 'Refused. The worker profile was left unchanged.';
      setMessage(note);
      toast.success(note);
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">{t('Workers')}</p>
      <h1>{t('requests.title')}</h1>
      <p className="lede">A worker asks here to change their own phone, address, emergency contact, or skills. Nothing on the profile changes until you approve it. Refusing needs a reason the worker can read.</p>
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />
      <ListTabs
        tabs={filters.map((item) => ({
          value: item.id,
          label: item.label,
          count: item.id === 'pending'
            ? rows.filter((row) => row.status === 'pending').length
            : item.id === 'decided'
              ? rows.filter((row) => row.status !== 'pending').length
              : rows.length,
        }))}
        value={filter}
        onChange={setFilter}
      />
      {visible.length === 0 ? (
        <p className="empty-card">{filter === 'pending' ? 'No profile changes are waiting. Workers send these from their own profile page.' : 'Nothing in this view.'}</p>
      ) : (
        <div className="queue">
          {visible.map((row) => (
            <article className="queue-card" key={row.id}>
              <div className="queue-head">
                <div>
                  <strong><Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link></strong>
                  {' '}
                  <span className={row.status === 'pending' ? 'pill pill-wait' : row.status === 'refused' ? 'pill pill-bad' : 'pill'}>{statusLabel(t, row.status)}</span>
                </div>
                <IconButton name="trash" tone="danger" label={`Delete request from ${row.workerName}`} onClick={() => remove(row)} />
              </div>
              <ul>
                {Object.entries(row.fields || {}).map(([key, value]) => (
                  <li key={key}>{labels[key] || key}: {value || '—'}</li>
                ))}
              </ul>
              {row.reason ? <p>{row.reason}</p> : null}
              {row.status === 'pending' ? (
                <div className="actions">
                  <label>Reason if refused
                    <input value={reasons[row.id] || ''} onChange={(event) => setReasons((current) => ({ ...current, [row.id]: event.target.value }))} />
                  </label>
                  <button className="button" type="button" onClick={() => decide(row, 'approved')}>{t('Approve')}</button>
                  <button className="button button-quiet" type="button" onClick={() => decide(row, 'refused')}>{t('Refuse')}</button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
