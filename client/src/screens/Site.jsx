import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { IconButton } from '../icons';
import { SiteMapPicker } from './SiteMapPicker';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

export function Site() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const [site, setSite] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    api.site(id).then(setSite).catch((err) => setError(err.message));
  }, [id]);

  if (error && !site) return <p className="page banner banner-bad">{error}</p>;
  if (!site) return <PageSkeleton />;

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
      <div className="page-head">
        <div>
          <p className="eyebrow"><Link to="/hr/sites">{t('Sites')}</Link> · <Link to={`/hr/clients/${site.clientId}`}>{site.clientName}</Link></p>
          <h1>{site.name}</h1>
          <p className="lede">Update the fence pin so workers can only clock inside this site.</p>
        </div>
      </div>
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />
      <form className="panel site-form" onSubmit={save}>
        <div className="site-form-fields">
          <label>{t('Name')}<input disabled={!user.caps.siteWrite} value={site.name} onChange={(e) => setSite({ ...site, name: e.target.value })} /></label>
          <label>{t('Address')}<input disabled={!user.caps.siteWrite} value={site.address} onChange={(e) => setSite({ ...site, address: e.target.value })} /></label>
          <label>Fence radius (metres)<input type="number" disabled={!user.caps.siteWrite} value={site.radiusM} onChange={(e) => setSite({ ...site, radiusM: e.target.value })} /></label>
          <label>Outside fence
            <select disabled={!user.caps.siteWrite} value={site.outsideFence || 'block'} onChange={(e) => setSite({ ...site, outsideFence: e.target.value })}>
              <option value="block">Block sign-in (must be inside)</option>
              <option value="flag">{t('Allow but flag as exception')}</option>
            </select>
          </label>
          <label>Indoor / outdoor
            <select disabled={!user.caps.siteWrite} value={site.indoorOutdoor} onChange={(e) => setSite({ ...site, indoorOutdoor: e.target.value })}>
              <option value="outdoor">{t('Outdoor')}</option>
              <option value="indoor">{t('Indoor')}</option>
            </select>
          </label>
          <label>{t('Supervisor')}<input disabled={!user.caps.siteWrite} value={site.supervisorName} onChange={(e) => setSite({ ...site, supervisorName: e.target.value })} /></label>
          <label>{t('Induction note')}<input disabled={!user.caps.siteWrite} value={site.inductionNote} onChange={(e) => setSite({ ...site, inductionNote: e.target.value })} /></label>
        </div>
        <SiteMapPicker
          lat={site.lat}
          lng={site.lng}
          radiusM={site.radiusM}
          disabled={!user.caps.siteWrite}
          onChange={({ lat, lng }) => setSite({ ...site, lat, lng })}
        />
        {user.caps.siteWrite ? (
          <div className="form-actions">
            <button className="button" type="submit">{t('Save')}</button>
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
      <div className="panel">
        <div className="page-head">
          <div>
            <h2>{t('Workers at this site')}</h2>
            <p className="hint">Current placements plus anyone rostered here today.</p>
          </div>
          {user.caps.roster ? <Link className="button button-quiet" to={`/hr/board?site=${site.id}`}>{t('Open board')}</Link> : null}
        </div>
        {(site.crew || []).length === 0 ? (
          <p className="empty-card">No workers placed or rostered here yet.</p>
        ) : (
          <ul className="plain">
            {site.crew.map((row) => (
              <li key={row.workerId}>
                <Link to={`/hr/workers/${row.workerId}`}><strong>{row.workerName}</strong></Link>
                {row.trade ? ` · ${row.trade}` : ''}
                {' · '}
                <span className="pill">{row.source}</span>
                {row.shift ? ` · today ${row.shift}` : ''}
              </li>
            ))}
          </ul>
        )}
        {site.openShiftsToday ? <p className="hint">{site.openShiftsToday} open shift(s) today without a worker.</p> : null}
      </div>
    </section>
  );
}
