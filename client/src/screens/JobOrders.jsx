import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { ListShell } from '../components/ListShell';
import { Notice } from '../toast';

function isToday(value) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return d.toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
}

function isThisWeek(value) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  const start = new Date(now);
  start.setDate(now.getDate() - now.getDay());
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 7);
  return d >= start && d < end;
}

export function JobOrders() {
  const { user } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'all';
  const creating = params.get('new') === '1';
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [sites, setSites] = useState([]);
  const [draft, setDraft] = useState({
    clientId: '', siteId: '', contractId: '', trade: '', headcount: '1', dayCount: '1', clientBillAmount: '',
    startDate: '', requestRef: '', notes: '',
  });
  const [contracts, setContracts] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');

  function load() {
    api.jobOrders().then((data) => setRows(data.orders || [])).catch((err) => setError(err.message));
    api.clients().then((data) => setClients(data.clients || [])).catch(() => {});
  }

  useEffect(() => {
    if (user.caps.clientRead) load();
  }, [user]);

  useEffect(() => {
    if (!draft.clientId) {
      setSites([]);
      setContracts([]);
      return;
    }
    api.sites({ clientId: draft.clientId }).then((data) => setSites(data.sites || [])).catch(() => setSites([]));
    api.contracts()
      .then((data) => {
        const list = (data.contracts || []).filter((c) => String(c.clientId) === String(draft.clientId));
        setContracts(list);
      })
      .catch(() => setContracts([]));
  }, [draft.clientId]);

  const counts = useMemo(() => ({
    today: rows.filter((r) => isToday(r.startDate)).length,
    open: rows.filter((r) => r.status === 'open').length,
    rostered: rows.filter((r) => r.status === 'rostered' || r.status === 'active').length,
    week: rows.filter((r) => isThisWeek(r.startDate)).length,
    all: rows.length,
  }), [rows]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (tab === 'today' && !isToday(row.startDate)) return false;
      if (tab === 'open' && row.status !== 'open') return false;
      if (tab === 'rostered' && !['rostered', 'active'].includes(row.status)) return false;
      if (!q) return true;
      return [row.ref, row.clientName, row.siteName, row.trade, row.clientRequestRef, row.requestRef]
        .filter(Boolean)
        .some((part) => String(part).toLowerCase().includes(q));
    });
  }, [rows, search, tab]);

  if (!user.caps.clientRead) return <p className="page">You do not have access to this screen.</p>;

  function setTab(value) {
    const next = new URLSearchParams(params);
    if (value && value !== 'all') next.set('tab', value);
    else next.delete('tab');
    setParams(next, { replace: true });
  }

  function setCreating(on) {
    const next = new URLSearchParams(params);
    if (on) next.set('new', '1');
    else next.delete('new');
    setParams(next, { replace: true });
  }

  function applyRequestPrefill() {
    const ref = String(draft.requestRef || '').trim().toUpperCase();
    if (!ref) {
      setError('Enter a Client Request reference (EG-…).');
      return;
    }
    const notes = draft.notes || '';
    const headcountMatch = notes.match(/headcount\s*[:=]?\s*(\d+)/i) || notes.match(/(\d+)\s*(?:workers|people|staff)/i);
    const tradeMatch = notes.match(/trade\s*[:=]?\s*([^\n,]+)/i) || notes.match(/category\s*[:=]?\s*([^\n,]+)/i);
    setDraft({
      ...draft,
      requestRef: ref.startsWith('EG-') ? ref : `EG-${ref.replace(/^EG-?/i, '')}`,
      headcount: headcountMatch ? headcountMatch[1] : draft.headcount,
      trade: tradeMatch ? tradeMatch[1].trim() : draft.trade,
      notes: notes.includes(ref) ? notes : [`Client Request ${ref}`, notes].filter(Boolean).join('\n'),
    });
    setMessage(`Linked order draft to ${ref.startsWith('EG-') ? ref : `EG-${ref}`}. Choose client/site, then save.`);
    setError('');
  }

  return (
    <ListShell
      eyebrow={t('common.operations')}
      title={t('jobOrders.title')}
      lede="Client requests bridged to a site and roster — from open order to matched crew."
      secondary={<Link className="button button-quiet" to="/hr/board">{t('Board')}</Link>}
      primary={(user.caps.clientWrite || user.caps.roster) ? (
        <button className="button" type="button" onClick={() => setCreating(true)}>{t('New job order')}</button>
      ) : null}
      stats={[
        { key: 'today', label: t('Starting today'), value: counts.today, hint: 'Orders dated today', to: '/hr/job-orders?tab=today', tone: 'gold', icon: 'T' },
        { key: 'open', label: t('Open'), value: counts.open, hint: 'Waiting for crew', to: '/hr/job-orders?tab=open', tone: counts.open ? 'warn' : 'green', icon: 'O' },
        { key: 'rostered', label: t('Rostered'), value: counts.rostered, to: '/hr/job-orders?tab=rostered', tone: 'green', icon: 'R' },
        { key: 'week', label: t('This week'), value: counts.week, hint: 'Starts in this week', tone: 'green', icon: 'W' },
      ]}
      tabs={[
        { value: 'today', label: t('Today'), count: counts.today },
        { value: 'open', label: t('Open'), count: counts.open },
        { value: 'rostered', label: t('Rostered'), count: counts.rostered },
        { value: 'all', label: t('All'), count: counts.all },
      ]}
      tab={tab}
      onTab={setTab}
      toolbar={(
        <label>{t('Search')}
          <input value={search} placeholder={t('Client, site, trade, JO / EG ref')} onChange={(e) => setSearch(e.target.value)} />
        </label>
      )}
    >
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />

      {creating && (user.caps.clientWrite || user.caps.roster) ? (
        <form className="section-card form-card" style={{ marginTop: '1rem', maxWidth: '52rem' }} onSubmit={async (event) => {
          event.preventDefault();
          try {
            const created = await api.createJobOrder({
              ...draft,
              clientId: Number(draft.clientId),
              siteId: draft.siteId ? Number(draft.siteId) : null,
              contractId: draft.contractId ? Number(draft.contractId) : null,
              headcount: Number(draft.headcount || 1),
              dayCount: Number(draft.dayCount || 1),
              clientBillAmount: draft.clientBillAmount,
              clientRequestRef: draft.requestRef,
            });
            setMessage('Job order saved.');
            setDraft({
              clientId: '', siteId: '', contractId: '', trade: '', headcount: '1', dayCount: '1', clientBillAmount: '',
              startDate: '', requestRef: '', notes: '',
            });
            setCreating(false);
            load();
            if (created?.id) navigate(`/hr/job-orders/${created.id}`);
          } catch (err) {
            setError(err.message);
          }
        }}>
          <div className="section-card-head">
            <h3>{t('New job order')}</h3>
            <button className="button button-quiet" type="button" onClick={() => setCreating(false)}>{t('Cancel')}</button>
          </div>
          <div className="grid">
            <label>Request ref (EG-…)
              <input value={draft.requestRef} onChange={(e) => setDraft({ ...draft, requestRef: e.target.value })} placeholder="EG-1001" />
            </label>
            <div className="actions" style={{ alignItems: 'end' }}>
              <button className="button button-quiet" type="button" onClick={applyRequestPrefill}>{t('Prefill from request')}</button>
            </div>
            <label>Client
              <select
                required
                value={draft.clientId}
                onChange={(e) => setDraft({ ...draft, clientId: e.target.value, siteId: '', contractId: '' })}
              >
                <option value="">Choose…</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.legalName}</option>)}
              </select>
            </label>
            <label>Site
              <select value={draft.siteId} onChange={(e) => setDraft({ ...draft, siteId: e.target.value })}>
                <option value="">Choose…</option>
                {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label>Contract (optional)
              <select
                value={draft.contractId}
                onChange={(e) => setDraft({ ...draft, contractId: e.target.value })}
                disabled={!draft.clientId}
              >
                <option value="">None — link later if needed</option>
                {contracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.reference || `CTR #${c.id}`}
                    {c.status ? ` · ${c.status}` : ''}
                    {c.type ? ` · ${String(c.type).replace(/_/g, ' ')}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>{t('Trade')}<input value={draft.trade} onChange={(e) => setDraft({ ...draft, trade: e.target.value })} /></label>
            <label>Workers required / day
              <input type="number" min="1" required value={draft.headcount} onChange={(e) => setDraft({ ...draft, headcount: e.target.value })} />
            </label>
            <label>Number of days
              <input type="number" min="1" required value={draft.dayCount} onChange={(e) => setDraft({ ...draft, dayCount: e.target.value })} />
            </label>
            <label>Start date
              <input type="date" required value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} />
            </label>
            <label>Client bill amount (AED)
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={draft.clientBillAmount}
                onChange={(e) => setDraft({ ...draft, clientBillAmount: e.target.value })}
                placeholder={t('Total we charge the client')}
              />
            </label>
            <label>{t('Notes')}<textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder={t('Optional request details')} /></label>
          </div>
          <div className="form-actions"><button className="button" type="submit">{t('Create order')}</button></div>
        </form>
      ) : null}

      {visible.length === 0 ? <div className="empty-card">No job orders in this view.</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Order')}</th>
                <th>{t('Client')}</th>
                <th>{t('Site')}</th>
                <th>{t('Trade')}</th>
                <th>{t('Workers/day')}</th>
                <th>{t('Days')}</th>
                <th>{t('Bill')}</th>
                <th>{t('Start')}</th>
                <th>{t('Status')}</th>
                <th>{t('Contract')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link to={`/hr/job-orders/${row.id}`}><strong>{row.ref || `JO-${row.id}`}</strong></Link>
                    <div className="hint">{row.clientRequestRef || row.requestRef || '—'}</div>
                  </td>
                  <td>{row.clientName}</td>
                  <td>{row.siteName || '—'}</td>
                  <td>{row.trade || 'Any'}</td>
                  <td>{row.headcount}</td>
                  <td>{row.dayCount || 1}</td>
                  <td>{row.clientBillAmount || '—'}</td>
                  <td>{row.startDate || '—'}</td>
                  <td><span className={row.status === 'open' ? 'pill pill-warn' : 'pill'}>{statusLabel(t, row.status)}</span></td>
                  <td>
                    {row.contractId ? (
                      <Link to={`/hr/contracts/${row.contractId}`}>{row.contractReference || `CTR #${row.contractId}`}</Link>
                    ) : (
                      <span className="hint">—</span>
                    )}
                  </td>
                  <td className="row-actions">
                    <Link className="button button-quiet" to={`/hr/job-orders/${row.id}`}>{t('Open')}</Link>
                    {!row.contractId && user.caps.contractWrite ? (
                      <button
                        className="button button-quiet"
                        type="button"
                        onClick={async () => {
                          try {
                            const created = await api.createJobOrderContract(row.id);
                            if (created?.id) navigate(`/hr/contracts/${created.id}`);
                            else load();
                          } catch (err) {
                            setError(err.message);
                          }
                        }}
                      >
                        Make contract
                      </button>
                    ) : null}
                    {user.caps.clientWrite || user.caps.roster ? (
                      <button
                        className="button button-quiet button-danger-quiet"
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Delete job order ${row.ref || `JO-${row.id}`} for ${row.clientName}? This cannot be undone.`)) return;
                          try {
                            await api.deleteJobOrder(row.id);
                            setMessage(`Job order ${row.ref || `JO-${row.id}`} deleted.`);
                            load();
                          } catch (err) {
                            setError(err.message);
                          }
                        }}
                      >
                        {t('Delete')}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}
