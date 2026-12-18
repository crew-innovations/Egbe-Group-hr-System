import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import {
  formatClockTime, formatLiveTime, formatLongDate, isPresentToday, quickSignOut, signedInPunch,
} from '../clockState';
import { Icon } from '../icons';
import { PendingShifts } from './PendingShifts';
import { ShiftDetailModal } from './ShiftDetailModal';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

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

function greeting(t) {
  const hour = new Date().getHours();
  if (hour < 12) return t('Good morning');
  if (hour < 17) return t('Good afternoon');
  return t('Good evening');
}

function bandText(t, band) {
  if (band === 'expired') return t('Expired');
  if (band) return t('Due within {band} days', { band });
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
  const { t } = useT();
  const [home, setHome] = useState(null);
  const [clock, setClock] = useState(null);
  const [hours, setHours] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedShift, setSelectedShift] = useState(null);

  function load() {
    api.myHome().then(setHome).catch((err) => setError(err.message));
    // Defer secondary calls so home paints first; skip stale auto-close on dashboard.
    Promise.resolve().then(() => {
      api.myClock().then(setClock).catch(() => setClock(null));
      api.myTimesheets().then(setHours).catch(() => setHours(null));
    });
  }

  useEffect(() => { load(); }, []);

  async function openUpcoming(shift) {
    try {
      const detail = await api.myShift(shift.id);
      setSelectedShift(detail);
    } catch {
      setSelectedShift(shift);
    }
  }

  if (error && !home) return <p className="page banner banner-bad">{error}</p>;
  if (!home) return <PageSkeleton cards={2} rows={5} />;

  const openIn = signedInPunch(clock?.punches || []);
  const present = isPresentToday(clock?.punches || []);
  const dayDone = Boolean(clock?.signedInOnceToday) && !openIn;
  const site = clock?.sites?.[0];
  const shiftLabel = site?.startTime
    ? `${site.clientName || t('Site')} ${site.startTime} – ${site.endTime}`
    : (home.assignment || t('No shift listed'));

  async function signOutPunch() {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await quickSignOut(api, clock);
      setMessage(t('Signed out · closed until tomorrow'));
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page me-page">
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      <div className="clock-dash">
        <p className="clock-greet">{greeting(t)}</p>
        <h1 className="clock-name">{home.name}</h1>
        <LiveClock shiftLabel={shiftLabel} />

        <div className="clock-actions">
          {busy ? (
            <div className="signed-chip">
              <span>{t('Signing out…')}</span>
            </div>
          ) : openIn ? (
            <>
              <div className="signed-chip">
                <span className="signed-dot" aria-hidden="true">✓</span>
                <span>{t('Signed in')}<strong>{formatClockTime(openIn.punchedAt)}</strong></span>
              </div>
              <button className="button button-signout" type="button" onClick={signOutPunch}>
                <Icon name="signout" />
                {t('Sign out')}
              </button>
            </>
          ) : dayDone ? (
            <div className="signed-chip">
              <span className="signed-dot" aria-hidden="true">✓</span>
              <span>{t('Signed out · closed until tomorrow')}</span>
            </div>
          ) : (
            <Link className="button" to="/me/clock">{t('Sign in')}</Link>
          )}
        </div>

        <p className="clock-today">{t('Today:')}<strong>{present ? t('Present') : t('Not signed in')}</strong></p>
        <div className="clock-pills">
          <span className="clock-pill">{t('GPS checked automatically')}</span>
          <span className="clock-pill">{clock?.hasFacePhoto ? t('Face enrolled') : t('Face not enrolled')}</span>
          <span className="clock-pill">{t('One sign-in per day')}</span>
        </div>
      </div>

      <div className="section-card me-card">
        <div className="section-card-head">
          <div>
            <h3>{t('Offer & contract')}</h3>
            <p className="hint">{t('Confirm you accept your offer and employment contract (e-sign).')}</p>
          </div>
        </div>
        <div className="actions">
          {home.offerAcceptedAt ? (
            <span className="pill">{t('Offer accepted')}</span>
          ) : (
            <button
              className="button"
              type="button"
              onClick={async () => {
                try {
                  await api.acceptMyOffer();
                  load();
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              {t('Accept offer')}
            </button>
          )}
          {home.contractAcceptedAt ? (
            <span className="pill">{t('Contract accepted')}</span>
          ) : (
            <button
              className="button button-quiet"
              type="button"
              onClick={async () => {
                try {
                  await api.acceptMyContract();
                  load();
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              {t('Accept contract')}
            </button>
          )}
          {home.probationEnd ? <span className="hint">{t('Probation ends')} {home.probationEnd}</span> : null}
        </div>
      </div>

      <div className="section-card me-card">
        <div className="section-card-head">
          <div>
            <h3>{t('This week’s shifts')}</h3>
            <p className="hint">{t('Pending and assigned shifts. Tap for details — same accept flow as My shifts.')}</p>
          </div>
          <Link className="button button-quiet" to="/me/shifts">{t('Open shifts')}</Link>
        </div>
        <PendingShifts onChanged={load} />
      </div>

      <div className="section-card me-card">
        <div className="section-card-head">
          <div>
            <h3>{t('Upcoming events')}</h3>
            <p className="hint">{t('Accepted shifts from today onward. Tap for details.')}</p>
          </div>
          <Link className="button button-quiet" to="/me/shifts">{t('All shifts')}</Link>
        </div>
        {(home.upcomingShifts || []).length ? (
          <ul className="upcoming-shift-list">
            {home.upcomingShifts.map((shift) => (
              <li key={shift.id}>
                <button type="button" className="upcoming-shift-item" onClick={() => openUpcoming(shift)}>
                  <div>
                    <strong>{weekdayLabel(shift.workDate)}</strong>
                    <span className="hint">{shift.startTime}–{shift.endTime}</span>
                  </div>
                  <div>
                    <strong>{shift.clientName || t('Client')}</strong>
                    <span className="hint">{shift.siteName || t('Site')}</span>
                  </div>
                  <div className="upcoming-shift-meta">
                    {shift.payAmount ? <span>{t('AED')} {shift.payAmount}</span> : null}
                    <span className="pill">{t('accepted')}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty-card">{t('No accepted upcoming shifts yet. Accept a pending assignment to see it here.')}</div>
        )}
      </div>

      {selectedShift ? (
        <ShiftDetailModal
          shift={selectedShift}
          onClose={() => setSelectedShift(null)}
        />
      ) : null}

      {(home.announcements || []).length ? (
        <div className="section-card me-card">
          <div className="section-card-head">
            <h3>{t('Announcements')}</h3>
            <Link className="button button-quiet" to="/me/announcements">{t('All')}</Link>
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
            <span className="stat-label">{t('Hours this week')}</span>
          </div>
          <strong className="stat-value">{hours ? `${hours.hours}h` : '—'}</strong>
          <small className="stat-hint"><Link to="/me/timesheets">{t('Timesheet')}</Link> · <Link to="/me/attendance">{t('Attendance')}</Link></small>
        </article>
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-icon stat-icon-gold" aria-hidden="true">S</span>
            <span className="stat-label">{t('Assignment')}</span>
          </div>
          <strong className="stat-value me-stat-text">{home.assignment || t('No site')}</strong>
        </article>
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-icon stat-icon-green" aria-hidden="true">L</span>
            <span className="stat-label">{t('Paid leave')}</span>
          </div>
          <strong className="stat-value me-stat-text">
            {home.leave
              ? `${home.leave.paidTaken}/${home.leave.paidAllowed}`
              : '—'}
          </strong>
          <small className="stat-hint">{t('Unpaid')} {home.leave?.unpaidTaken ?? '—'} · <Link to="/me/pay">{t('Pay')}</Link></small>
        </article>
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-icon stat-icon-gold" aria-hidden="true">{t('AED')}</span>
            <span className="stat-label">{t('Monthly pay')}</span>
          </div>
          <strong className="stat-value me-stat-text">
            {home.payslip
              ? `${t('Net')} ${home.payslip.net}`
              : (home.pay?.basic ? `${t('Basic')} ${home.pay.basic}` : t('No slip'))}
          </strong>
          <small className="stat-hint"><Link to="/me/pay">{t('Open pay')}</Link></small>
        </article>
        <article className="stat-card">
          <div className="stat-card-top">
            <span className="stat-icon stat-icon-green" aria-hidden="true">D</span>
            <span className="stat-label">{t('Next expiry')}</span>
          </div>
          <strong className="stat-value me-stat-text">
            {home.nextExpiry
              ? `${home.nextExpiry.label} · ${home.nextExpiry.date}${bandText(t, home.nextExpiry.band) ? ` · ${bandText(t, home.nextExpiry.band)}` : ''}`
              : t('No dates')}
          </strong>
          <small className="stat-hint"><Link to="/me/documents">{t('Documents')}</Link></small>
        </article>
      </div>
    </section>
  );
}
