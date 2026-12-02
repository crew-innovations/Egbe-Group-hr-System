import { useEffect, useState } from 'react';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function monthIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function MeTimesheets() {
  const [range, setRange] = useState('week');
  const [anchor, setAnchor] = useState(() => todayIso());
  const [hours, setHours] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('hours');

  function paramsFor(nextRange = range, nextAnchor = anchor) {
    if (nextRange === 'day') return { range: 'day', date: nextAnchor };
    if (nextRange === 'month') return { range: 'month', month: nextAnchor.slice(0, 7) };
    return { range: 'week', week: nextAnchor };
  }

  function load(nextRange = range, nextAnchor = anchor) {
    const params = paramsFor(nextRange, nextAnchor);
    Promise.all([api.myTimesheets(params), api.myShifts(params)])
      .then(([time, shifts]) => {
        setHours(time);
        setSchedule(shifts);
        setAnchor(time.anchor || nextAnchor);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  function changeRange(next) {
    setRange(next);
    const nextAnchor = next === 'month' ? monthIso() : todayIso();
    setAnchor(nextAnchor);
    load(next, nextAnchor);
  }

  if (error && !hours) return <p className="page banner banner-bad">{error}</p>;
  if (!hours || !schedule) return <PageSkeleton />;

  return (
    <ListShell
      eyebrow="Your schedule"
      title="Timesheet"
      lede="Roster timetable and recorded hours — day, week, or month."
      stats={[
        { key: 'hours', label: 'Total hours', value: hours.hours, tone: 'green', icon: 'H' },
        { key: 'shifts', label: 'Shifts', value: schedule.shifts.length, tone: 'gold', icon: 'S' },
        { key: 'lines', label: 'Hour lines', value: hours.timesheets.length, tone: 'green', icon: 'T' },
      ]}
      tabs={[
        { value: 'day', label: 'Day' },
        { value: 'week', label: 'Week' },
        { value: 'month', label: 'Month' },
      ]}
      tab={range}
      onTab={changeRange}
      toolbar={(
        <>
          {range === 'month' ? (
            <label>Month
              <input
                type="month"
                value={anchor.slice(0, 7)}
                onChange={(e) => {
                  setAnchor(e.target.value);
                  load('month', e.target.value);
                }}
              />
            </label>
          ) : (
            <label>{range === 'day' ? 'Date' : 'Week starting'}
              <input
                type="date"
                value={anchor}
                onChange={(e) => {
                  setAnchor(e.target.value);
                  load(range, e.target.value);
                }}
              />
            </label>
          )}
          <div className="list-tabs detail-tabs" role="tablist" style={{ margin: 0 }}>
            {[
              { value: 'hours', label: 'Hours' },
              { value: 'roster', label: 'Timetable' },
            ].map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={tab === item.value}
                className={tab === item.value ? 'list-tab list-tab-on' : 'list-tab'}
                onClick={() => setTab(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      {tab === 'roster' ? (
        <SectionCard title="Timetable">
          {schedule.shifts.length === 0 ? <div className="empty-card">No shifts in this {range}.</div> : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Date</th><th>Time</th><th>Company / site</th><th>Notes</th></tr>
                </thead>
                <tbody>
                  {schedule.shifts.map((row) => (
                    <tr key={row.id}>
                      <td>{row.workDate}</td>
                      <td>{row.startTime}–{row.endTime}</td>
                      <td>{row.clientName} / {row.siteName}</td>
                      <td>{row.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      ) : (
        <SectionCard title="Hours" lede={`Total: ${hours.hours} hours`}>
          {hours.timesheets.length === 0 ? <div className="empty-card">No hours recorded in this {range} yet.</div> : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Date</th><th>Site</th><th>Hours</th><th>OT</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {hours.timesheets.map((row) => (
                    <tr key={row.id}>
                      <td>{row.workDate}</td>
                      <td>{row.clientName} / {row.siteName}</td>
                      <td>{row.normalHours}</td>
                      <td>{row.otHours}</td>
                      <td><span className="pill">{row.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </ListShell>
  );
}
