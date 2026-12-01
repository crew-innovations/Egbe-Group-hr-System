import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';
import { SiteMapPicker } from './SiteMapPicker';

const blank = {
  clientId: '', name: '', address: '', lat: null, lng: null, radiusM: 150,
  indoorOutdoor: 'outdoor', inductionNote: '', supervisorName: '', outsideFence: 'block',
};

export function Sites() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const clientId = params.get('clientId') || '';
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [draft, setDraft] = useState({ ...blank, clientId });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.sites(clientId ? { clientId } : {}).then((data) => setRows(data.sites)).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.clientRead) return;
    load();
    api.clients().then((data) => setClients(data.clients)).catch(() => {});
  }, [user.caps.clientRead, clientId]);

  useEffect(() => {
    setDraft((current) => ({ ...current, clientId: clientId || current.clientId }));
  }, [clientId]);

  if (!user.caps.clientRead) return <p className="page">You do not have access to this screen.</p>;

  async function create(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (draft.lat == null || draft.lng == null) {
      setError('Click the map to set the exact site location.');
      return;
    }
    try {
      await api.createSite({
        ...draft,
        clientId: Number(draft.clientId),
        lat: Number(draft.lat),
        lng: Number(draft.lng),
        radiusM: Number(draft.radiusM) || 150,
        outsideFence: 'block',
      });
      setDraft({ ...blank, clientId: draft.clientId });
      setMessage('Site saved. Workers must clock in inside the map pin fence.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Commercial</p>
      <h1>Sites</h1>
      <p className="lede">Set each site’s exact place on the map. Workers can only sign in inside that fence.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <label>Filter by client
        <select value={clientId} onChange={(e) => setParams(e.target.value ? { clientId: e.target.value } : {})}>
          <option value="">All clients</option>
          {clients.map((client) => <option key={client.id} value={client.id}>{client.legalName}</option>)}
        </select>
      </label>
      {user.caps.siteWrite ? (
        <form className="panel form-card" onSubmit={create} style={{ maxWidth: '40rem' }}>
          <h2>Add site</h2>
          <div className="field-stack">
            <label>Client
              <select required value={draft.clientId} onChange={(e) => setDraft({ ...draft, clientId: e.target.value })}>
                <option value="">—</option>
                {clients.map((client) => <option key={client.id} value={client.id}>{client.legalName}</option>)}
              </select>
            </label>
            <label>Name<input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label>Address<input value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} /></label>
            <label>Fence radius (metres)<input type="number" min="1" value={draft.radiusM} onChange={(e) => setDraft({ ...draft, radiusM: e.target.value })} /></label>
            <SiteMapPicker
              lat={draft.lat}
              lng={draft.lng}
              radiusM={draft.radiusM}
              onChange={({ lat, lng }) => setDraft({ ...draft, lat, lng })}
            />
            <label>Indoor / outdoor
              <select value={draft.indoorOutdoor} onChange={(e) => setDraft({ ...draft, indoorOutdoor: e.target.value })}>
                <option value="outdoor">Outdoor</option>
                <option value="indoor">Indoor</option>
              </select>
            </label>
            <label>Supervisor<input value={draft.supervisorName} onChange={(e) => setDraft({ ...draft, supervisorName: e.target.value })} /></label>
            <label>Induction note<input value={draft.inductionNote} onChange={(e) => setDraft({ ...draft, inductionNote: e.target.value })} /></label>
          </div>
          <div className="form-actions"><button className="button" type="submit">Save site</button></div>
        </form>
      ) : null}
      <div className="queue">
        {rows.map((row) => (
          <article className="queue-card" key={row.id}>
            <div className="queue-head">
              <div>
                <strong><Link to={`/hr/sites/${row.id}`}>{row.name}</Link></strong>
                <p>{row.clientName} · {row.address || 'No address'} · {row.radiusM}m · {row.indoorOutdoor}</p>
                <p>{row.lat != null && row.lng != null ? 'Map pin set' : 'No map pin yet'}</p>
              </div>
              {user.caps.siteWrite ? (
                <div className="row-actions">
                  <IconButton to={`/hr/sites/${row.id}`} name="edit" label={`Edit ${row.name}`} />
                  <IconButton name="trash" tone="danger" label={`Delete ${row.name}`} onClick={async () => {
                    if (!window.confirm(`Delete ${row.name}?`)) return;
                    try {
                      await api.deleteSite(row.id);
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
      {!rows.length ? <p className="empty-card">No sites yet.</p> : null}
    </section>
  );
}
