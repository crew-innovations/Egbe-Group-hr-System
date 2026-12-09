import { useEffect, useState } from 'react';
import { useT, statusLabel } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { MyShiftsWeek } from './MyShiftsWeek';
import { PageSkeleton } from './Skeleton';

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function monthIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function MeTimesheets() {
  const { t } = useT();
  const [range, setRange] = useState('week');
  const [anchor, setAnchor] = useState(() => todayIso());
  const [hours, setHours] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('hours');

  function paramsFor(nextRange = range, nextAnchor = anchor) {
    if (nextRange === 'day') return { range: 'day', date: nextAnchor };
    if (nextRange === 'month') return { range: 'month', month: nextAnchor.slice(0, 7) };
    return { range: 'week', week: nextAnchor };
  }

  function load(nextRange = range, nextAnchor = anchor) {
    const params = paramsFor(nextRange, nextAnchor);
    api.myTimesheets(params)
      .then((time) => {
        setHours(time);
        setAnchor(time.anchor || nextAnchor);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  function changeRange(next) {
    setRange(next);
    const nextAnchor = next === 'month' ? monthIso() : todayIso();
    setAnchor(nextAnchor);
    load(next, nextAnchor);
  }

  if (error && !hours) return <p className="page banner banner-bad">{error}</p>;
  if (!hours) return <PageSkeleton />;

  return (
    <ListShell
      eyebrow={t('Operations')}
      title={t('Timesheets')}
      lede={t('Recorded hours for the selected period — the same lines HR reviews on Timesheets.')}
      secondary={<Link className="button button-quiet" to="/me/shifts">{t('My shifts')}</Link>}
      stats={[
        { key: 'hours', label: t('Total hours'), value: hours.hours, tone: 'green', icon: 'H' },
        { key: 'lines', label: t('Hour lines'), value: hours.timesheets.length, tone: 'gold', icon: 'T' },
      ]}
      tabs={[
        { value: 'hours', label: t('Hours') },
        { value: 'roster', label: t('Week roster') },
      ]}
      tab={tab}
      onTab={setTab}
      toolbar={(
        <>
          <div className="filter-tabs" style={{ margin: 0 }}>
            {[
              { id: 'day', label: t('Day') },
              { id: 'week', label: t('Week') },
              { id: 'month', label: t('Month') },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`filter-tab${range === item.id ? ' is-on' : ''}`}
                onClick={() => changeRange(item.id)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
          {range === 'month' ? (
            <label>{t('Month')}
              <input
                type="month"
                value={anchor.slice(0, 7)}
                onChange={(e) => {
                  setAnchor(e.target.value);
                  load('month', e.target.value);
                }}
              />
            </label>
          ) : (
            <label>{range === 'day' ? t('Date') : t('Week starting')}
              <input
                type="date"
                value={anchor}
                onChange={(e) => {
                  setAnchor(e.target.value);
                  load(range, e.target.value);
                }}
              />
            </label>
          )}
        </>
      )}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      {tab === 'roster' ? (
        <SectionCard title={t('Week shifts')} lede={t('Tap a shift for details, map, and accept/reject. Full month board is on My shifts.')}>
          {range === 'week' ? (
            <MyShiftsWeek initialWeek={anchor} showToolbar onChanged={() => load(range, anchor)} />
          ) : (
            <p className="hint">
              {t('Choose Week above, or open')} <Link to="/me/shifts">{t('My shifts')}</Link> {t('for the month board.')}.
            </p>
          )}
        </SectionCard>
      ) : (
        <SectionCard title={t('Hours')} lede={`${t('Total')}: ${hours.hours} ${t('hours')}`}>
          {hours.timesheets.length === 0 ? <div className="empty-card">{t('No hours recorded in this')} {range} {t('yet.')}.</div> : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>{t('Date')}</th><th>{t('Site')}</th><th>{t('Hours')}</th><th>{t('OT')}</th><th>{t('Status')}</th></tr>
                </thead>
                <tbody>
                  {hours.timesheets.map((row) => (
                    <tr key={row.id}>
                      <td>{row.workDate}</td>
                      <td>{row.clientName} / {row.siteName}</td>
                      <td>{row.normalHours}</td>
                      <td>{row.otHours}</td>
                      <td><span className="pill">{statusLabel(t, row.status)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </ListShell>
  );
}
