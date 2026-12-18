import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { api } from '../api';
import { AuthImage } from '../components/AuthImage';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { descriptorFromImage } from '../face';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

function getLabels(t) {
  return {
    phone: t('Phone'),
    address: t('Address'),
    emergencyName: t('Emergency contact'),
    emergencyPhone: t('Emergency phone'),
    skills: t('Skills'),
  };
}

export function MeProfile() {
  const { t } = useT();
  const [profile, setProfile] = useState(null);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('overview');

  useEffect(() => {
    api.myProfile().then((data) => {
      setProfile(data);
      setDraft({
        phone: data.phone,
        address: data.address,
        emergencyName: data.emergencyName,
        emergencyPhone: data.emergencyPhone,
        skills: data.skills,
      });
    }).catch((err) => setError(err.message));
  }, []);

  if (error && !profile) return <p className="page banner banner-bad">{error}</p>;
  if (!profile || !draft) return <PageSkeleton />;

  async function send(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const labels = getLabels(t);
      const body = {};
      for (const key of Object.keys(labels)) {
        if (String(draft[key] || '') !== String(profile[key] || '')) body[key] = draft[key];
      }
      const pending = await api.requestProfileChange(body);
      setProfile({ ...profile, pending });
      setMessage(t('Sent to HR. Your profile stays as it is until they approve it.'));
      setTab('overview');
    } catch (err) {
      setError(err.message);
    }
  }

  const pay = [
    [t('Basic salary'), profile.pay.basic],
    [t('Housing'), profile.pay.allowHousing],
    [t('Transport'), profile.pay.allowTransport],
    [t('Food'), profile.pay.allowFood],
    [t('Other allowance'), profile.pay.allowOther],
  ];

  return (
    <ListShell
      eyebrow={t('Your record')}
      title={profile.name}
      lede={profile.nameAr || t('Contact details and face photo for clock.')}
      stats={[
        { key: 'trade', label: t('Trade'), value: profile.trade || '—', tone: 'green', icon: 'T' },
        { key: 'site', label: t('Assignment'), value: profile.assignment ? t('Placed') : t('None'), tone: 'gold', icon: 'S' },
        { key: 'pending', label: t('HR review'), value: profile.pending ? t('Waiting') : t('Clear'), tone: profile.pending ? 'gold' : 'green', icon: 'H' },
      ]}
      tabs={[
        { value: 'overview', label: t('Overview') },
        { value: 'face', label: t('Face photo') },
        { value: 'change', label: t('Ask HR') },
      ]}
      tab={tab}
      onTab={setTab}
    >
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      {tab === 'overview' ? (
        <SectionCard title={t('Profile facts')}>
          <div className="stat-grid">
            {[
              [t('Phone'), profile.phone],
              [t('Nationality'), profile.nationality],
              [t('Trade'), profile.trade],
              [t('Skills'), profile.skills],
              [t('Address'), profile.address],
              [t('Emergency'), [profile.emergencyName, profile.emergencyPhone].filter(Boolean).join(' ')],
              [t('Contract'), `${profile.contractStart || '—'} ${t('to')} ${profile.contractEnd || '—'}`],
              [t('Assignment'), profile.assignment || t('No current site')],
              ...pay.map(([label, value]) => [label, value === '' || value === null ? '—' : `${t('AED')} ${value}`]),
            ].map(([label, value]) => (
              <article className="stat-card" key={label}>
                <div className="stat-card-top"><span className="stat-label">{label}</span></div>
                <strong className="stat-value me-stat-text">{value || '—'}</strong>
              </article>
            ))}
          </div>
          {profile.pending ? (
            <div className="banner" style={{ marginTop: '0.75rem' }}>
              {t('Waiting for HR:')}
              <ul className="plain">
                {Object.entries(profile.pending.fields).map(([key, value]) => {
                  const labels = getLabels(t);
                  return <li key={key}><strong>{labels[key] || key}</strong> · {value || '—'}</li>;
                })}
              </ul>
            </div>
          ) : null}
        </SectionCard>
      ) : null}

      {tab === 'face' ? (
        <SectionCard title={t('Face photo for clock')} lede={t('Used only for attendance matching on the clock page.')}>
          <AuthImage className="thumb" src="/api/me/face-photo" alt="" onErrorHide />
          <label>{t('Upload face photo')}
            <input type="file" accept="image/*" onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setError('');
              setMessage('');
              try {
                const bitmap = await createImageBitmap(file);
                const canvas = document.createElement('canvas');
                canvas.width = bitmap.width;
                canvas.height = bitmap.height;
                canvas.getContext('2d').drawImage(bitmap, 0, 0);
                const descriptor = await descriptorFromImage(canvas);
                if (!descriptor) throw new Error(t('No face found in that photo. Try again in better light.'));
                await api.uploadMyFace({ photo: canvas.toDataURL('image/jpeg', 0.85), descriptor });
                setMessage(t('Face photo saved for clock.'));
              } catch (err) {
                setError(err.message);
              } finally {
                event.target.value = '';
              }
            }} />
          </label>
        </SectionCard>
      ) : null}

      {tab === 'change' ? (
        <SectionCard title={t('Ask HR to change a detail')}>
          {profile.pending ? (
            <p className="hint">{t('A change is already waiting for HR. You cannot send another until they decide.')}</p>
          ) : (
            <form className="grid" onSubmit={send}>
              {Object.entries(getLabels(t)).map(([key, label]) => (
                <label key={key}>{label}
                  <input value={draft[key]} onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))} />
                </label>
              ))}
              <div className="form-actions"><button className="button" type="submit">{t('Send to HR')}</button></div>
            </form>
          )}
        </SectionCard>
      ) : null}
    </ListShell>
  );
}
