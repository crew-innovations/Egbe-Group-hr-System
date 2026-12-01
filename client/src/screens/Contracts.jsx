import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

const types = [
  { value: 'hourly', label: 'Hourly manpower' },
  { value: 'fixed_monthly', label: 'Fixed monthly' },
  { value: 'project', label: 'Project' },
  { value: 'recruitment', label: 'Recruitment fee' },
  { value: 'pro_fee', label: 'PRO fee' },
];

export function Contracts() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const presetClient = params.get('clientId') || '';
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [draft, setDraft] = useState({ clientId: presetClient, type: 'hourly', startDate: '', endDate: '', timesheetApproval: false });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.contracts().then((data) => setRows(data.contracts)).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.clientRead) return;
    load();
    api.clients().then((data) => setClients(data.clients)).catch(() => {});
  }, [user.caps.clientRead]);

  if (!user.caps.clientRead) return <p className="page">You do not have access to this screen.</p>;

  async function create(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createContract({ ...draft, clientId: Number(draft.clientId) });
      setDraft({ clientId: draft.clientId, type: 'hourly', startDate: '', endDate: '', timesheetApproval: false });
      setMessage('Contract saved.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  const visible = presetClient ? rows.filter((row) => String(row.clientId) === String(presetClient)) : rows;

  return (
    <section className="page">
      <p className="eyebrow">Commercial</p>
      <h1>Contracts</h1>
      <p className="lede">Prices live on rate cards attached to each contract. Changing a price means adding a new card.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {user.caps.contractWrite ? (
        <form className="panel" onSubmit={create}>
          <h2>Add contract</h2>
          <div className="grid">
            <label>Client
              <select required value={draft.clientId} onChange={(e) => setDraft({ ...draft, clientId: e.target.value })}>
                <option value="">—</option>
                {clients.map((client) => <option key={client.id} value={client.id}>{client.legalName}</option>)}
              </select>
            </label>
            <label>Type
              <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                {types.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
              </select>
            </label>
            <label>Start<input type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} /></label>
            <label>End<input type="date" value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={draft.timesheetApproval} onChange={(e) => setDraft({ ...draft, timesheetApproval: e.target.checked })} /> Client must approve timesheets</label>
          </div>
          <div className="actions"><button className="button" type="submit">Save contract</button></div>
        </form>
      ) : null}
      <div className="queue">
        {visible.map((row) => (
          <article className="queue-card" key={row.id}>
            <div className="queue-head">
              <div>
                <strong><Link to={`/hr/contracts/${row.id}`}>{row.clientName}</Link></strong>
                <p>{row.type.replace('_', ' ')} · {row.startDate || '—'} to {row.endDate || '—'}</p>
              </div>
              {user.caps.contractWrite ? (
                <div className="row-actions">
                  <IconButton to={`/hr/contracts/${row.id}`} name="edit" label="Edit contract" />
                  <IconButton name="trash" tone="danger" label="Delete contract" onClick={async () => {
                    if (!window.confirm('Delete this contract and its rate cards?')) return;
                    try {
                      await api.deleteContract(row.id);
                      load();
                    } catch (err) {
                      setError(err.message);
                    }
                  }} />
                </div>
              ) : null}
            </div>
          </article>
        ))}
      </div>
      {!visible.length ? <p className="empty-card">No contracts yet.</p> : null}
    </section>
  );
}
