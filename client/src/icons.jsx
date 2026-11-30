import { Link } from 'react-router-dom';

function Paths({ name }) {
  if (name === 'home') return <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" />;
  if (name === 'workers') return <><path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2" /><circle cx="9.5" cy="7" r="3" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 4.13a3 3 0 0 1 0 5.74" /></>;
  if (name === 'candidates') return <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="3" /><path d="M19 8v6" /><path d="M16 11h6" /></>;
  if (name === 'vacancies') return <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M3 12h18" /></>;
  if (name === 'requests') return <><path d="M8 6h13" /><path d="M8 12h13" /><path d="M8 18h13" /><path d="M3 6h.01" /><path d="M3 12h.01" /><path d="M3 18h.01" /></>;
  if (name === 'letters') return <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M8 13h8" /><path d="M8 17h5" /></>;
  if (name === 'onboarding') return <><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" /><rect x="9" y="3" width="6" height="4" rx="1" /><path d="m9 14 2 2 4-4" /></>;
  if (name === 'staff') return <><circle cx="8" cy="15" r="3" /><path d="M10.2 13.2 18 5.5" /><path d="M16 5.5h3.5V9" /><path d="M14.5 8.5 16 10" /></>;
  if (name === 'edit') return <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>;
  if (name === 'trash') return <><path d="M4 7h16" /><path d="M9 7V5h6v2" /><path d="M7 7l1 13h8l1-13" /><path d="M10 11v6" /><path d="M14 11v6" /></>;
  if (name === 'close') return <><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></>;
  if (name === 'reopen') return <><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /></>;
  if (name === 'menu') return <><path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h10" /></>;
  if (name === 'signout') return <><path d="M9 6H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h4" /><path d="M14 16l4-4-4-4" /><path d="M8 12h10" /></>;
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
