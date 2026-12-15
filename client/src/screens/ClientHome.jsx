import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { PageSkeleton } from './Skeleton';

function sumCounts(obj) {
  return Object.values(obj || {}).reduce((n, v) => n + Number(v || 0), 0);
}

export function ClientHome() {
  const { user } = useAuth();
  const { t } = useT();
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

  return (
    <ListShell
      eyebrow={t('app.client')}
      title={t('Welcome, {name}', { name: user?.name?.split(' ')[0] || t('Client') })}
      lede={t('Review hours, invoices, and hiring requests for your company.')}
      stats={[
        {
          key: 'balance',
          label: 'Open balance',
          value: `${home.openBalance} AED`,
          to: '/client/invoices',
          tone: 'amber',
          hint: 'Invoices',
        },
        {
          key: 'invoices',
          label: 'Invoices',
          value: home.invoiceCount,
          to: '/client/invoices',
          tone: 'green',
        },
        {
          key: 'ts',
          label: 'Timesheets to review',
          value: home.lockedTimesheets,
          to: '/client/timesheets',
          tone: 'blue',
        },
        {
          key: 'hire',
          label: 'Candidates awaiting review',
          value: reviewCandidates,
          to: '/client/recruitment/requests',
          tone: 'amber',
        },
      ]}
    >
      <div className="client-home-grid">
        <article className="section-card client-action-card">
          <h3>{t('Company profile')}</h3>
          <p className="hint">{t('Update company details and upload trade licence, TRN, and other KYC documents.')}</p>
          <p className="client-action-meta">{t('Same fields EGBE sees on your account')}</p>
          <div className="form-actions">
            <Link className="button" to="/client/profile">{t('Open profile')}</Link>
          </div>
        </article>

        <article className="section-card client-action-card">
          <h3>{t('Operations')}</h3>
          <p className="hint">{t('See contracts, job orders, and people placed at your sites.')}</p>
          <p className="client-action-meta">{t('Synced from your EGBE account')}</p>
          <div className="form-actions">
            <Link className="button" to="/client/people">{t('People')}</Link>
            <Link className="button button-quiet" to="/client/job-orders">{t('Job orders')}</Link>
            <Link className="button button-quiet" to="/client/contracts">{t('Contracts')}</Link>
          </div>
        </article>

        <article className="section-card client-action-card">
          <h3>{t('Recruitment')}</h3>
          <p className="hint">{t('Request employees and review anonymous profiles from EGBE.')}</p>
          <p className="client-action-meta">
            {t('{n} active requests', { n: activeRequests })}
            {openRecruitInvoices ? ` · ${t('{n} fee invoices open', { n: openRecruitInvoices })}` : ''}
          </p>
          <div className="form-actions">
            <Link className="button" to="/client/recruitment/requests/new">{t('Request an employee')}</Link>
            <Link className="button button-quiet" to="/client/recruitment">{t('Open recruitment')}</Link>
          </div>
        </article>

        <article className="section-card client-action-card">
          <h3>{t('Timesheets')}</h3>
          <p className="hint">{t('Approve locked timesheet lines when your contract needs client sign-off.')}</p>
          <p className="client-action-meta">{home.lockedTimesheets} {t('locked lines')}</p>
          <div className="form-actions">
            <Link className="button" to="/client/timesheets">{t('Review timesheets')}</Link>
          </div>
        </article>

        <article className="section-card client-action-card">
          <h3>{t('Invoices')}</h3>
          <p className="hint">{t('Preview and download tax invoices for your company.')}</p>
          <p className="client-action-meta">{t('Balance')} {home.openBalance} AED</p>
          <div className="form-actions">
            <Link className="button" to="/client/invoices">{t('View invoices')}</Link>
            <Link className="button button-quiet" to="/client/recruitment/finance">{t('Recruitment fees')}</Link>
          </div>
        </article>
      </div>
    </ListShell>
  );
}
