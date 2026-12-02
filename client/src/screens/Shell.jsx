import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../icons';
import { NotificationsBell } from './NotificationsBell';

const items = [
  { to: '/hr', end: true, label: 'Home', icon: 'home', cap: null },
  { to: '/hr/workers', label: 'Workers', icon: 'workers', cap: null },
  { to: '/hr/onboarding', label: 'Onboarding', icon: 'onboarding', cap: 'workerRead', count: 'openOnboarding' },
  { to: '/hr/candidates', label: 'Candidates', icon: 'candidates', cap: 'candidateRead' },
  { to: '/hr/vacancies', label: 'Vacancies', icon: 'vacancies', cap: 'candidateRead' },
  { to: '/hr/clients', label: 'Clients', icon: 'clients', cap: 'clientRead' },
  { to: '/hr/sites', label: 'Sites', icon: 'sites', cap: 'clientRead' },
  { to: '/hr/contracts', label: 'Contracts', icon: 'contracts', cap: 'clientRead' },
  { to: '/hr/roster', label: 'Roster', icon: 'roster', cap: 'roster' },
  { to: '/hr/job-orders', label: 'Job orders', icon: 'vacancies', cap: 'clientRead' },
  { to: '/hr/attendance', label: 'Attendance', icon: 'attendance', cap: 'attendance', count: 'openExceptions' },
  { to: '/hr/timesheets', label: 'Timesheets', icon: 'timesheets', cap: 'timesheetApprove', count: 'draftTimesheets' },
  { to: '/hr/leave', label: 'Leave', icon: 'requests', cap: 'requestManage', count: 'pendingLeave' },
  { to: '/hr/money', label: 'Money', icon: 'requests', cap: 'requestManage', count: 'pendingMoney' },
  { to: '/hr/payroll', label: 'Payroll', icon: 'timesheets', cap: 'workerEditPay' },
  { to: '/hr/invoices', label: 'Invoices', icon: 'contracts', cap: 'clientRead' },
  { to: '/hr/accounts', label: 'Accounts', icon: 'contracts', cap: 'clientRead' },
  { to: '/hr/requests', label: 'Requests', icon: 'requests', cap: 'requestManage', count: 'pendingRequests' },
  { to: '/hr/letters', label: 'Letters', icon: 'letters', cap: 'requestManage', count: 'pendingLetters' },
  { to: '/hr/announcements', label: 'Announcements', icon: 'bell', anyCaps: ['requestManage', 'staffManage'] },
  { to: '/hr/reports', label: 'Reports', icon: 'timesheets', anyCaps: ['attendance', 'roster', 'workerEditPay'] },
  { to: '/hr/settings', label: 'Settings', icon: 'staff', anyCaps: ['staffManage', 'clientWrite', 'workerEditPay'] },
  { to: '/hr/guide', label: 'System guide', icon: 'onboarding', cap: null },
  { to: '/hr/audit', label: 'Audit', icon: 'staff', cap: 'staffManage' },
  { to: '/hr/staff', label: 'Staff access', icon: 'staff', cap: 'staffManage' },
];

export function Shell() {
  const { user, signOut } = useAuth();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('egbe-side') === '1');
  const [counts, setCounts] = useState(null);

  useEffect(() => {
    const refresh = () => api.statsNav().then(setCounts).catch(() => {});
    refresh();
    window.addEventListener('egbe-queues', refresh);
    const timer = setInterval(refresh, 60000);
    return () => {
      window.removeEventListener('egbe-queues', refresh);
      clearInterval(timer);
    };
  }, []);

  function toggle() {
    setCollapsed((current) => {
      localStorage.setItem('egbe-side', current ? '0' : '1');
      return !current;
    });
  }

  return (
    <div className={collapsed ? 'shell shell-collapsed' : 'shell'}>
      <aside className="side" aria-label="Office navigation">
        <div className="brand-row">
          <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
          <div className="brand-copy">
            <p className="brand">EGBE</p>
            <p className="side-label">Office</p>
          </div>
        </div>
        <nav>
          {items.filter((item) => {
            if (item.to === '/hr/money') return user.caps.requestManage || user.caps.workerEditPay;
            if (item.to === '/hr/accounts') return user.caps.clientRead || user.caps.workerEditPay;
            if (item.anyCaps?.length) return item.anyCaps.some((cap) => user.caps[cap]);
            return !item.cap || user.caps[item.cap];
          }).map((item) => {
            const waiting = item.count === 'pendingMoney'
              ? Number(counts?.pendingAdvances || 0) + Number(counts?.pendingExpenses || 0)
              : item.count
                ? Number(counts?.[item.count] || 0)
                : 0;
            return (
              <NavLink key={item.to} to={item.to} end={item.end} title={item.label}>
                <Icon name={item.icon} />
                <span className="nav-label">{item.label}</span>
                {waiting > 0 ? <span className="nav-badge">{waiting}</span> : null}
              </NavLink>
            );
          })}
        </nav>
        <button className="side-toggle" type="button" onClick={toggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          <Icon name="menu" />
          <span className="nav-label">{collapsed ? 'Expand' : 'Collapse'}</span>
        </button>
      </aside>
      <div className="main">
        <header className="top">
          <div className="who">
            <strong>{user.name}</strong>
            <small>{user.roleLabel} · EGBE HR</small>
          </div>
          <div className="top-actions">
            <NotificationsBell />
            <button className="button button-quiet" type="button" onClick={signOut}>
              <Icon name="signout" />
              Sign out
            </button>
          </div>
        </header>
        <Outlet context={{ stats: counts }} />
      </div>
    </div>
  );
}
