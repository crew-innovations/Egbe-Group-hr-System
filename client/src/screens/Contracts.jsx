import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';
import { Notice } from '../toast';

const types = [
  { value: 'hourly', label: 'Hourly manpower' },
  { value: 'fixed_monthly', label: 'Fixed monthly' },
  { value: 'project', label: 'Project' },
  { value: 'recruitment', label: 'Recruitment fee' },
  { value: 'pro_fee', label: 'PRO fee' },
];

const blank = {
  clientId: '', type: 'hourly', status: 'draft', startDate: '', endDate: '', durationDays: '',
  headcount: '', timesheetApproval: false, monthlyValue: '', workLocationNote: '',
};

export function Contracts() {
  const { user } = useAuth();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const presetClient = params.get('clientId') || '';
  const tab = params.get('tab') || 'all';
  const search = params.get('search') || '';
  const creating = params.get('new') === '1';
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [draft, setDraft] = useState({ ...blank, clientId: presetClient });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.contracts().then((data) => setRows(data.contracts || [])).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.clientRead) return;
    load();
    api.clients().then((data) => setClients(data.clients || [])).catch(() => {});
  }, [user.caps.clientRead]);

  useEffect(() => {
    if (presetClient) setDraft((current) => ({ ...current, clientId: presetClient }));
  }, [presetClient]);

  const scoped = useMemo(
    () => (presetClient ? rows.filter((row) => String(row.clientId) === String(presetClient)) : rows),
    [rows, presetClient],
  );

  const counts = useMemo(() => {
    const base = { all: scoped.length, draft: 0, active: 0, expired: 0, terminated: 0 };
    for (const row of scoped) {
      const status = row.status || 'draft';
      if (base[status] != null) base[status] += 1;
    }
    return base;
  }, [scoped]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scoped.filter((row) => {
      if (tab !== 'all' && (row.status || 'draft') !== tab) return false;
      if (!q) return true;
      return [row.reference, row.clientName, row.type, row.workLocationNote]
        .filter(Boolean)
        .some((part) => String(part).toLowerCase().includes(q));
    });
  }, [scoped, search, tab]);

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
    try {
      const selected = clients.find((client) => String(client.id) === String(draft.clientId));
      await api.createContract({
        ...draft,
        clientId: Number(draft.clientId),
        headcount: Number(draft.headcount || 0),
        durationDays: Number(draft.durationDays || 0),
        complianceOverride: user.role === 'administrator'
          && draft.status === 'active'
          && selected?.complianceStatus !== 'verified',
      });
      setDraft({ ...blank, clientId: draft.clientId });
      setParam('new', '');
      setMessage('Contract saved.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <ListShell
      eyebrow={t('nav.group.clients')}
      title={t('contracts.title')}
      lede="Supply terms, headcount, and rate cards. Active contracts need a verified client."
      primary={user.caps.contractWrite ? <button className="button" type="button" onClick={() => setParam('new', '1')}>{t('Add contract')}</button> : null}
      secondary={<button className="button button-quiet" type="button" onClick={() => {
        const lines = [['Reference', 'Client', 'Type', 'Status', 'Headcount', 'Start', 'End'], ...visible.map((r) => [
          r.reference || '', r.clientName || '', r.type, r.status, r.headcount || '', r.startDate || '', r.endDate || '',
        ])];
        const csv = lines.map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'egbe-contracts.csv'; a.click(); URL.revokeObjectURL(url);
      }}>{t('Export')}</button>}
      stats={[
        { key: 'all', label: t('All contracts'), value: counts.all, tone: 'green', icon: '📄' },
        { key: 'active', label: t('Active'), value: counts.active, to: `/hr/contracts?tab=active${presetClient ? `&clientId=${presetClient}` : ''}`, tone: 'gold', icon: 'A' },
        { key: 'draft', label: t('Draft'), value: counts.draft, to: `/hr/contracts?tab=draft${presetClient ? `&clientId=${presetClient}` : ''}`, tone: 'green', icon: 'D' },
        { key: 'expired', label: t('Expired'), value: counts.expired, to: `/hr/contracts?tab=expired${presetClient ? `&clientId=${presetClient}` : ''}`, tone: counts.expired > 0 ? 'amber' : 'green', icon: 'E' },
      ]}
      tabs={[
        { value: 'all', label: t('All'), count: counts.all },
        { value: 'active', label: t('Active'), count: counts.active },
        { value: 'draft', label: t('Draft'), count: counts.draft },
        { value: 'expired', label: t('Expired'), count: counts.expired },
        { value: 'terminated', label: t('Terminated'), count: counts.terminated },
      ]}
      tab={tab}
      onTab={(value) => setParam('tab', value === 'all' ? '' : value)}
      toolbar={(
        <>
          <label>{t('Search')}
            <input value={search} placeholder="Reference, client, type" onChange={(e) => setParam('search', e.target.value)} />
          </label>
          <label>Client
            <select value={presetClient} onChange={(e) => setParam('clientId', e.target.value)}>
              <option value="">{t('All clients')}</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.legalName}</option>)}
            </select>
          </label>
        </>
      )}
    >
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />

      {creating && user.caps.contractWrite ? (
        <form className="section-card" style={{ marginTop: '1rem' }} onSubmit={create}>
          <div className="section-card-head">
            <h3>{t('Add contract')}</h3>
            <button className="button button-quiet" type="button" onClick={() => setParam('new', '')}>{t('Cancel')}</button>
          </div>
          <div className="grid">
            <label>Client
              <select required value={draft.clientId} onChange={(e) => setDraft({ ...draft, clientId: e.target.value })}>
                <option value="">—</option>
                {clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.legalName}
                    {client.complianceStatus !== 'verified' ? ` (${String(client.complianceStatus || '').replace(/_/g, ' ')})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>Type
              <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                {types.map((type) => <option key={type.value} value={type.value}>{t(type.label)}</option>)}
              </select>
            </label>
            <label>Status
              <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                <option value="draft">{t('Draft')}</option>
                <option value="active">{t('Active')}</option>
                <option value="expired">{t('Expired')}</option>
                <option value="terminated">{t('Terminated')}</option>
              </select>
            </label>
            <label>{t('Start')}<input type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} /></label>
            <label>Duration (days)<input type="number" min="0" value={draft.durationDays} onChange={(e) => setDraft({ ...draft, durationDays: e.target.value })} /></label>
            <label>{t('End')}<input type="date" value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} /></label>
            <label>{t('Headcount')}<input type="number" min="0" value={draft.headcount} onChange={(e) => setDraft({ ...draft, headcount: e.target.value })} /></label>
            <label>{t('Monthly value')}<input value={draft.monthlyValue} onChange={(e) => setDraft({ ...draft, monthlyValue: e.target.value })} /></label>
            <label>{t('Work location note')}<input value={draft.workLocationNote} onChange={(e) => setDraft({ ...draft, workLocationNote: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={draft.timesheetApproval} onChange={(e) => setDraft({ ...draft, timesheetApproval: e.target.checked })} /> Client must approve timesheets</label>
          </div>
          <div className="form-actions"><button className="button" type="submit">{t('Save contract')}</button></div>
        </form>
      ) : null}

      {visible.length === 0 ? <div className="empty-card">No contracts in this view.</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Reference')}</th>
                <th>{t('Client')}</th>
                <th>{t('Type')}</th>
                <th>{t('Status')}</th>
                <th>{t('Headcount')}</th>
                <th>{t('Dates')}</th>
                {user.caps.contractWrite ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td><Link to={`/hr/contracts/${row.id}`}><strong>{row.reference || `Contract ${row.id}`}</strong></Link></td>
                  <td>{row.clientName}</td>
                  <td>{String(row.type || '').replace(/_/g, ' ')}</td>
                  <td><span className={row.status === 'active' ? 'pill' : 'pill pill-warn'}>{row.status || 'draft'}</span></td>
                  <td>{row.headcount || '—'}</td>
                  <td>{row.startDate || '—'} → {row.endDate || '—'}</td>
                  {user.caps.contractWrite ? (
                    <td>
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
