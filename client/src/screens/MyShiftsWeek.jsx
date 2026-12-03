import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useToast } from '../toast';
import { ShiftDetailModal } from './ShiftDetailModal';
import { PageSkeleton } from './Skeleton';

function mondayOf(iso) {
  const date = new Date(`${(iso || '').slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return mondayOf(new Date().toISOString().slice(0, 10));
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date.toISOString().slice(0, 10);
}

function shiftWeek(week, delta) {
  const date = new Date(`${week}T12:00:00`);
  date.setDate(date.getDate() + (delta * 7));
  return date.toISOString().slice(0, 10);
}

function weekdayLabel(date) {
  try {
    return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00`));
  } catch {
    return date;
  }
}

function statusTone(status) {
  if (status === 'rejected') return 'pill-bad';
  if (status === 'pending') return 'pill-wait';
  return '';
}

export function MyShiftsWeek({
  compact = false,
  initialWeek,
  showToolbar = true,
  onChanged,
}) {
  const toast = useToast();
  const [week, setWeek] = useState(() => mondayOf(initialWeek || new Date().toISOString().slice(0, 10)));
  const [board, setBoard] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyAll, setBusyAll] = useState(false);

  function load(nextWeek = week) {
    api.myShifts({ range: 'week', week: nextWeek })
      .then((data) => {
        setBoard(data);
        setWeek(data.week || nextWeek);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    const next = mondayOf(initialWeek || week);
    setWeek(next);
    setBoard(null);
    load(next);
  }, [initialWeek]);

  const byDate = useMemo(() => {
    const map = {};
    for (const date of board?.dates || []) map[date] = [];
    for (const shift of board?.shifts || []) {
      if (!map[shift.workDate]) map[shift.workDate] = [];
      map[shift.workDate].push(shift);
    }
    return map;
  }, [board]);

  const pending = useMemo(
    () => (board?.shifts || []).filter((shift) => shift.assignmentStatus === 'pending'),
    [board],
  );

  async function openShift(shift) {
    setError('');
    setRejectReason('');
    try {
      const detail = await api.myShift(shift.id);
      setSelected(detail);
    } catch {
      setSelected(shift);
    }
  }

  async function respond(decision, shift = selected) {
    if (!shift) return;
    setError('');
    if (decision === 'rejected' && !String(rejectReason || '').trim()) {
      setError('Enter a reason to reject.');
      return;
    }
    setBusy(true);
    try {
      const saved = await api.respondMyShift(shift.id, { decision, reason: rejectReason });
      toast.success(decision === 'accepted' ? 'Shift accepted.' : 'Shift rejected.');
      setBoard((current) => {
        if (!current) return current;
        return {
          ...current,
          shifts: current.shifts.map((row) => (row.id === saved.id ? { ...row, ...saved } : row)),
        };
      });
      setSelected((current) => (current?.id === saved.id ? { ...current, ...saved } : current));
      onChanged?.();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function acceptAllPending() {
    if (!pending.length) return;
    if (!window.confirm(`Accept all ${pending.length} pending shift(s) this week?`)) return;
    setBusyAll(true);
    setError('');
    try {
      for (const shift of pending) {
        // Sequential so attendance/ledger stay consistent per day.
        // eslint-disable-next-line no-await-in-loop
        await api.respondMyShift(shift.id, { decision: 'accepted' });
      }
      toast.success(`Accepted ${pending.length} shift(s).`);
      load(week);
      onChanged?.();
      setSelected(null);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
      load(week);
    } finally {
      setBusyAll(false);
    }
  }

  function goWeek(delta) {
    const next = shiftWeek(week, delta);
    setWeek(next);
    setBoard(null);
    load(next);
  }

  if (error && !board) return <p className="banner banner-bad">{error}</p>;
  if (!board) return <PageSkeleton cards={compact ? 1 : 2} rows={4} />;

  return (
    <div className="stack">
      {showToolbar ? (
        <div className="cal-toolbar att-month-nav" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
          <button className="button button-quiet" type="button" onClick={() => goWeek(-1)}>Previous week</button>
          <strong>Week of {weekdayLabel(week)}</strong>
          <button className="button button-quiet" type="button" onClick={() => goWeek(1)}>Next week</button>
          {pending.length ? (
            <button className="button" type="button" disabled={busyAll} onClick={acceptAllPending}>
              {busyAll ? 'Accepting…' : `Accept all pending (${pending.length})`}
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="banner banner-bad">{error}</p> : null}
      {!board.shifts.length ? (
        <div className="empty-card">No shifts assigned to you in this week.</div>
      ) : (
        <div className={`roster-week${compact ? ' me-shifts-compact' : ''}`}>
          {(board.dates || []).map((date) => {
            const dayShifts = byDate[date] || [];
            return (
              <article className="roster-day" key={date}>
                <div className="roster-day-head">
                  <h3>{weekdayLabel(date)}</h3>
                  <span className="pill">{dayShifts.length}</span>
                </div>
                {dayShifts.length ? dayShifts.map((shift) => (
                  <button
                    key={shift.id}
                    type="button"
                    className={`roster-shift me-shift-card${shift.assignmentStatus === 'pending' ? ' roster-shift-open' : ''}`}
                    onClick={() => openShift(shift)}
                  >
                    <strong>{shift.startTime}–{shift.endTime}</strong>
                    <p>{shift.clientName}</p>
                    <p className="hint">{shift.siteName}</p>
                    {shift.payAmount ? <p className="hint">AED {shift.payAmount}/day</p> : null}
                    <span className={`pill ${statusTone(shift.assignmentStatus)}`}>{shift.assignmentStatus}</span>
                  </button>
                )) : <p className="hint">No shift</p>}
              </article>
            );
          })}
        </div>
      )}

      {selected ? (
        <ShiftDetailModal
          shift={selected}
          busy={busy}
          rejectReason={rejectReason}
          onRejectReason={setRejectReason}
          onClose={() => setSelected(null)}
          onRespond={(decision) => respond(decision, selected)}
        />
      ) : null}
    </div>
  );
}
