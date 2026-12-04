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
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date(`${date}T12:00:00`));
  } catch {
    return date;
  }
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
  const [editing, setEditing] = useState(false);
  const [panel, setPanel] = useState({ workerId: '', payAmount: '', notes: '', startTime: '08:00', endTime: '17:00' });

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
          ? shifts.map((shift) => (shift.id === item.id ? { ...shift, ...item } : shift))
          : [...shifts, item];
      }
      return { ...current, shifts };
    });
  }

  function removeShiftLocal(id) {
    setBoard((current) => (current ? { ...current, shifts: current.shifts.filter((shift) => shift.id !== id) } : current));
    if (selectedId === id) {
      setSelectedId(null);
      setEditing(false);
    }
  }

  function openShiftDetail(id) {
    setSelectedId(id);
    setEditing(false);
  }

  function closeShiftPanel() {
    setSelectedId(null);
    setEditing(false);
  }

  useEffect(() => {
    if (user.caps.roster) load();
  }, [user.caps.roster, params]);

  const selectedSite = useMemo(
    () => (board?.sites || []).find((site) => String(site.id) === String(board?.siteId)) || null,
    [board],
  );

  const selected = useMemo(
    () => (board?.shifts || []).find((shift) => shift.id === selectedId) || null,
    [board, selectedId],
  );

  useEffect(() => {
    if (!selected) return;
    setPanel({
      workerId: selected.workerId ? String(selected.workerId) : '',
      payAmount: selected.payAmount || '',
      notes: selected.notes || '',
      startTime: selected.startTime || '08:00',
      endTime: selected.endTime || '17:00',
    });
  }, [selectedId]);

  const q = search.trim().toLowerCase();

  function matchesFilters(shift) {
    if (statusFilter !== 'all' && statusOf(shift) !== statusFilter) return false;
    if (!q) return true;
    return String(shift.workerName || '').toLowerCase().includes(q)
      || String(shift.notes || '').toLowerCase().includes(q)
      || String(shift.startTime || '').includes(q)
      || String(shift.payAmount || '').includes(q);
  }

  const workerRows = useMemo(() => {
    if (!board) return [];
    const map = new Map();

    for (const worker of board.workers || []) {
      if (q && !worker.name.toLowerCase().includes(q)) continue;
      map.set(String(worker.id), {
        key: String(worker.id),
        workerId: worker.id,
        name: worker.name,
        shiftsByDate: Object.fromEntries((board.dates || []).map((date) => [date, []])),
      });
    }

    map.set('open', {
      key: 'open',
      workerId: null,
      name: 'Open slots',
      shiftsByDate: Object.fromEntries((board.dates || []).map((date) => [date, []])),
    });

    for (const shift of board.shifts || []) {
      if (!matchesFilters(shift)) continue;
      const key = shift.workerId ? String(shift.workerId) : 'open';
      if (!map.has(key)) {
        if (q && !(shift.workerName || '').toLowerCase().includes(q)) continue;
        map.set(key, {
          key,
          workerId: shift.workerId || null,
          name: shift.workerName || 'Unknown worker',
          shiftsByDate: Object.fromEntries((board.dates || []).map((date) => [date, []])),
        });
      }
      const row = map.get(key);
      if (!row.shiftsByDate[shift.workDate]) row.shiftsByDate[shift.workDate] = [];
      row.shiftsByDate[shift.workDate].push(shift);
    }

    const openRow = map.get('open');
    const hasOpen = openRow && Object.values(openRow.shiftsByDate).some((list) => list.length);
    const rows = [...map.values()].filter((row) => {
      if (row.key === 'open') return hasOpen;
      return true;
    });

    rows.sort((a, b) => {
      if (a.key === 'open') return 1;
      if (b.key === 'open') return -1;
      return a.name.localeCompare(b.name);
    });
    return rows;
  }, [board, search, statusFilter]);

  const stats = useMemo(() => {
    if (!board) return [];
    const shifts = board.shifts || [];
    const assigned = shifts.filter((s) => s.workerId).length;
    const pending = shifts.filter((s) => statusOf(s) === 'pending').length;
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
        ? `Assigned ${list.length} day(s) — waiting for worker approval.`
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
      lede={selectedSite ? `${selectedSite.clientName} · ${selectedSite.name}` : 'Workers down the first column, days across the top. Click a shift for details.'}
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
            <input value={search} placeholder="Worker name" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </>
      )}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {warnings.length ? <ul className="warn">{warnings.map((item) => <li key={item}>{item}</li>)}</ul> : null}

      {!board.siteId ? <div className="empty-card">Create a site first, then open the roster.</div> : (
        <>
          <div className="filter-tabs" style={{ marginTop: '0.75rem' }}>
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
                className={`filter-tab${statusFilter === item.id ? ' is-on' : ''}`}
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
              <p className="hint">Assigning a worker keeps the shift pending until they accept.</p>
              <div className="grid">
                <label>Start date
                  <input type="date" required value={draft.startDate} onChange={(e) => setDraft({
                    ...draft,
                    startDate: e.target.value,
                    endDate: draft.endDate && draft.endDate < e.target.value ? e.target.value : draft.endDate,
                  })} />
                </label>
                <label>End date
                  <input type="date" required value={draft.endDate || draft.startDate} min={draft.startDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} />
                </label>
                <label>Start<input type="time" value={draft.startTime} onChange={(e) => setDraft({ ...draft, startTime: e.target.value })} /></label>
                <label>End<input type="time" value={draft.endTime} onChange={(e) => setDraft({ ...draft, endTime: e.target.value })} /></label>
                <label>Worker
                  <select value={draft.workerId} onChange={(e) => setDraft({ ...draft, workerId: e.target.value })}>
                    <option value="">Open shift</option>
                    {(board.workers || []).map((worker) => (
                      <option key={worker.id} value={worker.id}>{worker.name}</option>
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

          <div className={`roster-table-layout${selected ? ' has-panel' : ''}`}>
            <div className="roster-table-card section-card">
              <div className="roster-matrix-scroll">
                <table className="roster-neat-table">
                  <thead>
                    <tr>
                      <th className="roster-neat-worker">Worker</th>
                      {(board.dates || []).map((date) => (
                        <th key={date}>
                          <div className="roster-neat-day">
                            <strong>{weekdayLabel(date)}</strong>
                            <span className="hint">{date}</span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {workerRows.length ? workerRows.map((row) => (
                      <tr key={row.key}>
                        <th className="roster-neat-worker">
                          <div className="roster-neat-worker-cell">
                            <strong>{row.name}</strong>
                            {row.key === 'open' ? <span className="pill pill-warn">open</span> : null}
                          </div>
                        </th>
                        {(board.dates || []).map((date) => {
                          const cells = row.shiftsByDate[date] || [];
                          return (
                            <td key={`${row.key}-${date}`}>
                              <div className="roster-neat-cell">
                                {cells.length ? cells.map((shift) => {
                                  const status = statusOf(shift);
                                  const pay = shift.payAmount || shift.paidAmount || '';
                                  return (
                                    <button
                                      type="button"
                                      key={shift.id}
                                      className={`roster-neat-shift ${status}${selectedId === shift.id ? ' is-selected' : ''}`}
                                      onClick={() => openShiftDetail(shift.id)}
                                    >
                                      <strong>{shift.startTime}–{shift.endTime}</strong>
                                      <span className={`pill ${statusTone(status)}`}>{status}</span>
                                      <div className="roster-neat-pay">
                                        {pay ? <>Pay <strong>AED {pay}</strong></> : <span className="hint">No pay set</span>}
                                      </div>
                                      {shift.notes ? <div className="hint">{shift.notes}</div> : null}
                                    </button>
                                  );
                                }) : (
                                  <button
                                    type="button"
                                    className="roster-neat-empty"
                                    onClick={() => {
                                      setDraft((current) => ({
                                        ...current,
                                        startDate: date,
                                        endDate: date,
                                        workerId: row.workerId ? String(row.workerId) : '',
                                      }));
                                      setParam('new', '1');
                                    }}
                                  >
                                    + Add
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={(board.dates?.length || 0) + 1}>
                          <div className="empty-card">No workers or shifts in this view.</div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {selected ? (
              <aside className="roster-panel section-card">
                <div className="section-card-head">
                  <div>
                    <h3>{editing ? 'Edit shift' : 'Shift detail'}</h3>
                    <p className="hint">{selected.workDate} · {selected.startTime}–{selected.endTime}</p>
                  </div>
                  <div className="roster-panel-actions">
                    {!editing ? (
                      <IconButton name="edit" label="Edit shift" onClick={() => setEditing(true)} />
                    ) : null}
                    <button className="button button-quiet" type="button" onClick={closeShiftPanel}>Close</button>
                  </div>
                </div>

                {!editing ? (
                  <div className="roster-shift-detail">
                    <p>
                      <span className={`pill ${statusTone(statusOf(selected))}`}>{statusOf(selected)}</span>
                    </p>
                    <dl className="roster-detail-list">
                      <div>
                        <dt>Worker</dt>
                        <dd>{selected.workerName || 'Open slot'}</dd>
                      </div>
                      <div>
                        <dt>Time</dt>
                        <dd>{selected.startTime}–{selected.endTime}</dd>
                      </div>
                      <div>
                        <dt>Pay</dt>
                        <dd>
                          {(selected.payAmount || selected.paidAmount)
                            ? `AED ${selected.payAmount || selected.paidAmount}`
                            : 'Not set'}
                        </dd>
                      </div>
                      <div>
                        <dt>Notes</dt>
                        <dd>{selected.notes || '—'}</dd>
                      </div>
                    </dl>
                    {selected.rejectReason ? <p className="hint">Reject reason: {selected.rejectReason}</p> : null}
                  </div>
                ) : (
                  <>
                    <p>
                      <span className={`pill ${statusTone(statusOf(selected))}`}>{statusOf(selected)}</span>
                    </p>
                    {selected.rejectReason ? <p className="hint">Reject reason: {selected.rejectReason}</p> : null}
                    <label>Worker
                      <select value={panel.workerId} onChange={(e) => setPanel({ ...panel, workerId: e.target.value })}>
                        <option value="">Open</option>
                        {(board.workers || []).map((worker) => (
                          <option key={worker.id} value={worker.id}>{worker.name}</option>
                        ))}
                      </select>
                    </label>
                    <label>Start
                      <input type="time" value={panel.startTime} onChange={(e) => setPanel({ ...panel, startTime: e.target.value })} />
                    </label>
                    <label>End
                      <input type="time" value={panel.endTime} onChange={(e) => setPanel({ ...panel, endTime: e.target.value })} />
                    </label>
                    <label>Pay (AED / day)
                      <input type="number" min="0" step="0.01" value={panel.payAmount} onChange={(e) => setPanel({ ...panel, payAmount: e.target.value })} />
                    </label>
                    <label>Notes
                      <input value={panel.notes} onChange={(e) => setPanel({ ...panel, notes: e.target.value })} />
                    </label>
                    <p className="hint">Saving an assignment stays pending until the worker accepts.</p>
                    <div className="form-actions">
                      <button
                        className="button"
                        type="button"
                        onClick={async () => {
                          try {
                            const workerId = panel.workerId ? Number(panel.workerId) : null;
                            const body = {
                              workerId,
                              startTime: panel.startTime,
                              endTime: panel.endTime,
                              payAmount: panel.payAmount === '' ? '' : panel.payAmount,
                              notes: panel.notes,
                            };
                            const saved = selected.assignmentStatus === 'rejected' && workerId
                              ? await api.reassignShift(selected.id, body)
                              : await api.updateShift(selected.id, body);
                            patchShift(saved);
                            setEditing(false);
                            toast.success(workerId ? 'Saved — waiting for approval.' : 'Shift updated.');
                          } catch (err) {
                            toast.error(err.message);
                          }
                        }}
                      >
                        Save
                      </button>
                      <button className="button button-quiet" type="button" onClick={() => setEditing(false)}>
                        Cancel
                      </button>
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
            ) : null}
          </div>
        </>
      )}
    </ListShell>
  );
}
