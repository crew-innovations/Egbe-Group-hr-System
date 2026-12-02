import { useEffect, useState } from 'react';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';

export function MeAccount() {
  const [account, setAccount] = useState(null);
  const [emailDraft, setEmailDraft] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('email');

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
    <ListShell
      eyebrow="Your page"
      title="Account"
      lede="Change the email or password you use to sign in. You cannot delete this login yourself."
      stats={[
        { key: 'email', label: 'Signed in as', value: account.email, tone: 'green', icon: '@' },
      ]}
      tabs={[
        { value: 'email', label: 'Email' },
        { value: 'password', label: 'Password' },
      ]}
      tab={tab}
      onTab={setTab}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      {tab === 'email' ? (
        <SectionCard title="Email">
          <p className="hint">Signed in as <strong>{account.email}</strong></p>
          <form onSubmit={saveEmail}>
            <div className="field-stack">
              <label>New email<input type="email" required value={emailDraft} onChange={(event) => setEmailDraft(event.target.value)} /></label>
              <label>Current password<input type="password" required value={emailPassword} onChange={(event) => setEmailPassword(event.target.value)} /></label>
            </div>
            <div className="form-actions">
              <button className="button" type="submit">Save email</button>
            </div>
          </form>
        </SectionCard>
      ) : (
        <SectionCard title="Password">
          <form onSubmit={savePassword}>
            <div className="field-stack">
              <label>Current password<input type="password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
              <label>New password<input type="password" required minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
            </div>
            <div className="form-actions">
              <button className="button" type="submit">Change password</button>
            </div>
          </form>
        </SectionCard>
      )}
    </ListShell>
  );
}