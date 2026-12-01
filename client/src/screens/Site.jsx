import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';
import { SiteMapPicker } from './SiteMapPicker';

export function Site() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [site, setSite] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    api.site(id).then(setSite).catch((err) => setError(err.message));
  }, [id]);

  if (error && !site) return <p className="page banner banner-bad">{error}</p>;
  if (!site) return <p className="page">Opening the site…</p>;

  async function save(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (site.lat == null || site.lng == null || site.lat === '' || site.lng === '') {
      setError('Click the map to set the exact site location.');
      return;
    }
    try {
      setSite(await api.updateSite(site.id, {
        ...site,
        lat: Number(site.lat),
        lng: Number(site.lng),
        radiusM: Number(site.radiusM) || 150,
      }));
      setMessage('Saved.');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/sites">Sites</Link> · <Link to={`/hr/clients/${site.clientId}`}>{site.clientName}</Link></p>
      <h1>{site.name}</h1>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <form className="panel form-card" onSubmit={save} style={{ maxWidth: '40rem' }}>
        <div className="field-stack">
          <label>Name<input disabled={!user.caps.siteWrite} value={site.name} onChange={(e) => setSite({ ...site, name: e.target.value })} /></label>
          <label>Address<input disabled={!user.caps.siteWrite} value={site.address} onChange={(e) => setSite({ ...site, address: e.target.value })} /></label>
          <label>Fence radius (metres)<input type="number" disabled={!user.caps.siteWrite} value={site.radiusM} onChange={(e) => setSite({ ...site, radiusM: e.target.value })} /></label>
          <SiteMapPicker
            lat={site.lat}
            lng={site.lng}
            radiusM={site.radiusM}
            disabled={!user.caps.siteWrite}
            onChange={({ lat, lng }) => setSite({ ...site, lat, lng })}
          />
          <label>Indoor / outdoor
            <select disabled={!user.caps.siteWrite} value={site.indoorOutdoor} onChange={(e) => setSite({ ...site, indoorOutdoor: e.target.value })}>
              <option value="outdoor">Outdoor</option>
              <option value="indoor">Indoor</option>
            </select>
          </label>
          <label>Supervisor<input disabled={!user.caps.siteWrite} value={site.supervisorName} onChange={(e) => setSite({ ...site, supervisorName: e.target.value })} /></label>
          <label>Induction note<input disabled={!user.caps.siteWrite} value={site.inductionNote} onChange={(e) => setSite({ ...site, inductionNote: e.target.value })} /></label>
        </div>
        {user.caps.siteWrite ? (
          <div className="form-actions">
            <button className="button" type="submit">Save</button>
            <IconButton name="trash" tone="danger" label="Delete site" onClick={async () => {
              if (!window.confirm(`Delete ${site.name}?`)) return;
              try {
                await api.deleteSite(site.id);
                navigate('/hr/sites');
              } catch (err) {
                setError(err.message);
              }
            }} />
          </div>
        ) : null}
      </form>
      {user.caps.roster ? <p><Link to={`/hr/roster?site=${site.id}`}>Open roster for this site</Link></p> : null}
    </section>
  );
}
