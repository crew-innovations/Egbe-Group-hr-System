import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { LangToggle, useT } from '../i18n';
import { Icon } from '../icons';
import { NotificationsBell } from './NotificationsBell';

const MOBILE_BREAKPOINT = 980;

const items = [
  { to: '/client', end: true, labelKey: 'nav.home', icon: 'home' },
  { to: '/client/profile', labelKey: 'Company profile', icon: 'clients' },
  { to: '/client/people', labelKey: 'People', icon: 'workers' },
  { to: '/client/job-orders', labelKey: 'Job orders', icon: 'roster' },
  { to: '/client/contracts', labelKey: 'Contracts', icon: 'contracts' },
  { to: '/client/recruitment/requests', labelKey: 'nav.employeeRequests', icon: 'candidates' },
  { to: '/client/recruitment/finance', labelKey: 'nav.feesAgreements', icon: 'contracts' },
  { to: '/client/timesheets', labelKey: 'nav.timesheets', icon: 'timesheets' },
];

const mobilePrimary = [
  { to: '/client', end: true, labelKey: 'nav.home', icon: 'home' },
  { to: '/client/profile', labelKey: 'Company', icon: 'clients' },
  { to: '/client/recruitment/requests', labelKey: 'nav.employeeRequestsShort', icon: 'candidates' },
  { to: '/client/recruitment/finance', labelKey: 'nav.feesAgreementsShort', icon: 'contracts' },
  { to: '/client/timesheets', labelKey: 'nav.timesheets', icon: 'timesheets' },
];

export function ClientShell() {
  const { user, signOut } = useAuth();
  const { t } = useT();
  const location = useLocation();
  const shellRef = useRef(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() => (
    typeof window !== 'undefined' ? window.innerWidth <= MOBILE_BREAKPOINT : false
  ));

  useEffect(() => {
    const node = shellRef.current;
    if (!node || typeof ResizeObserver === 'undefined') {
      const onResize = () => setIsMobile(window.innerWidth <= MOBILE_BREAKPOINT);
      onResize();
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? node.getBoundingClientRect().width;
      setIsMobile(width <= MOBILE_BREAKPOINT);
    });
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  const shellClass = [
    'shell',
    'client-shell',
    isMobile ? 'shell-mobile' : '',
    mobileNavOpen ? 'shell-nav-open' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={shellClass} ref={shellRef}>
      <button
        className="side-backdrop"
        type="button"
        aria-label={t('nav.closeMenu')}
        onClick={() => setMobileNavOpen(false)}
      />
      <aside className="side" aria-label={t('app.client')}>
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
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={label}
                className="side-link"
                onClick={() => setMobileNavOpen(false)}
              >
                <Icon name={item.icon} />
                <span className="nav-label">{label}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="side-account client-side-account">
          <div className="side-account-who">
            <strong>{user?.name}</strong>
            <small>{t('app.client')}</small>
          </div>
          <button className="button button-quiet side-signout" type="button" onClick={signOut}>
            <Icon name="signout" />
            <span className="nav-label">{t('nav.signOut')}</span>
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="top">
          <div className="who">
            {isMobile ? (
              <button
                className="button button-quiet client-menu-btn"
                type="button"
                aria-label={t('nav.openMenu')}
                onClick={() => setMobileNavOpen(true)}
              >
                <Icon name="menu" />
              </button>
            ) : null}
            <div>
              <strong>{user?.name}</strong>
              <small>{t('app.client')} · {t('app.name')}</small>
            </div>
          </div>
          <div className="top-actions">
            <LangToggle />
            <NotificationsBell />
            {!isMobile ? (
              <button className="button button-quiet" type="button" onClick={signOut}>
                <Icon name="signout" />
                {t('nav.signOut')}
              </button>
            ) : null}
          </div>
        </header>
        <Outlet />
      </div>

      {isMobile ? (
        <nav className="me-bottom-nav client-bottom-nav" aria-label={t('app.client')}>
          {mobilePrimary.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className="me-bottom-link">
              <span className="me-bottom-icon-wrap">
                <Icon name={item.icon} />
              </span>
              <span>{t(item.labelKey)}</span>
            </NavLink>
          ))}
        </nav>
      ) : null}
    </div>
  );
}
