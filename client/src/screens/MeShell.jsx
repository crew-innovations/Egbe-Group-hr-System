import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { LangToggle, useT } from '../i18n';
import { Icon } from '../icons';
import { NotificationsBell } from './NotificationsBell';

const items = [
  { to: '/me', end: true, labelKey: 'nav.home', icon: 'home' },
  { to: '/me/clock', labelKey: 'nav.me.clock', icon: 'attendance' },
  { to: '/me/shifts', labelKey: 'nav.shifts', icon: 'roster', badge: 'pendingShifts' },
  { to: '/me/attendance', labelKey: 'nav.attendance', icon: 'attendance' },
  { to: '/me/timesheets', labelKey: 'nav.me.timesheet', icon: 'timesheets' },
  { to: '/me/pay', labelKey: 'nav.me.pay', icon: 'contracts' },
  { to: '/me/profile', labelKey: 'nav.me.profile', icon: 'workers' },
  { to: '/me/account', labelKey: 'nav.me.account', icon: 'staff' },
  { to: '/me/documents', labelKey: 'nav.me.documents', icon: 'vacancies' },
  { to: '/me/letters', labelKey: 'nav.letters', icon: 'letters' },
  { to: '/me/announcements', labelKey: 'nav.me.news', icon: 'bell' },
];

const primaryMobile = [
  { to: '/me', end: true, labelKey: 'nav.home', icon: 'home' },
  { to: '/me/clock', labelKey: 'nav.me.clock', icon: 'attendance' },
  { to: '/me/shifts', labelKey: 'nav.shifts', icon: 'roster', badge: 'pendingShifts' },
  { to: '/me/pay', labelKey: 'nav.me.pay', icon: 'contracts' },
];

const morePaths = ['/me/attendance', '/me/timesheets', '/me/profile', '/me/account', '/me/documents', '/me/letters', '/me/announcements'];

export function MeShell() {
  const { user, signOut } = useAuth();
  const { t } = useT();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('egbe-me-side') === '1');
  const [moreOpen, setMoreOpen] = useState(false);
  const [pendingShifts, setPendingShifts] = useState(0);
  const moreActive = morePaths.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`));

  function refreshPending() {
    api.myShifts({ pending: '1' })
      .then((data) => setPendingShifts((data.shifts || []).length))
      .catch(() => setPendingShifts(0));
  }

  useEffect(() => {
    refreshPending();
    window.addEventListener('egbe-queues', refreshPending);
    const timer = setInterval(refreshPending, 60000);
    return () => {
      window.removeEventListener('egbe-queues', refreshPending);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (location.pathname.startsWith('/me/shifts')) refreshPending();
  }, [location.pathname]);

  function toggle() {
    setCollapsed((current) => {
      localStorage.setItem('egbe-me-side', current ? '0' : '1');
      return !current;
    });
  }

  function badgeFor(item) {
    if (item.badge === 'pendingShifts') return pendingShifts;
    return 0;
  }

  return (
    <div className={`shell me-shell${collapsed ? ' shell-collapsed' : ''}`}>
      <aside className="side me-side-desktop" aria-label={t('app.worker')}>
        <div className="brand-row">
          <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
          <div className="brand-copy">
            <p className="brand">{t('app.name')}</p>
            <p className="side-label">{t('app.worker')}</p>
          </div>
        </div>
        <nav>
          {items.map((item) => {
            const count = badgeFor(item);
            const label = t(item.labelKey);
            return (
              <NavLink key={item.to} to={item.to} end={item.end} title={label} className="side-link">
                <Icon name={item.icon} />
                {collapsed ? null : <span className="nav-label">{label}</span>}
                {count > 0 ? <span className="nav-badge">{count}</span> : null}
              </NavLink>
            );
          })}
        </nav>
        <button
          className="side-toggle"
          type="button"
          onClick={toggle}
          aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
          title={collapsed ? t('nav.expand') : t('nav.collapse')}
        >
          <Icon name="menu" />
          <span className="nav-label">{collapsed ? t('nav.expand') : t('nav.collapse')}</span>
        </button>
      </aside>

      <div className="main me-main">
        <header className="top">
          <div className="who">
            <div>
              <strong>{user.name}</strong>
              <small>{t('login.workerEyebrow')} · {t('app.name')}</small>
            </div>
          </div>
          <div className="top-actions">
            <LangToggle />
            <NotificationsBell />
            <button className="button button-quiet" type="button" onClick={signOut}>
              <Icon name="signout" />
              <span className="me-signout-label">{t('nav.signOut')}</span>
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
          aria-label={t('nav.closeMenu')}
          onClick={() => setMoreOpen(false)}
        />
      ) : null}

      <div className={`me-more-sheet${moreOpen ? ' me-more-open' : ''}`} role="dialog" aria-label={t('nav.me.more')}>
        <p className="eyebrow">{t('nav.me.more')}</p>
        <nav className="me-more-nav">
          {items.filter((item) => morePaths.includes(item.to)).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMoreOpen(false)}
            >
              <Icon name={item.icon} />
              {t(item.labelKey)}
            </NavLink>
          ))}
        </nav>
      </div>

      <nav className="me-bottom-nav" aria-label={t('nav.home')}>
        {primaryMobile.map((item) => {
          const count = badgeFor(item);
          return (
            <NavLink key={item.to} to={item.to} end={item.end} className="me-bottom-link">
              <span className="me-bottom-icon-wrap">
                <Icon name={item.icon} />
                {count > 0 ? <span className="nav-badge me-bottom-badge">{count}</span> : null}
              </span>
              <span>{t(item.labelKey)}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          className={`me-bottom-link${moreActive || moreOpen ? ' me-bottom-on' : ''}`}
          onClick={() => setMoreOpen((open) => !open)}
        >
          <Icon name="menu" />
          <span>{t('nav.me.more')}</span>
        </button>
      </nav>
    </div>
  );
}
