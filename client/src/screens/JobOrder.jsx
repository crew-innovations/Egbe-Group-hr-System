import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

function addDaysIso(start, days) {
  if (!start) return '';
  const d = new Date(`${start}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function progressFor(status) {
  const map = {
    open: [
      { key: 'open', label: 'Order open', hint: 'Waiting for crew', state: 'current' },
      { key: 'rostered', label: 'Rostered', hint: 'Workers matched', state: 'todo' },
      { key: 'active', label: 'Active on site', hint: 'Supply in progress', state: 'todo' },
      { key: 'closed', label: 'Closed', hint: 'Order finished', state: 'todo' },
    ],
    rostered: [
      { key: 'open', label: 'Order open', state: 'done' },
      { key: 'rostered', label: 'Rostered', hint: 'Waiting worker accept', state: 'current' },
      { key: 'active', label: 'Active on site', state: 'todo' },
      { key: 'closed', label: 'Closed', state: 'todo' },
    ],
    active: [
      { key: 'open', label: 'Order open', state: 'done' },
      { key: 'rostered', label: 'Rostered', state: 'done' },
      { key: 'active', label: 'Active on site', state: 'current' },
      { key: 'closed', label: 'Closed', state: 'todo' },
    ],
    closed: [
      { key: 'open', label: 'Order open', state: 'done' },
      { key: 'rostered', label: 'Rostered', state: 'done' },
      { key: 'active', label: 'Active on site', state: 'done' },
      { key: 'closed', label: 'Closed', state: 'done' },
    ],
    cancelled: [
      { key: 'open', label: 'Order open', state: 'done' },
      { key: 'cancelled', label: 'Cancelled', state: 'current' },
    ],
  };
  return map[status] || map.open;
}

function emptySlots(count) {
  return Array.from({ length: Math.max(1, count) }, () => ({ workerId: '', payPerDay: '' }));
}

export function JobOrder() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [sites, setSites] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('details');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);
  const [assignMode, setAssignMode] = useState('same');
  const [sameWorkers, setSameWorkers] = useState([]);
  const [dayCrew, setDayCrew] = useState([]);

  function load() {
    api.jobOrder(id).then((payload) => {
      setData(payload);
      const headcount = Number(payload.order.headcount || 1);
      const dayCount = Number(payload.order.dayCount || 1);
      setForm({
        trade: payload.order.trade || '',
        headcount: String(headcount),
        dayCount: String(dayCount),
        clientBillAmount: String(payload.order.clientBillAmount || ''),
        startDate: payload.order.startDate || '',
        siteId: payload.order.siteId ? String(payload.order.siteId) : '',
        notes: payload.order.notes || '',
        status: payload.order.status,
        clientRequestRef: payload.order.clientRequestRef || payload.order.requestRef || '',
      });
      setSameWorkers(emptySlots(headcount));
      const dates = Array.from({ length: dayCount }, (_, i) => addDaysIso(payload.order.startDate, i));
      setDayCrew(dates.map((date) => ({ date, workers: emptySlots(headcount) })));
      if (payload.order.clientId) {
        api.sites({ clientId: payload.order.clientId }).then((s) => setSites(s.sites || [])).catch(() => setSites([]));
      }
    }).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.clientRead) load();
  }, [user, id]);

  const dates = useMemo(() => {
    if (!form?.startDate) return [];
    const count = Math.max(1, Number(form.dayCount || 1));
    return Array.from({ length: count }, (_, i) => addDaysIso(form.startDate, i));
  }, [form?.startDate, form?.dayCount]);

  if (!user.caps.clientRead) return <p className="page">You do not have access to this screen.</p>;
  if (error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (!data || !form) return <PageSkeleton />;

  const order = data.order;
  const canWrite = user.caps.clientWrite || user.caps.roster;
  const workers = data.workers || [];

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api.updateJobOrder(order.id, {
        ...form,
        headcount: Number(form.headcount || 1),
        dayCount: Number(form.dayCount || 1),
        clientBillAmount: form.clientBillAmount,
        siteId: form.siteId ? Number(form.siteId) : null,
      });
      setMessage('Saved.');
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function makeContract() {
    setBusy(true);
    setError('');
    try {
      const created = await api.createJobOrderContract(order.id);
      setMessage(created.alreadyLinked
        ? `Already linked to ${created.reference || `contract #${created.id}`}.`
        : `Contract ${created.reference} created from this job order.`);
      if (created.id) navigate(`/hr/contracts/${created.id}`);
      else load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function assignCrew() {
    setBusy(true);
    setError('');
    try {
      const body = assignMode === 'same'
        ? {
          mode: 'same',
          workers: sameWorkers.map((slot) => ({
            workerId: Number(slot.workerId),
            payPerDay: slot.payPerDay,
          })),
        }
        : {
          mode: 'different',
          days: dayCrew.map((day) => ({
            date: day.date,
            workers: day.workers.map((slot) => ({
              workerId: Number(slot.workerId),
              payPerDay: slot.payPerDay,
            })),
          })),
        };
      const result = await api.rosterJobOrder(order.id, body);
      setMessage(`Assigned ${result.assigned.length} shift(s). Waiting for worker approval.`);
      setTab('shifts');
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function syncSlotsFromForm(nextForm) {
    const headcount = Math.max(1, Number(nextForm.headcount || 1));
    const dayCount = Math.max(1, Number(nextForm.dayCount || 1));
    setSameWorkers((current) => {
      const next = current.slice(0, headcount);
      while (next.length < headcount) next.push({ workerId: '', payPerDay: '' });
      return next;
    });
    const nextDates = Array.from({ length: dayCount }, (_, i) => addDaysIso(nextForm.startDate, i));
    setDayCrew(nextDates.map((date) => {
      const existing = dayCrew.find((d) => d.date === date);
      const slots = (existing?.workers || []).slice(0, headcount);
      while (slots.length < headcount) slots.push({ workerId: '', payPerDay: '' });
      return { date, workers: slots };
    }));
  }

  return (
    <DetailShell
      crumbs={[
        { label: t('Job orders'), to: '/hr/job-orders' },
        { label: order.ref || `JO-${order.id}` },
      ]}
      title={order.ref || `JO-${order.id}`}
      subtitle={`${order.clientName} · ${order.trade || 'Any trade'} · ${order.headcount}/day × ${order.dayCount || 1} days`}
      pills={[
        { label: order.status, tone: order.status === 'open' ? 'warn' : undefined },
        order.siteName ? { label: order.siteName } : { label: t('No site'), tone: 'warn' },
        order.clientBillAmount ? { label: `Bill AED ${order.clientBillAmount}` } : { label: t('No bill amount'), tone: 'warn' },
        order.billingStatus === 'billed' ? { label: t('Billed') } : { label: t('Unbilled'), tone: 'warn' },
        order.contractId
          ? { label: order.contractReference || `Contract #${order.contractId}` }
          : { label: t('No contract'), tone: 'warn' },
      ]}
      moreActions={(
        <>
          <Link className="button button-quiet" to="/hr/board">{t('Open board')}</Link>
          {order.contractId ? (
            <Link className="button button-quiet" to={`/hr/contracts/${order.contractId}`}>{t('Open contract')}</Link>
          ) : null}
        </>
      )}
      primaryAction={
        canWrite
          ? <button className="button" type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
          : null
      }
      tabs={[
        { value: 'details', label: t('Details') },
        { value: 'assign', label: t('Assign crew') },
        { value: 'shifts', label: t('Shifts'), count: data.shifts?.length || 0 },
      ]}
      tab={tab}
      onTab={setTab}
      progress={{ title: 'Progress', steps: progressFor(order.status) }}
    >
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      {tab === 'details' ? (
        <>
          <SectionCard title={t('Client & site')}>
            <div className="grid">
              <p><strong>{t('Client')}</strong><br /><Link to={`/hr/clients/${order.clientId}`}>{order.clientName}</Link></p>
              <label>Site
                <select
                  disabled={!canWrite}
                  value={form.siteId}
                  onChange={(e) => setForm({ ...form, siteId: e.target.value })}
                >
                  <option value="">Choose…</option>
                  {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label>Request ref
                <input
                  disabled={!canWrite}
                  value={form.clientRequestRef}
                  onChange={(e) => setForm({ ...form, clientRequestRef: e.target.value })}
                />
              </label>
              <label>Status
                <select disabled={!canWrite} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="open">{t('Open')}</option>
                  <option value="rostered">{t('Rostered')}</option>
                  <option value="active">{t('Active')}</option>
                  <option value="closed">{t('Closed')}</option>
                  <option value="cancelled">{t('Cancelled')}</option>
                </select>
              </label>
            </div>
          </SectionCard>

          <SectionCard title={t('Workers, days & client bill')}>
            <div className="grid">
              <label>Trade
                <input disabled={!canWrite} value={form.trade} onChange={(e) => setForm({ ...form, trade: e.target.value })} />
              </label>
              <label>Workers required / day
                <input
                  disabled={!canWrite}
                  type="number"
                  min="1"
                  value={form.headcount}
                  onChange={(e) => {
                    const next = { ...form, headcount: e.target.value };
                    setForm(next);
                    syncSlotsFromForm(next);
                  }}
                />
              </label>
              <label>Number of days
                <input
                  disabled={!canWrite}
                  type="number"
                  min="1"
                  value={form.dayCount}
                  onChange={(e) => {
                    const next = { ...form, dayCount: e.target.value };
                    setForm(next);
                    syncSlotsFromForm(next);
                  }}
                />
              </label>
              <label>Start date
                <input
                  disabled={!canWrite}
                  type="date"
                  value={form.startDate}
                  onChange={(e) => {
                    const next = { ...form, startDate: e.target.value };
                    setForm(next);
                    syncSlotsFromForm(next);
                  }}
                />
              </label>
              <label>Client bill amount (AED)
                <input
                  disabled={!canWrite}
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.clientBillAmount}
                  onChange={(e) => setForm({ ...form, clientBillAmount: e.target.value })}
                />
              </label>
              <p className="hint">Covers {dates[0] || '—'} → {dates[dates.length - 1] || '—'}.</p>
            </div>
          </SectionCard>

          <SectionCard
            title={t('Contract')}
            lede="Create a project contract from this order’s client, site, days, headcount, and bill amount."
            actions={order.contractId ? (
              <Link className="button" to={`/hr/contracts/${order.contractId}`}>
                Open {order.contractReference || 'contract'}
              </Link>
            ) : user.caps.contractWrite ? (
              <button className="button" type="button" disabled={busy} onClick={makeContract}>
                {busy ? 'Creating…' : 'Make contract'}
              </button>
            ) : null}
          >
            {order.contractId ? (
              <p className="hint">
                Linked to <Link to={`/hr/contracts/${order.contractId}`}>{order.contractReference || `Contract #${order.contractId}`}</Link>
                {order.contractStatus ? ` · ${order.contractStatus}` : ''}.
              </p>
            ) : (
              <p className="hint">No contract yet. Make one to lock commercial terms against this job order.</p>
            )}
          </SectionCard>

          <SectionCard title={t('Notes')}>
            <label>Internal notes
              <textarea disabled={!canWrite} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </label>
            {canWrite ? (
              <div className="form-actions">
                <button className="button" type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
                <button className="button button-quiet" type="button" onClick={() => navigate('/hr/job-orders')}>{t('Back to list')}</button>
                <button
                  className="button button-quiet button-danger-quiet"
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (!window.confirm(`Delete job order ${order.ref || `JO-${order.id}`}? This cannot be undone.`)) return;
                    setBusy(true);
                    try {
                      await api.deleteJobOrder(order.id);
                      navigate('/hr/job-orders');
                    } catch (err) {
                      setError(err.message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {t('Delete job order')}
                </button>
              </div>
            ) : null}
          </SectionCard>
        </>
      ) : null}

      {tab === 'assign' ? (
        <SectionCard
          title={t('Assign workers')}
          lede="Choose same crew for every day, or different workers per day. Enter pay per day. Shifts stay pending until workers accept."
        >
          {!order.siteId || !order.startDate ? (
            <div className="empty-card">Save a site and start date on Details before assigning.</div>
          ) : (
            <>
              <div className="chips" style={{ marginTop: 0 }}>
                <button type="button" className={`chip${assignMode === 'same' ? ' chip-on' : ''}`} onClick={() => setAssignMode('same')}>
                  {t('Same workers all days')}
                </button>
                <button type="button" className={`chip${assignMode === 'different' ? ' chip-on' : ''}`} onClick={() => setAssignMode('different')}>
                  {t('Different workers per day')}
                </button>
              </div>

              {assignMode === 'same' ? (
                <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                  <table>
                    <thead><tr><th>{t('Slot')}</th><th>{t('Worker')}</th><th>{t('Pay / day (AED)')}</th></tr></thead>
                    <tbody>
                      {sameWorkers.map((slot, index) => (
                        <tr key={`same-${index}`}>
                          <td>{index + 1}</td>
                          <td>
                            <select
                              value={slot.workerId}
                              onChange={(e) => {
                                const next = [...sameWorkers];
                                next[index] = { ...next[index], workerId: e.target.value };
                                setSameWorkers(next);
                              }}
                            >
                              <option value="">Choose…</option>
                              {workers.map((w) => (
                                <option key={w.id} value={w.id}>{w.name}{w.trade ? ` · ${w.trade}` : ''}</option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={slot.payPerDay}
                              onChange={(e) => {
                                const next = [...sameWorkers];
                                next[index] = { ...next[index], payPerDay: e.target.value };
                                setSameWorkers(next);
                              }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="hint">Creates {sameWorkers.length} × {dates.length} pending shift(s).</p>
                </div>
              ) : (
                <div className="stack" style={{ marginTop: '0.75rem' }}>
                  {dayCrew.map((day, dayIndex) => (
                    <div className="table-wrap" key={day.date}>
                      <h3>{day.date}</h3>
                      <table>
                        <thead><tr><th>{t('Slot')}</th><th>{t('Worker')}</th><th>{t('Pay / day (AED)')}</th></tr></thead>
                        <tbody>
                          {day.workers.map((slot, index) => (
                            <tr key={`${day.date}-${index}`}>
                              <td>{index + 1}</td>
                              <td>
                                <select
                                  value={slot.workerId}
                                  onChange={(e) => {
                                    const next = [...dayCrew];
                                    const workersForDay = [...next[dayIndex].workers];
                                    workersForDay[index] = { ...workersForDay[index], workerId: e.target.value };
                                    next[dayIndex] = { ...next[dayIndex], workers: workersForDay };
                                    setDayCrew(next);
                                  }}
                                >
                                  <option value="">Choose…</option>
                                  {workers.map((w) => (
                                    <option key={w.id} value={w.id}>{w.name}</option>
                                  ))}
                                </select>
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={slot.payPerDay}
                                  onChange={(e) => {
                                    const next = [...dayCrew];
                                    const workersForDay = [...next[dayIndex].workers];
                                    workersForDay[index] = { ...workersForDay[index], payPerDay: e.target.value };
                                    next[dayIndex] = { ...next[dayIndex], workers: workersForDay };
                                    setDayCrew(next);
                                  }}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}

              {user.caps.roster ? (
                <div className="form-actions">
                  <button className="button" type="button" disabled={busy} onClick={assignCrew}>
                    {busy ? 'Assigning…' : 'Assign shifts (pending approval)'}
                  </button>
                </div>
              ) : <p className="hint">You need roster access to assign workers.</p>}
            </>
          )}
        </SectionCard>
      ) : null}

      {tab === 'shifts' ? (
        <SectionCard title={t('Assigned shifts')} lede="Pending until each worker accepts.">
          {!data.shifts?.length ? (
            <div className="empty-card">
              No shifts yet.
              {user.caps.roster ? (
                <button className="button" type="button" style={{ marginTop: '0.75rem' }} onClick={() => setTab('assign')}>
                  {t('Assign crew')}
                </button>
              ) : null}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>{t('Date')}</th><th>{t('Worker')}</th><th>{t('Time')}</th><th>{t('Pay')}</th><th>{t('Status')}</th></tr></thead>
                <tbody>
                  {data.shifts.map((row) => (
                    <tr key={row.id}>
                      <td>{row.workDate}</td>
                      <td>{row.workerName || 'Unassigned'}</td>
                      <td>{row.startTime} – {row.endTime}</td>
                      <td>{row.payAmount ? `AED ${row.payAmount}` : '—'}</td>
                      <td><span className={`pill${row.assignmentStatus === 'pending' ? ' pill-wait' : row.assignmentStatus === 'rejected' ? ' pill-bad' : ''}`}>{row.assignmentStatus || '—'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      ) : null}
    </DetailShell>
  );
}
