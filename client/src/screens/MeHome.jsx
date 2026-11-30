import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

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
  const [error, setError] = useState('');

  useEffect(() => {
    api.myHome().then(setHome).catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="page banner banner-bad">{error}</p>;
  if (!home) return <p className="page">Opening your page…</p>;

  return (
    <section className="page">
      <p className="eyebrow">Your page</p>
      <h1>{greeting()}, {home.name}</h1>
      <div className="facts">
        <article className="fact">
          <span>Readiness</span>
          <strong className={home.readiness === 'blocked' ? 'pill pill-bad' : 'pill'}>{home.readiness === 'blocked' ? 'Blocked' : 'Ready'}</strong>
        </article>
        <article className="fact">
          <span>Onboarding</span>
          <strong className={home.onboarding?.open ? 'pill pill-wait' : 'pill'}>{home.onboarding?.open ? 'Onboarding open' : 'Ready'}</strong>
          <p className="hint">{home.onboarding?.total ? `${home.onboarding.done} of ${home.onboarding.total}${home.onboarding.label ? ` · ${home.onboarding.label}` : ''}` : 'Not started'}</p>
        </article>
        <article className="fact">
          <span>Current assignment</span>
          <strong>{home.assignment || 'No current site'}</strong>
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
