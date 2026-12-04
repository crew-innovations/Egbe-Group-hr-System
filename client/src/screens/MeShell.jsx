import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { Icon } from '../icons';
import { NotificationsBell } from './NotificationsBell';

const items = [
  { to: '/me', end: true, label: 'Home', icon: 'home' },
  { to: '/me/clock', label: 'Clock', icon: 'attendance' },
  { to: '/me/shifts', label: 'Shifts', icon: 'roster' },
  { to: '/me/attendance', label: 'Attendance', icon: 'attendance' },
  { to: '/me/timesheets', label: 'Timesheet', icon: 'timesheets' },
  { to: '/me/pay', label: 'Pay', icon: 'contracts' },
  { to: '/me/profile', label: 'Profile', icon: 'workers' },
  { to: '/me/account', label: 'Account', icon: 'staff' },
  { to: '/me/documents', label: 'Documents', icon: 'vacancies' },
  { to: '/me/letters', label: 'Letters', icon: 'letters' },
  { to: '/me/announcements', label: 'News', icon: 'bell' },
];

const primaryMobile = [
  { to: '/me', end: true, label: 'Home', icon: 'home' },
  { to: '/me/clock', label: 'Clock', icon: 'attendance' },
  { to: '/me/shifts', label: 'Shifts', icon: 'roster' },
  { to: '/me/pay', label: 'Pay', icon: 'contracts' },
];

const morePaths = ['/me/attendance', '/me/timesheets', '/me/profile', '/me/account', '/me/documents', '/me/letters', '/me/announcements'];

export function MeShell() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('egbe-me-side') === '1');
  const [moreOpen, setMoreOpen] = useState(false);
  const moreActive = morePaths.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`));

  function toggle() {
    setCollapsed((current) => {
      localStorage.setItem('egbe-me-side', current ? '0' : '1');
      return !current;
    });
  }

  return (
    <div className={`shell me-shell${collapsed ? ' shell-collapsed' : ''}`}>
      <aside className="side me-side-desktop" aria-label="Worker navigation">
        <div className="brand-row">
          <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
          <div className="brand-copy">
            <p className="brand">EGBE</p>
            <p className="side-label">My work</p>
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

      <div className="main me-main">
        <header className="top">
          <div className="who">
            <div>
              <strong>{user.name}</strong>
              <small>Worker · EGBE</small>
            </div>
          </div>
          <div className="top-actions">
            <NotificationsBell />
            <button className="button button-quiet" type="button" onClick={signOut}>
              <Icon name="signout" />
              <span className="me-signout-label">Sign out</span>
            </button>
          </div>
        </header>
        <div className="me-content">
          <Outlet />
        </div>
      </div>

      {moreOpen ? (
        <button
          className="me-more-backdrop"
          type="button"
          aria-label="Close menu"
          onClick={() => setMoreOpen(false)}
        />
      ) : null}

      <div className={`me-more-sheet${moreOpen ? ' me-more-open' : ''}`} role="dialog" aria-label="More screens">
        <p className="eyebrow">More</p>
        <nav className="me-more-nav">
          {items.filter((item) => morePaths.includes(item.to)).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMoreOpen(false)}
            >
              <Icon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>

      <nav className="me-bottom-nav" aria-label="Primary">
        {primaryMobile.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className="me-bottom-link">
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className={`me-bottom-link${moreActive || moreOpen ? ' me-bottom-on' : ''}`}
          onClick={() => setMoreOpen((open) => !open)}
        >
          <Icon name="menu" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
