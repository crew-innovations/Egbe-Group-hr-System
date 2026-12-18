import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { LangToggle, useT } from '../i18n';
import { ThemeToggle } from '../theme';
import { BootSkeleton } from './Skeleton';
import { Notice } from '../toast';

export function Login({ portal }) {
  const { user, loading, signIn } = useAuth();
  const { t } = useT();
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
    api.setup()
      .then((data) => setNeedsAdmin(Boolean(data.needsAdmin)))
      .catch((err) => {
        setNeedsAdmin(null);
        setError(err.message || 'Could not reach the API. Is the local server running?');
      });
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
        <p className="brand-mark">{t('app.group')}</p>
        <h1>{t('app.name')}</h1>
        <p>
          {office
            ? t('login.officeBlurb')
            : client
              ? t('login.clientBlurb')
              : t('login.workerBlurb')}
        </p>
      </section>
      <section className="auth-panel">
        <form className="auth-card" onSubmit={onSubmit}>
          <div className="auth-card-top">
            <p className="eyebrow">
              {office ? t('login.officeEyebrow') : client ? t('login.clientEyebrow') : t('login.workerEyebrow')}
            </p>
            <div className="auth-prefs">
              <LangToggle />
              <ThemeToggle />
            </div>
          </div>
          <h2>{office ? t('login.staff') : client ? t('login.client') : t('login.worker')}</h2>
          <Notice error={error} onShown={() => setError('')} />
          <label>{t('login.email')}<input name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>{t('login.password')}<input name="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <button className="button" type="submit" disabled={busy}>{busy ? t('login.busy') : t('login.submit')}</button>
          <p className="hint">
            <Link to={office ? '/hr/forgot' : client ? '/client/forgot' : '/me/forgot'}>{t('login.forgot')}</Link>
          </p>
          {office && needsAdmin ? <p className="hint"><Link to="/hr/register">{t('login.createAdmin')}</Link></p> : null}
          {office && needsAdmin === false ? <p className="hint">{t('login.staffHint')}</p> : null}
          {!office && !client ? <p className="hint">{t('login.workerHint')}</p> : null}
          {client ? <p className="hint">{t('login.clientHint')}</p> : null}
          {client ? (
            <p className="hint">
              {t('Need a hiring account?')}{' '}
              <Link to="/client/register">{t('Create client account')}</Link>
            </p>
          ) : null}
          <p className="hint">{office ? <Link to="/me/login">{t('login.gotoWorker')}</Link> : <Link to="/hr/login">{t('login.gotoStaff')}</Link>}</p>
        </form>
      </section>
    </main>
  );
}
