import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';
import { Icon } from '../icons';

export function MeShell() {
  const { user, signOut } = useAuth();
  return (
    <div className="me-shell">
      <header className="top">
        <div className="me-brand">
          <img src="/egbe-logo.png" alt="EGBE Group" />
          <div className="who">
            <strong>{user.name}</strong>
            <small>Worker</small>
          </div>
        </div>
        <button className="button button-quiet" type="button" onClick={signOut}>
          <Icon name="signout" />
          Sign out
        </button>
      </header>
      <nav className="me-nav">
        <NavLink to="/me" end><Icon name="home" size={16} /> Home</NavLink>
        <NavLink to="/me/profile"><Icon name="workers" size={16} /> Profile</NavLink>
        <NavLink to="/me/documents"><Icon name="vacancies" size={16} /> Documents</NavLink>
        <NavLink to="/me/letters"><Icon name="letters" size={16} /> Letters</NavLink>
      </nav>
      <Outlet />
    </div>
  );
}
