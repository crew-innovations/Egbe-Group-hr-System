import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';
import { SiteMapPicker } from './SiteMapPicker';
import { Notice } from '../toast';

const blank = {
  clientId: '', name: '', address: '', lat: null, lng: null, radiusM: 150,
  indoorOutdoor: 'outdoor', inductionNote: '', supervisorName: '', outsideFence: 'block',
};

export function Sites() {
  const { user } = useAuth();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const clientId = params.get('clientId') || '';
  const tab = params.get('tab') || 'all';
  const creating = params.get('new') === '1';
  const search = params.get('search') || '';
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [draft, setDraft] = useState({ ...blank, clientId });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.sites(clientId ? { clientId } : {}).then((data) => setRows(data.sites || [])).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.clientRead) return;
    load();
    api.clients().then((data) => setClients(data.clients || [])).catch(() => {});
  }, [user.caps.clientRead, clientId]);

  useEffect(() => {
    setDraft((current) => ({ ...current, clientId: clientId || current.clientId }));
  }, [clientId]);

  const counts = useMemo(() => ({
    all: rows.length,
    pinned: rows.filter((r) => r.lat != null && r.lng != null).length,
    outdoor: rows.filter((r) => r.indoorOutdoor === 'outdoor').length,
    indoor: rows.filter((r) => r.indoorOutdoor === 'indoor').length,
  }), [rows]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (tab === 'pinned' && (row.lat == null || row.lng == null)) return false;
      if (tab === 'missing' && row.lat != null && row.lng != null) return false;
      if (tab === 'outdoor' && row.indoorOutdoor !== 'outdoor') return false;
      if (tab === 'indoor' && row.indoorOutdoor !== 'indoor') return false;
      if (!q) return true;
      return [row.name, row.clientName, row.address, row.supervisorName]
        .filter(Boolean)
        .some((part) => String(part).toLowerCase().includes(q));
    });
  }, [rows, search, tab]);

  if (!user.caps.clientRead) return <p className="page">You do not have access to this screen.</p>;

  function setParam(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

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
      setParam('new', '');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <ListShell
      eyebrow={t('nav.group.clients')}
      title={t('sites.title')}
      lede="Work locations and GPS fences — like a service catalogue for where people can clock in."
      secondary={<button className="button button-quiet" type="button" onClick={() => {
        const lines = [['Name', 'Client', 'Address', 'Radius', 'Type', 'Map'], ...visible.map((r) => [r.name, r.clientName, r.address || '', r.radiusM, r.indoorOutdoor, r.lat != null ? 'Yes' : 'No'])];
        const csv = lines.map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'egbe-sites.csv'; a.click(); URL.revokeObjectURL(url);
      }}>{t('Export')}</button>}
      primary={user.caps.siteWrite ? <button className="button" type="button" onClick={() => setParam('new', '1')}>{t('Add site')}</button> : null}
      stats={[
        { key: 'all', label: t('All sites'), value: counts.all, tone: 'green', icon: 'S' },
        { key: 'pin', label: t('Map pin set'), value: counts.pinned, hint: `${Math.round((counts.pinned / Math.max(1, counts.all)) * 100)}% ready`, tone: 'gold', icon: '📍' },
        { key: 'out', label: t('Outdoor'), value: counts.outdoor, to: '/hr/sites?tab=outdoor', tone: 'green', icon: 'O' },
        { key: 'in', label: t('Indoor'), value: counts.indoor, to: '/hr/sites?tab=indoor', tone: 'green', icon: 'I' },
      ]}
      tabs={[
        { value: 'all', label: t('All'), count: counts.all },
        { value: 'pinned', label: t('Ready'), count: counts.pinned },
        { value: 'missing', label: t('No map pin'), count: counts.all - counts.pinned },
        { value: 'outdoor', label: t('Outdoor'), count: counts.outdoor },
        { value: 'indoor', label: t('Indoor'), count: counts.indoor },
      ]}
      tab={tab}
      onTab={(value) => setParam('tab', value === 'all' ? '' : value)}
      toolbar={(
        <>
          <label>{t('Search')}
            <input value={search} placeholder={t('Site, client, address')} onChange={(e) => setParam('search', e.target.value)} />
          </label>
          <label>Client
            <select value={clientId} onChange={(e) => setParam('clientId', e.target.value)}>
              <option value="">{t('All clients')}</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.legalName}</option>)}
            </select>
          </label>
        </>
      )}
    >
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />

      {creating && user.caps.siteWrite ? (
        <form className="section-card site-form" style={{ marginTop: '1rem' }} onSubmit={create}>
          <div className="section-card-head">
            <h3>{t('Add site')}</h3>
            <button className="button button-quiet" type="button" onClick={() => setParam('new', '')}>{t('Cancel')}</button>
          </div>
          <div className="site-form-fields">
            <label>Client
              <select required value={draft.clientId} onChange={(e) => setDraft({ ...draft, clientId: e.target.value })}>
                <option value="">—</option>
                {clients.map((client) => <option key={client.id} value={client.id}>{client.legalName}</option>)}
              </select>
            </label>
            <label>{t('Name')}<input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label>{t('Address')}<input value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} /></label>
            <label>Fence radius (metres)<input type="number" min="1" value={draft.radiusM} onChange={(e) => setDraft({ ...draft, radiusM: e.target.value })} /></label>
            <label>Indoor / outdoor
              <select value={draft.indoorOutdoor} onChange={(e) => setDraft({ ...draft, indoorOutdoor: e.target.value })}>
                <option value="outdoor">{t('Outdoor')}</option>
                <option value="indoor">{t('Indoor')}</option>
              </select>
            </label>
            <label>{t('Supervisor')}<input value={draft.supervisorName} onChange={(e) => setDraft({ ...draft, supervisorName: e.target.value })} /></label>
            <label>{t('Induction note')}<input value={draft.inductionNote} onChange={(e) => setDraft({ ...draft, inductionNote: e.target.value })} /></label>
          </div>
          <SiteMapPicker
            lat={draft.lat}
            lng={draft.lng}
            radiusM={draft.radiusM}
            onChange={({ lat, lng }) => setDraft({ ...draft, lat, lng })}
          />
          <div className="form-actions"><button className="button" type="submit">{t('Save site')}</button></div>
        </form>
      ) : null}

      {visible.length === 0 ? <div className="empty-card">No sites yet.</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Name')}</th>
                <th>{t('Client')}</th>
                <th>{t('Type')}</th>
                <th>{t('Fence')}</th>
                <th>{t('Ready?')}</th>
                <th>{t('Supervisor')}</th>
                {user.caps.siteWrite ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link to={`/hr/sites/${row.id}`}><strong>{row.name}</strong></Link>
                    <div className="hint">{row.address || 'No address'}</div>
                  </td>
                  <td>{row.clientName}</td>
                  <td><span className="pill">{row.indoorOutdoor}</span></td>
                  <td>{row.radiusM}m</td>
                  <td>
                    {row.lat != null && row.lng != null
                      ? <span className="pill">{t('Ready')}</span>
                      : <span className="pill pill-warn">{t('No map pin')}</span>}
                  </td>
                  <td>{row.supervisorName || '—'}</td>
                  {user.caps.siteWrite ? (
                    <td>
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
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}
