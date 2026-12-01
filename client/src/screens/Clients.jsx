import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

const blank = {
  legalName: '', tradeLicence: '', tradeLicenceExpiry: '', trn: '', address: '', sector: '',
  accountManager: '', paymentTerms: '', creditLimit: '', invoiceEmail: '', poRequired: false,
  status: 'active', internal: false,
};

export function Clients() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState(blank);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.clients().then((data) => setRows(data.clients)).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.clientRead) load();
  }, [user.caps.clientRead]);

  if (!user.caps.clientRead) return <p className="page">You do not have access to this screen.</p>;

  async function create(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createClient(draft);
      setDraft(blank);
      setMessage('Client saved.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Commercial</p>
      <h1>Clients</h1>
      <p className="lede">Companies you supply workers to, plus an internal EGBE record for own-employee sites.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {user.caps.clientWrite ? (
        <form className="panel" onSubmit={create}>
          <h2>Add client</h2>
          <div className="grid">
            <label>Legal name<input required value={draft.legalName} onChange={(e) => setDraft({ ...draft, legalName: e.target.value })} /></label>
            <label>Status
              <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                <option value="prospect">Prospect</option>
                <option value="active">Active</option>
                <option value="on_hold">On hold</option>
                <option value="credit_stop">Credit stop</option>
              </select>
            </label>
            <label>Trade licence<input value={draft.tradeLicence} onChange={(e) => setDraft({ ...draft, tradeLicence: e.target.value })} /></label>
            <label>Licence expiry<input type="date" value={draft.tradeLicenceExpiry} onChange={(e) => setDraft({ ...draft, tradeLicenceExpiry: e.target.value })} /></label>
            <label>TRN<input value={draft.trn} onChange={(e) => setDraft({ ...draft, trn: e.target.value })} /></label>
            <label>Sector<input value={draft.sector} onChange={(e) => setDraft({ ...draft, sector: e.target.value })} /></label>
            <label>Address<input value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} /></label>
            <label>Account manager<input value={draft.accountManager} onChange={(e) => setDraft({ ...draft, accountManager: e.target.value })} /></label>
            <label>Payment terms<input value={draft.paymentTerms} onChange={(e) => setDraft({ ...draft, paymentTerms: e.target.value })} /></label>
            <label>Credit limit<input value={draft.creditLimit} onChange={(e) => setDraft({ ...draft, creditLimit: e.target.value })} /></label>
            <label>Invoice email<input type="email" value={draft.invoiceEmail} onChange={(e) => setDraft({ ...draft, invoiceEmail: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={draft.poRequired} onChange={(e) => setDraft({ ...draft, poRequired: e.target.checked })} /> PO required</label>
            <label className="check"><input type="checkbox" checked={draft.internal} onChange={(e) => setDraft({ ...draft, internal: e.target.checked })} /> Internal EGBE client</label>
          </div>
          <div className="actions"><button className="button" type="submit">Save client</button></div>
        </form>
      ) : null}
      <div className="queue">
        {rows.map((row) => (
          <article className="queue-card" key={row.id}>
            <div className="queue-head">
              <div>
                <strong><Link to={`/hr/clients/${row.id}`}>{row.legalName}</Link></strong>
                <p>{row.status.replace('_', ' ')}{row.internal ? ' · Internal' : ''}{row.sector ? ` · ${row.sector}` : ''}</p>
              </div>
              {user.caps.clientWrite ? (
                <div className="row-actions">
                  <IconButton to={`/hr/clients/${row.id}`} name="edit" label={`Edit ${row.legalName}`} />
                  <IconButton name="trash" tone="danger" label={`Delete ${row.legalName}`} onClick={async () => {
                    if (!window.confirm(`Delete ${row.legalName}?`)) return;
                    try {
                      await api.deleteClient(row.id);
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
      {!rows.length ? <p className="empty-card">No clients yet.</p> : null}
    </section>
  );
}
