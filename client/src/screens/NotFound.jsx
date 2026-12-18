import { Link } from 'react-router-dom';
import { useT } from '../i18n';

export function NotFound({ homeTo = '/hr' }) {
  const { t } = useT();
  return (
    <section className="page">
      <h1>{t('notFound.title')}</h1>
      <p>{t('notFound.lede')}</p>
      <p className="hint">
        <Link to={homeTo}>{t('notFound.home')}</Link>
      </p>
    </section>
  );
}
