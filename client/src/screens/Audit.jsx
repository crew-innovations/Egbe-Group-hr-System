import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

function safeJson(value) {
  try {
    return JSON.stringify(value ?? null, null, 2);
  } catch {
    return String(value);
  }
}

export function Audit() {
  const { user } = useAuth();
  const { t } = useT();
  const caps = user?.caps || {};
  const canOpen = Boolean(caps.staffManage || caps.workerEditPay);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState({});
  const [filters, setFilters] = useState({
    action: '',
    entityType: '',
    actor: '',
    from: '',
    to: '',
  });
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  async function load(next) {
    const query = next !== undefined ? next : filtersRef.current;
    setLoading(true);
    setError('');
    try {
      const data = await api.audit(query);
      setRows(Array.isArray(data?.entries) ? data.entries : []);
    } catch (err) {
      setError(err.message || t('common.error'));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!canOpen) {
      setLoading(false);
      return undefined;
    }
    let live = true;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const data = await api.audit(filtersRef.current);
        if (live) setRows(Array.isArray(data?.entries) ? data.entries : []);
      } catch (err) {
        if (live) {
          setError(err.message || t('common.error'));
          setRows([]);
        }
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [canOpen, t]);

  if (!canOpen) {
    return <p className="page">{t('common.noAccess')}</p>;
  }

  return (
    <section className="page">
      <p className="eyebrow">{t('common.control')}</p>
      <h1>{t('audit.title')}</h1>
      <p className="lede">{t('audit.lede')}</p>
      <Notice error={error} onShown={() => setError('')} />

      <form
        className="grid audit-filters"
        onSubmit={(event) => {
          event.preventDefault();
          load(filters);
        }}
      >
        <label>{t('common.action')}
          <input
            value={filters.action}
            onChange={(e) => setFilters({ ...filters, action: e.target.value })}
            placeholder={t('audit.actionPh')}
          />
        </label>
        <label>{t('common.entity')}
          <input
            value={filters.entityType}
            onChange={(e) => setFilters({ ...filters, entityType: e.target.value })}
            placeholder={t('audit.entityPh')}
          />
        </label>
        <label>{t('common.who')}
          <input
            value={filters.actor}
            onChange={(e) => setFilters({ ...filters, actor: e.target.value })}
            placeholder={t('audit.actorPh')}
          />
        </label>
        <label>{t('common.from')}
          <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
        </label>
        <label>{t('common.to')}
          <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        </label>
        <div className="actions">
          <button className="button" type="submit">{t('common.filter')}</button>
          <button
            className="button button-quiet"
            type="button"
            onClick={() => {
              const blank = { action: '', entityType: '', actor: '', from: '', to: '' };
              setFilters(blank);
              load(blank);
            }}
          >
            {t('common.clear')}
          </button>
        </div>
      </form>

      {loading ? <PageSkeleton rows={6} /> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('common.when')}</th>
                <th>{t('common.who')}</th>
                <th>{t('common.action')}</th>
                <th>{t('common.entity')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.length ? rows.map((row) => (
                <Fragment key={row.id}>
                  <tr>
                    <td>{row.createdAt ? new Date(row.createdAt).toLocaleString() : '—'}</td>
                    <td>{row.actorName || '—'}</td>
                    <td>{row.action}</td>
                    <td>{row.entityType} {row.entityId}</td>
                    <td>
                      <button
                        type="button"
                        className="button button-quiet"
                        onClick={() => setExpanded((current) => ({ ...current, [row.id]: !current[row.id] }))}
                      >
                        {expanded[row.id] ? t('common.hide') : t('common.details')}
                      </button>
                    </td>
                  </tr>
                  {expanded[row.id] ? (
                    <tr>
                      <td colSpan={5}>
                        <div className="audit-detail grid">
                          <pre><strong>{t('common.before')}</strong>{'\n'}{safeJson(row.before)}</pre>
                          <pre><strong>{t('common.after')}</strong>{'\n'}{safeJson(row.after)}</pre>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              )) : (
                <tr><td colSpan={5}>{t('audit.empty')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
