import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { PortalTopBar } from '../components/PortalTopBar';

const MOBILE_BREAKPOINT = 980;

const navGroups = [
  {
    id: 'home',
    standalone: true,
    items: [{ to: '/hr', end: true, labelKey: 'nav.home', icon: 'home', cap: null }],
  },
  {
    id: 'people',
    labelKey: 'nav.group.people',
    icon: 'workers',
    items: [
      { to: '/hr/workers', labelKey: 'nav.workers', icon: 'workers', cap: null },
      { to: '/hr/attendance', labelKey: 'nav.attendance', icon: 'attendance', cap: 'attendance', count: 'openExceptions' },
      { to: '/hr/payslips', labelKey: 'nav.payslips', icon: 'contracts', cap: 'workerEditPay' },
      { to: '/hr/onboarding', labelKey: 'nav.onboarding', icon: 'onboarding', cap: 'workerRead', count: 'openOnboarding' },
      { to: '/hr/candidates', labelKey: 'nav.candidates', icon: 'candidates', cap: 'candidateRead' },
      { to: '/hr/vacancies', labelKey: 'nav.vacancies', icon: 'vacancies', cap: 'candidateRead' },
    ],
  },
  {
    id: 'recruitment',
    labelKey: 'nav.group.recruitment',
    icon: 'candidates',
    items: [
      { to: '/hr/recruitment', end: true, labelKey: 'nav.recruitmentOverview', icon: 'home', anyCaps: ['recruitmentRead', 'candidateRead'] },
      { to: '/hr/recruitment/requests', labelKey: 'nav.recruitmentRequests', icon: 'requests', anyCaps: ['recruitmentRead', 'candidateRead'], count: 'recruitmentPendingRequests' },
      { to: '/hr/recruitment/submissions', labelKey: 'nav.recruitmentSubmissions', icon: 'candidates', anyCaps: ['recruitmentRead', 'candidateRead'], count: 'recruitmentPendingSubmissions' },
      { to: '/hr/recruitment/interviews', labelKey: 'nav.recruitmentInterviews', icon: 'roster', anyCaps: ['recruitmentRead', 'candidateRead'], count: 'recruitmentPendingInterviews' },
      { to: '/hr/recruitment/placements', labelKey: 'nav.recruitmentPlacements', icon: 'onboarding', anyCaps: ['recruitmentRead', 'candidateRead'] },
      { to: '/hr/recruitment/finance', labelKey: 'nav.recruitmentFinance', icon: 'contracts', anyCaps: ['recruitmentRead', 'recruitmentFinance'], count: 'recruitmentPendingFinance' },
      { to: '/hr/recruitment/reports', labelKey: 'nav.recruitmentReports', icon: 'timesheets', anyCaps: ['recruitmentRead', 'candidateRead'] },
    ],
  },
  {
    id: 'clients',
    labelKey: 'nav.group.clients',
    icon: 'clients',
    items: [
      { to: '/hr/clients', labelKey: 'nav.clients', icon: 'clients', cap: 'clientRead' },
      { to: '/hr/client-requests', labelKey: 'nav.clientRequests', icon: 'requests', cap: 'clientRead' },
      { to: '/hr/sites', labelKey: 'nav.sites', icon: 'sites', cap: 'clientRead' },
      { to: '/hr/contracts', labelKey: 'nav.contracts', icon: 'contracts', cap: 'clientRead' },
      { to: '/hr/job-orders', labelKey: 'nav.jobOrders', icon: 'vacancies', cap: 'clientRead' },
      { to: '/hr/invoices', labelKey: 'nav.invoices', icon: 'contracts', cap: 'clientRead' },
    ],
  },
  {
    id: 'operations',
    labelKey: 'nav.group.operations',
    icon: 'roster',
    items: [
      { to: '/hr/shifts', labelKey: 'nav.shifts', icon: 'roster', cap: 'roster' },
      { to: '/hr/board', labelKey: 'nav.board', icon: 'timesheets', cap: 'roster' },
      { to: '/hr/timesheets', labelKey: 'nav.timesheets', icon: 'timesheets', cap: 'timesheetApprove', count: 'draftTimesheets' },
      { to: '/hr/leave', labelKey: 'nav.leave', icon: 'requests', cap: 'requestManage', count: 'pendingLeave' },
    ],
  },
  {
    id: 'finance',
    labelKey: 'nav.group.finance',
    icon: 'contracts',
    items: [
      { to: '/hr/finance/own', labelKey: 'nav.financeOwn', icon: 'workers', cap: null, count: 'pendingMoney', anyCaps: ['requestManage', 'workerEditPay'] },
      { to: '/hr/finance/supplied', labelKey: 'nav.financeSupplied', icon: 'staff', anyCaps: ['requestManage', 'workerEditPay'] },
      { to: '/hr/finance/clients', labelKey: 'nav.financeClients', icon: 'clients', cap: 'clientRead' },
    ],
  },
  {
    id: 'workplace',
    labelKey: 'nav.group.workplace',
    icon: 'letters',
    items: [
      { to: '/hr/requests', labelKey: 'nav.requests', icon: 'requests', cap: 'requestManage', count: 'pendingRequests' },
      { to: '/hr/letters', labelKey: 'nav.letters', icon: 'letters', cap: 'requestManage', count: 'pendingLetters' },
      { to: '/hr/announcements', labelKey: 'nav.announcements', icon: 'bell', anyCaps: ['requestManage', 'staffManage'] },
    ],
  },
  {
    id: 'admin',
    labelKey: 'nav.group.admin',
    icon: 'staff',
    items: [
      { to: '/hr/reports', labelKey: 'nav.reports', icon: 'timesheets', anyCaps: ['attendance', 'roster', 'workerEditPay'] },
      { to: '/hr/settings', labelKey: 'nav.settings', icon: 'staff', anyCaps: ['staffManage', 'clientWrite', 'workerEditPay'] },
      { to: '/hr/guide', labelKey: 'nav.guide', icon: 'onboarding', cap: null },
      { to: '/hr/audit', labelKey: 'nav.audit', icon: 'staff', anyCaps: ['staffManage', 'workerEditPay'] },
      { to: '/hr/staff', labelKey: 'nav.staff', icon: 'staff', cap: 'staffManage' },
    ],
  },
];

function itemVisible(item, caps) {
  if (item.to === '/hr/finance/own' || item.to === '/hr/finance/supplied') {
    return caps.requestManage || caps.workerEditPay;
  }
  if (item.to === '/hr/finance/clients') return caps.clientRead;
  if (item.anyCaps?.length) return item.anyCaps.some((cap) => caps[cap]);
  return !item.cap || caps[item.cap];
}

function waitingCount(item, counts) {
  if (!item.count || !counts) return 0;
  if (item.count === 'pendingMoney') {
    return Number(counts.pendingAdvances || 0)
      + Number(counts.pendingExpenses || 0)
      + Number(counts.pendingAllowances || 0);
  }
  if (item.count === 'recruitmentPendingSubmissions') {
    return Number(counts.recruitmentPendingSubmissions || 0)
      + Number(counts.recruitmentAwaitingClient || 0);
  }
  return Number(counts[item.count] || 0);
}

const NAV_SEEN_ROUTES = [
  { prefix: '/hr/recruitment/requests', keys: ['recruitmentPendingRequests'] },
  { prefix: '/hr/recruitment/submissions', keys: ['recruitmentPendingSubmissions', 'recruitmentAwaitingClient'] },
  { prefix: '/hr/recruitment/interviews', keys: ['recruitmentPendingInterviews'] },
  {
    prefix: '/hr/recruitment/finance',
    keys: ['recruitmentPendingFinance', 'recruitmentPendingAgreements', 'recruitmentOpenInvoices'],
  },
];

function navSeenKeysForPath(pathname) {
  const hit = NAV_SEEN_ROUTES.find((route) => pathMatches(pathname, route.prefix, false));
  return hit?.keys || [];
}

function pathMatches(pathname, to, end) {
  if (end) return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

function NavItem({ item, counts, t, iconOnly = false }) {
  const waiting = waitingCount(item, counts);
  const label = t(item.labelKey);
  return (
    <NavLink to={item.to} end={item.end} title={label} className="side-link">
      <Icon name={item.icon} />
      {iconOnly ? null : <span className="nav-label">{label}</span>}
      {waiting > 0 ? <span className="nav-badge">{waiting}</span> : null}
    </NavLink>
  );
}

function AccountBlock({ user, t, className = '' }) {
  return (
    <div className={`side-account ${className}`.trim()}>
      <div className="side-account-who">
        <strong>{user.name}</strong>
        <small>{t(user.roleLabel || user.role || 'Staff')} · {t('app.hrSuffix')}</small>
      </div>
    </div>
  );
}

export function Shell() {
  const { user } = useAuth();
  const { t } = useT();
  const location = useLocation();
  const shellRef = useRef(null);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('egbe-side') === '1');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() => (
    typeof window !== 'undefined' ? window.innerWidth <= MOBILE_BREAKPOINT : false
  ));
  const [counts, setCounts] = useState(null);
  const [openGroups, setOpenGroups] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('egbe-side-groups') || '{}');
    } catch {
      return {};
    }
  });

  const caps = user?.caps || {};
  const railCollapsed = collapsed && !isMobile;
  const visibleGroups = useMemo(
    () => navGroups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => itemVisible(item, caps)),
      }))
      .filter((group) => group.items.length > 0),
    [caps],
  );

  useEffect(() => {
    const node = shellRef.current;
    if (!node || typeof ResizeObserver === 'undefined') {
      const onResize = () => {
        const mobile = window.innerWidth <= MOBILE_BREAKPOINT;
        setIsMobile(mobile);
        if (mobile) setMobileNavOpen(false);
      };
      onResize();
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }
    let wasMobile = node.getBoundingClientRect().width <= MOBILE_BREAKPOINT;
    setIsMobile(wasMobile);
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect?.width ?? node.getBoundingClientRect().width;
      const mobile = width <= MOBILE_BREAKPOINT;
      if (mobile && !wasMobile) setMobileNavOpen(false);
      wasMobile = mobile;
      setIsMobile(mobile);
    });
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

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

  useEffect(() => {
    const keys = navSeenKeysForPath(location.pathname);
    if (!keys.length) return;
    let cancelled = false;
    setCounts((current) => {
      if (!current) return current;
      const next = { ...current };
      for (const key of keys) next[key] = 0;
      if (keys.includes('recruitmentPendingSubmissions') || keys.includes('recruitmentAwaitingClient')) {
        next.recruitmentPendingSubmissions = 0;
        next.recruitmentAwaitingClient = 0;
      }
      if (keys.includes('recruitmentPendingFinance')) {
        next.recruitmentPendingFinance = 0;
        next.recruitmentPendingAgreements = 0;
        next.recruitmentOpenInvoices = 0;
      }
      return next;
    });
    api.markNavSeen(keys)
      .then(() => {
        if (!cancelled) window.dispatchEvent(new Event('egbe-queues'));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [location.pathname]);

  useEffect(() => {
    const activeIds = visibleGroups
      .filter((group) => !group.standalone && group.items.some((item) => pathMatches(location.pathname, item.to, item.end)))
      .map((group) => group.id);
    if (!activeIds.length) return;
    setOpenGroups((current) => {
      let changed = false;
      const next = { ...current };
      for (const id of activeIds) {
        if (!next[id]) {
          next[id] = true;
          changed = true;
        }
      }
      if (changed) localStorage.setItem('egbe-side-groups', JSON.stringify(next));
      return changed ? next : current;
    });
  }, [location.pathname, visibleGroups]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  function toggle() {
    setCollapsed((current) => {
      localStorage.setItem('egbe-side', current ? '0' : '1');
      return !current;
    });
  }

  function toggleGroup(id) {
    setOpenGroups((current) => {
      const next = { ...current, [id]: !current[id] };
      localStorage.setItem('egbe-side-groups', JSON.stringify(next));
      return next;
    });
  }

  const shellClass = [
    'shell',
    railCollapsed ? 'shell-collapsed' : '',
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
      <aside className="side" aria-label={t('app.office')}>
        <div className="brand-row">
          <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
          <div className="brand-copy">
            <p className="brand">{t('app.name')}</p>
            <p className="side-label">{t('app.office')}</p>
          </div>
        </div>
        <nav>
          {visibleGroups.map((group) => {
            if (group.standalone) {
              return group.items.map((item) => (
                <NavItem
                  key={item.to}
                  item={item}
                  counts={counts}
                  t={t}
                  iconOnly={railCollapsed && !mobileNavOpen}
                />
              ));
            }

            const groupLabel = t(group.labelKey);
            const childActive = group.items.some((item) => pathMatches(location.pathname, item.to, item.end));
            const expanded = Boolean(openGroups[group.id]) || childActive;
            const badge = group.items.reduce((sum, item) => sum + waitingCount(item, counts), 0);

            if (railCollapsed && !mobileNavOpen) {
              return (
                <div key={group.id} className="nav-group nav-group-collapsed" title={groupLabel}>
                  <button
                    type="button"
                    className={`nav-group-toggle${childActive ? ' is-active' : ''}`}
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={expanded}
                    title={groupLabel}
                  >
                    <Icon name={group.icon} />
                    {badge > 0 ? <span className="nav-badge">{badge}</span> : null}
                  </button>
                  {expanded ? (
                    <div className="nav-group-flyout">
                      <p className="nav-group-flyout-title">{groupLabel}</p>
                      {group.items.map((item) => (
                        <NavItem key={item.to} item={item} counts={counts} t={t} />
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            }

            return (
              <div key={group.id} className={`nav-group${expanded ? ' is-open' : ''}${childActive ? ' has-active' : ''}`}>
                <button
                  type="button"
                  className={`nav-group-toggle${childActive ? ' is-active' : ''}`}
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={expanded}
                >
                  <Icon name={group.icon} />
                  <span className="nav-label">{groupLabel}</span>
                  {badge > 0 ? <span className="nav-badge">{badge}</span> : null}
                  <span className={`nav-chevron${expanded ? ' is-open' : ''}`} aria-hidden="true" />
                </button>
                {expanded ? (
                  <div className="nav-sub">
                    {group.items.map((item) => {
                      const waiting = waitingCount(item, counts);
                      const label = t(item.labelKey);
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          title={label}
                          className="nav-sub-link"
                        >
                          <span className="nav-sub-node" aria-hidden="true" />
                          <span className="nav-label">{label}</span>
                          {waiting > 0 ? <span className="nav-badge">{waiting}</span> : null}
                        </NavLink>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>

        <AccountBlock user={user} t={t} className="side-account-mobile" />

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
      <div className="main">
        <PortalTopBar
          title={t('app.portalOffice')}
          showMenu={isMobile}
          menuOpen={mobileNavOpen}
          onOpenMenu={() => setMobileNavOpen(true)}
        />
        <Outlet context={{ stats: counts }} />
      </div>
    </div>
  );
}
