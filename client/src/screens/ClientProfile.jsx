import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, downloadAuthedFile } from '../api';
import { useT } from '../i18n';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { IconButton } from '../icons';
import { PageSkeleton } from './Skeleton';

const docTypes = [
  { value: 'trade_licence', label: 'Trade licence' },
  { value: 'trn_certificate', label: 'TRN certificate' },
  { value: 'trade_name', label: 'Trade name' },
  { value: 'mou', label: 'MOU' },
  { value: 'other', label: 'Other' },
];

const blankDoc = { type: 'trade_licence', number: '', expiry: '', fileName: '', fileData: '' };

function complianceLabel(status) {
  return String(status || 'docs_pending').replace(/_/g, ' ');
}

export function ClientProfile() {
  const { t } = useT();
  const [searchParams] = useSearchParams();
  const [client, setClient] = useState(null);
  const [hiringReady, setHiringReady] = useState(null);
  const [docDraft, setDocDraft] = useState(blankDoc);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('details');
  const hiringIntent = searchParams.get('hiring') === '1';

  function load() {
    return Promise.all([
      api.clientProfile(),
      api.clientHiringReady().catch(() => null),
    ])
      .then(([profile, ready]) => {
        setClient(profile);
        setHiringReady(ready);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  if (error && !client) return <p className="page banner banner-bad">{error}</p>;
  if (!client) return <PageSkeleton />;

  const verified = client.complianceStatus === 'verified';
  const canHire = Boolean(hiringReady?.ready);

  async function save(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const saved = await api.updateClientProfile(client);
      setClient(saved);
      setMessage(t('Saved. EGBE will review updates for compliance.'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function uploadDoc(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const result = await api.uploadClientProfileDocument(docDraft);
      setDocDraft(blankDoc);
      setClient({ ...client, documents: result.documents, complianceStatus: result.complianceStatus });
      setMessage(t('Document uploaded.'));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DetailShell
      crumbs={[{ label: t('Home'), to: '/client' }, { label: t('Company profile') }]}
      title={client.legalName || t('Company profile')}
      subtitle={t('Keep company details and KYC documents up to date for EGBE.')}
      pills={[
        { label: String(client.status || '').replace(/_/g, ' ') },
        { label: complianceLabel(client.complianceStatus), tone: verified ? undefined : 'warn' },
      ]}
      tabs={[
        { value: 'details', label: t('Details') },
        { value: 'documents', label: t('Documents'), count: (client.documents || []).length },
        { value: 'sites', label: t('Sites'), count: (client.sites || []).length },
        { value: 'contracts', label: t('Contracts'), count: (client.contracts || []).length },
        { value: 'operations', label: t('Job orders'), count: (client.jobOrders || []).length },
        { value: 'people', label: t('People'), count: (client.employees || []).filter((row) => row.status === 'current').length },
      ]}
      tab={tab}
      onTab={setTab}
      progress={{
        title: t('Account'),
        steps: [
          { key: 'docs', label: t('KYC documents'), hint: complianceLabel(client.complianceStatus), state: verified ? 'done' : 'current' },
          { key: 'active', label: t('Commercial status'), hint: String(client.status || '').replace(/_/g, ' '), state: client.status === 'active' ? 'done' : 'todo' },
          {
            key: 'supply',
            label: t('Sites & contracts'),
            hint: `${(client.sites || []).length} sites · ${(client.contracts || []).length} contracts`,
            state: (client.sites || []).length || (client.contracts || []).length ? 'done' : 'todo',
          },
          {
            key: 'ops',
            label: t('Operations'),
            hint: `${(client.jobOrders || []).length} job orders · ${(client.employees || []).filter((e) => e.status === 'current').length} on site`,
            state: (client.jobOrders || []).length || (client.employees || []).length ? 'done' : 'todo',
          },
        ],
      }}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {hiringIntent || !canHire ? (
        <p className={`banner ${canHire ? '' : 'banner-bad'}`}>
          {canHire
            ? t('Profile ready. You can submit a hiring request.')
            : t('Complete company details and upload trade licence + TRN certificate before requesting employees. EGBE admin/HR/recruiter can also verify your account.')}
          {' '}
          {canHire ? (
            <Link className="button button-quiet" to="/client/recruitment/requests/new">{t('Request an employee')}</Link>
          ) : null}
        </p>
      ) : null}

      {tab === 'details' ? (
        <SectionCard title={t('Company details')} lede={t('Commercial status, credit, and verification stay with EGBE. You can update company and contact information.')}>
          <form onSubmit={save}>
            <div className="grid">
              <label>{t('Legal name')}<input required value={client.legalName || ''} onChange={(e) => setClient({ ...client, legalName: e.target.value })} /></label>
              <label>{t('Commercial status')}<input disabled value={String(client.status || '').replace(/_/g, ' ')} /></label>
              <label>{t('Compliance')}<input disabled value={complianceLabel(client.complianceStatus)} /></label>
              <label>{t('Owner / signatory')}<input value={client.ownerName || ''} onChange={(e) => setClient({ ...client, ownerName: e.target.value })} /></label>
              <label>{t('Owner ID / passport')}<input value={client.ownerIdRef || ''} onChange={(e) => setClient({ ...client, ownerIdRef: e.target.value })} /></label>
              <label>{t('Contact person')}<input value={client.contactPerson || ''} onChange={(e) => setClient({ ...client, contactPerson: e.target.value })} /></label>
              <label>{t('Contact phone')}<input value={client.contactPhone || ''} onChange={(e) => setClient({ ...client, contactPhone: e.target.value })} /></label>
              <label>{t('Trade licence')}<input value={client.tradeLicence || ''} onChange={(e) => setClient({ ...client, tradeLicence: e.target.value })} /></label>
              <label>{t('Licence expiry')}<input type="date" value={client.tradeLicenceExpiry || ''} onChange={(e) => setClient({ ...client, tradeLicenceExpiry: e.target.value })} /></label>
              <label>{t('TRN')}<input value={client.trn || ''} onChange={(e) => setClient({ ...client, trn: e.target.value })} /></label>
              <label>{t('Sector')}<input value={client.sector || ''} onChange={(e) => setClient({ ...client, sector: e.target.value })} /></label>
              <label>{t('Registered address')}<input value={client.registeredAddress || client.address || ''} onChange={(e) => setClient({ ...client, registeredAddress: e.target.value, address: e.target.value })} /></label>
              <label>{t('Billing address')}<input value={client.billingAddress || ''} onChange={(e) => setClient({ ...client, billingAddress: e.target.value })} placeholder={t('Defaults to registered')} /></label>
              <label>{t('Account manager')}<input disabled value={client.accountManager || '—'} /></label>
              <label>{t('Payment terms')}<input disabled value={client.paymentTerms || '—'} /></label>
              <label>{t('Credit limit')}<input disabled value={client.creditLimit || '—'} /></label>
              <label>{t('Invoice email')}<input type="email" value={client.invoiceEmail || ''} onChange={(e) => setClient({ ...client, invoiceEmail: e.target.value })} /></label>
              <label className="check">
                <input type="checkbox" checked={Boolean(client.poRequired)} onChange={(e) => setClient({ ...client, poRequired: e.target.checked })} />
                {t('PO required')}
              </label>
            </div>
            <div className="actions">
              <button className="button" type="submit" disabled={busy}>{busy ? t('Saving…') : t('Save')}</button>
            </div>
          </form>
        </SectionCard>
      ) : null}

      {tab === 'documents' ? (
        <SectionCard title={t('Documents')} lede={t('Trade licence and TRN certificate are required for verification.')}>
          <ul className="plain">
            {(client.documents || []).map((doc) => (
              <li key={doc.id}>
                <span className="chip">{String(doc.type || '').replace(/_/g, ' ')}</span>
                {' '}
                {doc.number || '—'}
                {doc.expiry ? ` · expires ${doc.expiry}` : ''}
                {doc.fileName ? (
                  <>
                    {' · '}
                    <button
                      className="button-link"
                      type="button"
                      onClick={() => downloadAuthedFile(
                        api.clientProfileDocumentFileUrl(doc.id),
                        doc.fileName || 'document',
                        'client',
                      )}
                    >
                      {t('File')}
                    </button>
                  </>
                ) : null}
                <IconButton
                  name="trash"
                  tone="danger"
                  label={t('Delete document')}
                  onClick={async () => {
                    if (!window.confirm(t('Delete this document?'))) return;
                    try {
                      const result = await api.deleteClientProfileDocument(doc.id);
                      setClient({ ...client, documents: result.documents, complianceStatus: result.complianceStatus });
                      setMessage(t('Document deleted.'));
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                />
              </li>
            ))}
          </ul>
          {!client.documents?.length ? <p className="empty-card">{t('No company documents yet.')}</p> : null}

          <form onSubmit={uploadDoc}>
            <h3>{t('Upload document')}</h3>
            <div className="grid">
              <label>{t('Type')}
                <select value={docDraft.type} onChange={(e) => setDocDraft({ ...docDraft, type: e.target.value })}>
                  {docTypes.map((type) => <option key={type.value} value={type.value}>{t(type.label)}</option>)}
                </select>
              </label>
              <label>{t('Number')}<input value={docDraft.number} onChange={(e) => setDocDraft({ ...docDraft, number: e.target.value })} /></label>
              <label>{t('Expiry')}<input type="date" value={docDraft.expiry} onChange={(e) => setDocDraft({ ...docDraft, expiry: e.target.value })} /></label>
              <label>{t('File')}
                <input
                  type="file"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => setDocDraft((current) => ({
                      ...current,
                      fileName: file.name,
                      fileData: String(reader.result || ''),
                    }));
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </div>
            <div className="actions">
              <button className="button" type="submit" disabled={busy || !docDraft.fileData}>
                {busy ? t('Uploading…') : t('Upload')}
              </button>
            </div>
          </form>
        </SectionCard>
      ) : null}

      {tab === 'sites' ? (
        <SectionCard title={t('Sites')} lede={t('Sites are managed by EGBE. Contact your account manager to add or change a site.')}>
          <ul className="plain">
            {(client.sites || []).map((site) => (
              <li key={site.id}>
                <strong>{site.name}</strong>
                {' · '}
                {site.address || t('No address')}
                {site.radiusM ? ` · ${site.radiusM}m` : ''}
              </li>
            ))}
          </ul>
          {!client.sites?.length ? <div className="empty-card">{t('No sites yet.')}</div> : null}
        </SectionCard>
      ) : null}

      {tab === 'contracts' ? (
        <SectionCard
          title={t('Contracts')}
          lede={t('Contract terms are set by EGBE.')}
          actions={<Link className="button button-quiet" to="/client/contracts">{t('Open all')}</Link>}
        >
          <ul className="plain">
            {(client.contracts || []).map((contract) => (
              <li key={contract.id}>
                <Link to={`/client/contracts/${contract.id}`}>
                  <strong>{contract.reference || String(contract.type || '').replace(/_/g, ' ')}</strong>
                </Link>
                {' · '}
                {contract.headcount ? `${contract.headcount} workers · ` : ''}
                {contract.startDate || '—'} to {contract.endDate || '—'}
                {' · '}
                <span className="pill">{String(contract.status || '').replace(/_/g, ' ')}</span>
              </li>
            ))}
          </ul>
          {!client.contracts?.length ? <div className="empty-card">{t('No contracts yet.')}</div> : null}
        </SectionCard>
      ) : null}

      {tab === 'operations' ? (
        <SectionCard
          title={t('Job orders')}
          lede={t('Manpower orders linked to your company.')}
          actions={<Link className="button button-quiet" to="/client/job-orders">{t('Open all')}</Link>}
        >
          <ul className="plain">
            {(client.jobOrders || []).map((order) => (
              <li key={order.id}>
                <Link to={`/client/job-orders/${order.id}`}><strong>{order.ref}</strong></Link>
                {' · '}
                {order.trade || t('Trade')} · {order.siteName || t('No site')} · headcount {order.headcount}
                {' · '}
                <span className="pill">{String(order.status || '').replace(/_/g, ' ')}</span>
              </li>
            ))}
          </ul>
          {!client.jobOrders?.length ? <div className="empty-card">{t('No job orders yet.')}</div> : null}
        </SectionCard>
      ) : null}

      {tab === 'people' ? (
        <SectionCard
          title={t('People on site')}
          lede={t('Workers currently or previously placed with your company.')}
          actions={<Link className="button button-quiet" to="/client/people">{t('Open all')}</Link>}
        >
          <ul className="plain">
            {(client.employees || []).slice(0, 20).map((person) => (
              <li key={person.placementId || `${person.id}-${person.startDate}`}>
                <strong>{person.name}</strong>
                {' · '}
                {person.trade || t('Trade')} · {person.siteName || t('No site')}
                {' · '}
                <span className="pill">{String(person.status || '').replace(/_/g, ' ')}</span>
              </li>
            ))}
          </ul>
          {!client.employees?.length ? <div className="empty-card">{t('No people assigned yet.')}</div> : null}
        </SectionCard>
      ) : null}
    </DetailShell>
  );
}
