import { useEffect, useState } from 'react';
import { api } from '../api';
import { descriptorFromImage } from '../face';
import { PageSkeleton } from './Skeleton';

const labels = {
  phone: 'Phone',
  address: 'Address',
  emergencyName: 'Emergency contact',
  emergencyPhone: 'Emergency phone',
  skills: 'Skills',
};

export function MeProfile() {
  const [profile, setProfile] = useState(null);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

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
      const body = {};
      for (const key of Object.keys(labels)) {
        if (String(draft[key] || '') !== String(profile[key] || '')) body[key] = draft[key];
      }
      const pending = await api.requestProfileChange(body);
      setProfile({ ...profile, pending });
      setMessage('Sent to HR. Your profile stays as it is until they approve it.');
    } catch (err) {
      setError(err.message);
    }
  }

  const pay = [
    ['Basic salary', profile.pay.basic],
    ['Housing', profile.pay.allowHousing],
    ['Transport', profile.pay.allowTransport],
    ['Food', profile.pay.allowFood],
    ['Other allowance', profile.pay.allowOther],
  ];

  return (
    <section className="page">
      <p className="eyebrow">Your record</p>
      <h1>{profile.name}</h1>
      {profile.nameAr ? <p className="lede">{profile.nameAr}</p> : null}
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <div className="facts">
        <article className="fact"><span>Phone</span><strong>{profile.phone || '—'}</strong></article>
        <article className="fact"><span>Nationality</span><strong>{profile.nationality || '—'}</strong></article>
        <article className="fact"><span>Trade</span><strong>{profile.trade || '—'}</strong></article>
        <article className="fact"><span>Skills</span><strong>{profile.skills || '—'}</strong></article>
        <article className="fact"><span>Address</span><strong>{profile.address || '—'}</strong></article>
        <article className="fact"><span>Emergency contact</span><strong>{profile.emergencyName || '—'} {profile.emergencyPhone}</strong></article>
        <article className="fact"><span>Contract</span><strong>{profile.contractStart || '—'} to {profile.contractEnd || '—'}</strong></article>
        <article className="fact"><span>Current assignment</span><strong>{profile.assignment || 'No current site'}</strong></article>
        {pay.map(([label, value]) => (
          <article className="fact" key={label}><span>{label}</span><strong>{value === '' || value === null ? '—' : `AED ${value}`}</strong></article>
        ))}
      </div>
      <section className="panel">
        <h2>Face photo for clock</h2>
        <p className="hint">Used only for attendance matching on the clock page.</p>
        <img className="thumb" src="/api/me/face-photo" alt="" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
        <label>Upload face photo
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
              if (!descriptor) throw new Error('No face found in that photo. Try again in better light.');
              await api.uploadMyFace({ photo: canvas.toDataURL('image/jpeg', 0.85), descriptor });
              setMessage('Face photo saved for clock.');
            } catch (err) {
              setError(err.message);
            } finally {
              event.target.value = '';
            }
          }} />
        </label>
      </section>
      {profile.pending ? (
        <section className="panel">
          <h2>Waiting for HR</h2>
          <ul className="plain">
            {Object.entries(profile.pending.fields).map(([key, value]) => (
              <li key={key}><strong>{labels[key] || key}</strong> · {value || '—'}</li>
            ))}
          </ul>
        </section>
      ) : (
        <form className="grid" onSubmit={send}>
          <h2>Ask HR to change a detail</h2>
          {Object.entries(labels).map(([key, label]) => (
            <label key={key}>{label}
              <input value={draft[key]} onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))} />
            </label>
          ))}
          <button className="button" type="submit">Send to HR</button>
        </form>
      )}
    </section>
  );
}
