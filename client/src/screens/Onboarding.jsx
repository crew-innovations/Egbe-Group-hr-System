import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

export function Onboarding() {
  const [rows, setRows] = useState([]);
  const [types, setTypes] = useState([]);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');

  useEffect(() => {
    const params = {};
    if (filter === 'new') params.started = '0';
    else if (filter !== 'all') params.type = filter;
    api.onboarding(params)
      .then((data) => {
        setRows(data.workers);
        setTypes(data.types || []);
      })
      .catch((err) => setError(err.message));
  }, [filter]);

  const chips = [{ key: 'all', label: 'Open' }, { key: 'new', label: 'Not started' }, ...types];

  return (
    <section className="page">
      <p className="eyebrow">Workers</p>
      <h1>Onboarding</h1>
      <p className="lede">A worker stays blocked from a roster and from clocking in until the checklist for their hire type is finished. Ready to deploy is the last tick, and only after the required steps.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      <div className="chips">
        {chips.map((item) => (
          <button key={item.key} className={filter === item.key ? 'chip chip-on' : 'chip'} type="button" onClick={() => setFilter(item.key)}>{item.label}</button>
        ))}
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
                </div>
                <span className="pill pill-wait">Open</span>
              </div>
            </article>
          ))}
        </div>
      ) : <p className="empty-card">No open checklists in this view.</p>}
    </section>
  );
}
