import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

export function Login({ portal }) {
  const { user, loading, signIn } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [needsAdmin, setNeedsAdmin] = useState(null);
  const office = portal === 'hr';

  useEffect(() => {
    if (!office) return;
    api.setup().then((data) => setNeedsAdmin(data.needsAdmin)).catch(() => setNeedsAdmin(false));
  }, [office]);

  if (loading) return <p className="boot">Opening EGBE HR…</p>;
  if (user?.portal === portal) return <Navigate to={office ? '/hr' : '/me'} replace />;

  async function onSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await signIn(String(form.get('email') || '').trim(), String(form.get('password') || ''), portal);
      navigate(office ? '/hr' : '/me');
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
        <h1>{office ? 'Staff sign in' : 'Worker sign in'}</h1>
        <p>
          {office
            ? 'Administrators and staff use the email and password on their account.'
            : 'Shifts, clock, and payslips open here. Sign in with the account an administrator or HR gave you.'}
        </p>
      </section>
      <section className="auth-panel">
        <form className="auth-card" onSubmit={onSubmit}>
          <h2>{office ? 'Welcome back' : 'Your page'}</h2>
          {error ? <p className="banner banner-bad" role="alert">{error}</p> : null}
          <label>Email<input name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>Password<input name="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <button className="button" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {office && needsAdmin ? <p className="hint"><Link to="/hr/register">Create the administrator account</Link></p> : null}
          {office && needsAdmin === false ? <p className="hint">Staff logins are created by an administrator.</p> : null}
          {!office ? <p className="hint">A worker login is created by an administrator or HR.</p> : null}
          <p className="hint">{office ? <Link to="/me/login">Worker sign-in</Link> : <Link to="/hr/login">Staff sign-in</Link>}</p>
        </form>
      </section>
    </main>
  );
}
