import { useT } from '../i18n';
export function PageSkeleton({ title = true, rows = 4, cards = 0 }) {
  const { t } = useT();
  return (
    <section className="page" aria-busy="true" aria-label={t('Loading')}>
      {title ? (
        <div className="skeleton-block">
          <div className="skeleton skeleton-eyebrow" />
          <div className="skeleton skeleton-title" />
          <div className="skeleton skeleton-line short" />
        </div>
      ) : null}
      {cards > 0 ? (
        <div className="facts skeleton-facts">
          {Array.from({ length: cards }).map((_, index) => (
            <article className="fact" key={index}>
              <div className="skeleton skeleton-line short" />
              <div className="skeleton skeleton-line" />
            </article>
          ))}
        </div>
      ) : null}
      <div className="panel skeleton-panel">
        {Array.from({ length: rows }).map((_, index) => (
          <div className="skeleton skeleton-line" key={index} style={{ width: `${88 - (index % 3) * 12}%` }} />
        ))}
      </div>
    </section>
  );
}

export function BootSkeleton() {
  return (
    <div className="boot" aria-busy="true" aria-label="Loading">
      <div className="skeleton-block">
        <div className="skeleton skeleton-title" />
        <div className="skeleton skeleton-line short" />
      </div>
    </div>
  );
}
