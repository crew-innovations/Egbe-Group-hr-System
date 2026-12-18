import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

export function MeAccount() {
  const { t } = useT();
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
      setMessage(t('Email updated.'));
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
      setMessage(t('Password changed.'));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <ListShell
      eyebrow={t('Your page')}
      title={t('Account')}
      lede={t('Change the email or password you use to sign in. You cannot delete this login yourself.')}
      stats={[
        { key: 'email', label: t('Signed in as'), value: account.email, tone: 'green', icon: '@' },
      ]}
      tabs={[
        { value: 'email', label: t('Email') },
        { value: 'password', label: t('Password') },
      ]}
      tab={tab}
      onTab={setTab}
    >
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      {tab === 'email' ? (
        <SectionCard title={t('Email')}>
          <p className="hint">{t('Signed in as')}<strong>{account.email}</strong></p>
          <form onSubmit={saveEmail}>
            <div className="field-stack">
              <label>{t('New email')}<input type="email" required value={emailDraft} onChange={(event) => setEmailDraft(event.target.value)} /></label>
              <label>{t('Current password')}<input type="password" required value={emailPassword} onChange={(event) => setEmailPassword(event.target.value)} /></label>
            </div>
            <div className="form-actions">
              <button className="button" type="submit">{t('Save email')}</button>
            </div>
          </form>
        </SectionCard>
      ) : (
        <SectionCard title={t('Password')}>
          <form onSubmit={savePassword}>
            <div className="field-stack">
              <label>{t('Current password')}<input type="password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
              <label>{t('New password')}<input type="password" required minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
            </div>
            <div className="form-actions">
              <button className="button" type="submit">{t('Change password')}</button>
            </div>
          </form>
        </SectionCard>
      )}
    </ListShell>
  );
}