import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';
import { Icon } from '../icons';
import { NotificationsBell } from './NotificationsBell';

const items = [
  { to: '/me', end: true, label: 'Home', icon: 'home' },
  { to: '/me/clock', label: 'Clock', icon: 'attendance' },
  { to: '/me/attendance', label: 'Attendance', icon: 'roster' },
  { to: '/me/timesheets', label: 'Timesheet', icon: 'timesheets' },
  { to: '/me/pay', label: 'Pay', icon: 'contracts' },
  { to: '/me/profile', label: 'Profile', icon: 'workers' },
  { to: '/me/account', label: 'Account', icon: 'staff' },
  { to: '/me/documents', label: 'Documents', icon: 'vacancies' },
  { to: '/me/letters', label: 'Letters', icon: 'letters' },
];

export function MeShell() {
  const { user, signOut } = useAuth();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('egbe-me-side') === '1');

  function toggle() {
    setCollapsed((current) => {
      localStorage.setItem('egbe-me-side', current ? '0' : '1');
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
            <p className="side-label">Worker</p>
          </div>
        </div>
        <nav>
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} title={item.label}>
              <Icon name={item.icon} />
              <span className="nav-label">{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <button
          className="side-toggle"
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <Icon name="menu" />
          <span className="nav-label">{collapsed ? 'Expand' : 'Collapse'}</span>
        </button>
      </aside>
      <div className="main">
        <header className="top">
          <div className="who">
            <strong>{user.name}</strong>
            <small>Worker</small>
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
