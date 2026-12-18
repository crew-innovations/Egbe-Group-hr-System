import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { LangToggle, useT } from '../i18n';
import { ThemeToggle } from '../theme';
import { Notice } from '../toast';

export function ForgotPassword({ portal }) {
  const { t } = useT();
  const office = portal === 'hr';
  const client = portal === 'client';
  const loginPath = office ? '/hr/login' : client ? '/client/login' : '/me/login';
  const portalLabel = office ? t('forgot.portal.staff') : client ? t('forgot.portal.client') : t('forgot.portal.worker');
  const [step, setStep] = useState('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function requestCode(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.forgotPassword({ email: email.trim(), portal });
      setMessage(result.message || t('common.error'));
      setStep('reset');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(event) {
    event.preventDefault();
    if (password !== confirm) {
      setError(t('forgot.mismatch'));
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.resetPassword({
        email: email.trim(),
        portal,
        code: code.trim(),
        password,
      });
      setMessage(result.message || t('common.save'));
      setStep('done');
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
        <p>{t('forgot.blurb', { portal: portalLabel })}</p>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <div className="auth-card-top">
            <p className="eyebrow">
              {office ? t('login.officeEyebrow') : client ? t('login.clientEyebrow') : t('login.workerEyebrow')}
            </p>
            <div className="auth-prefs">
              <LangToggle />
              <ThemeToggle />
            </div>
          </div>
          <h2>{t('forgot.title')}</h2>
          <Notice error={error} onShown={() => setError('')} />
          <Notice success={message} onShown={() => setMessage('')} />

          {step === 'request' ? (
            <form className="stack" onSubmit={requestCode}>
              <label>{t('login.email')}
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <button className="button" type="submit" disabled={busy}>{busy ? t('forgot.sending') : t('forgot.send')}</button>
            </form>
          ) : null}

          {step === 'reset' ? (
            <form className="stack" onSubmit={resetPassword}>
              <label>{t('login.email')}
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label>{t('forgot.code')}
                <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
              </label>
              <label>{t('forgot.newPassword')}
                <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
              </label>
              <label>{t('forgot.confirmPassword')}
                <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} />
              </label>
              <button className="button" type="submit" disabled={busy}>{busy ? t('forgot.saving') : t('forgot.setPassword')}</button>
              <button className="button button-quiet" type="button" disabled={busy} onClick={requestCode}>{t('forgot.resend')}</button>
            </form>
          ) : null}

          <p className="hint"><Link to={loginPath}>{t('forgot.backLogin')}</Link></p>
        </div>
      </section>
    </main>
  );
}
