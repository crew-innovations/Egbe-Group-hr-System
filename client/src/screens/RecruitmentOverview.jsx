import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { PageSkeleton } from './Skeleton';

function sum(obj) {
  return Object.values(obj || {}).reduce((n, v) => n + Number(v || 0), 0);
}

export function RecruitmentOverview() {
  const { user } = useAuth();
  const { t } = useT();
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

  const awaitingApproval = Number(data.submissionsByApproval?.pending_approval || 0);
  const shared = Number(data.submissionsByApproval?.shared || 0);
  const interviews = sum(data.interviews);
  const refunds = Number(data.refunds?.requested || 0) + Number(data.refunds?.under_review || 0);

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Recruitment overview')}
      lede={t('Client hiring requests, CV scan → anonymous share, interviews, placements, and fees.')}
      primary={<Link className="button" to="/hr/recruitment/requests">{t('Open requests')}</Link>}
      secondary={<Link className="button button-quiet" to="/hr/recruitment/submissions">{t('Submissions')}</Link>}
      stats={[
        { key: 'req', label: 'Active requests', value: sum(data.requests) - Number(data.requests?.completed || 0) - Number(data.requests?.cancelled || 0), to: '/hr/recruitment/requests', tone: 'green' },
        { key: 'appr', label: 'Profiles to approve', value: awaitingApproval, to: '/hr/recruitment/submissions?approvalStatus=pending_approval', tone: 'amber' },
        { key: 'shared', label: 'Shared with clients', value: shared, to: '/hr/recruitment/submissions?approvalStatus=shared', tone: 'green' },
        { key: 'int', label: 'Interviews', value: interviews, to: '/hr/recruitment/interviews', tone: 'blue' },
        { key: 'place', label: 'Placements', value: sum(data.placements), to: '/hr/recruitment/placements', tone: 'green' },
        { key: 'ref', label: 'Refunds waiting', value: refunds, to: '/hr/recruitment/finance', tone: 'amber' },
      ]}
    >
      <div className="client-home-grid">
        <article className="section-card client-action-card">
          <h3>{t('Client requests')}</h3>
          <p className="hint">{t('Review hiring requests from the client portal.')}</p>
          <div className="form-actions"><Link className="button" to="/hr/recruitment/requests">{t('Open')}</Link></div>
        </article>
        <article className="section-card client-action-card">
          <h3>{t('Scan & share profiles')}</h3>
          <p className="hint">{t('Parse CVs into anonymous fields, then approve for the client.')}</p>
          <div className="form-actions"><Link className="button" to="/hr/recruitment/submissions">{t('Submissions')}</Link></div>
        </article>
        <article className="section-card client-action-card">
          <h3>{t('Fees & reports')}</h3>
          <p className="hint">{t('Agreements, advances, refunds, and performance counts.')}</p>
          <div className="form-actions">
            <Link className="button button-quiet" to="/hr/recruitment/finance">{t('Finance')}</Link>
            <Link className="button button-quiet" to="/hr/recruitment/reports">{t('Reports')}</Link>
          </div>
        </article>
      </div>
      <div className="facts" style={{ marginTop: '1rem' }}>
        <article className="fact">
          <span>{t('Also')}</span>
          <p><Link to="/hr/recruitment/interviews">{t('Interviews')}</Link></p>
          <p><Link to="/hr/recruitment/placements">{t('Placements')}</Link></p>
          <p><Link to="/hr/candidates">{t('Candidates')}</Link></p>
          <p><Link to="/hr/vacancies">{t('Vacancies')}</Link></p>
        </article>
        <article className="fact">
          <span>{t('Invoice status')}</span>
          {Object.keys(data.invoices || {}).length ? (
            Object.entries(data.invoices).map(([status, count]) => (
              <p key={status}>{status.replace(/_/g, ' ')}: <strong>{count}</strong></p>
            ))
          ) : <p className="hint">{t('No recruitment invoices yet.')}</p>}
        </article>
      </div>
    </ListShell>
  );
}
