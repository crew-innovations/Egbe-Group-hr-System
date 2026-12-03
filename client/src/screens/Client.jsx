import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { IconButton } from '../icons';
import { useToast } from '../toast';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PageSkeleton } from './Skeleton';

function monthNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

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

export function Client() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [client, setClient] = useState(null);
  const [docDraft, setDocDraft] = useState(blankDoc);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [invoicePeriod, setInvoicePeriod] = useState(monthNow());
  const [pdfPreview, setPdfPreview] = useState(null);
  const [tab, setTab] = useState('details');
  const [jobOrders, setJobOrders] = useState([]);
  const canInvoice = user.caps.clientWrite || user.caps.workerEditPay;

  function load() {
    api.client(id).then(setClient).catch((err) => setError(err.message));
    api.jobOrders().then((data) => {
      setJobOrders((data.jobOrders || data.orders || []).filter((row) => Number(row.clientId) === Number(id)));
    }).catch(() => setJobOrders([]));
  }

  useEffect(() => { load(); }, [id]);

  if (error && !client) return <p className="page banner banner-bad">{error}</p>;
  if (!client) return <PageSkeleton />;

  async function save(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const saved = await api.updateClient(client.id, client);
      setClient({ ...saved, sites: client.sites, contracts: client.contracts, documents: client.documents });
      setMessage('Saved.');
      toast.success('Client updated.');
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function uploadDoc(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const result = await api.uploadClientDocument(client.id, docDraft);
      setDocDraft(blankDoc);
      setClient({ ...client, documents: result.documents, complianceStatus: result.complianceStatus });
      setMessage('Document uploaded.');
      toast.success('Document uploaded.');
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  const verified = client.complianceStatus === 'verified';
  const progress = {
    title: 'Account',
    steps: [
      { key: 'prospect', label: 'Prospect', hint: 'Client created', state: 'done' },
      { key: 'docs', label: 'KYC documents', hint: complianceLabel(client.complianceStatus), state: verified ? 'done' : 'current' },
      { key: 'active', label: 'Commercial active', hint: String(client.status || '').replace(/_/g, ' '), state: client.status === 'active' ? 'done' : 'todo' },
      { key: 'supply', label: 'Sites & contracts', hint: `${(client.sites || []).length} sites · ${(client.contracts || []).length} contracts`, state: (client.sites || []).length || (client.contracts || []).length ? 'done' : 'todo' },
    ],
  };

  return (
    <DetailShell
      crumbs={[{ label: 'Clients', to: '/hr/clients' }, { label: client.legalName }]}
      title={client.legalName}
      subtitle={[client.sector, client.accountManager].filter(Boolean).join(' · ') || 'Customer account'}
      pills={[
        { label: String(client.status || '').replace(/_/g, ' ') },
        { label: complianceLabel(client.complianceStatus), tone: verified ? undefined : 'warn' },
        client.internal ? { label: 'Internal' } : null,
      ].filter(Boolean)}
      moreActions={user.caps.clientWrite ? (
        <IconButton name="trash" tone="danger" label="Delete client" onClick={async () => {
          if (!window.confirm(`Delete ${client.legalName}?`)) return;
          try {
            await api.deleteClient(client.id);
            navigate('/hr/clients');
          } catch (err) {
            setError(err.message);
          }
        }} />
      ) : null}
      primaryAction={<Link className="button" to={`/hr/contracts?clientId=${client.id}`}>Contracts</Link>}
      tabs={[
        { value: 'details', label: 'Details' },
        { value: 'documents', label: 'Documents', count: (client.documents || []).length },
        { value: 'sites', label: 'Sites', count: (client.sites || []).length },
        { value: 'contracts', label: 'Contracts', count: (client.contracts || []).length },
        { value: 'operations', label: 'Operations', count: jobOrders.length },
        canInvoice ? { value: 'invoice', label: 'Invoice' } : null,
      ].filter(Boolean)}
      tab={tab}
      onTab={setTab}
      progress={progress}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {tab === 'details' ? (
      <SectionCard title="Company details">
      <form onSubmit={save}>
        <div className="grid">
          <label>Legal name<input disabled={!user.caps.clientWrite} value={client.legalName} onChange={(e) => setClient({ ...client, legalName: e.target.value })} /></label>
          <label>Commercial status
            <select disabled={!user.caps.clientWrite} value={client.status} onChange={(e) => setClient({ ...client, status: e.target.value })}>
              <option value="prospect">Prospect</option>
              <option value="active">Active</option>
              <option value="on_hold">On hold</option>
              <option value="credit_stop">Credit stop</option>
            </select>
          </label>
          <label>Compliance
            <select disabled={!user.caps.clientWrite} value={client.complianceStatus || 'docs_pending'} onChange={(e) => setClient({ ...client, complianceStatus: e.target.value })}>
              <option value="docs_pending">Docs pending</option>
              <option value="under_review">Under review</option>
              <option value="verified">Verified</option>
              <option value="expired">Expired</option>
            </select>
          </label>
          <label>Owner / signatory<input disabled={!user.caps.clientWrite} value={client.ownerName || ''} onChange={(e) => setClient({ ...client, ownerName: e.target.value })} /></label>
          <label>Owner ID / passport<input disabled={!user.caps.clientWrite} value={client.ownerIdRef || ''} onChange={(e) => setClient({ ...client, ownerIdRef: e.target.value })} /></label>
          <label>Contact person<input disabled={!user.caps.clientWrite} value={client.contactPerson || ''} onChange={(e) => setClient({ ...client, contactPerson: e.target.value })} /></label>
          <label>Contact phone<input disabled={!user.caps.clientWrite} value={client.contactPhone || ''} onChange={(e) => setClient({ ...client, contactPhone: e.target.value })} /></label>
          <label>Trade licence<input disabled={!user.caps.clientWrite} value={client.tradeLicence} onChange={(e) => setClient({ ...client, tradeLicence: e.target.value })} /></label>
          <label>Licence expiry<input type="date" disabled={!user.caps.clientWrite} value={client.tradeLicenceExpiry} onChange={(e) => setClient({ ...client, tradeLicenceExpiry: e.target.value })} /></label>
          <label>TRN<input disabled={!user.caps.clientWrite} value={client.trn} onChange={(e) => setClient({ ...client, trn: e.target.value })} /></label>
          <label>Sector<input disabled={!user.caps.clientWrite} value={client.sector} onChange={(e) => setClient({ ...client, sector: e.target.value })} /></label>
          <label>Registered address<input disabled={!user.caps.clientWrite} value={client.registeredAddress || client.address || ''} onChange={(e) => setClient({ ...client, registeredAddress: e.target.value, address: e.target.value })} /></label>
          <label>Billing address<input disabled={!user.caps.clientWrite} value={client.billingAddress || ''} onChange={(e) => setClient({ ...client, billingAddress: e.target.value })} placeholder="Defaults to registered" /></label>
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
          </div>
        ) : null}
      </form>
      </SectionCard>
      ) : null}

      {tab === 'documents' ? (
        <SectionCard title="Documents" lede="Trade licence and TRN certificate are required for verification.">
          <ul className="plain">
            {(client.documents || []).map((doc) => (
              <li key={doc.id}>
                <span className="chip">{doc.type.replace(/_/g, ' ')}</span>
                {' '}
                {doc.number || '—'}
                {doc.expiry ? ` · expires ${doc.expiry}` : ''}
                {doc.fileName ? (
                  <>
                    {' · '}
                    <a href={api.clientDocumentFileUrl(client.id, doc.id)} target="_blank" rel="noreferrer">File</a>
                  </>
                ) : null}
                {user.caps.clientWrite ? (
                  <IconButton name="trash" tone="danger" label="Delete document" onClick={async () => {
                    if (!window.confirm('Delete this document?')) return;
                    try {
                      const result = await api.deleteClientDocument(client.id, doc.id);
                      setClient({ ...client, documents: result.documents, complianceStatus: result.complianceStatus });
                      setMessage('Document deleted.');
                    } catch (err) {
                      setError(err.message);
                    }
                  }} />
                ) : null}
              </li>
            ))}
          </ul>
          {!client.documents?.length ? <p className="empty-card">No client documents yet.</p> : null}
          {user.caps.clientWrite ? (
            <form onSubmit={uploadDoc}>
              <h3>Upload document</h3>
              <div className="grid">
                <label>Type
                  <select value={docDraft.type} onChange={(e) => setDocDraft({ ...docDraft, type: e.target.value })}>
                    {docTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                  </select>
                </label>
                <label>Number<input value={docDraft.number} onChange={(e) => setDocDraft({ ...docDraft, number: e.target.value })} /></label>
                <label>Expiry<input type="date" value={docDraft.expiry} onChange={(e) => setDocDraft({ ...docDraft, expiry: e.target.value })} /></label>
                <label>File
                  <input type="file" onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => setDocDraft((current) => ({
                      ...current,
                      fileName: file.name,
                      fileData: String(reader.result || ''),
                    }));
                    reader.readAsDataURL(file);
                  }} />
                </label>
              </div>
              <div className="actions"><button className="button" type="submit">Upload</button></div>
            </form>
          ) : null}
        </SectionCard>
      ) : null}

      {tab === 'sites' ? (
        <SectionCard title="Sites" actions={<Link className="button button-quiet" to={`/hr/sites?clientId=${client.id}`}>Manage sites</Link>}>
          <ul className="plain">
            {(client.sites || []).map((site) => (
              <li key={site.id}><Link to={`/hr/sites/${site.id}`}>{site.name}</Link> · {site.address || 'No address'} · {site.radiusM}m</li>
            ))}
          </ul>
          {!client.sites?.length ? <div className="empty-card">No sites for this client.</div> : null}
        </SectionCard>
      ) : null}

      {tab === 'contracts' ? (
        <SectionCard title="Contracts" actions={<Link className="button button-quiet" to={`/hr/contracts?clientId=${client.id}`}>Manage contracts</Link>}>
          <ul className="plain">
            {(client.contracts || []).map((contract) => (
              <li key={contract.id}>
                <Link to={`/hr/contracts/${contract.id}`}>{contract.reference || contract.type.replace('_', ' ')}</Link>
                {' · '}
                {contract.headcount ? `${contract.headcount} workers · ` : ''}
                {contract.startDate || '—'} to {contract.endDate || '—'}
              </li>
            ))}
          </ul>
          {!client.contracts?.length ? <div className="empty-card">No contracts yet.</div> : null}
        </SectionCard>
      ) : null}

      {tab === 'operations' ? (
        <SectionCard title="Operations hub" lede="Job orders drive who was supplied; invoices charge worker-days under those orders." actions={<Link className="button button-quiet" to={`/hr/job-orders?clientId=${client.id}`}>Job orders</Link>}>
          <div className="facts">
            <article className="fact"><span>Sites</span><strong>{(client.sites || []).length}</strong></article>
            <article className="fact"><span>Contracts</span><strong>{(client.contracts || []).length}</strong></article>
            <article className="fact"><span>Job orders</span><strong>{jobOrders.length}</strong></article>
          </div>
          <ul className="plain">
            {jobOrders.slice(0, 8).map((order) => (
              <li key={order.id}>
                <Link to={`/hr/job-orders/${order.id}`}>JO#{order.id}</Link>
                {' · '}
                {order.trade || 'Trade'} · headcount {order.headcount} · {order.status}
              </li>
            ))}
          </ul>
          {!jobOrders.length ? <div className="empty-card">No job orders yet for this client.</div> : null}
        </SectionCard>
      ) : null}

      {tab === 'invoice' && canInvoice ? (
        <SectionCard title="Generate invoice" lede="Prefers job-order worker-days; falls back to locked hours × bill rate when no JO roster coverage.">
          <div className="grid">
            <label>Period
              <input type="month" value={invoicePeriod} onChange={(e) => setInvoicePeriod(e.target.value)} />
            </label>
          </div>
          <div className="actions">
            <button
              className="button"
              type="button"
              onClick={async () => {
                setError('');
                setMessage('');
                try {
                  const prefill = await api.invoicePrefill({ clientId: client.id, period: invoicePeriod });
                  const created = await api.generateInvoice({
                    clientId: client.id,
                    period: invoicePeriod,
                    lines: prefill.lines,
                  });
                  setMessage(`Draft ${created.number} created.`);
                  toast.success(`Draft ${created.number} created (${prefill.billingMode === 'job_orders' ? 'job orders' : 'hours'}).`);
                  setPdfPreview({
                    title: created.number,
                    src: api.invoicePdfUrl(created.id),
                    downloadHref: api.invoicePdfUrl(created.id, { download: true }),
                  });
                } catch (err) {
                  setError(err.message);
                  toast.error(err.message);
                }
              }}
            >
              Generate & preview
            </button>
            <Link className="button button-quiet" to="/hr/invoices">Open invoices</Link>
          </div>
        </SectionCard>
      ) : null}
      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </DetailShell>
  );
}
