import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

export function Roster() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [board, setBoard] = useState(null);
  const [draft, setDraft] = useState({ workDate: '', startTime: '08:00', endTime: '17:00', workerId: '', notes: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [warnings, setWarnings] = useState([]);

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

  if (!user.caps.roster) return <p className="page">You do not have access to this screen.</p>;
  if (error && !board) return <p className="page banner banner-bad">{error}</p>;
  if (!board) return <p className="page">Opening the roster…</p>;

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
      });
      setWarnings(created.warnings || []);
      setMessage(created.workerId ? 'Shift assigned.' : 'Open shift saved.');
      setDraft({ workDate: draft.workDate, startTime: '08:00', endTime: '17:00', workerId: '', notes: '' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  const readyWorkers = (board.workers || []).filter((worker) => worker.readiness === 'ready');

  return (
    <section className="page">
      <p className="eyebrow">Operations</p>
      <h1>Roster</h1>
      <p className="lede">
        Assign a ready worker to a company site with a specific date and time here.
        Long-term company placement stays on the worker profile — do not recreate shifts there.
      </p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {warnings.length ? <ul className="warn">{warnings.map((item) => <li key={item}>{item}</li>)}</ul> : null}
      <div className="filters">
        <label>Site
          <select value={board.siteId || ''} onChange={(e) => setParams({ site: e.target.value, week: board.week })}>
            {!board.sites.length ? <option value="">No sites yet</option> : null}
            {board.sites.map((site) => <option key={site.id} value={site.id}>{site.clientName} · {site.name}</option>)}
          </select>
        </label>
        <label>Week starting
          <input type="date" value={board.week} onChange={(e) => setParams({ site: String(board.siteId || ''), week: e.target.value })} />
        </label>
      </div>
      {!board.siteId ? <p className="empty-card">Create a site first, then open the roster.</p> : (
        <>
          <form className="panel" onSubmit={addShift}>
            <h2>Add shift</h2>
            <div className="grid">
              <label>Date
                <select required value={draft.workDate} onChange={(e) => setDraft({ ...draft, workDate: e.target.value })}>
                  {board.dates.map((date) => <option key={date} value={date}>{date}</option>)}
                </select>
              </label>
              <label>Start<input type="time" value={draft.startTime} onChange={(e) => setDraft({ ...draft, startTime: e.target.value })} /></label>
              <label>End<input type="time" value={draft.endTime} onChange={(e) => setDraft({ ...draft, endTime: e.target.value })} /></label>
              <label>Worker
                <select value={draft.workerId} onChange={(e) => setDraft({ ...draft, workerId: e.target.value })}>
                  <option value="">Open shift</option>
                  {readyWorkers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
                </select>
              </label>
              <label>Notes<input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></label>
            </div>
            <div className="actions"><button className="button" type="submit">Save shift</button></div>
            {!readyWorkers.length ? <p className="hint">No ready workers yet. Finish onboarding and documents first.</p> : null}
          </form>
          <div className="roster-week">
            {board.dates.map((date) => {
              const dayShifts = board.shifts.filter((shift) => shift.workDate === date);
              return (
                <article className="roster-day" key={date}>
                  <h3>{date}</h3>
                  {dayShifts.length ? dayShifts.map((shift) => (
                    <div className="roster-shift" key={shift.id}>
                      <strong>{shift.startTime}–{shift.endTime}</strong>
                      <p>{shift.workerName || 'Open'}</p>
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
                          {readyWorkers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
                          {shift.workerId && !readyWorkers.some((worker) => worker.id === shift.workerId) ? (
                            <option value={shift.workerId}>{shift.workerName}</option>
                          ) : null}
                        </select>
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
                </article>
              );
            })}
          </div>
          {board.sites.find((site) => site.id === board.siteId) ? (
            <p className="hint"><Link to={`/hr/sites/${board.siteId}`}>Site details</Link></p>
          ) : null}
        </>
      )}
    </section>
  );
}
