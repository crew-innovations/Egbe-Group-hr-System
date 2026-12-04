import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../icons';
import { NotificationsBell } from './NotificationsBell';

const navGroups = [
  {
    id: 'home',
    standalone: true,
    items: [{ to: '/hr', end: true, label: 'Home', icon: 'home', cap: null }],
  },
  {
    id: 'people',
    label: 'People',
    icon: 'workers',
    items: [
      { to: '/hr/workers', label: 'Workers', icon: 'workers', cap: null },
      { to: '/hr/attendance', label: 'Attendance', icon: 'attendance', cap: 'attendance', count: 'openExceptions' },
      { to: '/hr/payslips', label: 'Payslips', icon: 'contracts', cap: 'workerEditPay' },
      { to: '/hr/onboarding', label: 'Onboarding', icon: 'onboarding', cap: 'workerRead', count: 'openOnboarding' },
      { to: '/hr/candidates', label: 'Candidates', icon: 'candidates', cap: 'candidateRead' },
      { to: '/hr/vacancies', label: 'Vacancies', icon: 'vacancies', cap: 'candidateRead' },
    ],
  },
  {
    id: 'clients',
    label: 'Clients',
    icon: 'clients',
    items: [
      { to: '/hr/clients', label: 'Clients', icon: 'clients', cap: 'clientRead' },
      { to: '/hr/sites', label: 'Sites', icon: 'sites', cap: 'clientRead' },
      { to: '/hr/contracts', label: 'Contracts', icon: 'contracts', cap: 'clientRead' },
      { to: '/hr/job-orders', label: 'Job orders', icon: 'vacancies', cap: 'clientRead' },
      { to: '/hr/invoices', label: 'Invoices', icon: 'contracts', cap: 'clientRead' },
    ],
  },
  {
    id: 'operations',
    label: 'Operations',
    icon: 'roster',
    items: [
      { to: '/hr/shifts', label: 'Shifts', icon: 'roster', cap: 'roster' },
      { to: '/hr/board', label: 'Board', icon: 'timesheets', cap: 'roster' },
      { to: '/hr/timesheets', label: 'Timesheets', icon: 'timesheets', cap: 'timesheetApprove', count: 'draftTimesheets' },
      { to: '/hr/leave', label: 'Leave', icon: 'requests', cap: 'requestManage', count: 'pendingLeave' },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    icon: 'contracts',
    items: [
      { to: '/hr/finance/own', label: 'Own workers', icon: 'workers', cap: null, count: 'pendingMoney', anyCaps: ['requestManage', 'workerEditPay'] },
      { to: '/hr/finance/supplied', label: 'Supplied workers', icon: 'staff', anyCaps: ['requestManage', 'workerEditPay'] },
      { to: '/hr/finance/clients', label: 'Clients', icon: 'clients', cap: 'clientRead' },
    ],
  },
  {
    id: 'workplace',
    label: 'Workplace',
    icon: 'letters',
    items: [
      { to: '/hr/requests', label: 'Requests', icon: 'requests', cap: 'requestManage', count: 'pendingRequests' },
      { to: '/hr/letters', label: 'Letters', icon: 'letters', cap: 'requestManage', count: 'pendingLetters' },
      { to: '/hr/announcements', label: 'Announcements', icon: 'bell', anyCaps: ['requestManage', 'staffManage'] },
    ],
  },
  {
    id: 'admin',
    label: 'Admin',
    icon: 'staff',
    items: [
      { to: '/hr/reports', label: 'Reports', icon: 'timesheets', anyCaps: ['attendance', 'roster', 'workerEditPay'] },
      { to: '/hr/settings', label: 'Settings', icon: 'staff', anyCaps: ['staffManage', 'clientWrite', 'workerEditPay'] },
      { to: '/hr/guide', label: 'System guide', icon: 'onboarding', cap: null },
      { to: '/hr/audit', label: 'Audit', icon: 'staff', cap: 'staffManage' },
      { to: '/hr/staff', label: 'Staff access', icon: 'staff', cap: 'staffManage' },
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
  return Number(counts[item.count] || 0);
}

function pathMatches(pathname, to, end) {
  if (end) return pathname === to;
  return pathname === to || pathname.startsWith(`${to}/`);
}

function NavItem({ item, counts }) {
  const waiting = waitingCount(item, counts);
  return (
    <NavLink to={item.to} end={item.end} title={item.label} className="side-link">
      <Icon name={item.icon} />
      <span className="nav-label">{item.label}</span>
      {waiting > 0 ? <span className="nav-badge">{waiting}</span> : null}
    </NavLink>
  );
}

export function Shell() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('egbe-side') === '1');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [counts, setCounts] = useState(null);
  const [openGroups, setOpenGroups] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('egbe-side-groups') || '{}');
    } catch {
      return {};
    }
  });

  const visibleGroups = useMemo(
    () => navGroups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => itemVisible(item, user.caps)),
      }))
      .filter((group) => group.items.length > 0),
    [user.caps],
  );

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
    collapsed ? 'shell-collapsed' : '',
    mobileNavOpen ? 'shell-nav-open' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={shellClass}>
      <button
        className="side-backdrop"
        type="button"
        aria-label="Close menu"
        onClick={() => setMobileNavOpen(false)}
      />
      <aside className="side" aria-label="Office navigation">
        <div className="brand-row">
          <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
          <div className="brand-copy">
            <p className="brand">EGBE</p>
            <p className="side-label">Office</p>
          </div>
        </div>
        <nav>
          {visibleGroups.map((group) => {
            if (group.standalone) {
              return group.items.map((item) => (
                <NavItem key={item.to} item={item} counts={counts} />
              ));
            }

            const childActive = group.items.some((item) => pathMatches(location.pathname, item.to, item.end));
            const expanded = Boolean(openGroups[group.id]) || childActive;
            const badge = group.items.reduce((sum, item) => sum + waitingCount(item, counts), 0);

            if (collapsed && !mobileNavOpen) {
              return (
                <div key={group.id} className="nav-group nav-group-collapsed" title={group.label}>
                  <button
                    type="button"
                    className={`nav-group-toggle${childActive ? ' is-active' : ''}`}
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={expanded}
                    title={group.label}
                  >
                    <Icon name={group.icon} />
                    {badge > 0 ? <span className="nav-badge">{badge}</span> : null}
                  </button>
                  {expanded ? (
                    <div className="nav-group-flyout">
                      <p className="nav-group-flyout-title">{group.label}</p>
                      {group.items.map((item) => (
                        <NavItem key={item.to} item={item} counts={counts} />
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
                  <span className="nav-label">{group.label}</span>
                  {badge > 0 ? <span className="nav-badge">{badge}</span> : null}
                  <span className={`nav-chevron${expanded ? ' is-open' : ''}`} aria-hidden="true" />
                </button>
                {expanded ? (
                  <div className="nav-sub">
                    {group.items.map((item) => {
                      const waiting = waitingCount(item, counts);
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          end={item.end}
                          title={item.label}
                          className="nav-sub-link"
                        >
                          <span className="nav-sub-node" aria-hidden="true" />
                          <span className="nav-label">{item.label}</span>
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
        <button className="side-toggle" type="button" onClick={toggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          <Icon name="menu" />
          <span className="nav-label">{collapsed ? 'Expand' : 'Collapse'}</span>
        </button>
      </aside>
      <div className="main">
        <header className="top">
          <div className="who who-with-nav">
            <button
              className="button button-quiet mobile-nav-btn"
              type="button"
              aria-label="Open menu"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen(true)}
            >
              <Icon name="menu" />
            </button>
            <div>
              <strong>{user.name}</strong>
              <small>{user.roleLabel} · EGBE HR</small>
            </div>
          </div>
          <div className="top-actions">
            <NotificationsBell />
            <button className="button button-quiet" type="button" onClick={signOut}>
              <Icon name="signout" />
              Sign out
            </button>
          </div>
        </header>
        <Outlet context={{ stats: counts }} />
      </div>
    </div>
  );
}
