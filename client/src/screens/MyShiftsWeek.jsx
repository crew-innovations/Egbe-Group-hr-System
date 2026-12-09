import { useEffect, useMemo, useState } from 'react';
import { statusLabel, useT } from '../i18n';
import { api } from '../api';
import { useToast } from '../toast';
import { ShiftDetailModal } from './ShiftDetailModal';
import { PageSkeleton } from './Skeleton';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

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

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(month, delta) {
  const [year, mon] = String(month || currentMonth()).split('-').map(Number);
  const date = new Date(year, mon - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month) {
  const [year, mon] = String(month || currentMonth()).split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, mon - 1, 1));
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
  initialMonth,
  view = 'week',
  showToolbar = true,
  calendar = false,
  onChanged,
}) {
  const { t } = useT();
  const toast = useToast();
  const monthMode = view === 'month';
  const useCalendar = calendar || monthMode;
  const [week, setWeek] = useState(() => mondayOf(initialWeek || new Date().toISOString().slice(0, 10)));
  const [month, setMonth] = useState(() => initialMonth || currentMonth());
  const [board, setBoard] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyAll, setBusyAll] = useState(false);

  function load(anchor) {
    if (monthMode) {
      const nextMonth = anchor || month;
      api.myShifts({ range: 'month', month: nextMonth })
        .then((data) => {
          setBoard(data);
          setMonth(data.anchor || nextMonth);
        })
        .catch((err) => setError(err.message));
      return;
    }
    const nextWeek = anchor || week;
    api.myShifts({ range: 'week', week: nextWeek })
      .then((data) => {
        setBoard(data);
        setWeek(data.week || nextWeek);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    setBoard(null);
    if (monthMode) {
      const next = initialMonth || month;
      setMonth(next);
      load(next);
    } else {
      const next = mondayOf(initialWeek || week);
      setWeek(next);
      load(next);
    }
  }, [initialWeek, initialMonth, view]);

  const byDate = useMemo(() => {
    const map = {};
    for (const date of board?.dates || []) map[date] = [];
    for (const shift of board?.shifts || []) {
      if (!map[shift.workDate]) map[shift.workDate] = [];
      map[shift.workDate].push(shift);
    }
    return map;
  }, [board]);

  const monthCells = useMemo(() => {
    if (!monthMode || !board?.dates?.length) return [];
    const first = new Date(`${board.dates[0]}T12:00:00`);
    const pad = (first.getDay() + 6) % 7;
    return [...Array(pad).fill(null), ...board.dates];
  }, [board, monthMode]);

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
      setError(t('Enter a reason to reject.'));
      return;
    }
    setBusy(true);
    try {
      const saved = await api.respondMyShift(shift.id, { decision, reason: rejectReason });
      toast.success(decision === 'accepted' ? t('Shift accepted.') : t('Shift rejected.'));
      setBoard((current) => {
        if (!current) return current;
        return {
          ...current,
          shifts: current.shifts.map((row) => (row.id === saved.id ? { ...row, ...saved } : row)),
        };
      });
      setSelected((current) => (current?.id === saved.id ? { ...current, ...saved } : current));
      window.dispatchEvent(new Event('egbe-queues'));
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
    const label = monthMode ? t('this month') : t('this week');
    if (!window.confirm(`${t('Accept all')} ${pending.length} ${t('pending shift(s)')} ${label}?`)) return;
    setBusyAll(true);
    setError('');
    try {
      for (const shift of pending) {
        // Sequential so attendance/ledger stay consistent per day.
        // eslint-disable-next-line no-await-in-loop
        await api.respondMyShift(shift.id, { decision: 'accepted' });
      }
      toast.success(`${t('Accepted')} ${pending.length} ${t('shift(s)')}`);
      load(monthMode ? month : week);
      window.dispatchEvent(new Event('egbe-queues'));
      onChanged?.();
      setSelected(null);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
      load(monthMode ? month : week);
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

  function goMonth(delta) {
    const next = shiftMonth(month, delta);
    setMonth(next);
    setBoard(null);
    load(next);
  }

  if (error && !board) return <p className="banner banner-bad">{error}</p>;
  if (!board) return <PageSkeleton cards={compact ? 1 : 2} rows={4} />;

  return (
    <div className={`stack me-shifts-board${useCalendar ? ' me-shifts-calendar' : ''}`}>
      {showToolbar ? (
        <div className="cal-toolbar att-month-nav att-nav-colored me-shifts-toolbar">
          {monthMode ? (
            <>
              <button className="button button-att-nav" type="button" onClick={() => goMonth(-1)}>{t('Previous')}</button>
              <strong>{monthLabel(month)}</strong>
              <button className="button button-att-nav" type="button" onClick={() => goMonth(1)}>{t('Next')}</button>
            </>
          ) : (
            <>
              <button className="button button-att-nav" type="button" onClick={() => goWeek(-1)}>{t('Previous')}</button>
              <strong>{t('Week of')} {weekdayLabel(week)}</strong>
              <button className="button button-att-nav" type="button" onClick={() => goWeek(1)}>{t('Next')}</button>
            </>
          )}
          {pending.length ? (
            <button className="button" type="button" disabled={busyAll} onClick={acceptAllPending}>
              {busyAll ? t('Accepting…') : `${t('Accept all')} (${pending.length})`}
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="banner banner-bad">{error}</p> : null}

      {!board.shifts.length ? (
        <div className="empty-card">
          {monthMode ? t('No shifts assigned to you in this month.') : t('No shifts assigned to you in this week.')}
        </div>
      ) : monthMode ? (
        <div className="cal-grid me-shifts-month">
          {weekdays.map((day) => <div key={day} className="cal-head">{t(day)}</div>)}
          {monthCells.map((date, index) => {
            if (!date) return <div key={`pad-${index}`} className="cal-cell cal-empty" />;
            const dayShifts = byDate[date] || [];
            return (
              <div key={date} className={`cal-cell me-shift-day${dayShifts.length ? ' has-shifts' : ''}`}>
                <span className="cal-day">{Number(date.slice(-2))}</span>
                <div className="me-shift-day-list">
                  {dayShifts.map((shift) => {
                    const status = shift.assignmentStatus || 'open';
                    return (
                      <button
                        key={shift.id}
                        type="button"
                        className={`me-shift-chip roster-month-chip${status === 'pending' ? ' is-pending' : ''}${status === 'rejected' ? ' is-rejected' : ''}`}
                        onClick={() => openShift(shift)}
                        title={`${shift.startTime}–${shift.endTime} · ${shift.siteName || shift.clientName} · ${status}`}
                      >
                        <span className={`roster-status-dot ${status}`} aria-hidden="true" />
                        <strong>{String(shift.startTime || '').slice(0, 5)}</strong>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className={`roster-week me-shifts-week${compact ? ' me-shifts-compact' : ''}${useCalendar ? ' me-shifts-week-cal' : ''}`}>
          {(board.dates || []).map((date) => {
            const dayShifts = byDate[date] || [];
            return (
              <article className="roster-day me-week-day" key={date}>
                <div className="roster-day-head">
                  <h3>{weekdayLabel(date)}</h3>
                  <span className="pill">{dayShifts.length}</span>
                </div>
                {dayShifts.length ? dayShifts.map((shift) => (
                  <button
                    key={shift.id}
                    type="button"
                    className={`roster-shift me-shift-card${shift.assignmentStatus === 'pending' ? ' roster-shift-open is-pending' : ''}${shift.assignmentStatus === 'rejected' ? ' is-rejected' : ''}`}
                    onClick={() => openShift(shift)}
                  >
                    <strong>{shift.startTime}–{shift.endTime}</strong>
                    <p>{shift.clientName}</p>
                    <p className="hint">{shift.siteName}</p>
                    {shift.payAmount ? <p className="hint">AED {shift.payAmount}/day</p> : null}
                    <span className={`pill ${statusTone(shift.assignmentStatus)}`}>
                      {shift.assignmentStatus === 'pending' ? t('New') : statusLabel(t, shift.assignmentStatus)}
                    </span>
                  </button>
                )) : <p className="hint">{t('No shift')}</p>}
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
