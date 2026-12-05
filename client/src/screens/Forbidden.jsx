import { useT } from '../i18n';

export function Forbidden() {
  const { t } = useT();
  return (
    <section className="page">
      <h1>{t('forbidden.title')}</h1>
      <p>{t('forbidden.lede')}</p>
    </section>
  );
}
