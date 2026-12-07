import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useToast } from '../toast';

export function WorkerShiftsPanel({ workerId }) {
  const { t } = useT();
  const toast = useToast();
  const [shifts, setShifts] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [reassignTo, setReassignTo] = useState({});

  function load() {
    api.workerShifts(workerId)
      .then((data) => setShifts(data.shifts || []))
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    api.workers({}).then((data) => setWorkers(data.workers || [])).catch(() => setWorkers([]));
  }, [workerId]);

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
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  }

  if (error && !shifts.length) return <p className="banner banner-bad">{error}</p>;

  const pending = shifts.filter((row) => row.assignmentStatus === 'pending');
  const rejected = shifts.filter((row) => row.assignmentStatus === 'rejected');
  const accepted = shifts.filter((row) => row.assignmentStatus === 'accepted');

  return (
    <div className="stack">
      {error ? <p className="banner banner-bad">{error}</p> : null}
      <p className="hint">
        Pending {pending.length} · Accepted {accepted.length} · Rejected {rejected.length}.{' '}
        <Link to={`/hr/shifts?worker=${workerId || ''}`}>{t('Open shifts')}</Link>
        {' · '}
        <Link to="/hr/board">{t('Board')}</Link>
        {' '}to assign a date range.
      </p>
      {!shifts.length ? <div className="empty-card">No shifts assigned to this worker yet.</div> : null}
      {shifts.map((shift) => (
        <article className="panel" key={shift.id} style={{ padding: '0.85rem 1rem' }}>
          <div className="row-actions" style={{ justifyContent: 'space-between' }}>
            <strong>{shift.workDate} · {shift.startTime}–{shift.endTime}</strong>
            <span className={`pill${shift.assignmentStatus === 'rejected' ? ' pill-bad' : shift.assignmentStatus === 'pending' ? ' pill-wait' : ''}`}>
              {shift.assignmentStatus}
            </span>
          </div>
          <p>{shift.clientName} · {shift.siteName}</p>
          {shift.payAmount ? <p className="hint">Pay AED {shift.payAmount} / day</p> : null}
          {shift.rejectReason ? <p className="banner banner-bad">Rejected: {shift.rejectReason}</p> : null}
          {shift.assignmentStatus === 'rejected' ? (
            <div className="grid">
              <label>Reassign to
                <select
                  value={reassignTo[shift.id] || ''}
                  onChange={(event) => setReassignTo({ ...reassignTo, [shift.id]: event.target.value })}
                >
                  <option value="">Choose worker…</option>
                  {workers
                    .filter((worker) => Number(worker.id) !== Number(workerId))
                    .map((worker) => (
                      <option key={worker.id} value={worker.id}>{worker.name}</option>
                    ))}
                </select>
              </label>
              <div className="actions" style={{ alignItems: 'end' }}>
                <button className="button" type="button" disabled={busyId === shift.id} onClick={() => reassign(shift)}>
                  {busyId === shift.id ? '…' : 'Reassign'}
                </button>
              </div>
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
