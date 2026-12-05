import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { BootSkeleton } from './Skeleton';

export function Register() {
  const { user, loading, register } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const [needsAdmin, setNeedsAdmin] = useState(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.setup().then((data) => setNeedsAdmin(data.needsAdmin)).catch((err) => setError(err.message));
  }, []);

  if (loading || needsAdmin === null) return <p className="boot">Opening EGBE HR…</p>;
  if (user?.portal === 'hr') return <Navigate to="/hr" replace />;

  async function onSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await register({
        name: String(form.get('name') || ''),
        email: String(form.get('email') || ''),
        password: String(form.get('password') || ''),
      });
      navigate('/hr');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section className="auth-brand">
        <p className="brand-mark">{t('EGBE GROUP')}</p>
        <h1>{t('Administrator')}</h1>
        <p>The first administrator registers here. After that, only a signed-in administrator can create staff logins.</p>
      </section>
      <section className="auth-panel">
        {needsAdmin ? (
          <form className="auth-card" onSubmit={onSubmit}>
            <h2>Create the administrator</h2>
            {error ? <p className="banner banner-bad" role="alert">{error}</p> : null}
            <label>{t('Name')}<input name="name" value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label>{t('Email')}<input name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            <label>{t('Password')}<input name="password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <button className="button" type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Register'}</button>
            <p className="hint"><Link to="/hr/login">Already registered? Sign in</Link></p>
          </form>
        ) : (
          <section className="auth-card">
            <h2>{t('Staff accounts')}</h2>
            {error ? <p className="banner banner-bad" role="alert">{error}</p> : null}
            <p>An administrator creates staff logins after signing in. Staff do not register themselves.</p>
            <p className="hint"><Link to="/hr/login">Staff sign in</Link></p>
          </section>
        )}
      </section>
    </main>
  );
}
