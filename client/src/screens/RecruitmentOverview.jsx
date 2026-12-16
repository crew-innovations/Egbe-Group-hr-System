import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { StatCard } from '../components/ListShell';
import { PageSkeleton } from './Skeleton';

function sum(obj) {
  return Object.values(obj || {}).reduce((n, v) => n + Number(v || 0), 0);
}

export function RecruitmentOverview() {
  const { user } = useAuth();
  const { t, dateLocale } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user.caps.recruitmentRead && !user.caps.candidateRead) return;
    api.recruitmentOverview().then(setData).catch((err) => setError(err.message));
  }, [user]);

  if (!user.caps.recruitmentRead && !user.caps.candidateRead) {
    return <p className="page">{t('You do not have access to this screen.')}</p>;
  }
  if (error) return <p className="page banner banner-bad">{error}</p>;
  if (!data) return <PageSkeleton cards={6} />;

  const awaitingShare = Number(data.submissionsByApproval?.draft || 0)
    + Number(data.submissionsByApproval?.pending_approval || 0);
  const shared = Number(data.submissionsByApproval?.shared || 0);
  const interviews = sum(data.interviews);
  const refunds = Number(data.refunds?.requested || 0) + Number(data.refunds?.under_review || 0);
  const activeRequests = sum(data.requests) - Number(data.requests?.completed || 0) - Number(data.requests?.cancelled || 0);
  const today = new Intl.DateTimeFormat(dateLocale || undefined, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());

  const attention = [
    { count: awaitingShare, label: t('profiles to share'), to: '/hr/recruitment/submissions?approvalStatus=draft' },
    { count: refunds, label: t('refunds waiting'), to: '/hr/recruitment/finance' },
  ].filter((row) => row.count > 0);

  const todayCards = [
    { key: 'req', label: t('Active requests'), value: activeRequests, to: '/hr/recruitment/requests', tone: 'green' },
    { key: 'appr', label: t('Ready to share'), value: awaitingShare, to: '/hr/recruitment/submissions?approvalStatus=draft', tone: awaitingShare ? 'amber' : 'green' },
    { key: 'shared', label: t('Shared with clients'), value: shared, to: '/hr/recruitment/submissions?approvalStatus=shared', tone: 'green' },
    { key: 'int', label: t('Interviews'), value: interviews, to: '/hr/recruitment/interviews', tone: 'blue' },
  ];

  return (
    <section className="page">
      <div className="hero-dash">
        <p className="eyebrow">{today}</p>
        <h1>{t('Recruitment')}</h1>
        <p className="home-lede">{t('Client hiring requests, CV scan → anonymous share, interviews, placements, and fees.')}</p>
        <div className="hero-dash-actions">
          <Link className="button" to="/hr/recruitment/requests">{t('Open requests')}</Link>
          <Link className="button button-quiet" to="/hr/recruitment/submissions">{t('Submissions')}</Link>
          <Link className="button button-quiet" to="/hr/recruitment/finance">{t('Finance')}</Link>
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
          <h3>{t('Pipeline')}</h3>
          <ul className="glance-list">
            <li>
              <Link to="/hr/recruitment/requests">
                <span>{t('Client requests')}</span>
                <strong>{activeRequests}</strong>
              </Link>
            </li>
            <li>
              <Link to="/hr/recruitment/submissions">
                <span className={awaitingShare ? 'needs-action' : undefined}>{t('Scan & share')}</span>
                <strong className={awaitingShare ? 'needs-action' : undefined}>{awaitingShare}</strong>
              </Link>
            </li>
            <li>
              <Link to="/hr/recruitment/interviews">
                <span>{t('Interviews')}</span>
                <strong>{interviews}</strong>
              </Link>
            </li>
            <li>
              <Link to="/hr/recruitment/placements">
                <span>{t('Placements')}</span>
                <strong>{sum(data.placements)}</strong>
              </Link>
            </li>
          </ul>
        </section>
        <section className="glance-panel">
          <h3>{t('Talent')}</h3>
          <ul className="glance-list">
            <li>
              <Link to="/hr/candidates">
                <span>{t('Candidates')}</span>
                <strong>{t('Open')}</strong>
              </Link>
            </li>
            <li>
              <Link to="/hr/vacancies">
                <span>{t('Vacancies')}</span>
                <strong>{t('Open')}</strong>
              </Link>
            </li>
            <li>
              <Link to="/hr/recruitment/submissions?approvalStatus=shared">
                <span>{t('Shared profiles')}</span>
                <strong>{shared}</strong>
              </Link>
            </li>
          </ul>
        </section>
        <section className="glance-panel">
          <h3>{t('Money & reports')}</h3>
          <ul className="glance-list">
            <li>
              <Link to="/hr/recruitment/finance">
                <span className={refunds ? 'needs-action' : undefined}>{t('Fees & refunds')}</span>
                <strong className={refunds ? 'needs-action' : undefined}>{refunds}</strong>
              </Link>
            </li>
            <li>
              <Link to="/hr/recruitment/reports">
                <span>{t('Reports')}</span>
                <strong>{t('Open')}</strong>
              </Link>
            </li>
            {Object.entries(data.invoices || {}).slice(0, 3).map(([status, count]) => (
              <li key={status}>
                <Link to="/hr/recruitment/finance">
                  <span>{String(status).replace(/_/g, ' ')}</span>
                  <strong>{count}</strong>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </section>
  );
}
