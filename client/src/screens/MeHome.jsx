import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import {
  formatClockTime, formatLiveTime, formatLongDate, isPresentToday, quickSignOut, signedInPunch,
} from '../clockState';
import { Icon } from '../icons';
import { PendingShifts } from './PendingShifts';
import { PageSkeleton } from './Skeleton';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function bandText(band) {
  if (band === 'expired') return 'Expired';
  if (band) return `Due within ${band} days`;
  return '';
}

function LiveClock({ shiftLabel }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <p className="clock-now">{formatLiveTime(now)}</p>
      <p className="clock-meta">{formatLongDate(now)} · {shiftLabel}</p>
    </>
  );
}

export function MeHome() {
  const [home, setHome] = useState(null);
  const [clock, setClock] = useState(null);
  const [hours, setHours] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function load() {
    api.myHome().then(setHome).catch((err) => setError(err.message));
    // Defer secondary calls so home paints first; skip stale auto-close on dashboard.
    Promise.resolve().then(() => {
      api.myClock().then(setClock).catch(() => setClock(null));
      api.myTimesheets().then(setHours).catch(() => setHours(null));
    });
  }

  useEffect(() => { load(); }, []);

  if (error && !home) return <p className="page banner banner-bad">{error}</p>;
  if (!home) return <PageSkeleton cards={2} rows={5} />;

  const openIn = signedInPunch(clock?.punches || []);
  const present = isPresentToday(clock?.punches || []);
  const dayDone = Boolean(clock?.signedInOnceToday) && !openIn;
  const site = clock?.sites?.[0];
  const shiftLabel = site?.startTime
    ? `${site.clientName || 'Site'} ${site.startTime} – ${site.endTime}`
    : (home.assignment || 'No shift listed');

  async function signOutPunch() {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await quickSignOut(api, clock);
      setMessage('Signed out. Sign-in is closed until tomorrow.');
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page me-page">
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      <div className="clock-dash">
        <p className="clock-greet">{greeting()}</p>
        <h1 className="clock-name">{home.name}</h1>
        <LiveClock shiftLabel={shiftLabel} />

        <div className="clock-actions">
          {busy ? (
            <div className="signed-chip">
              <span>Signing out…</span>
            </div>
          ) : openIn ? (
            <>
              <div className="signed-chip">
                <span className="signed-dot" aria-hidden="true">✓</span>
                <span>Signed in <strong>{formatClockTime(openIn.punchedAt)}</strong></span>
              </div>
              <button className="button button-signout" type="button" onClick={signOutPunch}>
                <Icon name="signout" />
                Sign out
              </button>
            </>
          ) : dayDone ? (
            <div className="signed-chip">
              <span className="signed-dot" aria-hidden="true">✓</span>
              <span>Signed out · closed until tomorrow</span>
            </div>
          ) : (
            <Link className="button" to="/me/clock">Sign in</Link>
          )}
        </div>

        <p className="clock-today">Today: <strong>{present ? 'Present' : 'Not signed in'}</strong></p>
        <div className="clock-pills">
          <span className="clock-pill">GPS checked automatically</span>
          <span className="clock-pill">{clock?.hasFacePhoto ? 'Face enrolled' : 'Face not enrolled'}</span>
          <span className="clock-pill">One sign-in per day</span>
        </div>
      </div>

      <PendingShifts />

      {(home.announcements || []).length ? (
        <div className="section-card me-card">
          <div className="section-card-head">
            <h3>Announcements</h3>
            <Link className="button button-quiet" to="/me/announcements">All</Link>
          </div>
          <ul className="plain">
            {home.announcements.slice(0, 3).map((row) => (
              <li key={row.id}>
                <strong>{row.title}</strong>
                <div className="hint">{row.body}</div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="stat-grid me-stat-grid">
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-icon stat-icon-green" aria-hidden="true">H</span>
            <span className="stat-label">Hours this week</span>
          </div>
          <strong className="stat-value">{hours ? `${hours.hours}h` : '—'}</strong>
          <small className="stat-hint"><Link to="/me/timesheets">Timesheet</Link> · <Link to="/me/attendance">Attendance</Link></small>
        </article>
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-icon stat-icon-gold" aria-hidden="true">S</span>
            <span className="stat-label">Assignment</span>
          </div>
          <strong className="stat-value me-stat-text">{home.assignment || 'No site'}</strong>
        </article>
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-icon stat-icon-green" aria-hidden="true">L</span>
            <span className="stat-label">Paid leave</span>
          </div>
          <strong className="stat-value me-stat-text">
            {home.leave
              ? `${home.leave.paidTaken}/${home.leave.paidAllowed}`
              : '—'}
          </strong>
          <small className="stat-hint">Unpaid {home.leave?.unpaidTaken ?? '—'} · <Link to="/me/pay">Pay</Link></small>
        </article>
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-icon stat-icon-gold" aria-hidden="true">AED</span>
            <span className="stat-label">Monthly pay</span>
          </div>
          <strong className="stat-value me-stat-text">
            {home.payslip
              ? `Net ${home.payslip.net}`
              : (home.pay?.basic ? `Basic ${home.pay.basic}` : 'No slip')}
          </strong>
          <small className="stat-hint"><Link to="/me/pay">Open pay</Link></small>
        </article>
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-icon stat-icon-green" aria-hidden="true">D</span>
            <span className="stat-label">Next expiry</span>
          </div>
          <strong className="stat-value me-stat-text">
            {home.nextExpiry
              ? `${home.nextExpiry.label} · ${home.nextExpiry.date}${bandText(home.nextExpiry.band) ? ` · ${bandText(home.nextExpiry.band)}` : ''}`
              : 'No dates'}
          </strong>
          <small className="stat-hint"><Link to="/me/documents">Documents</Link></small>
        </article>
      </div>
    </section>
  );
}
