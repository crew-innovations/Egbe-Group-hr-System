import { useEffect, useState } from 'react';
import { api } from '../api';
import { PageSkeleton } from './Skeleton';

export function MeAccount() {
  const [account, setAccount] = useState(null);
  const [emailDraft, setEmailDraft] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    api.myAccount().then((data) => {
      setAccount(data);
      setEmailDraft(data.email);
    }).catch((err) => setError(err.message));
  }, []);

  if (error && !account) return <p className="page banner banner-bad">{error}</p>;
  if (!account) return <PageSkeleton />;

  async function saveEmail(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const saved = await api.updateMyAccount({ email: emailDraft, currentPassword: emailPassword });
      setAccount(saved);
      setEmailDraft(saved.email);
      setEmailPassword('');
      setMessage('Email updated.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function savePassword(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.updateMyAccount({ password: newPassword, currentPassword });
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Password changed.');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Your page</p>
      <h1>Account</h1>
      <p className="lede">Change the email or password you use to sign in. You cannot delete this login yourself.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <form className="panel form-card" onSubmit={saveEmail}>
        <h2>Email</h2>
        <p>Signed in as <strong>{account.email}</strong></p>
        <div className="field-stack">
          <label>New email<input type="email" required value={emailDraft} onChange={(event) => setEmailDraft(event.target.value)} /></label>
          <label>Current password<input type="password" required value={emailPassword} onChange={(event) => setEmailPassword(event.target.value)} /></label>
        </div>
        <div className="form-actions">
          <button className="button" type="submit">Save email</button>
        </div>
      </form>
      <form className="panel form-card" onSubmit={savePassword}>
        <h2>Password</h2>
        <div className="field-stack">
          <label>Current password<input type="password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
          <label>New password<input type="password" required minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
        </div>
        <div className="form-actions">
          <button className="button" type="submit">Change password</button>
        </div>
      </form>
    </section>
  );
}
