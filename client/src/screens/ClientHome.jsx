import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { StatCard } from '../components/ListShell';
import { PageSkeleton } from './Skeleton';

function sumCounts(obj) {
  return Object.values(obj || {}).reduce((n, v) => n + Number(v || 0), 0);
}

function greetingKey(hour) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function ClientHome() {
  const { user } = useAuth();
  const { t, dateLocale } = useT();
  const [home, setHome] = useState(null);
  const [recruit, setRecruit] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      api.clientHome(),
      api.clientRecruitmentOverview().catch(() => null),
    ])
      .then(([homeData, recruitData]) => {
        setHome(homeData);
        setRecruit(recruitData);
      })
      .catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="page banner banner-bad">{error}</p>;
  if (!home) return <PageSkeleton cards={4} />;

  const reviewCandidates = Number(recruit?.submissions?.awaiting_review || 0)
    + Number(recruit?.submissions?.viewed || 0);
  const activeRequests = sumCounts(recruit?.requests);
  const openRecruitInvoices = Number(recruit?.invoices?.issued || 0)
    + Number(recruit?.invoices?.awaiting_payment || 0);
  const today = new Intl.DateTimeFormat(dateLocale || undefined, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());
  const firstName = user?.name?.split(' ')[0] || t('Client');
  const greet = t(greetingKey(new Date().getHours()));

  const attention = [
    { count: Number(home.lockedTimesheets || 0), label: t('timesheets to review'), to: '/client/timesheets' },
    { count: reviewCandidates, label: t('candidates awaiting review'), to: '/client/recruitment/requests' },
    { count: openRecruitInvoices, label: t('recruitment invoices open'), to: '/client/recruitment/finance' },
  ].filter((row) => row.count > 0);

  const todayCards = [
    {
      key: 'fees',
      label: t('Fees & agreements'),
      value: openRecruitInvoices,
      to: '/client/recruitment/finance',
      tone: openRecruitInvoices > 0 ? 'amber' : 'green',
      hint: t('Open fee invoices'),
    },
    {
      key: 'requests',
      label: t('Employee requests'),
      value: activeRequests,
      to: '/client/recruitment/requests',
      tone: 'green',
    },
    {
      key: 'ts',
      label: t('Timesheets to review'),
      value: home.lockedTimesheets,
      to: '/client/timesheets',
      tone: Number(home.lockedTimesheets || 0) > 0 ? 'amber' : 'green',
    },
    {
      key: 'hire',
      label: t('Candidates awaiting review'),
      value: reviewCandidates,
      to: '/client/recruitment/requests',
      tone: reviewCandidates > 0 ? 'amber' : 'green',
    },
  ];

  return (
    <section className="page">
      <div className="hero-dash">
        <p className="eyebrow">{today}</p>
        <h1>{greet}, {firstName}</h1>
        <p className="home-lede">{t('Review hours, hiring requests, and fee agreements for your company.')}</p>
        <div className="hero-dash-actions">
          <Link className="button" to="/client/recruitment/requests/new">{t('Request an employee')}</Link>
          <Link className="button button-quiet" to="/client/timesheets">{t('Review timesheets')}</Link>
          <Link className="button button-quiet" to="/client/profile">{t('Company profile')}</Link>
        </div>
        {attention.length ? (
          <div className="attention-pills">
            {attention.map((item) => (
              <Link key={item.to + item.label} className="attention-pill" to={item.to}>
                <strong>{item.count}</strong> {item.label}
              </Link>
            ))}
          </div>
        ) : null}
      </div>

      <div className="stat-grid" style={{ marginTop: '1.1rem' }}>
        {todayCards.map((card) => <StatCard key={card.key} {...card} />)}
      </div>

      <div className="glance-grid">
        <section className="glance-panel">
          <h3>{t('Company')}</h3>
          <ul className="glance-list">
            <li>
              <Link to="/client/profile">
                <span>{t('Company profile')}</span>
                <strong>{t('Open')}</strong>
              </Link>
            </li>
            <li>
              <Link to="/client/people">
                <span>{t('People')}</span>
                <strong>{t('Open')}</strong>
              </Link>
            </li>
            <li>
              <Link to="/client/contracts">
                <span>{t('Contracts')}</span>
                <strong>{t('Open')}</strong>
              </Link>
            </li>
          </ul>
        </section>
        <section className="glance-panel">
          <h3>{t('Operations')}</h3>
          <ul className="glance-list">
            <li>
              <Link to="/client/job-orders">
                <span>{t('Job orders')}</span>
                <strong>{t('Open')}</strong>
              </Link>
            </li>
            <li>
              <Link to="/client/timesheets">
                <span className={Number(home.lockedTimesheets || 0) > 0 ? 'needs-action' : undefined}>{t('Timesheets')}</span>
                <strong className={Number(home.lockedTimesheets || 0) > 0 ? 'needs-action' : undefined}>{home.lockedTimesheets}</strong>
              </Link>
            </li>
          </ul>
        </section>
        <section className="glance-panel">
          <h3>{t('Hiring')}</h3>
          <ul className="glance-list">
            <li>
              <Link to="/client/recruitment/requests">
                <span>{t('Employee requests')}</span>
                <strong>{activeRequests}</strong>
              </Link>
            </li>
            <li>
              <Link to="/client/recruitment/requests">
                <span className={reviewCandidates > 0 ? 'needs-action' : undefined}>{t('Candidates to review')}</span>
                <strong className={reviewCandidates > 0 ? 'needs-action' : undefined}>{reviewCandidates}</strong>
              </Link>
            </li>
            <li>
              <Link to="/client/recruitment/finance">
                <span className={openRecruitInvoices > 0 ? 'needs-action' : undefined}>{t('Fees & agreements')}</span>
                <strong className={openRecruitInvoices > 0 ? 'needs-action' : undefined}>{openRecruitInvoices}</strong>
              </Link>
            </li>
          </ul>
        </section>
      </div>
    </section>
  );
}
