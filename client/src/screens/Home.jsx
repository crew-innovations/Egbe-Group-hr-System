import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function Home() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const today = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());

  useEffect(() => {
    api.stats().then(setStats).catch((err) => setError(err.message));
  }, []);

  const value = (key) => (stats ? stats[key] : '—');
  const cards = [
    { label: 'Workers', key: 'workers', hint: 'People you can open', to: '/hr/workers' },
    { label: 'Own employees', key: 'own', hint: 'Employed by EGBE', to: '/hr/workers?relationship=own' },
    { label: 'Supplied', key: 'supplied', hint: 'Placed with other companies', to: '/hr/workers?relationship=supplied' },
    { label: 'Ready', key: 'ready', hint: 'Clear for a new placement', to: '/hr/workers?readiness=ready' },
    { label: 'Blocked', key: 'blocked', hint: 'Documents, pay, or onboarding is incomplete', to: '/hr/workers?readiness=blocked' },
    { label: 'Onboarding open', key: 'openOnboarding', hint: 'Checklists still to finish', to: '/hr/onboarding' },
    { label: 'Expiring in 90 days', key: 'expiring', hint: 'Documents or contracts coming due', to: '/hr/workers?expiring=1' },
    { label: 'No login', key: 'noLogin', hint: 'Workers who cannot sign in yet', to: '/hr/workers?login=missing' },
    { label: 'Current placements', key: 'placements', hint: 'Assignments happening now', to: '/hr/workers?placement=current' },
  ];
  if (user.caps.candidateRead) {
    cards.push(
      { label: 'Open vacancies', key: 'openVacancies', hint: 'Jobs still accepting applications', to: '/hr/vacancies' },
      { label: 'New candidates', key: 'newCandidates', hint: 'Applications waiting to be read', to: '/hr/candidates?status=new' },
    );
  }
  if (user.caps.requestManage) {
    cards.push(
      { label: 'Profile requests', key: 'pendingRequests', hint: 'Worker details waiting for approval', to: '/hr/requests' },
      { label: 'Letters waiting', key: 'pendingLetters', hint: 'Salary, NOC, or experience letters', to: '/hr/letters' },
    );
  }

  return (
    <section className="page">
      <div className="dash-head">
        <div>
          <p className="eyebrow">{today}</p>
          <h1>{greeting()}, {user.name}</h1>
          <p className="lede">{user.roleLabel}</p>
        </div>
      </div>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      <div className="cards">
        {cards.map((card) => (
          <Link className="card" key={card.key} to={card.to}>
            <span>{card.label}</span>
            <strong>{value(card.key)}</strong>
            <small>{card.hint}</small>
          </Link>
        ))}
      </div>
    </section>
  );
}
