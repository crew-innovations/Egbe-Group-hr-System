import { useEffect, useMemo, useState } from 'react';
import { useT, statusLabel } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { Notice, useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

function getWeekdays(t) {
  return [t('Mon'), t('Tue'), t('Wed'), t('Thu'), t('Fri'), t('Sat'), t('Sun')];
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

function cellClass(mark) {
  if (mark === 'P') return ' cal-p';
  if (mark === 'A') return ' cal-a';
  if (mark === 'L') return ' cal-l';
  return '';
}

export function MeAttendance() {
  const { t } = useT();
  const toast = useToast();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [days, setDays] = useState(null);
  const [pay, setPay] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState({ kind: 'paid', startDate: '', endDate: '', note: '' });
  const [busy, setBusy] = useState(false);
  // Set while changing a still-pending leave request.
  const [editingLeaveId, setEditingLeaveId] = useState(null);

  function loadCalendar() {
    setDays(null);
    api.myAttendanceMonth(month)
      .then((data) => setDays(data.days || []))
      .catch((err) => setError(err.message));
  }

  function loadLeave() {
    api.myPay(month)
      .then(setPay)
      .catch(() => setPay(null));
  }

  useEffect(() => {
    loadCalendar();
    loadLeave();
  }, [month]);

  const cells = useMemo(() => {
    if (!days?.length) return [];
    const first = new Date(`${days[0].date}T12:00:00`);
    const pad = (first.getDay() + 6) % 7;
    return [...Array(pad).fill(null), ...days];
  }, [days]);

  const present = useMemo(() => (days || []).filter((d) => d.mark === 'P').length, [days]);
  const absent = useMemo(() => (days || []).filter((d) => d.mark === 'A').length, [days]);
  const leaveDays = useMemo(() => (days || []).filter((d) => d.mark === 'L').length, [days]);

  function resetLeaveForm() {
    setEditingLeaveId(null);
    setDraft({ kind: 'paid', startDate: '', endDate: '', note: '' });
  }

  async function cancelLeave(row) {
    if (!window.confirm(t('Cancel this leave request?'))) return;
    try {
      await api.deleteMyLeave(row.id);
      toast.success(t('Leave request cancelled.'));
      if (editingLeaveId === row.id) resetLeaveForm();
      window.dispatchEvent(new Event('egbe-queues'));
      loadLeave();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function requestLeave(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (editingLeaveId) {
        await api.updateMyLeave(editingLeaveId, draft);
        toast.success(t('Leave request updated.'));
      } else {
        await api.requestLeave(draft);
        toast.success(t('Leave sent to HR.'));
      }
      resetLeaveForm();
      window.dispatchEvent(new Event('egbe-queues'));
      loadLeave();
      loadCalendar();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (error && !days) return <p className="page banner banner-bad">{error}</p>;
  if (!days) return <PageSkeleton rows={6} />;

  return (
    <ListShell
      eyebrow={t('Operations')}
      title={t('Attendance')}
      lede={t('Present, absent, and approved leave — same calendar marks HR uses. Shifts live on My shifts.')}
      stats={[
        { key: 'p', label: t('Present days'), value: present, tone: 'green', icon: 'P' },
        { key: 'a', label: t('Absent days'), value: absent, tone: 'bad', icon: 'A' },
        { key: 'l', label: t('Leave days'), value: leaveDays, tone: 'warn', icon: 'L' },
        {
          key: 'leave',
          label: t('Paid leave left'),
          value: pay ? Math.max(0, Number(pay.leave?.paidAllowed || 0) - Number(pay.leave?.paidTaken || 0)) : '—',
          tone: 'gold',
          icon: 'L',
        },
      ]}
      toolbar={(
        <div className="cal-toolbar att-month-nav att-nav-colored">
          <button className="button button-att-nav" type="button" onClick={() => setMonth((current) => shiftMonth(current, -1))}>{t('Previous')}</button>
          <strong>{monthLabel(month)}</strong>
          <button className="button button-att-nav" type="button" onClick={() => setMonth((current) => shiftMonth(current, 1))}>{t('Next')}</button>
        </div>
      )}
    >
      <Notice error={error} />

      <SectionCard title={t('Calendar')}>
        <div className="cal-legend">
          <span className="cal-legend-item cal-legend-p"><i /> {t('Present')}</span>
          <span className="cal-legend-item cal-legend-a"><i /> {t('Absent')}</span>
          <span className="cal-legend-item cal-legend-l"><i /> {t('Leave')}</span>
        </div>
        <div className="cal-grid">
          {getWeekdays(t).map((day) => <div key={day} className="cal-head">{day}</div>)}
          {cells.map((day, index) => (
            <div
              key={day?.date || `pad-${index}`}
              className={`cal-cell${cellClass(day?.mark)}${day ? '' : ' cal-empty'}`}
            >
              {day ? (
                <>
                  <span className="cal-day">{Number(day.date.slice(-2))}</span>
                  {day.mark ? <strong className="cal-mark">{day.mark}</strong> : null}
                </>
              ) : null}
            </div>
          ))}
        </div>
        <p className="hint" style={{ marginTop: '0.75rem' }}>
          {t('P = present · A = absent after a rostered day with no attendance · L = approved leave · future days stay blank')}
        </p>
        <p className="hint">
          Manage assigned shifts on <Link to="/me/shifts">{t('My shifts')}</Link>.
        </p>
      </SectionCard>

      <SectionCard title={t('Request leave')} lede={t('Leave requests go to HR. Once approved, those days show yellow on the calendar.')}>
        <form onSubmit={requestLeave}>
          <div className="grid">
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
          <div className="form-actions">
            <button className="button" type="submit" disabled={busy}>
              {busy ? t('Sending…') : editingLeaveId ? t('Save changes') : t('Send to HR')}
            </button>
            {editingLeaveId ? (
              <button className="button button-quiet" type="button" onClick={resetLeaveForm}>{t('Cancel')}</button>
            ) : null}
            <Link className="button button-quiet" to="/me/pay">{t('Pay balances')}</Link>
          </div>
        </form>
      </SectionCard>

      <SectionCard title={t('Leave history')}>
        {pay?.requests?.length ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>{t('Dates')}</th><th>{t('Type')}</th><th>{t('Days')}</th><th>{t('Status')}</th><th /></tr></thead>
              <tbody>
                {pay.requests.map((row) => (
                  <tr key={row.id}>
                    <td>{row.startDate} → {row.endDate}</td>
                    <td>{row.kind}</td>
                    <td>{row.days}</td>
                    <td><span className={`pill${row.status === 'approved' ? ' pill-wait' : row.status === 'refused' ? ' pill-bad' : ''}`}>{statusLabel(t, row.status)}</span></td>
                    <td className="row-actions">
                      {row.status === 'pending' ? (
                        <>
                          <button
                            className="button button-quiet"
                            type="button"
                            onClick={() => {
                              setEditingLeaveId(row.id);
                              setDraft({ kind: row.kind || 'paid', startDate: row.startDate || '', endDate: row.endDate || '', note: row.note || '' });
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                          >
                            {t('Edit')}
                          </button>
                          <button className="button button-quiet button-danger-quiet" type="button" onClick={() => cancelLeave(row)}>
                            {t('Cancel request')}
                          </button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="empty-card">{t('No leave recorded yet.')}</div>}
      </SectionCard>
    </ListShell>
  );
}
