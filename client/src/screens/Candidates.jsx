import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';
import { Notice } from '../toast';

function isToday(value) {
  if (!value) return false;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

function receivedLabel(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return '1 day ago';
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)} week${days >= 14 ? 's' : ''} ago`;
  return d.toLocaleDateString('en-GB');
}

const CLIENT_STATUS_TONE = {
  awaiting_review: 'pill pill-wait',
  viewed: 'pill pill-wait',
  shortlisted: 'pill pill-blue',
  interview_requested: 'pill pill-blue',
  interview_scheduled: 'pill pill-blue',
  interview_completed: 'pill pill-blue',
  on_hold: 'pill pill-warn',
  selected: 'pill pill-ok',
  rejected: 'pill pill-bad',
  not_selected: 'pill pill-bad',
};

function clientStatusText(value) {
  const text = String(value || 'awaiting_review').replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const AUTO_SYNC_MS = 2 * 60 * 1000;

export function Candidates() {
  const { user } = useAuth();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || 'all';
  const search = params.get('search') || '';
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [selected, setSelected] = useState({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const [hireType, setHireType] = useState('transfer');
  const [relationship, setRelationship] = useState('supplied');

  function load() {
    api.candidates('').then((data) => setRows(data.candidates || [])).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.candidateRead) return;
    load();
  }, [user.caps.candidateRead]);

  // Website applications arrive on their own: check when the screen opens and every
  // couple of minutes while it stays open (the server also polls in the background).
  useEffect(() => {
    if (!user.caps.candidateRead || !user.caps.candidateWrite) return undefined;
    let alive = true;
    const run = async () => {
      setSyncing(true);
      try {
        const result = await api.syncCandidates();
        if (!alive) return;
        if (result.configured === false) return;
        const changed = (result.imported || 0) + (result.updated || 0) + (result.removed || 0) + (result.unlinked || 0);
        if (changed) load();
        if (result.errors?.length && !result.cached) setError(result.errors.slice(0, 3).join(' · '));
      } catch {
        /* background check — the list still shows what is stored */
      } finally {
        if (alive) setSyncing(false);
      }
    };
    run();
    const timer = window.setInterval(run, AUTO_SYNC_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [user.caps.candidateRead, user.caps.candidateWrite]);

  const counts = useMemo(() => {
    const base = {
      all: rows.length, new: 0, screening: 0, interview: 0, offer: 0, hold: 0, placed: 0, rejected: 0, today: 0, shared: 0,
    };
    for (const row of rows) {
      if (base[row.status] != null) base[row.status] += 1;
      if (row.clientShare) base.shared += 1;
      if (isToday(row.createdAt || row.receivedAt || row.created_at)) base.today += 1;
    }
    return base;
  }, [rows]);

  const selectedIds = useMemo(
    () => Object.entries(selected).filter(([, on]) => on).map(([id]) => Number(id)),
    [selected],
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (status === 'shared') {
        if (!row.clientShare) return false;
      } else if (status !== 'all' && row.status !== status) return false;
      if (!q) return true;
      return [row.name, row.phone, row.email, row.reference, row.trade, row.vacancyTitle,
        row.clientShare?.clientName, row.clientShare?.requestReference]
        .filter(Boolean)
        .some((part) => String(part).toLowerCase().includes(q));
    });
  }, [rows, search, status]);

  if (!user.caps.candidateRead) return <p className="page">You do not have access to this screen.</p>;

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value && value !== 'all') next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  async function bulkHire() {
    if (!selectedIds.length) return;
    setBulkBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.convertCandidatesBulk({
        ids: selectedIds,
        relationship,
        hireType,
      });
      setMessage(`Hired ${result.created?.length || 0}. Skipped ${result.skipped?.length || 0}.`);
      setSelected({});
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBulkBusy(false);
    }
  }

  function exportCsv() {
    const lines = [
      ['Reference', 'Name', 'Phone', 'Trade', 'Vacancy', 'Status', 'Source', 'Client', 'Request', 'Client status'],
      ...visible.map((row) => [
        row.reference, row.name, row.phone || '', row.trade || '', row.vacancyTitle || '', row.status, row.wpId ? 'Website' : 'Manual',
        row.clientShare?.clientName || '', row.clientShare?.requestReference || '',
        row.clientShare ? clientStatusText(row.clientShare.clientStatus) : '',
      ]),
    ];
    const csv = lines.map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'egbe-candidates.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <ListShell
        eyebrow={t('nav.group.people')}
        title={t('candidates.title')}
        lede={t('candidates.lede')}
        secondary={<button className="button button-quiet" type="button" onClick={exportCsv}>{t('Export')}</button>}
        primary={user.caps.candidateWrite ? (
          <span className="sync-status" aria-live="polite">
            <span className={syncing ? 'sync-dot is-busy' : 'sync-dot'} aria-hidden="true" />
            {syncing ? t('Checking website…') : t('Website applications update automatically')}
          </span>
        ) : null}
        stats={[
          { key: 'today', label: t('New today'), value: counts.today, hint: t('Received today'), tone: 'gold', icon: '✦' },
          { key: 'new', label: t('New / open'), value: counts.new, hint: t('Waiting to be read'), to: '/hr/candidates?status=new', tone: counts.new ? 'bad' : 'green', icon: 'N' },
          { key: 'screening', label: t('Screening'), value: counts.screening, to: '/hr/candidates?status=screening', tone: 'green', icon: 'S' },
          { key: 'placed', label: t('Placed'), value: counts.placed, to: '/hr/candidates?status=placed', tone: 'green', icon: '✓' },
        ]}
        tabs={[
          { value: 'new', label: t('Applied'), count: counts.new },
          { value: 'screening', label: t('Screened'), count: counts.screening },
          { value: 'interview', label: t('Interview'), count: counts.interview },
          { value: 'offer', label: t('Offer'), count: counts.offer },
          { value: 'hold', label: t('On hold'), count: counts.hold },
          { value: 'placed', label: t('Hired'), count: counts.placed },
          { value: 'rejected', label: t('Rejected'), count: counts.rejected },
          { value: 'shared', label: t('Sent to clients'), count: counts.shared },
          { value: 'all', label: t('All'), count: counts.all },
        ]}
        tab={status}
        onTab={(value) => setFilter('status', value)}
        toolbar={(
          <label>{t('Search')}
            <input
              value={search}
              placeholder={t('candidates.searchPh')}
              onChange={(event) => setFilter('search', event.target.value)}
            />
          </label>
        )}
      >
        <Notice error={error} onShown={() => setError('')} />
        <Notice success={message} onShown={() => setMessage('')} />
        {user.caps.candidateWrite && selectedIds.length ? (
          <div className="actions" style={{ marginBottom: '0.75rem' }}>
            <span className="hint">{selectedIds.length} selected</span>
            <label>Relationship
              <select value={relationship} onChange={(e) => setRelationship(e.target.value)}>
                <option value="supplied">{t('Supplied')}</option>
                <option value="own">{t('Own')}</option>
              </select>
            </label>
            <label>Hire type
              <select value={hireType} onChange={(e) => setHireType(e.target.value)}>
                <option value="transfer">{t('Transfer')}</option>
                <option value="overseas">{t('Overseas')}</option>
                <option value="partTime">{t('Part-time')}</option>
                <option value="office">{t('Office')}</option>
              </select>
            </label>
            <button className="button" type="button" disabled={bulkBusy} onClick={bulkHire}>
              {bulkBusy ? 'Hiring…' : 'Bulk hire'}
            </button>
          </div>
        ) : null}
        {visible.length === 0 ? <div className="empty-card">No candidates match this view.</div> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {user.caps.candidateWrite ? <th /> : null}
                  <th>{t('Name')}</th>
                  <th>{t('Trade')}</th>
                  <th>{t('Source')}</th>
                  <th>{t('Stage')}</th>
                  <th>{t('Vacancy')}</th>
                  <th>{t('Client')}</th>
                  <th>{t('Received')}</th>
                  {user.caps.candidateWrite ? <th></th> : null}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    {user.caps.candidateWrite ? (
                      <td>
                        <input
                          type="checkbox"
                          checked={Boolean(selected[row.id])}
                          disabled={row.status === 'placed'}
                          onChange={(event) => setSelected((current) => ({ ...current, [row.id]: event.target.checked }))}
                        />
                      </td>
                    ) : null}
                    <td>
                      <Link to={`/hr/candidates/${row.id}`}><strong>{row.name}</strong></Link>
                      <div className="hint">{row.phone || row.email || row.reference}</div>
                      {row.whatsappUrl ? (
                        <div className="hint"><a href={row.whatsappUrl} target="_blank" rel="noreferrer">{t('WhatsApp')}</a></div>
                      ) : null}
                    </td>
                    <td>{row.trade || '—'}</td>
                    <td>{row.wpId ? <span className="pill">{t('Website')}</span> : <span className="pill">{t('Manual')}</span>}</td>
                    <td><span className={row.status === 'rejected' ? 'pill pill-bad' : row.status === 'new' ? 'pill pill-warn' : 'pill'}>{statusLabel(t, row.status)}</span></td>
                    <td>{row.vacancyTitle || '—'}</td>
                    <td>
                      {row.clientShare ? (
                        <>
                          <span className={CLIENT_STATUS_TONE[row.clientShare.clientStatus] || 'pill'}>
                            {t(clientStatusText(row.clientShare.clientStatus))}
                          </span>
                          <div className="hint">
                            {row.clientShare.requestId ? (
                              <Link to={`/hr/recruitment/requests/${row.clientShare.requestId}`}>
                                {row.clientShare.clientName || t('Client')} · {row.clientShare.requestReference}
                              </Link>
                            ) : (row.clientShare.clientName || '—')}
                            {row.clientShare.count > 1 ? ` · +${row.clientShare.count - 1}` : ''}
                          </div>
                        </>
                      ) : <span className="hint">—</span>}
                    </td>
                    <td>{receivedLabel(row.createdAt || row.receivedAt || row.created_at)}</td>
                    {user.caps.candidateWrite ? (
                      <td>
                        <div className="row-actions">
                          <IconButton to={`/hr/candidates/${row.id}`} name="edit" label={`Edit ${row.name}`} />
                          <IconButton name="trash" tone="danger" label={`Delete ${row.name}`} onClick={async () => {
                            if (!window.confirm(`Delete ${row.name}?`)) return;
                            try {
                              await api.deleteCandidate(row.id);
                              setRows((current) => current.filter((item) => item.id !== row.id));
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
    </>
  );
}
