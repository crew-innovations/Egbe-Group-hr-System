import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

function statusText(status) {
  if (status === 'approved') return 'Ready';
  if (status === 'refused') return 'Refused';
  return 'Waiting';
}

const filters = [
  { id: 'pending', label: 'Waiting' },
  { id: 'decided', label: 'Decided' },
  { id: 'all', label: 'All' },
];

export function Letters() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [reasons, setReasons] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.letters().then((data) => setRows(data.letters)).catch((err) => setError(err.message));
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
    if (!window.confirm(`Delete this ${row.typeLabel} for ${row.workerName}?`)) return;
    setError('');
    try {
      await api.deleteLetter(row.id);
      setMessage('Letter request deleted.');
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function decide(row, status) {
    setError('');
    setMessage('');
    try {
      await api.decideLetter(row.id, { status, reason: reasons[row.id] || '' });
      setMessage(status === 'approved' ? 'Marked ready. The worker can open the letter.' : 'Refused. The worker can read the reason.');
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Workers</p>
      <h1>Letters</h1>
      <p className="lede">This is not holiday leave. Workers ask here for a salary certificate, a no-objection certificate, or an experience letter. Mark it ready when the letter can be opened, or refuse it with a reason.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <div className="chips">
        {filters.map((item) => (
          <button key={item.id} className={filter === item.id ? 'chip chip-on' : 'chip'} type="button" onClick={() => setFilter(item.id)}>{item.label}</button>
        ))}
      </div>
      {visible.length === 0 ? (
        <p className="empty-card">{filter === 'pending' ? 'No letters are waiting. Workers request them from their own Letters page.' : 'Nothing in this view.'}</p>
      ) : (
        <div className="queue">
          {visible.map((row) => (
            <article className="queue-card" key={row.id}>
              <div className="queue-head">
                <div>
                  <Link to={`/hr/letters/${row.id}`}><strong>{row.typeLabel}</strong></Link>
                  {' · '}
                  <Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link>
                  {' '}
                  <span className={row.status === 'pending' ? 'pill pill-wait' : row.status === 'refused' ? 'pill pill-bad' : 'pill'}>{statusText(row.status)}</span>
                </div>
                <IconButton name="trash" tone="danger" label={`Delete ${row.typeLabel} for ${row.workerName}`} onClick={() => remove(row)} />
              </div>
              {row.note ? <p>{row.note}</p> : null}
              {row.reason ? <p>{row.reason}</p> : null}
              {row.status === 'pending' ? (
                <div className="actions">
                  <label>Reason if refused
                    <input value={reasons[row.id] || ''} onChange={(event) => setReasons((current) => ({ ...current, [row.id]: event.target.value }))} />
                  </label>
                  <button className="button" type="button" onClick={() => decide(row, 'approved')}>Mark ready</button>
                  <button className="button button-quiet" type="button" onClick={() => decide(row, 'refused')}>Refuse</button>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
