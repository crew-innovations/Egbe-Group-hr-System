import { Link } from 'react-router-dom';

function Paths({ name }) {
  if (name === 'home') return <path d="M3 10.5 12 3l9 7.5V20a1.5 1.5 0 0 1-1.5 1.5H14v-6h-4v6H4.5A1.5 1.5 0 0 1 3 20z" />;
  if (name === 'workers') return <><path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2" /><circle cx="9.5" cy="7" r="3" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 4.13a3 3 0 0 1 0 5.74" /></>;
  if (name === 'candidates') return <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="3" /><path d="M19 8v6" /><path d="M16 11h6" /></>;
  if (name === 'vacancies') return <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M3 12h18" /></>;
  if (name === 'requests') return <><path d="M8 6h13" /><path d="M8 12h13" /><path d="M8 18h13" /><path d="M3 6h.01" /><path d="M3 12h.01" /><path d="M3 18h.01" /></>;
  if (name === 'letters') return <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M8 13h8" /><path d="M8 17h5" /></>;
  if (name === 'onboarding') return <><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect x="9" y="3" width="6" height="4" rx="1" /><path d="m9 14 2 2 4-4" /></>;
  if (name === 'clients') return <><path d="M3 21h18" /><path d="M5 21V8l7-4 7 4v13" /><path d="M9 21v-6h6v6" /></>;
  if (name === 'sites') return <><path d="M12 21s7-4.5 7-11a7 7 0 1 0-14 0c0 6.5 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></>;
  if (name === 'contracts') return <><path d="M8 3h8a2 2 0 0 1 2 2v14l-3-2-3 2-3-2-3 2V5a2 2 0 0 1 2-2z" /><path d="M9 8h6" /><path d="M9 12h6" /></>;
  if (name === 'roster') return <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 3v4" /><path d="M16 3v4" /><path d="M8 14h3" /><path d="M13 14h3" /></>;
  if (name === 'attendance') return <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>;
  if (name === 'timesheets') return <><path d="M8 3h8a2 2 0 0 1 2 2v14l-3-2-3 2-3-2-3 2V5a2 2 0 0 1 2-2z" /><path d="M9 9h6" /><path d="M9 13h4" /></>;
  if (name === 'staff') return <><circle cx="8" cy="15" r="3" /><path d="M10.2 13.2 18 5.5" /><path d="M16 5.5h3.5V9" /><path d="M14.5 8.5 16 10" /></>;
  if (name === 'edit') return <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>;
  if (name === 'trash') return <><path d="M4 7h16" /><path d="M9 7V5h6v2" /><path d="M7 7l1 13h8l1-13" /><path d="M10 11v6" /><path d="M14 11v6" /></>;
  if (name === 'close') return <><path d="M6 6l12 12" /><path d="M18 6 6 18" /></>;
  if (name === 'search') return <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>;
  if (name === 'reopen') return <><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /></>;
  if (name === 'menu') return <><path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h10" /></>;
  if (name === 'signout') return <><path d="M9 6H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h4" /><path d="M14 16l4-4-4-4" /><path d="M8 12h10" /></>;
  if (name === 'sun') return <><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" /></>;
  if (name === 'moon') return <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />;
  if (name === 'bell') return <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>;
  return null;
}

export function Icon({ name, size = 18 }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <Paths name={name} />
    </svg>
  );
}

export function IconButton({ label, name, onClick, to, tone = '' }) {
  const className = `icon-btn${tone ? ` icon-btn-${tone}` : ''}`;
  const icon = <Icon name={name} />;
  if (to) return <Link className={className} to={to} aria-label={label} title={label}>{icon}</Link>;
  return <button className={className} type="button" onClick={onClick} aria-label={label} title={label}>{icon}</button>;
}
