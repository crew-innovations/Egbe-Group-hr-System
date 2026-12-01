import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import {
  formatClockTime, formatLiveTime, formatLongDate, isPresentToday, quickSignOut, signedInPunch,
} from '../clockState';
import { Icon } from '../icons';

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

export function MeHome() {
  const [home, setHome] = useState(null);
  const [clock, setClock] = useState(null);
  const [hours, setHours] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function load() {
    api.myHome().then(setHome).catch((err) => setError(err.message));
    api.myClock().then(setClock).catch(() => setClock(null));
    api.myTimesheets().then(setHours).catch(() => setHours(null));
  }

  useEffect(() => { load(); }, []);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (error && !home) return <p className="page banner banner-bad">{error}</p>;
  if (!home) return <p className="page">Opening your page…</p>;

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
    <section className="page">
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      <div className="clock-dash">
        <p className="clock-greet">{greeting()}</p>
        <h1 className="clock-name">{home.name}</h1>
        <p className="clock-now">{formatLiveTime(now)}</p>
        <p className="clock-meta">{formatLongDate(now)} · {shiftLabel}</p>

        <div className="clock-actions">
          {openIn ? (
            <>
              <div className="signed-chip">
                <span className="signed-dot" aria-hidden="true">✓</span>
                <span>Signed in <strong>{formatClockTime(openIn.punchedAt)}</strong></span>
              </div>
              <button className="button button-signout" type="button" disabled={busy} onClick={signOutPunch}>
                <Icon name="signout" />
                {busy ? 'Signing out…' : 'Sign out'}
              </button>
            </>
          ) : dayDone ? (
            <div className="signed-chip">
              <span className="signed-dot" aria-hidden="true">✓</span>
              <span>Signed in once today · closed until tomorrow</span>
            </div>
          ) : (
            <Link className="button button-signout" to="/me/clock">
              <Icon name="attendance" />
              Sign in
            </Link>
          )}
        </div>

        <p className="clock-today">Today: <strong>{present ? 'Present' : 'Not signed in'}</strong></p>
        <div className="clock-pills">
          <span className="clock-pill">GPS checked automatically</span>
          <span className="clock-pill">{clock?.hasFacePhoto ? 'Face enrolled' : 'Face not enrolled'}</span>
          <span className="clock-pill">One sign-in per day</span>
        </div>
      </div>

      <div className="facts">
        <article className="fact">
          <span>Your hours this week</span>
          <strong>{hours ? `${hours.hours} hours` : '—'}</strong>
          <p className="hint"><Link to="/me/timesheets">Timesheet</Link> · <Link to="/me/attendance">Attendance</Link></p>
        </article>
        <article className="fact">
          <span>Current assignment</span>
          <strong>{home.assignment || 'No current site'}</strong>
        </article>
        <article className="fact">
          <span>Paid leave this month</span>
          <strong>
            {home.leave
              ? `${home.leave.paidTaken} used of ${home.leave.paidAllowed} allowed`
              : '—'}
          </strong>
          <p className="hint">
            Unpaid taken: {home.leave?.unpaidTaken ?? '—'} · <Link to="/me/pay">Pay & leave</Link>
          </p>
        </article>
        <article className="fact">
          <span>Monthly pay</span>
          <strong>
            {home.payslip
              ? `Net ${home.payslip.net} ${home.payslip.currency}`
              : (home.pay?.basic ? `Basic ${home.pay.basic} AED` : 'Receipt not issued')}
          </strong>
          <p className="hint">
            {[
              home.pay?.allowHousing && `Housing ${home.pay.allowHousing}`,
              home.pay?.allowTransport && `Transport ${home.pay.allowTransport}`,
              home.pay?.allowFood && `Food ${home.pay.allowFood}`,
              home.pay?.allowOther && `Other ${home.pay.allowOther}`,
            ].filter(Boolean).join(' · ') || 'Allowances on Pay'}
            {' · '}<Link to="/me/pay">Open receipt</Link>
          </p>
        </article>
        <article className="fact">
          <span>Next document expiry</span>
          {home.nextExpiry ? (
            <strong>
              {home.nextExpiry.label} · {home.nextExpiry.date}
              {bandText(home.nextExpiry.band) ? ` · ${bandText(home.nextExpiry.band)}` : ''}
            </strong>
          ) : <strong>No dates on file</strong>}
          <p className="hint"><Link to="/me/documents">Open documents</Link></p>
        </article>
      </div>
    </section>
  );
}
