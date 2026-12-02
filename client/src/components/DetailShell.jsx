import { Link } from 'react-router-dom';

export function ProgressRail({ title = 'Progress', steps }) {
  return (
    <aside className="progress-rail section-card">
      <h3>{title}</h3>
      <ol className="progress-steps">
        {(steps || []).map((step) => (
          <li key={step.key || step.label} className={`progress-step progress-${step.state || 'todo'}`}>
            <span className="progress-dot" aria-hidden="true" />
            <div>
              <strong>{step.label}</strong>
              {step.hint ? <p className="hint">{step.hint}</p> : null}
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}

export function SectionCard({ title, lede, children, actions }) {
  return (
    <section className="section-card">
      {(title || actions) ? (
        <div className="section-card-head">
          <div>
            {title ? <h3>{title}</h3> : null}
            {lede ? <p className="hint">{lede}</p> : null}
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
  return (
    <section className="page detail-page">
      {crumbs?.length ? (
        <nav className="detail-crumbs" aria-label="Breadcrumb">
          {crumbs.map((crumb, index) => (
            <span key={crumb.to || crumb.label}>
              {index > 0 ? <span className="crumb-sep">/</span> : null}
              {crumb.to ? <Link to={crumb.to}>{crumb.label}</Link> : <span>{crumb.label}</span>}
            </span>
          ))}
        </nav>
      ) : null}

      <div className="detail-head">
        <div>
          <h1>{title}</h1>
          {subtitle ? <p className="lede">{subtitle}</p> : null}
          {pills?.length ? (
            <div className="detail-pills">
              {pills.map((pill) => (
                <span key={pill.label} className={`pill ${pill.tone ? `pill-${pill.tone}` : ''}`}>{pill.label}</span>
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
              {item.label}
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
