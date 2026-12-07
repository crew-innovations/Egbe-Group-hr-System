import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

function monthNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(month, delta) {
  const [year, mon] = month.split('-').map(Number);
  const date = new Date(year, mon - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month) {
  const [year, mon] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, mon - 1, 1));
}

function statusOf(shift) {
  return shift.assignmentStatus || (shift.workerId ? 'pending' : 'open');
}

function statusTone(status) {
  if (status === 'pending') return 'pill-wait';
  if (status === 'rejected') return 'pill-bad';
  if (status === 'open') return 'pill-warn';
  return '';
}

export function Shifts() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const month = params.get('month') || monthNow();
  const workerId = params.get('worker') || '';
  const [workers, setWorkers] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [reassignTo, setReassignTo] = useState({});
  const [loading, setLoading] = useState(true);

  function setParam(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  useEffect(() => {
    if (!user.caps.roster) return;
    api.workers({ basic: '1' })
      .then((data) => {
        const list = data.workers || [];
        setWorkers(list);
        // Keep an explicit worker selection. Do not auto-pick worker[0] —
        // that hid the correct worker's shifts after opening from the board.
        if (workerId && !list.some((row) => String(row.id) === String(workerId))) {
          setParam('worker', '');
        }
      })
      .catch((err) => setError(err.message));
  }, [user.caps.roster]);

  useEffect(() => {
    if (!user.caps.roster || !workerId) {
      setShifts([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    api.workerShifts(workerId, { month })
      .then((data) => setShifts(data.shifts || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [user.caps.roster, workerId, month]);

  const selectedWorker = useMemo(
    () => workers.find((row) => String(row.id) === String(workerId)) || null,
    [workers, workerId],
  );

  const stats = useMemo(() => {
    const pending = shifts.filter((row) => statusOf(row) === 'pending').length;
    const accepted = shifts.filter((row) => statusOf(row) === 'accepted').length;
    const rejected = shifts.filter((row) => statusOf(row) === 'rejected').length;
    return [
      { key: 'total', label: t('Shifts'), value: shifts.length, tone: 'green', icon: 'S' },
      { key: 'accepted', label: t('Accepted'), value: accepted, tone: 'green', icon: '✓' },
      { key: 'pending', label: t('Pending'), value: pending, tone: pending ? 'warn' : 'green', icon: 'P' },
      { key: 'rejected', label: t('Rejected'), value: rejected, tone: rejected ? 'bad' : 'green', icon: 'R' },
    ];
  }, [shifts]);

  async function reassign(shift) {
    const nextId = Number(reassignTo[shift.id] || 0);
    if (!nextId) {
      setError('Choose another worker to reassign.');
      return;
    }
    setBusyId(shift.id);
    setError('');
    try {
      await api.reassignShift(shift.id, { workerId: nextId });
      toast.success('Shift reassigned — waiting for accept.');
      const data = await api.workerShifts(workerId, { month });
      setShifts(data.shifts || []);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  }

  if (!user.caps.roster) return <p className="page">You do not have access to this screen.</p>;

  return (
    <ListShell
      eyebrow={t('common.operations')}
      title={t('shifts.title')}
      lede="Pick a worker and browse their shifts month by month — same detail as the worker profile table."
      primary={<Link className="button" to="/hr/board">{t('Open board')}</Link>}
      secondary={selectedWorker ? <Link className="button button-quiet" to={`/hr/workers/${selectedWorker.id}`}>{t('Worker profile')}</Link> : null}
      stats={stats}
      toolbar={(
        <>
          <label>Worker
            <select value={workerId} onChange={(e) => setParam('worker', e.target.value)}>
              <option value="">{workers.length ? t('Choose a worker') : t('No workers')}</option>
              {workers.map((worker) => (
                <option key={worker.id} value={worker.id}>{worker.name}</option>
              ))}
            </select>
          </label>
          <div className="cal-toolbar att-month-nav">
            <button className="button button-quiet" type="button" onClick={() => setParam('month', shiftMonth(month, -1))}>{t('Previous')}</button>
            <strong>{monthLabel(month)}</strong>
            <button className="button button-quiet" type="button" onClick={() => setParam('month', shiftMonth(month, 1))}>{t('Next')}</button>
          </div>
          <label>Month
            <input type="month" value={month} onChange={(e) => setParam('month', e.target.value)} />
          </label>
        </>
      )}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {!workerId ? <div className="empty-card">Choose a worker to view shifts.</div> : null}
      {workerId && loading ? <PageSkeleton rows={5} /> : null}
      {workerId && !loading && !shifts.length ? (
        <div className="empty-card">No shifts for {selectedWorker?.name || 'this worker'} in {monthLabel(month)}.</div>
      ) : null}
      {workerId && !loading && shifts.length ? (
        <div className="table-wrap">
          <table className="roster-neat-table">
            <thead>
              <tr>
                <th>{t('Date')}</th>
                <th>{t('Time')}</th>
                <th>{t('Site')}</th>
                <th>{t('Pay')}</th>
                <th>{t('Status')}</th>
                <th>{t('Notes')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shifts.map((shift) => {
                const status = statusOf(shift);
                return (
                  <tr key={shift.id}>
                    <td><strong>{shift.workDate}</strong></td>
                    <td>{shift.startTime}–{shift.endTime}</td>
                    <td>
                      {shift.clientName} · {shift.siteName}
                    </td>
                    <td>{shift.payAmount ? `AED ${shift.payAmount}` : '—'}</td>
                    <td><span className={`pill ${statusTone(status)}`}>{status}</span></td>
                    <td>{shift.notes || shift.rejectReason || '—'}</td>
                    <td className="row-actions">
                      {status === 'rejected' ? (
                        <>
                          <select
                            value={reassignTo[shift.id] || ''}
                            onChange={(e) => setReassignTo({ ...reassignTo, [shift.id]: e.target.value })}
                          >
                            <option value="">Reassign…</option>
                            {workers
                              .filter((worker) => Number(worker.id) !== Number(workerId))
                              .map((worker) => (
                                <option key={worker.id} value={worker.id}>{worker.name}</option>
                              ))}
                          </select>
                          <button className="button button-quiet" type="button" disabled={busyId === shift.id} onClick={() => reassign(shift)}>
                            {busyId === shift.id ? '…' : 'Save'}
                          </button>
                        </>
                      ) : (
                        <Link className="button button-quiet" to={`/hr/board?site=${shift.siteId || ''}&grain=day&day=${shift.workDate}`}>
                          {t('Board')}
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </ListShell>
  );
}
