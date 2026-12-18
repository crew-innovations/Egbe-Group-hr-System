import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { statusLabel, useT } from '../i18n';
import { Notice } from '../toast';

const filters = [
  { id: 'pending', label: 'Waiting' },
  { id: 'decided', label: 'Decided' },
  { id: 'all', label: 'All' },
];

export function Leave() {
  const { user } = useAuth();
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [reasons, setReasons] = useState({});
  const [draft, setDraft] = useState({ workerId: '', kind: 'paid', startDate: '', endDate: '', note: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.leaveQueue().then((data) => setRows(data.leave || [])).catch((err) => setError(err.message));
    api.workers({ basic: '1' }).then((data) => setWorkers(data.workers || [])).catch(() => setWorkers([]));
  }

  useEffect(() => {
    if (user.caps.requestManage) load();
  }, [user.caps.requestManage]);

  if (!user.caps.requestManage) return <p className="page">{t('common.noAccess')}</p>;

  const visible = rows.filter((row) => {
    if (filter === 'pending') return row.status === 'pending';
    if (filter === 'decided') return row.status !== 'pending';
    return true;
  });

  async function decide(row, status) {
    setError('');
    setMessage('');
    try {
      await api.decideLeave(row.id, { status, reason: reasons[row.id] || '' });
      setMessage(status === 'approved' ? t('leave.approvedMsg') : t('leave.refusedMsg'));
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function create(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createLeave({
        ...draft,
        workerId: Number(draft.workerId),
      });
      setMessage(t('leave.recordedMsg'));
      setDraft({ workerId: '', kind: 'paid', startDate: '', endDate: '', note: '' });
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">{t('Workers')}</p>
          <h1>{t('leave.title')}</h1>
          <p className="lede">{t('leave.lede')}</p>
        </div>
      </div>
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />

      <form className="panel form-card" onSubmit={create}>
        <h2>{t('leave.record')}</h2>
        <div className="grid">
          <label>{t('Worker')}
            <select required value={draft.workerId} onChange={(e) => setDraft({ ...draft, workerId: e.target.value })}>
              <option value="">{t('Choose…')}</option>
              {workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
            </select>
          </label>
          <label>{t('Type')}
            <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>
              <option value="paid">{t('Paid')}</option>
              <option value="unpaid">{t('Unpaid')}</option>
            </select>
          </label>
          <label>{t('From')}<input type="date" required value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value, endDate: draft.endDate || e.target.value })} /></label>
          <label>{t('To')}<input type="date" required value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} /></label>
          <label>{t('Note')}<input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></label>
        </div>
        <div className="actions"><button className="button" type="submit">{t('leave.save')}</button></div>
      </form>

      <div className="chips">
        {filters.map((item) => (
          <button key={item.id} className={filter === item.id ? 'chip chip-on' : 'chip'} type="button" onClick={() => setFilter(item.id)}>{t(item.label)}</button>
        ))}
      </div>

      {visible.length === 0 ? <p className="empty-card">{t('leave.empty')}</p> : (
        <div className="stack">
          {visible.map((row) => (
            <article className="panel" key={row.id}>
              <h2>{row.workerName}</h2>
              <p>{statusLabel(t, row.kind)} · {row.startDate} → {row.endDate} · {row.days} {t('leave.days')}</p>
              {row.note ? <p className="hint">{row.note}</p> : null}
              <p><span className="pill">{statusLabel(t, row.status)}</span></p>
              {row.status === 'pending' ? (
                <div className="grid">
                  <label>{t('leave.refuseReason')}
                    <input value={reasons[row.id] || ''} onChange={(e) => setReasons({ ...reasons, [row.id]: e.target.value })} />
                  </label>
                  <div className="actions">
                    <button className="button" type="button" onClick={() => decide(row, 'approved')}>{t('Approve')}</button>
                    <button className="button button-quiet" type="button" onClick={() => decide(row, 'refused')}>{t('Refuse')}</button>
                  </div>
                </div>
              ) : row.reason ? <p className="hint">{row.reason}</p> : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
