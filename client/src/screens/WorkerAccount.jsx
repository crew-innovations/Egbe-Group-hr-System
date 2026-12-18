import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { IconButton } from '../icons';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

export function WorkerAccount() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const [worker, setWorker] = useState(null);
  const [createDraft, setCreateDraft] = useState({ email: '', password: '' });
  const [emailDraft, setEmailDraft] = useState('');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [pinDraft, setPinDraft] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.worker(id).then((data) => {
      setWorker(data);
      setEmailDraft(data.loginEmail || '');
    }).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (error && !worker) return <p className="page banner banner-bad">{error}</p>;
  if (!worker) return <PageSkeleton />;
  if (!user.caps.workerLogin) {
    return (
      <section className="page">
        <p className="eyebrow"><Link to={`/hr/workers/${worker.id}`}>{worker.name}</Link></p>
        <h1>{t('Account')}</h1>
        <p>Only an administrator or HR can manage this login.</p>
        {worker.loginEmail ? <p>{t('This worker signs in as')}<strong>{worker.loginEmail}</strong>.</p> : <p>No login yet.</p>}
      </section>
    );
  }

  async function createLogin(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const saved = await api.createWorkerLogin(worker.id, createDraft);
      setWorker(saved);
      setEmailDraft(saved.loginEmail || '');
      setCreateDraft({ email: '', password: '' });
      setMessage('Login created. The worker can sign in on the worker page.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveEmail(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const saved = await api.updateWorkerLogin(worker.id, { email: emailDraft });
      setWorker(saved);
      setEmailDraft(saved.loginEmail || '');
      setMessage('Email updated.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function resetPassword(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      setWorker(await api.updateWorkerLogin(worker.id, { password: passwordDraft }));
      setPasswordDraft('');
      setMessage('Password reset. Other sessions for this worker were signed out.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeLogin() {
    if (!window.confirm(`Delete the login for ${worker.name}? The worker profile stays.`)) return;
    setError('');
    setMessage('');
    try {
      const saved = await api.deleteWorkerLogin(worker.id);
      setWorker(saved);
      setEmailDraft('');
      setMessage('Login deleted.');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow"><Link to={`/hr/workers/${worker.id}`}>{worker.name}</Link></p>
      <h1>{t('Account')}</h1>
      <p className="lede">Create, edit, reset, or remove the sign-in for this worker. The profile is not deleted when the login is removed.</p>
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      {!worker.loginEmail ? (
        <form className="panel form-card" onSubmit={createLogin}>
          <h2>{t('Create login')}</h2>
          <div className="field-stack">
            <label>{t('Email')}<input type="email" required value={createDraft.email} onChange={(event) => setCreateDraft({ ...createDraft, email: event.target.value })} /></label>
            <label>{t('Password')}<input type="password" required minLength={8} value={createDraft.password} onChange={(event) => setCreateDraft({ ...createDraft, password: event.target.value })} /></label>
          </div>
          <div className="form-actions">
            <button className="button" type="submit">{t('Create login')}</button>
          </div>
        </form>
      ) : (
        <>
          <form className="panel form-card" onSubmit={saveEmail}>
            <h2>{t('Email')}</h2>
            <p>{t('Current sign-in:')}<strong>{worker.loginEmail}</strong></p>
            <div className="field-stack">
              <label>{t('New email')}<input type="email" required value={emailDraft} onChange={(event) => setEmailDraft(event.target.value)} /></label>
            </div>
            <div className="form-actions">
              <button className="button" type="submit">{t('Save email')}</button>
            </div>
          </form>
          <form className="panel form-card" onSubmit={resetPassword}>
            <h2>{t('Reset password')}</h2>
            <div className="field-stack">
              <label>{t('New password')}<input type="password" required minLength={8} value={passwordDraft} onChange={(event) => setPasswordDraft(event.target.value)} /></label>
            </div>
            <div className="form-actions">
              <button className="button" type="submit">{t('Set password')}</button>
            </div>
          </form>
          <div className="panel form-card">
            <h2>{t('Delete login')}</h2>
            <p className="lede">Removes sign-in only. Documents and the worker record stay.</p>
            <div className="form-actions">
              <IconButton name="trash" tone="danger" label="Delete login" onClick={removeLogin} />
            </div>
          </div>
        </>
      )}
      <form className="panel form-card" onSubmit={async (event) => {
        event.preventDefault();
        setError('');
        setMessage('');
        try {
          setWorker(await api.setClockPin(worker.id, { pin: pinDraft }));
          setPinDraft('');
          setMessage('Clock PIN saved. The worker can use it as a fallback on /me/clock.');
        } catch (err) {
          setError(err.message);
        }
      }}>
        <h2>{t('Clock PIN')}</h2>
        <p className="hint">{worker.hasClockPin ? 'A PIN is set.' : 'No PIN yet. Used as a phone clock fallback.'}</p>
        <div className="field-stack">
          <label>New PIN (4–8 digits)<input inputMode="numeric" pattern="\d{4,8}" required value={pinDraft} onChange={(event) => setPinDraft(event.target.value)} /></label>
        </div>
        <div className="form-actions">
          <button className="button" type="submit">{t('Set PIN')}</button>
          {worker.hasClockPin ? (
            <button className="button button-quiet" type="button" onClick={async () => {
              setError('');
              setMessage('');
              try {
                setWorker(await api.setClockPin(worker.id, { clear: true }));
                setMessage('Clock PIN cleared.');
              } catch (err) {
                setError(err.message);
              }
            }}>{t('Clear PIN')}</button>
          ) : null}
        </div>
      </form>
    </section>
  );
}
