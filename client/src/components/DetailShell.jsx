import { Link } from 'react-router-dom';
import { useT } from '../i18n';

export function ProgressRail({ title = 'Progress', steps }) {
  const { t } = useT();
  return (
    <aside className="progress-rail section-card">
      <h3>{t(title)}</h3>
      <ol className="progress-steps">
        {(steps || []).map((step) => (
          <li key={step.key || step.label} className={`progress-step progress-${step.state || 'todo'}`}>
            <span className="progress-dot" aria-hidden="true" />
            <div>
              <strong>{t(step.label)}</strong>
              {step.hint ? <p className="hint">{t(step.hint)}</p> : null}
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}

export function SectionCard({ title, lede, children, actions }) {
  const { t } = useT();
  return (
    <section className="section-card">
      {(title || actions) ? (
        <div className="section-card-head">
          <div>
            {title ? <h3>{t(title)}</h3> : null}
            {lede ? <p className="hint">{t(lede)}</p> : null}
          </div>
          {actions || null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function DetailShell({
  crumbs,
  title,
  subtitle,
  pills,
  primaryAction,
  moreActions,
  tabs,
  tab,
  onTab,
  progress,
  children,
}) {
  const { t } = useT();
  return (
    <section className="page detail-page">
      {crumbs?.length ? (
        <nav className="detail-crumbs" aria-label={t('common.back')}>
          {crumbs.map((crumb, index) => (
            <span key={crumb.to || crumb.label}>
              {index > 0 ? <span className="crumb-sep">/</span> : null}
              {crumb.to ? <Link to={crumb.to}>{t(crumb.label)}</Link> : <span>{t(crumb.label)}</span>}
            </span>
          ))}
        </nav>
      ) : null}

      <div className="detail-head">
        <div>
          <h1>{typeof title === 'string' ? t(title) : title}</h1>
          {subtitle ? <p className="lede">{typeof subtitle === 'string' ? t(subtitle) : subtitle}</p> : null}
          {pills?.length ? (
            <div className="detail-pills">
              {pills.map((pill) => (
                <span key={pill.label} className={`pill ${pill.tone ? `pill-${pill.tone}` : ''}`}>{t(pill.label)}</span>
              ))}
            </div>
          ) : null}
        </div>
        <div className="detail-actions">
          {moreActions}
          {primaryAction}
        </div>
      </div>

      {tabs?.length ? (
        <div className="list-tabs detail-tabs" role="tablist">
          {tabs.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              className={tab === item.value ? 'list-tab list-tab-on' : 'list-tab'}
              onClick={() => onTab(item.value)}
            >
              {item.labelKey ? t(item.labelKey) : t(item.label)}
              {item.count != null ? <span className="list-tab-count">{item.count}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      <div className="detail-layout">
        <div className="detail-main">{children}</div>
        {progress ? <ProgressRail {...progress} /> : null}
      </div>
    </section>
  );
}
