import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

export function Client() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [client, setClient] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.client(id).then(setClient).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (error && !client) return <p className="page banner banner-bad">{error}</p>;
  if (!client) return <p className="page">Opening the client…</p>;

  async function save(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      setClient({ ...await api.updateClient(client.id, client), sites: client.sites, contracts: client.contracts });
      setMessage('Saved.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/clients">Clients</Link></p>
      <h1>{client.legalName}</h1>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <form className="panel" onSubmit={save}>
        <div className="grid">
          <label>Legal name<input disabled={!user.caps.clientWrite} value={client.legalName} onChange={(e) => setClient({ ...client, legalName: e.target.value })} /></label>
          <label>Status
            <select disabled={!user.caps.clientWrite} value={client.status} onChange={(e) => setClient({ ...client, status: e.target.value })}>
              <option value="prospect">Prospect</option>
              <option value="active">Active</option>
              <option value="on_hold">On hold</option>
              <option value="credit_stop">Credit stop</option>
            </select>
          </label>
          <label>Trade licence<input disabled={!user.caps.clientWrite} value={client.tradeLicence} onChange={(e) => setClient({ ...client, tradeLicence: e.target.value })} /></label>
          <label>Licence expiry<input type="date" disabled={!user.caps.clientWrite} value={client.tradeLicenceExpiry} onChange={(e) => setClient({ ...client, tradeLicenceExpiry: e.target.value })} /></label>
          <label>TRN<input disabled={!user.caps.clientWrite} value={client.trn} onChange={(e) => setClient({ ...client, trn: e.target.value })} /></label>
          <label>Sector<input disabled={!user.caps.clientWrite} value={client.sector} onChange={(e) => setClient({ ...client, sector: e.target.value })} /></label>
          <label>Address<input disabled={!user.caps.clientWrite} value={client.address} onChange={(e) => setClient({ ...client, address: e.target.value })} /></label>
          <label>Account manager<input disabled={!user.caps.clientWrite} value={client.accountManager} onChange={(e) => setClient({ ...client, accountManager: e.target.value })} /></label>
          <label>Payment terms<input disabled={!user.caps.clientWrite} value={client.paymentTerms} onChange={(e) => setClient({ ...client, paymentTerms: e.target.value })} /></label>
          <label>Credit limit<input disabled={!user.caps.clientWrite} value={client.creditLimit} onChange={(e) => setClient({ ...client, creditLimit: e.target.value })} /></label>
          <label>Invoice email<input disabled={!user.caps.clientWrite} value={client.invoiceEmail} onChange={(e) => setClient({ ...client, invoiceEmail: e.target.value })} /></label>
          <label className="check"><input type="checkbox" disabled={!user.caps.clientWrite} checked={client.poRequired} onChange={(e) => setClient({ ...client, poRequired: e.target.checked })} /> PO required</label>
          <label className="check"><input type="checkbox" disabled={!user.caps.clientWrite} checked={client.internal} onChange={(e) => setClient({ ...client, internal: e.target.checked })} /> Internal EGBE client</label>
        </div>
        {user.caps.clientWrite ? (
          <div className="actions">
            <button className="button" type="submit">Save</button>
            <IconButton name="trash" tone="danger" label="Delete client" onClick={async () => {
              if (!window.confirm(`Delete ${client.legalName}?`)) return;
              try {
                await api.deleteClient(client.id);
                navigate('/hr/clients');
              } catch (err) {
                setError(err.message);
              }
            }} />
          </div>
        ) : null}
      </form>
      <h2>Sites</h2>
      <ul className="plain">
        {(client.sites || []).map((site) => (
          <li key={site.id}><Link to={`/hr/sites/${site.id}`}>{site.name}</Link> · {site.address || 'No address'} · {site.radiusM}m</li>
        ))}
      </ul>
      <p><Link to={`/hr/sites?clientId=${client.id}`}>Add or open sites</Link></p>
      <h2>Contracts</h2>
      <ul className="plain">
        {(client.contracts || []).map((contract) => (
          <li key={contract.id}><Link to={`/hr/contracts/${contract.id}`}>{contract.type.replace('_', ' ')}</Link> · {contract.startDate || '—'} to {contract.endDate || '—'}</li>
        ))}
      </ul>
      <p><Link to={`/hr/contracts?clientId=${client.id}`}>Add or open contracts</Link></p>
    </section>
  );
}
