import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { LangToggle, useT } from '../i18n';
import { ThemeToggle } from '../theme';
import { BootSkeleton } from './Skeleton';
import { Notice } from '../toast';

export function ClientRegister() {
  const { user, loading } = useAuth();
  const { t } = useT();
  const [form, setForm] = useState({
    legalName: '',
    name: '',
    email: '',
    phone: '',
    password: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <BootSkeleton />;
  if (user?.portal === 'client') return <Navigate to="/client/profile" replace />;

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.clientRegister(form);
      window.location.assign('/client/profile?hiring=1');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  function setField(key) {
    return (event) => setForm({ ...form, [key]: event.target.value });
  }

  return (
    <main className="auth">
      <section className="auth-brand">
        <img className="logo-mark" src="/egbe-logo.png" alt="EGBE Group" />
        <p className="brand-mark">{t('app.group')}</p>
        <h1>{t('app.name')}</h1>
        <p>{t('Create a client portal account to submit hiring requests. Complete your company profile before requesting employees.')}</p>
      </section>
      <section className="auth-panel">
        <form className="auth-card" onSubmit={onSubmit}>
          <div className="auth-card-top">
            <p className="eyebrow">{t('Hiring request')}</p>
            <div className="auth-prefs">
              <LangToggle />
              <ThemeToggle />
            </div>
          </div>
          <h2>{t('Create client account')}</h2>
          <Notice error={error} onShown={() => setError('')} />
          <label>{t('Company legal name')}<input required value={form.legalName} onChange={setField('legalName')} autoComplete="organization" /></label>
          <label>{t('Your name')}<input required value={form.name} onChange={setField('name')} autoComplete="name" /></label>
          <label>{t('Work email')}<input name="email" type="email" required value={form.email} onChange={setField('email')} autoComplete="email" /></label>
          <label>{t('Phone')}<input value={form.phone} onChange={setField('phone')} autoComplete="tel" /></label>
          <label>{t('Password')}<input type="password" required minLength={8} value={form.password} onChange={setField('password')} autoComplete="new-password" /></label>
          <button className="button" type="submit" disabled={busy}>{busy ? t('Creating…') : t('Create account')}</button>
          <p className="hint">{t('Already have an account?')} <Link to="/client/login">{t('Client sign-in')}</Link></p>
          <p className="hint"><Link to="/hr/login">{t('login.gotoStaff')}</Link></p>
        </form>
      </section>
    </main>
  );
}
