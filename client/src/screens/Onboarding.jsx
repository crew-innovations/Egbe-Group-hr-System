import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Notice } from '../toast';

export function Onboarding() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [types, setTypes] = useState([]);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');

  useEffect(() => {
    const params = {};
    if (filter === 'new') params.started = '0';
    else if (filter === 'probation') params.probation = 'open';
    else if (filter !== 'all') params.type = filter;
    api.onboarding(params)
      .then((data) => {
        setRows(data.workers);
        setTypes(data.types || []);
      })
      .catch((err) => setError(err.message));
  }, [filter]);

  const options = [
    { key: 'all', label: t('All open checklists') },
    { key: 'new', label: t('Not started') },
    { key: 'probation', label: t('In probation') },
    ...types.map((type) => ({ key: type.key, label: type.label })),
  ];
  const selected = options.find((item) => item.key === filter) || options[0];

  return (
    <section className="page">
      <p className="eyebrow">{t('nav.workers')}</p>
      <h1>{t('onboarding.title')}</h1>
      <p className="lede">{t('onboarding.lede')}</p>
      <Notice error={error} onShown={() => setError('')} />

      <div className="panel form-card">
        <label>
          Show workers by hire type
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            {options.map((item) => (
              <option key={item.key} value={item.key}>{t(item.label)}</option>
            ))}
          </select>
        </label>
        <p className="hint">
          {filter === 'new'
            ? 'Workers with no hire type yet — open one and choose a type to start the steps.'
            : filter === 'all'
              ? 'Everyone with an unfinished checklist.'
              : `Only workers on the “${selected.label}” checklist.`}
        </p>
      </div>

      <div className="page-head" style={{ marginTop: '1.2rem' }}>
        <h2 style={{ margin: 0 }}>{selected.label}</h2>
        <span className="pill">{rows.length}</span>
      </div>

      {rows.length ? (
        <div className="queue">
          {rows.map((row) => (
            <article className="queue-card" key={row.id}>
              <div className="queue-head">
                <div>
                  <strong><Link to={`/hr/workers/${row.id}/onboarding`}>{row.name}</Link></strong>
                  <p>{row.trade ? `${row.trade} · ` : ''}{row.hireLabel}</p>
                  <p>Next: {row.nextStep}{row.total ? ` · ${row.done} of ${row.total}` : ''}</p>
                  {row.probationEnd ? <p className="hint">Probation ends {row.probationEnd}</p> : null}
                  {row.offerAcceptedAt ? <p className="hint">{t('Offer accepted')}</p> : null}
                </div>
                <div className="row-actions">
                  <span className="pill pill-wait">{row.hireType ? t(row.hireLabel || row.hireType) : t('Not started')}</span>
                  <Link className="button button-quiet" to={`/hr/workers/${row.id}/onboarding`}>
                    {row.hireType ? 'Open checklist' : 'Choose hire type'}
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="empty-card">No workers in “{selected.label}” right now.</p>
      )}
    </section>
  );
}
