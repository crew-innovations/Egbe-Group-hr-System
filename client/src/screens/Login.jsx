import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { BootSkeleton } from './Skeleton';

export function Login({ portal }) {
  const { user, loading, signIn } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsAdmin, setNeedsAdmin] = useState(null);
  const office = portal === 'hr';
  const client = portal === 'client';
  const home = office ? '/hr' : client ? '/client' : '/me';

  useEffect(() => {
    if (!office) return;
    api.setup().then((data) => setNeedsAdmin(data.needsAdmin)).catch(() => setNeedsAdmin(false));
  }, [office]);

  if (loading) return <BootSkeleton />;
  if (user?.portal === portal) return <Navigate to={home} replace />;

  async function onSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await signIn(String(form.get('email') || '').trim(), String(form.get('password') || ''), portal);
      navigate(home);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section className="auth-brand">
        <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
        <p className="brand-mark">EGBE GROUP</p>
        <h1>EGBE</h1>
        <p>
          {office
            ? 'Office HR for people, pay, attendance, and client billing — sign in with your staff account.'
            : client
              ? 'Client portal for timesheets and branded invoices for your company only.'
              : 'Worker portal for shifts, clock, leave, and payslip PDFs. Use the login HR created for you.'}
        </p>
      </section>
      <section className="auth-panel">
        <form className="auth-card" onSubmit={onSubmit}>
          <p className="eyebrow">{office ? 'Office' : client ? 'Client' : 'Worker'}</p>
          <h2>{office ? 'Staff sign in' : client ? 'Client sign in' : 'Worker sign in'}</h2>
          {error ? <p className="banner banner-bad" role="alert">{error}</p> : null}
          <label>Email<input name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>Password<input name="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <button className="button" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {office && needsAdmin ? <p className="hint"><Link to="/hr/register">Create the administrator account</Link></p> : null}
          {office && needsAdmin === false ? <p className="hint">Staff logins are created by an administrator.</p> : null}
          {!office && !client ? <p className="hint">A worker login is created by an administrator or HR.</p> : null}
          {client ? <p className="hint">A client login is created by an administrator under Staff access.</p> : null}
          <p className="hint">{office ? <Link to="/me/login">Worker sign-in</Link> : <Link to="/hr/login">Staff sign-in</Link>}</p>
        </form>
      </section>
    </main>
  );
}
