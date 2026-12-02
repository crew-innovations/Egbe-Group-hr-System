import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { PageSkeleton } from './Skeleton';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function shiftMonth(month, delta) {
  const [year, mon] = month.split('-').map(Number);
  const date = new Date(year, mon - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month) {
  const [year, mon] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, mon - 1, 1));
}

export function MeAttendance() {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [days, setDays] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setDays(null);
    api.myAttendanceMonth(month)
      .then((data) => setDays(data.days || []))
      .catch((err) => setError(err.message));
  }, [month]);

  const cells = useMemo(() => {
    if (!days?.length) return [];
    const first = new Date(`${days[0].date}T12:00:00`);
    const pad = (first.getDay() + 6) % 7;
    return [...Array(pad).fill(null), ...days];
  }, [days]);

  if (error && !days) return <p className="page banner banner-bad">{error}</p>;
  if (!days) return <PageSkeleton rows={6} />;

  return (
    <section className="page me-page">
      <p className="eyebrow">Attendance</p>
      <h1>Month calendar</h1>
      <p className="lede">P = present · A = absent on a rostered day</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      <div className="section-card me-card">
        <div className="cal-toolbar">
          <button className="button button-quiet" type="button" onClick={() => setMonth((current) => shiftMonth(current, -1))}>Previous</button>
          <strong>{monthLabel(month)}</strong>
          <button className="button button-quiet" type="button" onClick={() => setMonth((current) => shiftMonth(current, 1))}>Next</button>
        </div>
        <div className="cal-grid">
          {weekdays.map((day) => <div key={day} className="cal-head">{day}</div>)}
          {cells.map((day, index) => (
            <div key={day?.date || `pad-${index}`} className={`cal-cell${day?.mark === 'P' ? ' cal-p' : ''}${day?.mark === 'A' ? ' cal-a' : ''}${day ? '' : ' cal-empty'}`}>
              {day ? (
                <>
                  <span className="cal-day">{Number(day.date.slice(-2))}</span>
                  {day.mark ? <strong className="cal-mark">{day.mark}</strong> : null}
                </>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
