import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';
import { useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

function weekdayLabel(date, grain = 'week') {
  if (grain === 'year' && /^\d{4}-\d{2}$/.test(date)) {
    const [year, mon] = date.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, { month: 'short' }).format(new Date(year, mon - 1, 1));
  }
  try {
    return new Intl.DateTimeFormat(undefined, {
      weekday: grain === 'month' ? 'narrow' : 'short',
      day: 'numeric',
      month: grain === 'day' ? 'short' : undefined,
    }).format(new Date(`${date}T12:00:00`));
  } catch {
    return date;
  }
}

function columnKey(date, grain) {
  if (grain === 'year') return String(date).slice(0, 7);
  return date;
}

function shiftColumnKey(shift, grain) {
  return grain === 'year' ? String(shift.workDate).slice(0, 7) : shift.workDate;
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

function shiftsHref(workerId, board) {
  const params = new URLSearchParams();
  if (workerId) params.set('worker', String(workerId));
  const key = String(board?.periodKey || board?.anchor || board?.week || '');
  const month = /^\d{4}-\d{2}/.test(key) ? key.slice(0, 7) : '';
  if (month) params.set('month', month);
  const qs = params.toString();
  return qs ? `/hr/shifts?${qs}` : '/hr/shifts';
}

export function Roster() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const creating = params.get('new') === '1';
  const grain = ['day', 'week', 'month', 'year'].includes(params.get('grain')) ? params.get('grain') : 'week';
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

  function boardQueryFromParams() {
    const query = { grain };
    if (params.get('site')) query.site = params.get('site');
    if (grain === 'day' && params.get('day')) query.day = params.get('day');
    else if (grain === 'month' && params.get('month')) query.month = params.get('month');
    else if (grain === 'year' && params.get('year')) query.year = params.get('year');
    else if (params.get('week')) query.week = params.get('week');
    else if (params.get('day')) query.day = params.get('day');
    return query;
  }

  function syncBoardParams(data) {
    const next = new URLSearchParams(params);
    let changed = false;
    if (!params.get('site') && data.siteId) {
      next.set('site', String(data.siteId));
      changed = true;
    }
    const nextGrain = data.grain || grain;
    if (params.get('grain') !== nextGrain) {
      next.set('grain', nextGrain);
      changed = true;
    }
    if (nextGrain === 'day' && params.get('day') !== (data.periodKey || data.anchor)) {
      next.set('day', data.periodKey || data.anchor);
      changed = true;
    }
    if (nextGrain === 'week' && params.get('week') !== (data.week || data.anchor)) {
      next.set('week', data.week || data.anchor);
      changed = true;
    }
    if (nextGrain === 'month' && params.get('month') !== data.periodKey) {
      next.set('month', data.periodKey);
      changed = true;
    }
    if (nextGrain === 'year' && params.get('year') !== data.periodKey) {
      next.set('year', data.periodKey);
      changed = true;
    }
    if (changed) setParams(next, { replace: true });
  }

  function load() {
    api.roster(boardQueryFromParams()).then((data) => {
      setBoard(data);
      syncBoardParams(data);
      const firstDay = data.grain === 'year'
        ? `${data.periodKey}-01-01`
        : (data.dates?.[0]?.length === 10 ? data.dates[0] : data.anchor);
      setDraft((current) => ({
        ...current,
        startDate: current.startDate || firstDay || '',
        endDate: current.endDate || firstDay || '',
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

  const columns = useMemo(
    () => (board?.dates || []).map((date) => columnKey(date, board?.grain || grain)),
    [board, grain],
  );

  const workerRows = useMemo(() => {
    if (!board) return [];
    const activeGrain = board.grain || grain;
    const map = new Map();
    // Fresh arrays per row — a shared emptyCols object would leak one worker's
    // shifts into every other worker cell (shallow copy of array refs).
    const emptyCols = () => Object.fromEntries(columns.map((col) => [col, []]));

    for (const worker of board.workers || []) {
      if (q && !worker.name.toLowerCase().includes(q)) continue;
      map.set(String(worker.id), {
        key: String(worker.id),
        workerId: worker.id,
        name: worker.name,
        shiftsByDate: emptyCols(),
      });
    }

    map.set('open', {
      key: 'open',
      workerId: null,
      name: 'Open slots',
      shiftsByDate: emptyCols(),
    });

    for (const shift of board.shifts || []) {
      if (!matchesFilters(shift)) continue;
      const key = shift.workerId ? String(shift.workerId) : 'open';
      const col = shiftColumnKey(shift, activeGrain);
      if (!map.has(key)) {
        if (q && !(shift.workerName || '').toLowerCase().includes(q)) continue;
        map.set(key, {
          key,
          workerId: shift.workerId || null,
          name: shift.workerName || 'Unknown worker',
          shiftsByDate: emptyCols(),
        });
      }
      const row = map.get(key);
      if (!row.shiftsByDate[col]) row.shiftsByDate[col] = [];
      row.shiftsByDate[col].push(shift);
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
  }, [board, search, statusFilter, columns, grain]);

  const stats = useMemo(() => {
    if (!board) return [];
    const shifts = board.shifts || [];
    const assigned = shifts.filter((s) => s.workerId).length;
    const pending = shifts.filter((s) => statusOf(s) === 'pending').length;
    const open = shifts.filter((s) => !s.workerId).length;
    const periodLabel = board.grain === 'day' ? 'today'
      : board.grain === 'month' ? 'this month'
        : board.grain === 'year' ? 'this year'
          : 'this week';
    return [
      { key: 'shifts', label: `Shifts ${periodLabel}`, value: shifts.length, tone: 'green', icon: 'R' },
      { key: 'assigned', label: t('Assigned'), value: assigned, tone: 'gold', icon: '✓' },
      { key: 'pending', label: t('Awaiting accept'), value: pending, tone: pending ? 'warn' : 'green', icon: 'P' },
      { key: 'open', label: t('Open slots'), value: open, tone: 'green', icon: 'O' },
    ];
  }, [board]);

  function setGrain(nextGrain) {
    const next = new URLSearchParams(params);
    next.set('grain', nextGrain);
    if (board?.siteId) next.set('site', String(board.siteId));
    if (nextGrain === 'day') next.set('day', board?.anchor || new Date().toISOString().slice(0, 10));
    if (nextGrain === 'week') next.set('week', board?.week || board?.anchor || '');
    if (nextGrain === 'month') {
      next.set('month', (board?.periodKey?.length === 7 ? board.periodKey : String(board?.anchor || '').slice(0, 7)) || '');
    }
    if (nextGrain === 'year') {
      next.set('year', String(board?.periodKey || board?.anchor || new Date().getFullYear()).slice(0, 4));
    }
    setParams(next, { replace: true });
  }

  function shiftPeriod(delta) {
    if (!board) return;
    const next = new URLSearchParams(params);
    next.set('site', String(board.siteId || ''));
    next.set('grain', grain);
    if (grain === 'day') {
      const d = new Date(`${board.periodKey || board.anchor}T12:00:00`);
      d.setDate(d.getDate() + delta);
      next.set('day', d.toISOString().slice(0, 10));
    } else if (grain === 'week') {
      const d = new Date(`${board.week}T12:00:00`);
      d.setDate(d.getDate() + (delta * 7));
      next.set('week', d.toISOString().slice(0, 10));
    } else if (grain === 'month') {
      const [y, m] = String(board.periodKey).split('-').map(Number);
      const d = new Date(y, m - 1 + delta, 1);
      next.set('month', `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    } else {
      next.set('year', String(Number(board.periodKey) + delta));
    }
    setParams(next, { replace: true });
  }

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
      eyebrow={t('common.operations')}
      title={t('board.title')}
      lede={selectedSite
        ? t('board.ledeWithSite', { client: selectedSite.clientName, site: selectedSite.name })
        : t('board.lede')}
      primary={board.siteId ? <button className="button" type="button" onClick={() => setParam('new', '1')}>{t('board.addShift')}</button> : null}
      secondary={(
        <>
          <Link
            className="button button-quiet"
            to={shiftsHref(selected?.workerId || '', board)}
          >
            {t('board.workerShifts')}
          </Link>
          {board.siteId ? <Link className="button button-quiet" to={`/hr/sites/${board.siteId}`}>{t('board.siteDetails')}</Link> : null}
          {grain === 'day' && board.siteId ? (
            <button
              className="button button-quiet"
              type="button"
              onClick={async () => {
                try {
                  const data = await api.rosterNoShows({
                    day: board.periodKey || board.anchor,
                    site: board.siteId,
                  });
                  const list = data.noShows || [];
                  toast.success(list.length
                    ? `${list.length} no-show(s): ${list.map((row) => row.workerName).join(', ')}`
                    : 'No no-shows for this day.');
                } catch (err) {
                  toast.error(err.message);
                }
              }}
            >
              No-shows
            </button>
          ) : null}
        </>
      )}
      stats={stats}
      toolbar={(
        <>
          <label>Site
            <select
              value={board.siteId || ''}
              onChange={(e) => {
                const next = new URLSearchParams(params);
                next.set('site', e.target.value);
                next.set('grain', grain);
                setParams(next, { replace: true });
              }}
            >
              {!board.sites.length ? <option value="">{t('No sites yet')}</option> : null}
              {board.sites.map((site) => <option key={site.id} value={site.id}>{site.clientName} · {site.name}</option>)}
            </select>
          </label>
          <div className="filter-tabs">
            {[
              { id: 'day', label: t('Day') },
              { id: 'week', label: t('Week') },
              { id: 'month', label: t('Month') },
              { id: 'year', label: t('Year') },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`filter-tab${grain === item.id ? ' is-on' : ''}`}
                onClick={() => setGrain(item.id)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
          <div className="cal-toolbar att-month-nav">
            <button className="button button-quiet" type="button" onClick={() => shiftPeriod(-1)}>{t('Previous')}</button>
            <strong>{board.periodKey || board.week}</strong>
            <button className="button button-quiet" type="button" onClick={() => shiftPeriod(1)}>{t('Next')}</button>
          </div>
          {grain === 'day' ? (
            <label>Day
              <input
                type="date"
                value={board.periodKey || board.anchor}
                onChange={(e) => {
                  const next = new URLSearchParams(params);
                  next.set('site', String(board.siteId || ''));
                  next.set('grain', 'day');
                  next.set('day', e.target.value);
                  setParams(next, { replace: true });
                }}
              />
            </label>
          ) : null}
          {grain === 'week' ? (
            <label>Week starting
              <input
                type="date"
                value={board.week}
                onChange={(e) => {
                  const next = new URLSearchParams(params);
                  next.set('site', String(board.siteId || ''));
                  next.set('grain', 'week');
                  next.set('week', e.target.value);
                  setParams(next, { replace: true });
                }}
              />
            </label>
          ) : null}
          {grain === 'month' ? (
            <label>Month
              <input
                type="month"
                value={board.periodKey}
                onChange={(e) => {
                  const next = new URLSearchParams(params);
                  next.set('site', String(board.siteId || ''));
                  next.set('grain', 'month');
                  next.set('month', e.target.value);
                  setParams(next, { replace: true });
                }}
              />
            </label>
          ) : null}
          {grain === 'year' ? (
            <label>Year
              <input
                type="number"
                min="2020"
                max="2100"
                value={board.periodKey}
                onChange={(e) => {
                  const next = new URLSearchParams(params);
                  next.set('site', String(board.siteId || ''));
                  next.set('grain', 'year');
                  next.set('year', e.target.value);
                  setParams(next, { replace: true });
                }}
              />
            </label>
          ) : null}
          <label>Find worker
            <input value={search} placeholder={t('Worker name')} onChange={(e) => setSearch(e.target.value)} />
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
              { id: 'all', label: t('All') },
              { id: 'pending', label: t('Pending') },
              { id: 'accepted', label: t('Accepted') },
              { id: 'open', label: t('Open') },
              { id: 'rejected', label: t('Rejected') },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`filter-tab${statusFilter === item.id ? ' is-on' : ''}`}
                onClick={() => setStatusFilter(item.id)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>

          {creating ? (
            <form className="section-card" style={{ marginTop: '1rem' }} onSubmit={addShift}>
              <div className="section-card-head">
                <h3>{t('Add shift')}</h3>
                <button className="button button-quiet" type="button" onClick={() => setParam('new', '')}>{t('Cancel')}</button>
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
                <label>{t('Start')}<input type="time" value={draft.startTime} onChange={(e) => setDraft({ ...draft, startTime: e.target.value })} /></label>
                <label>{t('End')}<input type="time" value={draft.endTime} onChange={(e) => setDraft({ ...draft, endTime: e.target.value })} /></label>
                <label>Worker
                  <select value={draft.workerId} onChange={(e) => setDraft({ ...draft, workerId: e.target.value })}>
                    <option value="">{t('Open shift')}</option>
                    {(board.workers || []).map((worker) => (
                      <option key={worker.id} value={worker.id}>{worker.name}</option>
                    ))}
                  </select>
                </label>
                <label>Pay (AED / day)
                  <input type="number" min="0" step="0.01" value={draft.payAmount} onChange={(e) => setDraft({ ...draft, payAmount: e.target.value })} />
                </label>
                <label>{t('Notes')}<input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></label>
              </div>
              <div className="form-actions">
                <button className="button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save shift(s)'}</button>
              </div>
            </form>
          ) : null}

          <div className={`roster-table-layout roster-board-fit grain-${grain}${selected ? ' has-panel' : ''}`}>
            <div className="roster-table-card section-card">
              {grain === 'day' ? (
                <div className="roster-day-agenda">
                  <div className="section-card-head" style={{ marginBottom: '0.25rem' }}>
                    <h3>{weekdayLabel(board.periodKey || board.anchor, 'day')}</h3>
                    <button
                      className="button button-quiet"
                      type="button"
                      onClick={() => {
                        setDraft((current) => ({
                          ...current,
                          startDate: board.periodKey || board.anchor,
                          endDate: board.periodKey || board.anchor,
                          workerId: '',
                        }));
                        setParam('new', '1');
                      }}
                    >
                      + Add shift
                    </button>
                  </div>
                  {workerRows.length ? workerRows.map((row) => {
                    const dayKey = columns[0];
                    const cells = row.shiftsByDate[dayKey] || [];
                    if (!cells.length && row.key === 'open') return null;
                    return (
                      <div key={row.key} className="stack" style={{ gap: '0.45rem' }}>
                        <div className="roster-neat-worker-cell" style={{ padding: '0 0.15rem' }}>
                          {row.workerId ? (
                            <Link to={shiftsHref(row.workerId, board)} title={t('Open shifts')}>
                              <strong>{row.name}</strong>
                            </Link>
                          ) : (
                            <strong>{row.name}</strong>
                          )}
                          {row.key === 'open' ? <span className="pill pill-warn">open</span> : null}
                        </div>
                        {cells.length ? cells.map((shift) => {
                          const status = statusOf(shift);
                          const pay = shift.payAmount || shift.paidAmount || '';
                          return (
                            <button
                              type="button"
                              key={shift.id}
                              className={`roster-day-agenda-card ${status}${selectedId === shift.id ? ' is-selected' : ''}`}
                              onClick={() => openShiftDetail(shift.id)}
                            >
                              <div className="roster-day-agenda-main">
                                <strong>{shift.startTime}–{shift.endTime}</strong>
                                <span className="hint">{pay ? `Pay AED ${pay}` : 'No pay set'}{shift.notes ? ` · ${shift.notes}` : ''}</span>
                              </div>
                              <span className={`pill ${statusTone(status)}`}>{status}</span>
                            </button>
                          );
                        }) : (
                          <button
                            type="button"
                            className="roster-neat-empty"
                            style={{ minHeight: '3rem' }}
                            onClick={() => {
                              setDraft((current) => ({
                                ...current,
                                startDate: dayKey,
                                endDate: dayKey,
                                workerId: row.workerId ? String(row.workerId) : '',
                              }));
                              setParam('new', '1');
                            }}
                          >
                            + Assign {row.name}
                          </button>
                        )}
                      </div>
                    );
                  }) : <div className="empty-card">No workers or shifts for this day.</div>}
                </div>
              ) : (
                <div className="roster-matrix-scroll">
                  <table className="roster-neat-table">
                    <thead>
                      <tr>
                        <th className="roster-neat-worker">{t('Worker')}</th>
                        {columns.map((date) => (
                          <th key={date}>
                            <div className="roster-neat-day">
                              <strong>{weekdayLabel(date, board.grain || grain)}</strong>
                              {grain === 'week' ? <span className="hint">{date.slice(5)}</span> : null}
                              {grain === 'month' ? <span className="hint">{String(date).slice(-2)}</span> : null}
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
                              {row.workerId ? (
                                <Link to={shiftsHref(row.workerId, board)} title={t('Open shifts')}>
                                  <strong>{row.name}</strong>
                                </Link>
                              ) : (
                                <strong>{row.name}</strong>
                              )}
                              {row.key === 'open' ? <span className="pill pill-warn">open</span> : null}
                            </div>
                          </th>
                          {columns.map((date) => {
                            const cells = row.shiftsByDate[date] || [];
                            const assignDate = grain === 'year' ? `${date}-01` : date;
                            return (
                              <td key={`${row.key}-${date}`}>
                                <div className="roster-neat-cell">
                                  {cells.length ? (
                                    grain === 'year' ? (
                                      <button
                                        type="button"
                                        className={`roster-neat-shift ${cells.some((s) => statusOf(s) === 'pending') ? 'pending' : 'accepted'}`}
                                        onClick={() => {
                                          const next = new URLSearchParams(params);
                                          next.set('grain', 'month');
                                          next.set('month', date);
                                          next.set('site', String(board.siteId || ''));
                                          setParams(next, { replace: true });
                                        }}
                                        title={t('Open this month')}
                                      >
                                        <strong>{cells.length}</strong>
                                        <span className="hint">{cells.length === 1 ? 'shift' : 'shifts'} · open month</span>
                                      </button>
                                    ) : cells.map((shift) => {
                                      const status = statusOf(shift);
                                      const pay = shift.payAmount || shift.paidAmount || '';
                                      return (
                                        <button
                                          type="button"
                                          key={shift.id}
                                          className={`roster-neat-shift ${status}${selectedId === shift.id ? ' is-selected' : ''}${grain === 'month' ? ' roster-month-chip' : ''}`}
                                          onClick={() => openShiftDetail(shift.id)}
                                          title={`${shift.startTime}–${shift.endTime} · ${status}${pay ? ` · AED ${pay}` : ''}`}
                                        >
                                          {grain === 'month' ? (
                                            <>
                                              <span className={`roster-status-dot ${status}`} aria-hidden="true" />
                                              <strong>{String(shift.startTime || '').slice(0, 5)}</strong>
                                            </>
                                          ) : (
                                            <>
                                              <strong>{shift.startTime}–{shift.endTime}</strong>
                                              <span className={`pill ${statusTone(status)}`}>{status}</span>
                                              <div className="roster-neat-pay">
                                                {pay ? <>AED {pay}</> : <span className="hint">{t('No pay')}</span>}
                                              </div>
                                            </>
                                          )}
                                        </button>
                                      );
                                    })
                                  ) : (
                                    <button
                                      type="button"
                                      className="roster-neat-empty"
                                      onClick={() => {
                                        setDraft((current) => ({
                                          ...current,
                                          startDate: assignDate,
                                          endDate: assignDate,
                                          workerId: row.workerId ? String(row.workerId) : '',
                                        }));
                                        setParam('new', '1');
                                      }}
                                    >
                                      +
                                    </button>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      )) : (
                        <tr>
                          <td colSpan={columns.length + 1}>
                            <div className="empty-card">No workers or shifts in this view.</div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {selected ? (
              <aside className="roster-panel section-card">
                <div className="section-card-head roster-panel-head">
                  <div>
                    <p className="eyebrow">{t('Shift')}</p>
                    <h3>{editing ? 'Edit shift' : selected.workerName || 'Open slot'}</h3>
                    <p className="hint">{selected.workDate} · {selected.startTime}–{selected.endTime}</p>
                  </div>
                  <div className="roster-panel-actions">
                    {!editing ? (
                      <IconButton name="edit" label="Edit shift" onClick={() => setEditing(true)} />
                    ) : null}
                    <IconButton name="close" label="Close" onClick={closeShiftPanel} />
                  </div>
                </div>

                {!editing ? (
                  <div className="roster-shift-detail">
                    <div className="roster-detail-hero">
                      <span className={`pill ${statusTone(statusOf(selected))}`}>{statusOf(selected)}</span>
                      <strong>
                        {(selected.payAmount || selected.paidAmount)
                          ? `AED ${selected.payAmount || selected.paidAmount}`
                          : 'Pay not set'}
                      </strong>
                    </div>
                    <div className="roster-detail-facts">
                      <article className="roster-detail-fact">
                        <span>{t('Worker')}</span>
                        <strong>
                          {selected.workerId ? (
                            <Link to={shiftsHref(selected.workerId, board)}>{selected.workerName}</Link>
                          ) : (selected.workerName || 'Open slot')}
                        </strong>
                      </article>
                      <article className="roster-detail-fact">
                        <span>{t('Date')}</span>
                        <strong>{selected.workDate}</strong>
                      </article>
                      <article className="roster-detail-fact">
                        <span>{t('Time')}</span>
                        <strong>{selected.startTime}–{selected.endTime}</strong>
                      </article>
                      <article className="roster-detail-fact">
                        <span>{t('Pay / day')}</span>
                        <strong>
                          {(selected.payAmount || selected.paidAmount)
                            ? `AED ${selected.payAmount || selected.paidAmount}`
                            : '—'}
                        </strong>
                      </article>
                    </div>
                    {selected.notes ? (
                      <div className="roster-detail-note">
                        <span>{t('Notes')}</span>
                        <p>{selected.notes}</p>
                      </div>
                    ) : null}
                    {selected.rejectReason ? <p className="banner banner-bad">Rejected: {selected.rejectReason}</p> : null}
                  </div>
                ) : (
                  <>
                    <p>
                      <span className={`pill ${statusTone(statusOf(selected))}`}>{statusOf(selected)}</span>
                    </p>
                    {selected.rejectReason ? <p className="hint">Reject reason: {selected.rejectReason}</p> : null}
                    <label>Worker
                      <select value={panel.workerId} onChange={(e) => setPanel({ ...panel, workerId: e.target.value })}>
                        <option value="">{t('Open')}</option>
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
                        {t('Save')}
                      </button>
                      <button className="button button-quiet" type="button" onClick={() => setEditing(false)}>
                        {t('Cancel')}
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
                        {t('Delete')}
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
