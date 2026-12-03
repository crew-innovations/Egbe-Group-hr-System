import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { StatCard } from '../components/ListShell';
import { PageSkeleton } from './Skeleton';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function num(stats, key) {
  if (!stats) return 0;
  return Number(stats[key] || 0);
}

export function Home() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const today = new Intl.DateTimeFormat('en-GB', {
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
  const todayCards = [
    {
      key: 'blocked',
      label: 'Needs attention',
      value: num(stats, 'blocked'),
      hint: 'Incomplete docs or pay — still assignable',
      to: '/hr/workers?readiness=blocked',
      tone: num(stats, 'blocked') > 0 ? 'warn' : 'green',
      icon: '!',
    },
    {
      key: 'leave',
      label: 'Leave waiting',
      value: num(stats, 'pendingLeave'),
      hint: 'Paid or unpaid leave to decide',
      to: '/hr/leave',
      tone: num(stats, 'pendingLeave') > 0 ? 'gold' : 'green',
      icon: 'L',
    },
    {
      key: 'letters',
      label: 'Letters & requests',
      value: num(stats, 'pendingLetters') + num(stats, 'pendingRequests'),
      hint: 'Profile changes and letter queue',
      to: '/hr/letters',
      tone: (num(stats, 'pendingLetters') + num(stats, 'pendingRequests')) > 0 ? 'bad' : 'green',
      icon: 'R',
    },
    {
      key: 'exceptions',
      label: 'Open exceptions',
      value: num(stats, 'openExceptions'),
      hint: 'Punches waiting for accept or reject',
      to: '/hr/attendance',
      tone: num(stats, 'openExceptions') > 0 ? 'warn' : 'green',
      icon: 'A',
    },
  ];

  const attention = [
    { count: num(stats, 'blocked'), label: 'workers need attention', to: '/hr/workers?readiness=blocked' },
    { count: num(stats, 'pendingLeave'), label: 'leave waiting', to: '/hr/leave' },
    { count: num(stats, 'pendingLetters'), label: 'letters waiting', to: '/hr/letters' },
    { count: num(stats, 'pendingRequests'), label: 'profile requests', to: '/hr/requests' },
    { count: moneyWaiting, label: 'money waiting', to: '/hr/finance?tab=own' },
    { count: num(stats, 'newCandidates'), label: 'new candidates', to: '/hr/candidates?status=new' },
  ].filter((row) => row.count > 0);

  const people = [
    { label: 'Workers', value: num(stats, 'workers'), to: '/hr/workers' },
    { label: 'Ready to place', value: num(stats, 'ready'), to: '/hr/workers?readiness=ready' },
    { label: 'Needs attention', value: num(stats, 'blocked'), to: '/hr/workers?readiness=blocked', action: true },
    { label: 'Onboarding open', value: num(stats, 'openOnboarding'), to: '/hr/onboarding' },
    { label: 'Expiring in 90 days', value: num(stats, 'expiring'), to: '/hr/workers?expiring=1', action: num(stats, 'expiring') > 0 },
    { label: 'No login yet', value: num(stats, 'noLogin'), to: '/hr/workers?login=missing' },
  ];
  if (user.caps.candidateRead) {
    people.push(
      { label: 'New candidates', value: num(stats, 'newCandidates'), to: '/hr/candidates?status=new', action: num(stats, 'newCandidates') > 0 },
      { label: 'Open vacancies', value: num(stats, 'openVacancies'), to: '/hr/vacancies' },
    );
  }

  const ops = [
    { label: 'Current placements', value: num(stats, 'placements'), to: '/hr/workers?placement=current' },
    { label: 'Shifts this week', value: num(stats, 'weekShifts'), to: '/hr/roster' },
    { label: 'Unassigned shifts', value: num(stats, 'unassignedShifts'), to: '/hr/roster', action: num(stats, 'unassignedShifts') > 0 },
    { label: 'Draft timesheets', value: num(stats, 'draftTimesheets'), to: '/hr/timesheets?status=draft' },
    { label: 'Open exceptions', value: num(stats, 'openExceptions'), to: '/hr/attendance', action: num(stats, 'openExceptions') > 0 },
  ];
  if (user.caps.clientRead) {
    ops.push(
      { label: 'Clients', value: num(stats, 'clients'), to: '/hr/clients' },
      { label: 'Sites', value: num(stats, 'sites'), to: '/hr/sites' },
    );
  }

  const money = [
    { label: 'Money waiting', value: moneyWaiting, to: '/hr/finance?tab=own', action: moneyWaiting > 0 },
    { label: 'Unbilled hours', value: num(stats, 'unbilledHours'), to: '/hr/invoices' },
    { label: 'Aged debt (AED)', value: stats.agedDebt ?? '—', to: '/hr/finance?tab=clients', action: Number(stats.agedDebt || 0) > 0 },
    { label: 'AR 90+ (AED)', value: stats?.agedBuckets?.d90_plus ?? '—', to: '/hr/finance?tab=clients' },
  ];

  return (
    <section className="page">
      <div className="hero-dash">
        <p className="eyebrow">{today}</p>
        <h1>{greeting()}, {user.name}</h1>
        <p className="lede">Here is what needs you today · {user.roleLabel}</p>
        <div className="hero-dash-actions">
          {user.caps.workerEditIdentity ? <Link className="button" to="/hr/workers/new">Add worker</Link> : null}
          {user.caps.clientRead ? <Link className="button button-quiet" to="/hr/job-orders">New job order</Link> : null}
          {user.caps.candidateWrite ? <Link className="button button-quiet" to="/hr/candidates">Candidates</Link> : null}
          {(user.caps.workerEditPay || user.caps.requestManage || user.caps.clientRead) ? <Link className="button button-quiet" to="/hr/finance">Finance</Link> : null}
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
          <h3>People</h3>
          <ul className="glance-list">
            {people.map((row) => (
              <li key={row.label}>
                <Link to={row.to}>
                  <span className={row.action ? 'needs-action' : undefined}>{row.label}</span>
                  <strong className={row.action ? 'needs-action' : undefined}>{row.value}</strong>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="glance-panel">
          <h3>Operations</h3>
          <ul className="glance-list">
            {ops.map((row) => (
              <li key={row.label}>
                <Link to={row.to}>
                  <span className={row.action ? 'needs-action' : undefined}>{row.label}</span>
                  <strong className={row.action ? 'needs-action' : undefined}>{row.value}</strong>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="glance-panel">
          <h3>Money</h3>
          <ul className="glance-list">
            {money.map((row) => (
              <li key={row.label}>
                <Link to={row.to}>
                  <span className={row.action ? 'needs-action' : undefined}>{row.label}</span>
                  <strong className={row.action ? 'needs-action' : undefined}>{row.value}</strong>
                </Link>
              </li>
            ))}
            {(user.caps.workerEditPay || user.caps.requestManage || user.caps.clientRead) ? (
              <li>
                <Link to="/hr/finance"><span>Finance</span><strong>Open</strong></Link>
              </li>
            ) : null}
            {(user.caps.requestManage || user.caps.staffManage) ? (
              <li>
                <Link to="/hr/announcements"><span>Announcements</span><strong>Open</strong></Link>
              </li>
            ) : null}
            {(user.caps.attendance || user.caps.roster || user.caps.workerEditPay) ? (
              <li>
                <Link to="/hr/reports"><span>Reports</span><strong>Open</strong></Link>
              </li>
            ) : null}
          </ul>
        </section>
      </div>
    </section>
  );
}
