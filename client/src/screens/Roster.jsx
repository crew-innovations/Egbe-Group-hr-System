import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';
import { useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

function weekdayLabel(date) {
  try {
    return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00`));
  } catch {
    return date;
  }
}

export function Roster() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const creating = params.get('new') === '1';
  const [board, setBoard] = useState(null);
  const [draft, setDraft] = useState({
    workDate: '', startTime: '08:00', endTime: '17:00', workerId: '', notes: '', payAmount: '',
  });
  const [payDraft, setPayDraft] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [warnings, setWarnings] = useState([]);
  const [search, setSearch] = useState('');

  function load() {
    const query = {};
    if (params.get('site')) query.site = params.get('site');
    if (params.get('week')) query.week = params.get('week');
    api.roster(query).then((data) => {
      setBoard(data);
      if (!params.get('site') && data.siteId) {
        setParams({ site: String(data.siteId), week: data.week }, { replace: true });
      }
      setDraft((current) => ({ ...current, workDate: current.workDate || data.dates?.[0] || '' }));
    }).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.roster) load();
  }, [user.caps.roster, params]);

  const stats = useMemo(() => {
    if (!board) return [];
    const shifts = board.shifts || [];
    const assigned = shifts.filter((s) => s.workerId).length;
    const open = shifts.filter((s) => !s.workerId).length;
    const daysWith = new Set(shifts.map((s) => s.workDate)).size;
    return [
      { key: 'shifts', label: 'Shifts this week', value: shifts.length, tone: 'green', icon: 'R' },
      { key: 'assigned', label: 'Assigned', value: assigned, tone: 'gold', icon: '✓' },
      { key: 'open', label: 'Open slots', value: open, tone: 'green', icon: 'O' },
      { key: 'days', label: 'Days covered', value: daysWith, tone: 'green', icon: 'D' },
    ];
  }, [board]);

  if (!user.caps.roster) return <p className="page">You do not have access to this screen.</p>;
  if (error && !board) return <p className="page banner banner-bad">{error}</p>;
  if (!board) return <PageSkeleton />;

  async function addShift(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    setWarnings([]);
    try {
      const created = await api.createShift({
        siteId: board.siteId,
        workDate: draft.workDate,
        startTime: draft.startTime,
        endTime: draft.endTime,
        workerId: draft.workerId ? Number(draft.workerId) : null,
        notes: draft.notes,
        payAmount: draft.payAmount === '' ? undefined : draft.payAmount,
      });
      setWarnings(created.warnings || []);
      const note = created.workerId ? 'Shift assigned.' : 'Open shift saved.';
      setMessage(note);
      toast.success(note);
      setDraft({
        workDate: draft.workDate, startTime: '08:00', endTime: '17:00', workerId: '', notes: '', payAmount: '',
      });
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  const allWorkers = board.workers || [];
  const q = search.trim().toLowerCase();

  function setParam(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  return (
    <ListShell
      eyebrow="Operations"
      title="Roster"
      lede="Assign workers to a site by date and time. Incomplete documents warn — they do not block assignment."
      primary={board.siteId ? <button className="button" type="button" onClick={() => setParam('new', '1')}>Add shift</button> : null}
      secondary={board.siteId ? <Link className="button button-quiet" to={`/hr/sites/${board.siteId}`}>Site details</Link> : null}
      stats={stats}
      toolbar={(
        <>
          <label>Site
            <select value={board.siteId || ''} onChange={(e) => setParams({ site: e.target.value, week: board.week })}>
              {!board.sites.length ? <option value="">No sites yet</option> : null}
              {board.sites.map((site) => <option key={site.id} value={site.id}>{site.clientName} · {site.name}</option>)}
            </select>
          </label>
          <label>Week starting
            <input type="date" value={board.week} onChange={(e) => setParams({ site: String(board.siteId || ''), week: e.target.value })} />
          </label>
          <label>Find worker
            <input value={search} placeholder="Filter assign list" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </>
      )}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {warnings.length ? <ul className="warn">{warnings.map((item) => <li key={item}>{item}</li>)}</ul> : null}

      {!board.siteId ? <div className="empty-card">Create a site first, then open the roster.</div> : (
        <>
          {creating ? (
            <form className="section-card" style={{ marginTop: '1rem' }} onSubmit={addShift}>
              <div className="section-card-head">
                <h3>Add shift</h3>
                <button className="button button-quiet" type="button" onClick={() => setParam('new', '')}>Cancel</button>
              </div>
              <div className="grid">
                <label>Date
                  <select required value={draft.workDate} onChange={(e) => setDraft({ ...draft, workDate: e.target.value })}>
                    {board.dates.map((date) => <option key={date} value={date}>{weekdayLabel(date)}</option>)}
                  </select>
                </label>
                <label>Start<input type="time" value={draft.startTime} onChange={(e) => setDraft({ ...draft, startTime: e.target.value })} /></label>
                <label>End<input type="time" value={draft.endTime} onChange={(e) => setDraft({ ...draft, endTime: e.target.value })} /></label>
                <label>Worker
                  <select value={draft.workerId} onChange={(e) => setDraft({ ...draft, workerId: e.target.value })}>
                    <option value="">Open shift</option>
                    {allWorkers
                      .filter((worker) => !q || worker.name.toLowerCase().includes(q))
                      .map((worker) => (
                        <option key={worker.id} value={worker.id}>
                          {worker.name}{worker.readiness === 'blocked' ? ' (docs incomplete)' : ''}
                        </option>
                      ))}
                  </select>
                </label>
                <label>Notes<input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></label>
                <label>Shift pay (optional AED)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Leave blank if not used"
                    value={draft.payAmount}
                    onChange={(e) => setDraft({ ...draft, payAmount: e.target.value })}
                  />
                </label>
              </div>
              <div className="form-actions"><button className="button" type="submit">Save shift</button></div>
              {!allWorkers.length ? <p className="hint">No workers in the directory yet.</p> : null}
            </form>
          ) : null}

          <div className="roster-week">
            {board.dates.map((date) => {
              const dayShifts = board.shifts.filter((shift) => shift.workDate === date);
              return (
                <article className="roster-day" key={date}>
                  <div className="roster-day-head">
                    <h3>{weekdayLabel(date)}</h3>
                    <span className="pill">{dayShifts.length}</span>
                  </div>
                  {dayShifts.length ? dayShifts.map((shift) => (
                    <div className={`roster-shift${shift.workerId ? '' : ' roster-shift-open'}`} key={shift.id}>
                      <strong>{shift.startTime}–{shift.endTime}</strong>
                      <p>{shift.workerName || 'Open slot'}</p>
                      {shift.notes ? <p className="hint">{shift.notes}</p> : null}
                      {shift.payAmount ? (
                        <p className="hint">
                          Pay AED {shift.payAmount}
                          {Number(shift.paidAmount || 0) > 0 ? ` · paid ${shift.paidAmount}` : ' · unpaid'}
                        </p>
                      ) : null}
                      <div className="row-actions">
                        <select
                          aria-label={`Assign worker for ${shift.startTime}`}
                          value={shift.workerId || ''}
                          onChange={async (event) => {
                            setError('');
                            setWarnings([]);
                            try {
                              const saved = await api.updateShift(shift.id, { workerId: event.target.value ? Number(event.target.value) : null });
                              setWarnings(saved.warnings || []);
                              setMessage(event.target.value ? 'Worker assigned.' : 'Shift left open.');
                              load();
                            } catch (err) {
                              setError(err.message);
                            }
                          }}
                        >
                          <option value="">Open</option>
                          {allWorkers
                            .filter((worker) => !q || worker.name.toLowerCase().includes(q) || worker.id === shift.workerId)
                            .map((worker) => (
                              <option key={worker.id} value={worker.id}>
                                {worker.name}{worker.readiness === 'blocked' ? ' (docs incomplete)' : ''}
                              </option>
                            ))}
                          {shift.workerId && !allWorkers.some((worker) => worker.id === shift.workerId) ? (
                            <option value={shift.workerId}>{shift.workerName}</option>
                          ) : null}
                        </select>
                        <input
                          style={{ width: '5.5rem' }}
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="Pay"
                          title="Optional shift pay"
                          defaultValue={shift.payAmount || ''}
                          onBlur={async (event) => {
                            const value = event.target.value;
                            if (String(value) === String(shift.payAmount || '')) return;
                            try {
                              await api.updateShift(shift.id, { payAmount: value === '' ? '' : value });
                              load();
                            } catch (err) {
                              setError(err.message);
                            }
                          }}
                        />
                        {shift.workerId && shift.payAmount && Number(shift.paidAmount || 0) < Number(shift.payAmount) ? (
                          <>
                            <input
                              style={{ width: '5rem' }}
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder="Paid"
                              value={payDraft[shift.id] ?? ''}
                              onChange={(e) => setPayDraft({ ...payDraft, [shift.id]: e.target.value })}
                            />
                            <button
                              className="button button-quiet"
                              type="button"
                              onClick={async () => {
                                try {
                                  await api.payShift(shift.id, { amount: payDraft[shift.id] });
                                  setPayDraft({ ...payDraft, [shift.id]: '' });
                                  setMessage('Shift payment recorded.');
                                  load();
                                } catch (err) {
                                  setError(err.message);
                                }
                              }}
                            >
                              Mark paid
                            </button>
                          </>
                        ) : null}
                        <IconButton name="trash" tone="danger" label="Delete shift" onClick={async () => {
                          if (!window.confirm('Delete this shift?')) return;
                          try {
                            await api.deleteShift(shift.id);
                            load();
                          } catch (err) {
                            setError(err.message);
                          }
                        }} />
                      </div>
                    </div>
                  )) : <p className="hint">No shifts</p>}
                  <button
                    className="button button-quiet roster-add-day"
                    type="button"
                    onClick={() => {
                      setDraft((current) => ({ ...current, workDate: date }));
                      setParam('new', '1');
                    }}
                  >
                    + Shift
                  </button>
                </article>
              );
            })}
          </div>
        </>
      )}
    </ListShell>
  );
}
