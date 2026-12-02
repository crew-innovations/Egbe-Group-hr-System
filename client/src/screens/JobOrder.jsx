import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';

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
      { key: 'rostered', label: 'Rostered', hint: 'Workers matched', state: 'current' },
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

export function JobOrder() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [sites, setSites] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('details');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);

  function load() {
    api.jobOrder(id).then((payload) => {
      setData(payload);
      setForm({
        trade: payload.order.trade || '',
        headcount: String(payload.order.headcount || 1),
        startDate: payload.order.startDate || '',
        siteId: payload.order.siteId ? String(payload.order.siteId) : '',
        notes: payload.order.notes || '',
        status: payload.order.status,
        clientRequestRef: payload.order.clientRequestRef || payload.order.requestRef || '',
      });
      if (payload.order.clientId) {
        api.sites({ clientId: payload.order.clientId }).then((s) => setSites(s.sites || [])).catch(() => setSites([]));
      }
    }).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.clientRead) load();
  }, [user, id]);

  if (!user.caps.clientRead) return <p className="page">You do not have access to this screen.</p>;
  if (error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (!data || !form) return <PageSkeleton />;

  const order = data.order;

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api.updateJobOrder(order.id, {
        ...form,
        headcount: Number(form.headcount || 1),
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

  async function matchRoster() {
    setBusy(true);
    setError('');
    try {
      const result = await api.rosterJobOrder(order.id);
      setMessage(`Assigned ${result.assigned.length} worker(s).`);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const canWrite = user.caps.clientWrite || user.caps.roster;

  return (
    <DetailShell
      crumbs={[
        { label: 'Job orders', to: '/hr/job-orders' },
        { label: order.ref || `JO-${order.id}` },
      ]}
      title={order.ref || `JO-${order.id}`}
      subtitle={`${order.clientName} · ${order.trade || 'Any trade'} · ${order.headcount} people`}
      pills={[
        { label: order.status, tone: order.status === 'open' ? 'warn' : undefined },
        order.siteName ? { label: order.siteName } : { label: 'No site', tone: 'warn' },
        order.startDate ? { label: order.startDate } : { label: 'No start date', tone: 'warn' },
      ]}
      moreActions={<Link className="button button-quiet" to="/hr/roster">Open roster</Link>}
      primaryAction={
        user.caps.roster && order.status === 'open'
          ? <button className="button" type="button" disabled={busy} onClick={matchRoster}>Match workers to roster</button>
          : canWrite
            ? <button className="button" type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
            : null
      }
      tabs={[
        { value: 'details', label: 'Details' },
        { value: 'crew', label: 'Crew', count: data.crew?.length || 0 },
        { value: 'shifts', label: 'Shifts', count: data.shifts?.length || 0 },
      ]}
      tab={tab}
      onTab={setTab}
      progress={{ title: 'Progress', steps: progressFor(order.status) }}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      {tab === 'details' ? (
        <>
          <SectionCard title="Client & site">
            <div className="grid">
              <p><strong>Client</strong><br /><Link to={`/hr/clients/${order.clientId}`}>{order.clientName}</Link></p>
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
                  <option value="open">Open</option>
                  <option value="rostered">Rostered</option>
                  <option value="active">Active</option>
                  <option value="closed">Closed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>
            </div>
          </SectionCard>

          <SectionCard title="Trade & headcount">
            <div className="grid">
              <label>Trade
                <input disabled={!canWrite} value={form.trade} onChange={(e) => setForm({ ...form, trade: e.target.value })} />
              </label>
              <label>Headcount
                <input disabled={!canWrite} type="number" min="1" value={form.headcount} onChange={(e) => setForm({ ...form, headcount: e.target.value })} />
              </label>
              <label>Start date
                <input disabled={!canWrite} type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
              </label>
            </div>
          </SectionCard>

          <SectionCard title="Notes">
            <label>Internal notes
              <textarea disabled={!canWrite} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </label>
            {canWrite ? (
              <div className="form-actions">
                <button className="button" type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
                <button className="button button-quiet" type="button" onClick={() => navigate('/hr/job-orders')}>Back to list</button>
              </div>
            ) : null}
          </SectionCard>
        </>
      ) : null}

      {tab === 'crew' ? (
        <SectionCard title="Crew on this site" lede="Current and planned placements at the order site.">
          {!data.crew?.length ? <div className="empty-card">No workers placed here yet.</div> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Worker</th><th>Trade</th><th>Status</th></tr></thead>
                <tbody>
                  {data.crew.map((row) => (
                    <tr key={row.id}>
                      <td><Link to={`/hr/workers/${row.id}`}>{row.name}</Link></td>
                      <td>{row.trade || '—'}</td>
                      <td><span className="pill">{row.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      ) : null}

      {tab === 'shifts' ? (
        <SectionCard title="Shifts on start date" lede="Roster rows for this site on the order start date.">
          {!data.shifts?.length ? (
            <div className="empty-card">
              No shifts yet. {user.caps.roster && order.status === 'open'
                ? <button className="button" type="button" style={{ marginTop: '0.75rem' }} disabled={busy} onClick={matchRoster}>Match workers to roster</button>
                : <Link to="/hr/roster">Open roster</Link>}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Worker</th><th>Date</th><th>Time</th></tr></thead>
                <tbody>
                  {data.shifts.map((row) => (
                    <tr key={row.id}>
                      <td>{row.workerName || 'Unassigned'}</td>
                      <td>{row.workDate}</td>
                      <td>{row.startTime} – {row.endTime}</td>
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
