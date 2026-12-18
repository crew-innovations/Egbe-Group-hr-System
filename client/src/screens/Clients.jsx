import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';
import { Notice } from '../toast';

const blank = {
  legalName: '', tradeLicence: '', tradeLicenceExpiry: '', trn: '', registeredAddress: '', billingAddress: '',
  ownerName: '', ownerIdRef: '', contactPerson: '', contactPhone: '',
  sector: '', accountManager: '', paymentTerms: '', creditLimit: '', invoiceEmail: '', poRequired: false,
  status: 'prospect', complianceStatus: 'docs_pending', internal: false,
};

function complianceLabel(status) {
  return String(status || 'docs_pending').replace(/_/g, ' ');
}

export function Clients() {
  const { user } = useAuth();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'all';
  const search = params.get('search') || '';
  const creating = params.get('new') === '1';
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState(blank);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.clients().then((data) => setRows(data.clients || [])).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.clientRead) load();
  }, [user.caps.clientRead]);

  const counts = useMemo(() => {
    const base = { all: rows.length, active: 0, prospect: 0, on_hold: 0, credit_stop: 0, verified: 0, pending: 0 };
    for (const row of rows) {
      if (base[row.status] != null) base[row.status] += 1;
      if (row.complianceStatus === 'verified') base.verified += 1;
      else base.pending += 1;
    }
    return base;
  }, [rows]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (tab !== 'all' && tab !== 'verified' && tab !== 'pending' && row.status !== tab) return false;
      if (tab === 'verified' && row.complianceStatus !== 'verified') return false;
      if (tab === 'pending' && row.complianceStatus === 'verified') return false;
      if (!q) return true;
      return [row.legalName, row.sector, row.contactPerson, row.accountManager, row.trn]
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
    try {
      await api.createClient(draft);
      setDraft(blank);
      setParam('new', '');
      setMessage('Client saved.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <ListShell
      eyebrow={t('nav.group.clients')}
      title={t('clients.title')}
      lede="Companies you supply — KYC, compliance, and account status."
      primary={user.caps.clientWrite ? <button className="button" type="button" onClick={() => setParam('new', '1')}>{t('Add client')}</button> : null}
      secondary={<button className="button button-quiet" type="button" onClick={() => {
        const lines = [['Legal name', 'Status', 'Compliance', 'Sector', 'Contact', 'Manager'], ...visible.map((r) => [
          r.legalName, r.status, r.complianceStatus, r.sector || '', r.contactPerson || '', r.accountManager || '',
        ])];
        const csv = lines.map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'egbe-clients.csv'; a.click(); URL.revokeObjectURL(url);
      }}>{t('Export')}</button>}
      stats={[
        { key: 'all', label: t('All clients'), value: counts.all, tone: 'green', icon: 'C' },
        { key: 'active', label: t('Active'), value: counts.active, to: '/hr/clients?tab=active', tone: 'gold', icon: 'A' },
        { key: 'verified', label: t('KYC verified'), value: counts.verified, to: '/hr/clients?tab=verified', tone: 'green', icon: '✓' },
        { key: 'pending', label: t('Docs pending'), value: counts.pending, to: '/hr/clients?tab=pending', tone: counts.pending > 0 ? 'amber' : 'green', icon: '!' },
      ]}
      tabs={[
        { value: 'all', label: t('All'), count: counts.all },
        { value: 'active', label: t('Active'), count: counts.active },
        { value: 'prospect', label: t('Prospect'), count: counts.prospect },
        { value: 'on_hold', label: t('On hold'), count: counts.on_hold },
        { value: 'credit_stop', label: t('Credit stop'), count: counts.credit_stop },
        { value: 'verified', label: t('Verified'), count: counts.verified },
        { value: 'pending', label: t('Pending KYC'), count: counts.pending },
      ]}
      tab={tab}
      onTab={(value) => setParam('tab', value === 'all' ? '' : value)}
      toolbar={(
        <label>{t('Search')}
          <input value={search} placeholder={t('Name, sector, contact')} onChange={(e) => setParam('search', e.target.value)} />
        </label>
      )}
    >
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />

      {creating && user.caps.clientWrite ? (
        <form className="section-card" style={{ marginTop: '1rem' }} onSubmit={create}>
          <div className="section-card-head">
            <h3>{t('Add client')}</h3>
            <button className="button button-quiet" type="button" onClick={() => setParam('new', '')}>{t('Cancel')}</button>
          </div>
          <div className="grid">
            <label>{t('Legal name')}<input required value={draft.legalName} onChange={(e) => setDraft({ ...draft, legalName: e.target.value })} /></label>
            <label>Commercial status
              <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                <option value="prospect">{t('Prospect')}</option>
                <option value="active">{t('Active')}</option>
                <option value="on_hold">{t('On hold')}</option>
                <option value="credit_stop">{t('Credit stop')}</option>
              </select>
            </label>
            <label>{t('Owner / signatory')}<input value={draft.ownerName} onChange={(e) => setDraft({ ...draft, ownerName: e.target.value })} /></label>
            <label>{t('Owner ID / passport')}<input value={draft.ownerIdRef} onChange={(e) => setDraft({ ...draft, ownerIdRef: e.target.value })} /></label>
            <label>{t('Contact person')}<input value={draft.contactPerson} onChange={(e) => setDraft({ ...draft, contactPerson: e.target.value })} /></label>
            <label>{t('Contact phone')}<input value={draft.contactPhone} onChange={(e) => setDraft({ ...draft, contactPhone: e.target.value })} /></label>
            <label>{t('Trade licence')}<input value={draft.tradeLicence} onChange={(e) => setDraft({ ...draft, tradeLicence: e.target.value })} /></label>
            <label>{t('Licence expiry')}<input type="date" value={draft.tradeLicenceExpiry} onChange={(e) => setDraft({ ...draft, tradeLicenceExpiry: e.target.value })} /></label>
            <label>{t('TRN')}<input value={draft.trn} onChange={(e) => setDraft({ ...draft, trn: e.target.value })} /></label>
            <label>{t('Sector')}<input value={draft.sector} onChange={(e) => setDraft({ ...draft, sector: e.target.value })} /></label>
            <label>{t('Registered address')}<input value={draft.registeredAddress} onChange={(e) => setDraft({ ...draft, registeredAddress: e.target.value })} /></label>
            <label>{t('Billing address')}<input value={draft.billingAddress} onChange={(e) => setDraft({ ...draft, billingAddress: e.target.value })} placeholder={t('Defaults to registered')} /></label>
            <label>{t('Account manager')}<input value={draft.accountManager} onChange={(e) => setDraft({ ...draft, accountManager: e.target.value })} /></label>
            <label>{t('Payment terms')}<input value={draft.paymentTerms} onChange={(e) => setDraft({ ...draft, paymentTerms: e.target.value })} /></label>
            <label>{t('Credit limit')}<input value={draft.creditLimit} onChange={(e) => setDraft({ ...draft, creditLimit: e.target.value })} /></label>
            <label>{t('Invoice email')}<input type="email" value={draft.invoiceEmail} onChange={(e) => setDraft({ ...draft, invoiceEmail: e.target.value })} /></label>
            <label className="check"><input type="checkbox" checked={draft.poRequired} onChange={(e) => setDraft({ ...draft, poRequired: e.target.checked })} /> PO required</label>
            <label className="check"><input type="checkbox" checked={draft.internal} onChange={(e) => setDraft({ ...draft, internal: e.target.checked })} /> Internal EGBE client</label>
          </div>
          <div className="form-actions"><button className="button" type="submit">{t('Save client')}</button></div>
        </form>
      ) : null}

      {visible.length === 0 ? <div className="empty-card">No clients in this view.</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Client')}</th>
                <th>{t('Status')}</th>
                <th>{t('Compliance')}</th>
                <th>{t('Sector')}</th>
                <th>{t('Contact')}</th>
                <th>{t('Manager')}</th>
                {user.caps.clientWrite ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link to={`/hr/clients/${row.id}`}><strong>{row.legalName}</strong></Link>
                    {row.internal ? <div className="hint">{t('Internal')}</div> : null}
                  </td>
                  <td><span className="pill">{String(row.status || '').replace(/_/g, ' ')}</span></td>
                  <td>
                    <span className={row.complianceStatus === 'verified' ? 'pill' : 'pill pill-warn'}>
                      {complianceLabel(row.complianceStatus)}
                    </span>
                  </td>
                  <td>{row.sector || '—'}</td>
                  <td>
                    {row.contactPerson || '—'}
                    {row.contactPhone ? <div className="hint">{row.contactPhone}</div> : null}
                  </td>
                  <td>{row.accountManager || '—'}</td>
                  {user.caps.clientWrite ? (
                    <td>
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
