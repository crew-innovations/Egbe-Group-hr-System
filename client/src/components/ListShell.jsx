import { Link } from 'react-router-dom';
import { useT } from '../i18n';

export function StatCard({ label, value, hint, to, tone = 'green', icon }) {
  const { t } = useT();
  const body = (
    <>
      <div className="stat-card-top">
        <span className={`stat-icon stat-icon-${tone}`} aria-hidden="true">{icon || '•'}</span>
        <span className="stat-label">{t(label)}</span>
      </div>
      <strong className="stat-value">{value}</strong>
      {hint ? <small className="stat-hint">{t(hint)}</small> : null}
    </>
  );
  if (to) return <Link className="stat-card" to={to}>{body}</Link>;
  return <article className="stat-card">{body}</article>;
}

export function ListTabs({ tabs, value, onChange }) {
  const { t } = useT();
  return (
    <div className="list-tabs" role="tablist">
      {tabs.map((tab) => {
        const active = value === tab.value;
        const count = tab.count;
        const label = tab.labelKey ? t(tab.labelKey) : t(tab.label);
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={active ? 'list-tab list-tab-on' : 'list-tab'}
            onClick={() => onChange(tab.value)}
          >
            {label}
            {count != null && count !== '' ? <span className="list-tab-count">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function ListShell({
  eyebrow,
  title,
  lede,
  primary,
  secondary,
  stats,
  tabs,
  tab,
  onTab,
  toolbar,
  children,
}) {
  const { t } = useT();
  return (
    <section className="page list-page">
      <div className="page-head list-head">
        <div>
          {eyebrow ? <p className="eyebrow">{typeof eyebrow === 'string' ? t(eyebrow) : eyebrow}</p> : null}
          <h1>{typeof title === 'string' ? t(title) : title}</h1>
          {lede ? <p className="lede">{typeof lede === 'string' ? t(lede) : lede}</p> : null}
        </div>
        <div className="list-head-actions">
          {secondary}
          {primary}
        </div>
      </div>
      {stats?.length ? (
        <div className="stat-grid">
          {stats.map((card) => (
            <StatCard key={card.key || card.label} {...card} />
          ))}
        </div>
      ) : null}
      {tabs?.length ? <ListTabs tabs={tabs} value={tab} onChange={onTab} /> : null}
      {toolbar ? <div className="list-toolbar">{toolbar}</div> : null}
      {children}
    </section>
  );
}
