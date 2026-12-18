import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Notice } from '../toast';

export function Apply() {
  const { t } = useT();
  const [vacancies, setVacancies] = useState([]);
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.openVacancies().then((data) => setVacancies(data.vacancies)).catch((err) => setError(err.message));
  }, []);

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await api.apply(new FormData(event.currentTarget));
      setReference(created.reference);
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
        <h1>{t('Apply for a job')}</h1>
        <p>Your application goes straight to the HR office. Keep the reference number they give you.</p>
      </section>
      <section className="auth-panel">
        {reference ? (
          <section className="auth-card">
            <h2>{t('Application received')}</h2>
            <p>{t('Your reference is')}<strong>{reference}</strong>.</p>
            <p className="hint"><Link to="/apply">{t('Submit another application')}</Link></p>
          </section>
        ) : (
          <form className="auth-card" onSubmit={onSubmit}>
            <h2>{t('Your details')}</h2>
            <Notice error={error} onShown={() => setError('')} />
            <label>Vacancy
              <select name="vacancyId" defaultValue="">
                <option value="">{t('General application')}</option>
                {vacancies.map((vacancy) => (
                  <option key={vacancy.id} value={vacancy.id}>{vacancy.title}{vacancy.location ? ` · ${vacancy.location}` : ''}</option>
                ))}
              </select>
            </label>
            <label>{t('Name')}<input name="name" required /></label>
            <label>{t('Email')}<input name="email" type="email" /></label>
            <label>{t('Phone')}<input name="phone" /></label>
            <label>{t('Nationality')}<input name="nationality" /></label>
            <label>{t('Trade')}<input name="trade" /></label>
            <label>{t('Visa note')}<textarea name="visaNote" /></label>
            <label>CV<input name="cv" type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" /></label>
            <button className="button" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Submit application'}</button>
          </form>
        )}
      </section>
    </main>
  );
}
