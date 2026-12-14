import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../auth';
import { LangToggle, useT } from '../i18n';
import { Icon } from '../icons';
import { NotificationsBell } from './NotificationsBell';

const items = [
  { to: '/client', end: true, labelKey: 'nav.home', icon: 'home' },
  { to: '/client/recruitment', labelKey: 'nav.recruitment', icon: 'candidates' },
  { to: '/client/timesheets', labelKey: 'nav.timesheets', icon: 'timesheets' },
  { to: '/client/invoices', labelKey: 'nav.invoices', icon: 'contracts' },
];

export function ClientShell() {
  const { user, signOut } = useAuth();
  const { t } = useT();
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand-row">
          <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
          <div className="brand-copy">
            <p className="brand">{t('app.name')}</p>
            <p className="side-label">{t('app.client')}</p>
          </div>
        </div>
        <nav>
          {items.map((item) => {
            const label = t(item.labelKey);
            return (
              <NavLink key={item.to} to={item.to} end={item.end} title={label}>
                <Icon name={item.icon} />
                <span className="nav-label">{label}</span>
              </NavLink>
            );
          })}
        </nav>
      </aside>
      <div className="main">
        <header className="top">
          <div className="who">
            <strong>{user.name}</strong>
            <small>{t('app.client')} · {t('app.name')}</small>
          </div>
          <div className="top-actions">
            <LangToggle />
            <NotificationsBell />
            <button className="button button-quiet" type="button" onClick={signOut}>
              <Icon name="signout" />
              {t('nav.signOut')}
            </button>
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
