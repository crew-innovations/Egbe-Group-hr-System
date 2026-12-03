import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { ListShell } from '../components/ListShell';
import { useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

function weekdayLabel(date) {
  try {
    return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00`));
  } catch {
    return date;
  }
}

function statusClass(status) {
  if (status === 'rejected') return 'roster-chip-rejected';
  if (status === 'pending') return 'roster-chip-pending';
  if (status === 'accepted') return 'roster-chip-accepted';
  return 'roster-chip-open';
}

export function Roster() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const creating = params.get('new') === '1';
  const [board, setBoard] = useState(null);
  const [draft, setDraft] = useState({
    startDate: '', endDate: '', startTime: '08:00', endTime: '17:00', workerId: '', notes: '', payAmount: '',
  });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [warnings, setWarnings] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [saving, setSaving] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [panel, setPanel] = useState({ workerId: '', payAmount: '', paidAmount: '' });

  function load() {
    const query = {};
    if (params.get('site')) query.site = params.get('site');
    if (params.get('week')) query.week = params.get('week');
    api.roster(query).then((data) => {
      setBoard(data);
      if (!params.get('site') && data.siteId) {
        setParams({ site: String(data.siteId), week: data.week }, { replace: true });
      }
      setDraft((current) => ({
        ...current,
        startDate: current.startDate || data.dates?.[0] || '',
        endDate: current.endDate || data.dates?.[0] || '',
      }));
    }).catch((err) => setError(err.message));
  }

  function patchShift(saved) {
    setBoard((current) => {
      if (!current) return current;
      const list = Array.isArray(saved) ? saved : [saved];
      let shifts = [...current.shifts];
      for (const item of list) {
        const exists = shifts.some((shift) => shift.id === item.id);
        shifts = exists
          ? shifts.map((shift) => (shift.id === item.id ? { ...shift, ...item } : item.id === shift.id ? item : shift))
          : [...shifts, item];
      }
      return { ...current, shifts };
    });
  }

  function removeShiftLocal(id) {
    setBoard((current) => (current ? { ...current, shifts: current.shifts.filter((shift) => shift.id !== id) } : current));
    if (selectedId === id) setSelectedId(null);
  }

  useEffect(() => {
    if (user.caps.roster) load();
  }, [user.caps.roster, params]);

  const selected = useMemo(
    () => (board?.shifts || []).find((shift) => shift.id === selectedId) || null,
    [board, selectedId],
  );

  useEffect(() => {
    if (!selected) return;
    setPanel({
      workerId: selected.workerId ? String(selected.workerId) : '',
      payAmount: selected.payAmount || '',
      paidAmount: '',
    });
  }, [selectedId]);

  const stats = useMemo(() => {
    if (!board) return [];
    const shifts = board.shifts || [];
    const assigned = shifts.filter((s) => s.workerId).length;
    const pending = shifts.filter((s) => s.assignmentStatus === 'pending').length;
    const open = shifts.filter((s) => !s.workerId).length;
    return [
      { key: 'shifts', label: 'Shifts this week', value: shifts.length, tone: 'green', icon: 'R' },
      { key: 'assigned', label: 'Assigned', value: assigned, tone: 'gold', icon: '✓' },
      { key: 'pending', label: 'Awaiting accept', value: pending, tone: pending ? 'warn' : 'green', icon: 'P' },
      { key: 'open', label: 'Open slots', value: open, tone: 'green', icon: 'O' },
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
    setSaving(true);
    try {
      const created = await api.createShift({
        siteId: board.siteId,
        startDate: draft.startDate,
        endDate: draft.endDate || draft.startDate,
        startTime: draft.startTime,
        endTime: draft.endTime,
        workerId: draft.workerId ? Number(draft.workerId) : null,
        notes: draft.notes,
        payAmount: draft.payAmount === '' ? undefined : draft.payAmount,
      });
      const list = created.shifts || [created];
      setWarnings(created.warnings || list[0]?.warnings || []);
      const note = draft.workerId
        ? `Assigned ${list.length} day(s) — worker must accept.`
        : `Saved ${list.length} open shift(s).`;
      setMessage(note);
      toast.success(note);
      setDraft({
        startDate: draft.startDate,
        endDate: draft.endDate || draft.startDate,
        startTime: '08:00',
        endTime: '17:00',
        workerId: '',
        notes: '',
        payAmount: '',
      });
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
      patchShift(list);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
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

  function matchesFilters(shift) {
    if (statusFilter !== 'all') {
      const status = shift.assignmentStatus || (shift.workerId ? 'accepted' : 'open');
      if (status !== statusFilter) return false;
    }
    if (!q) return true;
    return String(shift.workerName || '').toLowerCase().includes(q)
      || String(shift.notes || '').toLowerCase().includes(q)
      || String(shift.startTime || '').includes(q);
  }

  return (
    <ListShell
      eyebrow="Operations"
      title="Roster"
      lede="Compact week board. Click a shift chip to assign, set pay, or delete."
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
          <label>Find
            <input value={search} placeholder="Worker or note" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </>
      )}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {warnings.length ? <ul className="warn">{warnings.map((item) => <li key={item}>{item}</li>)}</ul> : null}

      {!board.siteId ? <div className="empty-card">Create a site first, then open the roster.</div> : (
        <>
          <div className="chips" style={{ marginTop: '0.75rem' }}>
            {[
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending' },
              { id: 'accepted', label: 'Accepted' },
              { id: 'open', label: 'Open' },
              { id: 'rejected', label: 'Rejected' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`chip${statusFilter === item.id ? ' chip-on' : ''}`}
                onClick={() => setStatusFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {creating ? (
            <form className="section-card" style={{ marginTop: '1rem' }} onSubmit={addShift}>
              <div className="section-card-head">
                <h3>Add shift</h3>
                <button className="button button-quiet" type="button" onClick={() => setParam('new', '')}>Cancel</button>
              </div>
              <div className="grid">
                <label>Start date
                  <input
                    type="date"
                    required
                    value={draft.startDate}
                    onChange={(e) => setDraft({
                      ...draft,
                      startDate: e.target.value,
                      endDate: draft.endDate && draft.endDate < e.target.value ? e.target.value : draft.endDate,
                    })}
                  />
                </label>
                <label>End date
                  <input
                    type="date"
                    required
                    value={draft.endDate || draft.startDate}
                    min={draft.startDate}
                    onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
                  />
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
                <label>Pay (AED / day)
                  <input type="number" min="0" step="0.01" value={draft.payAmount} onChange={(e) => setDraft({ ...draft, payAmount: e.target.value })} />
                </label>
                <label>Notes<input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></label>
              </div>
              <div className="form-actions">
                <button className="button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save shift(s)'}</button>
              </div>
            </form>
          ) : null}

          <div className="roster-board">
            <div className="roster-week">
              {board.dates.map((date) => {
                const dayShifts = board.shifts.filter((shift) => shift.workDate === date && matchesFilters(shift));
                return (
                  <article className="roster-day" key={date}>
                    <div className="roster-day-head">
                      <h3>{weekdayLabel(date)}</h3>
                      <span className="pill">{dayShifts.length}</span>
                    </div>
                    {dayShifts.length ? dayShifts.map((shift) => {
                      const status = shift.assignmentStatus || (shift.workerId ? 'accepted' : 'open');
                      return (
                        <button
                          type="button"
                          key={shift.id}
                          className={`roster-chip ${statusClass(status)}${selectedId === shift.id ? ' is-selected' : ''}`}
                          onClick={() => setSelectedId(shift.id)}
                        >
                          <strong>{shift.startTime}–{shift.endTime}</strong>
                          <span>{shift.workerName || 'Open slot'}</span>
                          <span className="roster-chip-meta">
                            {status}
                            {shift.payAmount ? ` · AED ${shift.payAmount}` : ''}
                          </span>
                        </button>
                      );
                    }) : <p className="hint">No shifts</p>}
                    <button
                      className="button button-quiet roster-add-day"
                      type="button"
                      onClick={() => {
                        setDraft((current) => ({ ...current, startDate: date, endDate: date }));
                        setParam('new', '1');
                      }}
                    >
                      + Shift
                    </button>
                  </article>
                );
              })}
            </div>

            <aside className="roster-panel section-card">
              {!selected ? (
                <>
                  <h3>Shift details</h3>
                  <p className="hint">Select a chip to assign a worker, set pay, mark paid, or delete.</p>
                </>
              ) : (
                <>
                  <div className="section-card-head">
                    <div>
                      <h3>{selected.workDate}</h3>
                      <p className="hint">{selected.startTime}–{selected.endTime}</p>
                    </div>
                    <button className="button button-quiet" type="button" onClick={() => setSelectedId(null)}>Close</button>
                  </div>
                  <p>
                    <span className={`pill ${selected.assignmentStatus === 'pending' ? 'pill-wait' : selected.assignmentStatus === 'rejected' ? 'pill-bad' : ''}`}>
                      {selected.assignmentStatus || (selected.workerId ? 'accepted' : 'open')}
                    </span>
                  </p>
                  {selected.rejectReason ? <p className="hint">Reject reason: {selected.rejectReason}</p> : null}
                  {selected.notes ? <p className="hint">{selected.notes}</p> : null}

                  <label>Worker
                    <select
                      value={panel.workerId}
                      onChange={(e) => setPanel({ ...panel, workerId: e.target.value })}
                    >
                      <option value="">Open</option>
                      {allWorkers.map((worker) => (
                        <option key={worker.id} value={worker.id}>{worker.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>Pay (AED / day)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={panel.payAmount}
                      onChange={(e) => setPanel({ ...panel, payAmount: e.target.value })}
                    />
                  </label>
                  <div className="form-actions">
                    <button
                      className="button"
                      type="button"
                      onClick={async () => {
                        try {
                          const workerId = panel.workerId ? Number(panel.workerId) : null;
                          const saved = selected.assignmentStatus === 'rejected' && workerId
                            ? await api.reassignShift(selected.id, { workerId, payAmount: panel.payAmount })
                            : await api.updateShift(selected.id, {
                              workerId,
                              payAmount: panel.payAmount === '' ? '' : panel.payAmount,
                            });
                          patchShift(saved);
                          setMessage(workerId ? 'Saved — waiting for accept if newly assigned.' : 'Shift updated.');
                          toast.success('Shift saved.');
                        } catch (err) {
                          setError(err.message);
                          toast.error(err.message);
                        }
                      }}
                    >
                      Save
                    </button>
                    {selected.workerId && selected.payAmount && Number(selected.paidAmount || 0) < Number(selected.payAmount) ? (
                      <>
                        <input
                          style={{ width: '6rem' }}
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="Paid amt"
                          value={panel.paidAmount}
                          onChange={(e) => setPanel({ ...panel, paidAmount: e.target.value })}
                        />
                        <button
                          className="button button-quiet"
                          type="button"
                          onClick={async () => {
                            try {
                              const saved = await api.payShift(selected.id, { amount: panel.paidAmount || selected.payAmount });
                              patchShift({ ...selected, ...saved });
                              toast.success('Shift payment recorded.');
                            } catch (err) {
                              toast.error(err.message);
                            }
                          }}
                        >
                          Mark paid
                        </button>
                      </>
                    ) : null}
                    <button
                      className="button button-quiet"
                      type="button"
                      onClick={async () => {
                        if (!window.confirm('Delete this shift?')) return;
                        try {
                          await api.deleteShift(selected.id);
                          removeShiftLocal(selected.id);
                          toast.success('Shift deleted.');
                        } catch (err) {
                          toast.error(err.message);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </>
              )}
            </aside>
          </div>
        </>
      )}
    </ListShell>
  );
}
