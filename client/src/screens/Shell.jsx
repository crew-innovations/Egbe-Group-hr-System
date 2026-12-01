import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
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
  { to: '/hr/attendance', label: 'Attendance', icon: 'attendance', cap: 'attendance', count: 'openExceptions' },
  { to: '/hr/timesheets', label: 'Timesheets', icon: 'timesheets', cap: 'timesheetApprove', count: 'draftTimesheets' },
  { to: '/hr/leave', label: 'Leave', icon: 'requests', cap: 'requestManage', count: 'pendingLeave' },
  { to: '/hr/payroll', label: 'Payroll', icon: 'timesheets', cap: 'workerEditPay' },
  { to: '/hr/requests', label: 'Requests', icon: 'requests', cap: 'requestManage', count: 'pendingRequests' },
  { to: '/hr/letters', label: 'Letters', icon: 'letters', cap: 'requestManage', count: 'pendingLetters' },
  { to: '/hr/staff', label: 'Staff access', icon: 'staff', cap: 'staffManage' },
];

export function Shell() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('egbe-side') === '1');
  const [counts, setCounts] = useState({});

  useEffect(() => {
    const refresh = () => api.stats().then(setCounts).catch(() => {});
    refresh();
    window.addEventListener('egbe-queues', refresh);
    return () => window.removeEventListener('egbe-queues', refresh);
  }, [location.pathname]);

  function toggle() {
    setCollapsed((current) => {
      localStorage.setItem('egbe-side', current ? '0' : '1');
      return !current;
    });
  }

  return (
    <div className={collapsed ? 'shell shell-collapsed' : 'shell'}>
      <aside className="side">
        <div className="brand-row">
          <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
          <div className="brand-copy">
            <p className="brand">EGBE</p>
            <p className="side-label">Office</p>
          </div>
        </div>
        <nav>
          {items.filter((item) => !item.cap || user.caps[item.cap]).map((item) => {
            const waiting = item.count ? Number(counts[item.count] || 0) : 0;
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
            <small>{user.roleLabel}</small>
          </div>
          <div className="top-actions">
            <NotificationsBell />
            <button className="button button-quiet" type="button" onClick={signOut}>
              <Icon name="signout" />
              Sign out
            </button>
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
