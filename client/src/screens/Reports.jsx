import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { PageSkeleton } from './Skeleton';

function monthStart() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function Reports() {
  const { user } = useAuth();
  const { t } = useT();
  const can = user.caps.attendance || user.caps.roster || user.caps.workerEditPay;
  const [grain, setGrain] = useState('daily');
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayIso);
  const [workerId, setWorkerId] = useState('');
  const [siteId, setSiteId] = useState('');
  const [workers, setWorkers] = useState([]);
  const [sites, setSites] = useState([]);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!can) return;
    api.workers({ basic: '1' }).then((data) => setWorkers(data.workers || [])).catch(() => {});
    api.sites().then((data) => setSites(data.sites || [])).catch(() => {});
  }, [can]);

  async function run() {
    setBusy(true);
    setError('');
    try {
      setReport(await api.attendanceReport({
        grain,
        from,
        to,
        workerId: workerId || undefined,
        siteId: siteId || undefined,
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (can) run();
  }, [can]);

  if (!can) return <p className="page">You do not have access to this screen.</p>;
  if (!report && !error) return <PageSkeleton />;

  const csvHref = api.attendanceReportCsvUrl({
    grain,
    from,
    to,
    workerId: workerId || undefined,
    siteId: siteId || undefined,
  });

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">{t('Insights')}</p>
          <h1>{t('reports.title')}</h1>
          <p className="lede">Where workers were, days present, and hours — daily, monthly, or yearly.</p>
        </div>
        <a className="button" href={csvHref}>{t('Download CSV')}</a>
      </div>
      {error ? <p className="banner banner-bad">{error}</p> : null}

      <div className="filters">
        <label>Grain
          <select value={grain} onChange={(e) => setGrain(e.target.value)}>
            <option value="daily">{t('Daily')}</option>
            <option value="monthly">{t('Monthly')}</option>
            <option value="yearly">{t('Yearly')}</option>
          </select>
        </label>
        <label>{t('From')}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>{t('To')}<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label>Worker
          <select value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
            <option value="">{t('All workers')}</option>
            {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        <label>Site
          <select value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            <option value="">{t('All sites')}</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.clientName} · {s.name}</option>)}
          </select>
        </label>
        <button className="button" type="button" disabled={busy} onClick={run}>{busy ? 'Loading…' : 'Run report'}</button>
      </div>

      {report ? (
        <>
          <div className="facts">
            <article className="fact"><span>{t('Range')}</span><strong>{report.from} → {report.to}</strong></article>
            <article className="fact"><span>{t('Day rows')}</span><strong>{report.totals.days}</strong></article>
            <article className="fact"><span>{t('Total hours')}</span><strong>{report.totals.totalHours}</strong></article>
            <article className="fact"><span>{t('Grain')}</span><strong>{report.grain}</strong></article>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Period')}</th>
                  <th>{t('Worker')}</th>
                  <th>{t('Client')}</th>
                  <th>{t('Site')}</th>
                  <th>{t('Days')}</th>
                  <th>{t('Normal')}</th>
                  <th>{t('OT')}</th>
                  <th>{t('Total')}</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.length ? report.rows.map((row) => (
                  <tr key={`${row.period}-${row.workerId}-${row.siteId}`}>
                    <td>{row.period}</td>
                    <td><Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link></td>
                    <td>{row.clientName || '—'}</td>
                    <td><Link to={`/hr/sites/${row.siteId}`}>{row.siteName}</Link></td>
                    <td>{row.days}</td>
                    <td>{row.normalHours}</td>
                    <td>{row.otHours}</td>
                    <td><strong>{row.totalHours}</strong></td>
                  </tr>
                )) : (
                  <tr><td colSpan={8}><div className="empty-card">No attendance lines in this range.</div></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}
