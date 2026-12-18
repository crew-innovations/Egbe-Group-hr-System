import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { AuthImage } from '../components/AuthImage';
import { ListShell } from '../components/ListShell';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

function shiftMonth(month, delta) {
  const [year, mon] = month.split('-').map(Number);
  const date = new Date(year, mon - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month) {
  const [year, mon] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, mon - 1, 1));
}

function dayNum(date) {
  return Number(String(date).slice(-2));
}

function mondayOf(dateIso) {
  const d = new Date(`${dateIso}T12:00:00`);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

function weekDates(weekStart) {
  const start = new Date(`${weekStart}T12:00:00`);
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    return date.toISOString().slice(0, 10);
  });
}

export function Attendance() {
  const { user } = useAuth();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const view = ['month', 'week', 'day', 'worker', 'calendar', 'punches'].includes(params.get('view'))
    ? params.get('view')
    : 'month';
  const grain = view === 'calendar' ? 'month' : view === 'punches' ? 'day' : view;
  const month = params.get('month') || (() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  })();
  const siteId = params.get('siteId') || '';
  const search = params.get('search') || '';
  const date = params.get('date') || new Date().toISOString().slice(0, 10);
  const week = params.get('week') || mondayOf(date);
  const workerId = params.get('worker') || '';
  const exceptionsOnly = params.get('exceptions') === '1';

  const [calendar, setCalendar] = useState(null);
  const [data, setData] = useState(null);
  const [workers, setWorkers] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [office, setOffice] = useState({ workerId: '', siteId: '', kind: 'in', workDate: '', workTime: '' });
  const [crew, setCrew] = useState({ siteId: '', kind: 'in', workerIds: '' });
  const [reason, setReason] = useState({});
  const [toolsOpen, setToolsOpen] = useState(false);

  function setParam(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  const needsCalendar = grain === 'month' || grain === 'week' || grain === 'worker';
  const needsPunches = grain === 'day';

  useEffect(() => {
    if (!user.caps.attendance) return;
    if (!needsCalendar) return;
    setCalendar(null);
    api.attendanceCalendar({ month, siteId })
      .then(setCalendar)
      .catch((err) => setError(err.message));
  }, [user.caps.attendance, needsCalendar, month, siteId]);

  useEffect(() => {
    if (!user.caps.attendance) return;
    if (!needsPunches) return;
    api.attendance({
      date,
      siteId,
      exceptions: exceptionsOnly ? '1' : '',
    }).then(setData).catch((err) => setError(err.message));
  }, [user.caps.attendance, needsPunches, date, siteId, exceptionsOnly]);

  useEffect(() => {
    if (!user.caps.attendance) return;
    api.workers({ basic: '1' }).then((payload) => setWorkers(payload.workers || [])).catch(() => setWorkers([]));
  }, [user.caps.attendance]);

  const sites = calendar?.sites || data?.sites || [];
  const weekCols = useMemo(() => weekDates(week), [week]);

  const visibleWorkers = useMemo(() => {
    if (!calendar?.workers) return [];
    let list = calendar.workers;
    if (grain === 'worker' && workerId) {
      list = list.filter((w) => String(w.id) === String(workerId));
    }
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((w) => w.name.toLowerCase().includes(q));
  }, [calendar, search, grain, workerId]);

  const matrixDates = grain === 'week'
    ? weekCols
    : (calendar?.dates || []);

  if (!user.caps.attendance) return <p className="page">You do not have access to this screen.</p>;
  if (needsCalendar && error && !calendar) return <p className="page banner banner-bad">{error}</p>;
  if (needsPunches && error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (needsCalendar && !calendar) return <PageSkeleton />;
  if (needsPunches && !data) return <PageSkeleton />;

  async function decide(id, decision) {
    setError('');
    setMessage('');
    try {
      await api.decidePunch(id, { decision, reason: reason[id] || '' });
      setMessage(decision === 'accepted' ? 'Punch accepted.' : 'Punch rejected.');
      const next = await api.attendance({ date, siteId, exceptions: exceptionsOnly ? '1' : '' });
      setData(next);
    } catch (err) {
      setError(err.message);
    }
  }

  async function enterOffice(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const workDate = office.workDate || date;
      const workTime = office.workTime || new Date().toTimeString().slice(0, 5);
      const punchedAt = workDate && workTime
        ? new Date(`${workDate}T${workTime}:00`).toISOString()
        : undefined;
      await api.officePunch({
        workerId: Number(office.workerId),
        siteId: Number(office.siteId),
        kind: office.kind,
        workDate,
        punchedAt,
      });
      setMessage('Office punch saved.');
      setOffice({ workerId: '', siteId: office.siteId || siteId, kind: 'in', workDate: '', workTime: '' });
      if (needsPunches) {
        setData(await api.attendance({ date, siteId, exceptions: exceptionsOnly ? '1' : '' }));
      } else {
        setCalendar(await api.attendanceCalendar({ month, siteId }));
      }
    } catch (err) {
      setError(err.message);
    }
  }

  const summary = calendar?.summary || { workers: 0, presentDays: 0, absentDays: 0 };

  return (
    <ListShell
      eyebrow={t('common.people')}
      title={t('attendance.title')}
      lede="Browse by month, week, day, or worker — P present, A absent on a past rostered day, L approved leave."
      primary={<Link className="button" to="/hr/timesheets">{t('Timesheets')}</Link>}
      secondary={(
        <button className="button button-quiet" type="button" onClick={() => setToolsOpen((v) => !v)}>
          {toolsOpen ? 'Hide tools' : 'Office tools'}
        </button>
      )}
      stats={needsCalendar ? [
        { key: 'workers', label: t('Workers'), value: grain === 'worker' ? visibleWorkers.length : summary.workers, tone: 'green', icon: 'W' },
        { key: 'present', label: t('Present days'), value: summary.presentDays, tone: 'green', icon: 'P' },
        { key: 'absent', label: t('Absent days'), value: summary.absentDays, tone: 'bad', icon: 'A' },
        { key: 'leave', label: t('Leave days'), value: summary.leaveDays ?? 0, tone: 'warn', icon: 'L' },
      ] : [
        { key: 'punches', label: t('Punches'), value: data?.punches?.length || 0, tone: 'green', icon: 'P' },
        { key: 'exceptions', label: t('Exceptions'), value: data?.exceptions || 0, tone: 'gold', icon: '!' },
      ]}
      tabs={[
        { value: 'month', label: t('Month') },
        { value: 'week', label: t('Week') },
        { value: 'day', label: t('Day') },
        { value: 'worker', label: t('By worker') },
      ]}
      tab={grain}
      onTab={(value) => setParam('view', value)}
      toolbar={(
        <>
          {grain === 'month' || grain === 'worker' ? (
            <div className="cal-toolbar att-month-nav">
              <button className="button button-quiet" type="button" onClick={() => setParam('month', shiftMonth(month, -1))}>{t('Previous')}</button>
              <strong>{monthLabel(month)}</strong>
              <button className="button button-quiet" type="button" onClick={() => setParam('month', shiftMonth(month, 1))}>{t('Next')}</button>
            </div>
          ) : null}
          {grain === 'week' ? (
            <div className="cal-toolbar att-month-nav">
              <button
                className="button button-quiet"
                type="button"
                onClick={() => {
                  const d = new Date(`${week}T12:00:00`);
                  d.setDate(d.getDate() - 7);
                  setParam('week', d.toISOString().slice(0, 10));
                }}
              >
                {t('Previous')}
              </button>
              <strong>Week of {week}</strong>
              <button
                className="button button-quiet"
                type="button"
                onClick={() => {
                  const d = new Date(`${week}T12:00:00`);
                  d.setDate(d.getDate() + 7);
                  setParam('week', d.toISOString().slice(0, 10));
                }}
              >
                {t('Next')}
              </button>
              <label>Week starting
                <input type="date" value={week} onChange={(e) => setParam('week', mondayOf(e.target.value))} />
              </label>
            </div>
          ) : null}
          {grain === 'day' ? (
            <label>{t('Date')}<input type="date" value={date} onChange={(e) => setParam('date', e.target.value)} /></label>
          ) : null}
          {grain === 'worker' ? (
            <label>Worker
              <select value={workerId} onChange={(e) => setParam('worker', e.target.value)}>
                <option value="">{t('All workers')}</option>
                {(calendar?.workers || workers).map((worker) => (
                  <option key={worker.id} value={worker.id}>{worker.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label>Site
            <select value={siteId} onChange={(e) => setParam('siteId', e.target.value)}>
              <option value="">{t('All sites')}</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>{site.clientName} / {site.name}</option>
              ))}
            </select>
          </label>
          {needsCalendar ? (
            <label>Search worker
              <input value={search} placeholder={t('Name')} onChange={(e) => setParam('search', e.target.value)} />
            </label>
          ) : (
            <label className="check">
              <input type="checkbox" checked={exceptionsOnly} onChange={(e) => setParam('exceptions', e.target.checked ? '1' : '')} />
              Exceptions only ({data?.exceptions || 0})
            </label>
          )}
        </>
      )}
    >
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      {toolsOpen ? (
        <div className="att-tools">
          <form className="section-card" onSubmit={async (event) => {
            event.preventDefault();
            setError('');
            try {
              const result = await api.crewPunch({
                siteId: Number(crew.siteId),
                kind: crew.kind,
                workerIds: String(crew.workerIds || '').split(/[\s,]+/).map(Number).filter(Boolean),
              });
              setMessage(`Crew clock saved for ${result.count} worker(s).`);
              if (needsCalendar) setCalendar(await api.attendanceCalendar({ month, siteId }));
              else setData(await api.attendance({ date, siteId, exceptions: exceptionsOnly ? '1' : '' }));
            } catch (err) {
              setError(err.message);
            }
          }}>
            <h3>{t('Supervisor crew clock')}</h3>
            <p className="hint">Flagged as supervisor-entered, not a personal face match.</p>
            <div className="grid">
              <label>Site
                <select required value={crew.siteId} onChange={(e) => setCrew({ ...crew, siteId: e.target.value })}>
                  <option value="">Choose…</option>
                  {sites.map((site) => (
                    <option key={site.id} value={site.id}>{site.clientName} / {site.name}</option>
                  ))}
                </select>
              </label>
              <label>{t('Worker IDs')}<input required placeholder="1, 2, 3" value={crew.workerIds} onChange={(e) => setCrew({ ...crew, workerIds: e.target.value })} /></label>
              <label>Kind
                <select value={crew.kind} onChange={(e) => setCrew({ ...crew, kind: e.target.value })}>
                  <option value="in">{t('In')}</option>
                  <option value="out">{t('Out')}</option>
                </select>
              </label>
            </div>
            <div className="form-actions"><button className="button" type="submit">{t('Save crew punches')}</button></div>
          </form>

          <form className="section-card" onSubmit={enterOffice}>
            <h3>{t('Office punch')}</h3>
            <div className="grid">
              <label>Worker
                <select required value={office.workerId} onChange={(e) => setOffice({ ...office, workerId: e.target.value })}>
                  <option value="">Choose…</option>
                  {workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
                </select>
              </label>
              <label>Site
                <select required value={office.siteId} onChange={(e) => setOffice({ ...office, siteId: e.target.value })}>
                  <option value="">Choose…</option>
                  {sites.map((site) => (
                    <option key={site.id} value={site.id}>{site.clientName} / {site.name}</option>
                  ))}
                </select>
              </label>
              <label>Kind
                <select value={office.kind} onChange={(e) => setOffice({ ...office, kind: e.target.value })}>
                  <option value="in">{t('In')}</option>
                  <option value="out">{t('Out')}</option>
                </select>
              </label>
              <label>{t('Work date')}<input type="date" value={office.workDate || date} onChange={(e) => setOffice({ ...office, workDate: e.target.value })} /></label>
              <label>{t('Time')}<input type="time" required value={office.workTime} onChange={(e) => setOffice({ ...office, workTime: e.target.value })} /></label>
            </div>
            <div className="form-actions"><button className="button" type="submit">{t('Save office punch')}</button></div>
          </form>
        </div>
      ) : null}

      {needsCalendar ? (
        visibleWorkers.length === 0 ? <div className="empty-card">No workers to show.</div> : (
          <div className="att-matrix-wrap">
            <table className="att-matrix">
              <thead>
                <tr>
                  <th className="att-name-col">{t('Worker')}</th>
                  {matrixDates.map((d) => (
                    <th key={d} title={d}>{grain === 'week' ? d.slice(5) : dayNum(d)}</th>
                  ))}
                  <th>P</th>
                  <th>A</th>
                  <th>L</th>
                </tr>
              </thead>
              <tbody>
                {visibleWorkers.map((worker) => {
                  const present = matrixDates.filter((d) => worker.marks?.[d] === 'P').length;
                  const absent = matrixDates.filter((d) => worker.marks?.[d] === 'A').length;
                  const leave = matrixDates.filter((d) => worker.marks?.[d] === 'L').length;
                  return (
                    <tr key={worker.id}>
                      <td className="att-name-col">
                        <Link to={`/hr/workers/${worker.id}`}>{worker.name}</Link>
                      </td>
                      {matrixDates.map((d) => {
                        const mark = worker.marks?.[d] || '';
                        const tone = mark === 'P' ? 'att-p' : mark === 'A' ? 'att-a' : mark === 'L' ? 'att-l' : 'att-blank';
                        return (
                          <td key={d} className={tone}>
                            {mark || '·'}
                          </td>
                        );
                      })}
                      <td className="att-sum">{grain === 'week' ? present : worker.presentCount}</td>
                      <td className="att-sum">{grain === 'week' ? absent : worker.absentCount}</td>
                      <td className="att-sum">{grain === 'week' ? leave : (worker.leaveCount || 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="hint">P = present · A = absent on a past rostered day with no attendance · L = approved leave · future roster days stay blank</p>
          </div>
        )
      ) : (
        data.punches.length === 0 ? <div className="empty-card">No punches for this view.</div> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Photo')}</th><th>{t('Worker')}</th><th>{t('Site')}</th><th>{t('Kind')}</th>
                  <th>{t('Date')}</th><th>{t('Time')}</th><th>{t('Location')}</th>
                  <th>{t('Face')}</th><th>{t('Fence')}</th><th>{t('Status')}</th><th></th>
                </tr>
              </thead>
              <tbody>
                {data.punches.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {row.hasPhoto
                        ? <AuthImage className="thumb" src={`/api/punches/${row.id}/photo`} alt="" />
                        : '—'}
                    </td>
                    <td><Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link></td>
                    <td>{row.clientName} / {row.siteName}</td>
                    <td>{row.kind}</td>
                    <td>{row.workDate || '—'}</td>
                    <td>{new Date(row.punchedAt).toLocaleTimeString()}</td>
                    <td>
                      {row.source === 'office'
                        ? 'Office'
                        : row.lat != null && row.lng != null
                          ? `${Number(row.lat).toFixed(5)}, ${Number(row.lng).toFixed(5)}`
                          : '—'}
                    </td>
                    <td><span className="pill">{row.faceResult}</span></td>
                    <td>{row.insideGeofence == null ? '—' : row.insideGeofence ? 'Inside' : 'Outside'}</td>
                    <td>
                      <span className={row.status === 'rejected' ? 'pill pill-bad' : row.exception && row.status === 'pending' ? 'pill pill-wait' : 'pill'}>
                        {row.status}{row.exception ? ' · exception' : ''}
                      </span>
                      {row.exceptionReason ? <div className="hint">{row.exceptionReason}</div> : null}
                      {row.reviewFlag ? <div className="hint">Flag: {row.reviewFlag}</div> : null}
                      {row.source === 'tablet' ? <div className="hint">{t('Source: site tablet')}</div> : null}
                      {row.source === 'auto' ? <div className="hint">Source: auto sign-out (12h)</div> : null}
                    </td>
                    <td>
                      {row.exception && row.status === 'pending' ? (
                        <div className="stack">
                          <input
                            placeholder={t('Reason')}
                            value={reason[row.id] || ''}
                            onChange={(e) => setReason({ ...reason, [row.id]: e.target.value })}
                          />
                          <div className="row-actions">
                            <button className="button" type="button" onClick={() => decide(row.id, 'accepted')}>{t('Accept')}</button>
                            <button className="button button-quiet" type="button" onClick={() => decide(row.id, 'rejected')}>{t('Reject')}</button>
                          </div>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </ListShell>
  );
}
