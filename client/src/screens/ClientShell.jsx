import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';
import { Icon } from '../icons';
import { NotificationsBell } from './NotificationsBell';

const items = [
  { to: '/client', end: true, label: 'Home', icon: 'home' },
  { to: '/client/timesheets', label: 'Timesheets', icon: 'timesheets' },
  { to: '/client/invoices', label: 'Invoices', icon: 'contracts' },
];

export function ClientShell() {
  const { user, signOut } = useAuth();
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand-row">
          <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
          <div className="brand-copy">
            <p className="brand">EGBE</p>
            <p className="side-label">Client</p>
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
      </aside>
      <div className="main">
        <header className="top">
          <div className="who">
            <strong>{user.name}</strong>
            <small>Client · EGBE</small>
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
