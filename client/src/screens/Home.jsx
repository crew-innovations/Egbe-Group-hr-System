import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { StatCard } from '../components/ListShell';
import { PageSkeleton } from './Skeleton';

function greetingKey(hour) {
  if (hour < 12) return 'home.goodMorning';
  if (hour < 17) return 'home.goodAfternoon';
  return 'home.goodEvening';
}

function num(stats, key) {
  if (!stats) return 0;
  return Number(stats[key] || 0);
}

export function Home() {
  const { user } = useAuth();
  const { t, dateLocale } = useT();
  const [stats, setStats] = useState(null);
  const today = new Intl.DateTimeFormat(dateLocale, {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());

  useEffect(() => {
    let live = true;
    api.stats()
      .then((payload) => { if (live) setStats(payload); })
      .catch(() => { if (live) setStats({}); });
    return () => { live = false; };
  }, []);

  if (!stats) return <PageSkeleton cards={6} rows={3} />;

  const moneyWaiting = num(stats, 'pendingAdvances') + num(stats, 'pendingExpenses');
  const greet = t(greetingKey(new Date().getHours()));
  const todayCards = [
    {
      key: 'blocked',
      label: t('home.needsAttention'),
      value: num(stats, 'blocked'),
      hint: t('home.needsAttentionHint'),
      to: '/hr/workers?readiness=blocked',
      tone: num(stats, 'blocked') > 0 ? 'warn' : 'green',
      icon: '!',
    },
    {
      key: 'leave',
      label: t('home.leaveWaiting'),
      value: num(stats, 'pendingLeave'),
      hint: t('home.leaveWaitingHint'),
      to: '/hr/leave',
      tone: num(stats, 'pendingLeave') > 0 ? 'gold' : 'green',
      icon: 'L',
    },
    {
      key: 'letters',
      label: t('home.lettersRequests'),
      value: num(stats, 'pendingLetters') + num(stats, 'pendingRequests'),
      hint: t('home.lettersRequestsHint'),
      to: '/hr/letters',
      tone: (num(stats, 'pendingLetters') + num(stats, 'pendingRequests')) > 0 ? 'bad' : 'green',
      icon: 'R',
    },
    {
      key: 'exceptions',
      label: t('home.openExceptions'),
      value: num(stats, 'openExceptions'),
      hint: t('home.openExceptionsHint'),
      to: '/hr/attendance',
      tone: num(stats, 'openExceptions') > 0 ? 'warn' : 'green',
      icon: 'A',
    },
  ];

  const attention = [
    { count: num(stats, 'blocked'), label: t('home.workersNeedAttention'), to: '/hr/workers?readiness=blocked' },
    { count: num(stats, 'pendingLeave'), label: t('home.leaveWaitingShort'), to: '/hr/leave' },
    { count: num(stats, 'pendingLetters'), label: t('home.lettersWaiting'), to: '/hr/letters' },
    { count: num(stats, 'pendingRequests'), label: t('home.profileRequests'), to: '/hr/requests' },
    { count: moneyWaiting, label: t('home.moneyWaiting'), to: '/hr/finance/own' },
    { count: num(stats, 'newCandidates'), label: t('home.newCandidates'), to: '/hr/candidates?status=new' },
  ].filter((row) => row.count > 0);

  const people = [
    { label: t('nav.workers'), value: num(stats, 'workers'), to: '/hr/workers' },
    { label: t('home.readyToPlace'), value: num(stats, 'ready'), to: '/hr/workers?readiness=ready' },
    { label: t('home.needsAttention'), value: num(stats, 'blocked'), to: '/hr/workers?readiness=blocked', action: true },
    { label: t('home.onboardingOpen'), value: num(stats, 'openOnboarding'), to: '/hr/onboarding' },
    { label: t('home.expiring90'), value: num(stats, 'expiring'), to: '/hr/workers?expiring=1', action: num(stats, 'expiring') > 0 },
    { label: t('home.noLoginYet'), value: num(stats, 'noLogin'), to: '/hr/workers?login=missing' },
  ];
  if (user.caps.candidateRead) {
    people.push(
      { label: t('home.newCandidatesTitle'), value: num(stats, 'newCandidates'), to: '/hr/candidates?status=new', action: num(stats, 'newCandidates') > 0 },
      { label: t('home.openVacancies'), value: num(stats, 'openVacancies'), to: '/hr/vacancies' },
    );
  }

  const ops = [
    { label: t('home.currentPlacements'), value: num(stats, 'placements'), to: '/hr/workers?placement=current' },
    { label: t('home.shiftsThisWeek'), value: num(stats, 'weekShifts'), to: '/hr/board' },
    { label: t('home.unassignedShifts'), value: num(stats, 'unassignedShifts'), to: '/hr/board', action: num(stats, 'unassignedShifts') > 0 },
    { label: t('home.draftTimesheets'), value: num(stats, 'draftTimesheets'), to: '/hr/timesheets?status=draft' },
    { label: t('home.openExceptions'), value: num(stats, 'openExceptions'), to: '/hr/attendance', action: num(stats, 'openExceptions') > 0 },
  ];
  if (user.caps.clientRead) {
    ops.push(
      { label: t('nav.clients'), value: num(stats, 'clients'), to: '/hr/clients' },
      { label: t('nav.sites'), value: num(stats, 'sites'), to: '/hr/sites' },
    );
  }

  const money = [
    { label: t('home.moneyWaitingTitle'), value: moneyWaiting, to: '/hr/finance/own', action: moneyWaiting > 0 },
    { label: t('home.unbilledHours'), value: num(stats, 'unbilledHours'), to: '/hr/invoices' },
    { label: t('home.agedDebt'), value: stats.agedDebt ?? '—', to: '/hr/finance/clients', action: Number(stats.agedDebt || 0) > 0 },
    { label: t('home.ar90'), value: stats?.agedBuckets?.d90_plus ?? '—', to: '/hr/finance/clients' },
  ];

  return (
    <section className="page">
      <div className="hero-dash">
        <p className="eyebrow">{today}</p>
        <h1>{t('home.greeting', { greeting: greet, name: user.name })}</h1>
        <p className="home-lede">{t('home.lede', { role: t(user.roleLabel || user.role || 'Staff') })}</p>
        <div className="hero-dash-actions">
          {user.caps.workerEditIdentity ? <Link className="button" to="/hr/workers/new">{t('home.addWorker')}</Link> : null}
          {(user.caps.clientWrite || user.caps.roster) ? <Link className="button button-quiet" to="/hr/job-orders">{t('home.newJobOrder')}</Link> : null}
          {user.caps.candidateWrite ? <Link className="button button-quiet" to="/hr/candidates">{t('nav.candidates')}</Link> : null}
          {(user.caps.workerEditPay || user.caps.requestManage || user.caps.clientRead) ? <Link className="button button-quiet" to="/hr/finance">{t('common.finance')}</Link> : null}
        </div>
        {attention.length ? (
          <div className="attention-pills">
            {attention.map((item) => (
              <Link key={item.to + item.label} className="attention-pill" to={item.to}>
                <strong>{item.count}</strong> {t(item.label)}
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
          <h3>{t('common.people')}</h3>
          <ul className="glance-list">
            {people.map((row) => (
              <li key={t(row.label)}>
                <Link to={row.to}>
                  <span className={row.action ? 'needs-action' : undefined}>{t(row.label)}</span>
                  <strong className={row.action ? 'needs-action' : undefined}>{row.value}</strong>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="glance-panel">
          <h3>{t('common.operations')}</h3>
          <ul className="glance-list">
            {ops.map((row) => (
              <li key={t(row.label)}>
                <Link to={row.to}>
                  <span className={row.action ? 'needs-action' : undefined}>{t(row.label)}</span>
                  <strong className={row.action ? 'needs-action' : undefined}>{row.value}</strong>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="glance-panel">
          <h3>{t('common.money')}</h3>
          <ul className="glance-list">
            {money.map((row) => (
              <li key={t(row.label)}>
                <Link to={row.to}>
                  <span className={row.action ? 'needs-action' : undefined}>{t(row.label)}</span>
                  <strong className={row.action ? 'needs-action' : undefined}>{row.value}</strong>
                </Link>
              </li>
            ))}
            {(user.caps.workerEditPay || user.caps.requestManage || user.caps.clientRead) ? (
              <li>
                <Link to="/hr/finance"><span>{t('common.finance')}</span><strong>{t('common.open')}</strong></Link>
              </li>
            ) : null}
            {(user.caps.requestManage || user.caps.staffManage) ? (
              <li>
                <Link to="/hr/announcements"><span>{t('nav.announcements')}</span><strong>{t('common.open')}</strong></Link>
              </li>
            ) : null}
            {(user.caps.attendance || user.caps.roster || user.caps.workerEditPay) ? (
              <li>
                <Link to="/hr/reports"><span>{t('nav.reports')}</span><strong>{t('common.open')}</strong></Link>
              </li>
            ) : null}
          </ul>
        </section>
      </div>
    </section>
  );
}
