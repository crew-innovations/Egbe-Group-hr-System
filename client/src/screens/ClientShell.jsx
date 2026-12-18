import { useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { PortalTopBar } from '../components/PortalTopBar';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

const MOBILE_BREAKPOINT = 980;

const items = [
  { to: '/client', end: true, labelKey: 'nav.home', icon: 'home' },
  { to: '/client/profile', labelKey: 'Company profile', icon: 'clients' },
  { to: '/client/people', labelKey: 'People', icon: 'workers' },
  { to: '/client/job-orders', labelKey: 'Job orders', icon: 'roster' },
  { to: '/client/contracts', labelKey: 'Contracts', icon: 'contracts' },
  { to: '/client/recruitment/requests', labelKey: 'nav.employeeRequests', icon: 'candidates', count: 'clientRequestsAttention' },
  { to: '/client/recruitment/finance', labelKey: 'nav.feesAgreements', icon: 'contracts', count: 'clientFeesAttention' },
  { to: '/client/timesheets', labelKey: 'nav.timesheets', icon: 'timesheets' },
  { to: '/client/invoices', labelKey: 'nav.invoices', icon: 'contracts' },
];

const CLIENT_NAV_SEEN = [
  {
    prefix: '/client/recruitment/requests',
    keys: ['clientRequestsAttention', 'clientAwaitingCandidates', 'clientInterviewUpdates'],
  },
  {
    prefix: '/client/recruitment/finance',
    keys: ['clientFeesAttention', 'clientPendingAgreements', 'clientOpenInvoices'],
  },
];

function badgeFor(item, counts) {
  if (!item.count || !counts) return 0;
  return Number(counts[item.count] || 0);
}

function clientSeenKeysForPath(pathname) {
  const hit = CLIENT_NAV_SEEN.find((route) => (
    pathname === route.prefix || pathname.startsWith(`${route.prefix}/`)
  ));
  return hit?.keys || [];
}

export function ClientShell() {
  const { user } = useAuth();
  const { t } = useT();
  const location = useLocation();
  const shellRef = useRef(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() => (
    typeof window !== 'undefined' ? window.innerWidth <= MOBILE_BREAKPOINT : false
  ));
  const [counts, setCounts] = useState(null);
  const [kyc, setKyc] = useState(null);
  const [kycError, setKycError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.clientHiringReady()
      .then((ready) => {
        if (!cancelled) setKyc(ready);
      })
      .catch((err) => {
        if (!cancelled) setKycError(err.message || 'Unable to check company verification.');
      });
    return () => { cancelled = true; };
  }, [location.pathname]);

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
    if (kyc?.needsKyc) return undefined;
    const refresh = () => api.statsNav().then(setCounts).catch(() => {});
    refresh();
    window.addEventListener('egbe-queues', refresh);
    const timer = setInterval(refresh, 60000);
    return () => {
      window.removeEventListener('egbe-queues', refresh);
      clearInterval(timer);
    };
  }, [kyc?.needsKyc]);

  useEffect(() => {
    if (kyc?.needsKyc) return undefined;
    const keys = clientSeenKeysForPath(location.pathname);
    if (!keys.length) return undefined;
    let cancelled = false;
    setCounts((current) => {
      if (!current) return current;
      const next = { ...current };
      for (const key of keys) next[key] = 0;
      return next;
    });
    api.markNavSeen(keys)
      .then(() => {
        if (!cancelled) window.dispatchEvent(new Event('egbe-queues'));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [location.pathname, kyc?.needsKyc]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  const onKycRoute = location.pathname === '/client/kyc' || location.pathname.startsWith('/client/kyc/');
  const needsKyc = Boolean(kyc?.needsKyc);

  if (!kyc && !kycError) {
    return <PageSkeleton cards={2} />;
  }

  if (needsKyc && !onKycRoute) {
    return <Navigate to="/client/kyc" replace />;
  }

  if (needsKyc && onKycRoute) {
    return (
      <div className="shell client-shell client-shell-kyc" ref={shellRef}>
        <div className="main">
          <PortalTopBar title={t('app.portalClient')} showMenu={false} />
          <Notice error={kycError} />
          <Outlet />
        </div>
      </div>
    );
  }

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
            const waiting = badgeFor(item, counts);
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
                {waiting > 0 ? <span className="nav-badge">{waiting}</span> : null}
              </NavLink>
            );
          })}
        </nav>
        <div className="side-account client-side-account">
          <div className="side-account-who">
            <strong>{user?.name}</strong>
            <small>{t('app.client')}</small>
          </div>
        </div>
      </aside>

      <div className="main">
        <PortalTopBar
          title={t('app.portalClient')}
          showMenu={isMobile}
          menuOpen={mobileNavOpen}
          onOpenMenu={() => setMobileNavOpen(true)}
        />
        <Notice error={kycError} />
        <Outlet />
      </div>
    </div>
  );
}
