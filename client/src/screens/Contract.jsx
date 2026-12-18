import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { IconButton } from '../icons';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

const types = [
  { value: 'hourly', label: 'Hourly manpower' },
  { value: 'fixed_monthly', label: 'Fixed monthly' },
  { value: 'project', label: 'Project' },
  { value: 'recruitment', label: 'Recruitment fee' },
  { value: 'pro_fee', label: 'PRO fee' },
];

const blankRate = {
  trade: 'Cleaner', effectiveFrom: '', effectiveTo: '',
  billNormal: '', billOt: '', billNight: '', billHoliday: '',
  payNormal: '', payOt: '', payNight: '', payHoliday: '',
};

export function Contract() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const [contract, setContract] = useState(null);
  const [rate, setRate] = useState(blankRate);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pdfPreview, setPdfPreview] = useState(null);
  const [tab, setTab] = useState('details');

  function load() {
    api.contract(id).then(setContract).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (error && !contract) return <p className="page banner banner-bad">{error}</p>;
  if (!contract) return <PageSkeleton />;

  async function save(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const saved = await api.updateContract(contract.id, {
        ...contract,
        complianceOverride: user.role === 'administrator'
          && contract.status === 'active'
          && contract.clientComplianceStatus !== 'verified',
      });
      setContract({
        ...saved,
        rates: contract.rates,
        sites: contract.sites,
        openJobOrders: contract.openJobOrders,
        currentPlacements: contract.currentPlacements,
        jobOrder: contract.jobOrder,
      });
      setMessage('Contract saved.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addRate(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createRate(contract.id, rate);
      setRate(blankRate);
      setMessage('Rate card added. Older cards stay as they were.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  const progress = {
    title: 'Contract',
    steps: [
      { key: 'draft', label: t('Draft'), hint: 'Terms being set', state: contract.status === 'draft' ? 'current' : 'done' },
      { key: 'rates', label: t('Rate cards'), hint: `${(contract.rates || []).length} card(s)`, state: (contract.rates || []).length ? 'done' : 'todo' },
      { key: 'active', label: t('Active supply'), hint: `${contract.headcount || 0} headcount`, state: contract.status === 'active' ? 'done' : contract.status === 'draft' ? 'todo' : 'current' },
      { key: 'placements', label: t('In field'), hint: `${contract.currentPlacements ?? 0} placed · ${contract.openJobOrders ?? 0} open orders`, state: (contract.currentPlacements || 0) > 0 ? 'done' : 'todo' },
    ],
  };

  return (
    <DetailShell
      crumbs={[
        { label: t('Contracts'), to: '/hr/contracts' },
        { label: contract.clientName, to: `/hr/clients/${contract.clientId}` },
        { label: contract.reference || `Contract ${contract.id}` },
      ]}
      title={contract.reference || 'Contract'}
      subtitle={`${contract.clientName} · ${String(contract.type || '').replace(/_/g, ' ')} · ${contract.startDate || '—'} to ${contract.endDate || '—'}`}
      pills={[
        { label: contract.status || 'draft', tone: contract.status === 'active' ? undefined : 'warn' },
        contract.headcount ? { label: `${contract.headcount} workers` } : null,
      ].filter(Boolean)}
      primaryAction={<Link className="button" to={`/hr/clients/${contract.clientId}`}>{t('Open client')}</Link>}
      moreActions={(
        <>
          {contract.jobOrder?.id ? (
            <Link className="button button-quiet" to={`/hr/job-orders/${contract.jobOrder.id}`}>
              Job order {contract.jobOrder.ref}
            </Link>
          ) : null}
          <button
            className="button button-quiet"
            type="button"
            onClick={() => setPdfPreview({
              title: contract.reference || `Contract ${contract.id}`,
              src: api.contractPdfUrl(contract.id),
              downloadHref: api.contractPdfUrl(contract.id, { download: true }),
            })}
          >
            {t('Preview PDF')}
          </button>
          <a className="button button-quiet" href={api.contractPdfUrl(contract.id, { download: true })}>{t('Download')}</a>
          {user.caps.contractWrite ? (
            <IconButton name="trash" tone="danger" label="Delete contract" onClick={async () => {
              if (!window.confirm('Delete this contract and its rate cards?')) return;
              try {
                await api.deleteContract(contract.id);
                navigate('/hr/contracts');
              } catch (err) {
                setError(err.message);
              }
            }} />
          ) : null}
        </>
      )}
      tabs={[
        { value: 'details', label: t('Details') },
        { value: 'rates', label: t('Rate cards'), count: (contract.rates || []).length },
      ]}
      tab={tab}
      onTab={setTab}
      progress={progress}
    >
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />
      {tab === 'details' ? (
      <>
      {contract.jobOrder?.id ? (
        <SectionCard title={t('Linked job order')} lede="This contract was made against a job order.">
          <p>
            <Link to={`/hr/job-orders/${contract.jobOrder.id}`}><strong>{contract.jobOrder.ref}</strong></Link>
            {' · '}{contract.jobOrder.trade || 'Any trade'}
            {' · '}{contract.jobOrder.headcount}/day × {contract.jobOrder.dayCount || 1} days
            {contract.jobOrder.clientBillAmount ? ` · Bill AED ${contract.jobOrder.clientBillAmount}` : ''}
          </p>
        </SectionCard>
      ) : null}
      <SectionCard title={t('Terms')}>
      <form onSubmit={save}>
        <div className="grid">
          <label>{t('Reference')}<input disabled={!user.caps.contractWrite} value={contract.reference || ''} onChange={(e) => setContract({ ...contract, reference: e.target.value })} /></label>
          <label>Type
            <select disabled={!user.caps.contractWrite} value={contract.type} onChange={(e) => setContract({ ...contract, type: e.target.value })}>
              {types.map((type) => <option key={type.value} value={type.value}>{t(type.label)}</option>)}
            </select>
          </label>
          <label>Status
            <select disabled={!user.caps.contractWrite} value={contract.status || 'draft'} onChange={(e) => setContract({ ...contract, status: e.target.value })}>
              <option value="draft">{t('Draft')}</option>
              <option value="active">{t('Active')}</option>
              <option value="expired">{t('Expired')}</option>
              <option value="terminated">{t('Terminated')}</option>
            </select>
          </label>
          <label>{t('Start')}<input type="date" disabled={!user.caps.contractWrite} value={contract.startDate} onChange={(e) => setContract({ ...contract, startDate: e.target.value })} /></label>
          <label>Duration (days)
            <input
              type="number"
              min="0"
              disabled={!user.caps.contractWrite}
              value={contract.durationDays || ''}
              onChange={(e) => setContract({ ...contract, durationDays: e.target.value })}
            />
          </label>
          <label>{t('End')}<input type="date" disabled={!user.caps.contractWrite} value={contract.endDate} onChange={(e) => setContract({ ...contract, endDate: e.target.value })} /></label>
          <label>Headcount
            <input
              type="number"
              min="0"
              disabled={!user.caps.contractWrite}
              value={contract.headcount || ''}
              onChange={(e) => setContract({ ...contract, headcount: e.target.value })}
            />
          </label>
          <label>Primary site
            <select
              disabled={!user.caps.contractWrite}
              value={contract.primarySiteId || ''}
              onChange={(e) => setContract({ ...contract, primarySiteId: e.target.value || null })}
            >
              <option value="">—</option>
              {(contract.sites || []).map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
            </select>
          </label>
          <label>{t('Work location note')}<input disabled={!user.caps.contractWrite} value={contract.workLocationNote || ''} onChange={(e) => setContract({ ...contract, workLocationNote: e.target.value })} /></label>
          <label>{t('Monthly value')}<input disabled={!user.caps.contractWrite} value={contract.monthlyValue || ''} onChange={(e) => setContract({ ...contract, monthlyValue: e.target.value })} /></label>
          <label>{t('Currency')}<input disabled={!user.caps.contractWrite} value={contract.currency || 'AED'} onChange={(e) => setContract({ ...contract, currency: e.target.value })} /></label>
          <label>{t('Payment terms override')}<input disabled={!user.caps.contractWrite} value={contract.paymentTermsOverride || ''} onChange={(e) => setContract({ ...contract, paymentTermsOverride: e.target.value })} /></label>
          <label>{t('Client signatory')}<input disabled={!user.caps.contractWrite} value={contract.clientSignatory || ''} onChange={(e) => setContract({ ...contract, clientSignatory: e.target.value })} /></label>
          <label>{t('EGBE signatory')}<input disabled={!user.caps.contractWrite} value={contract.egbeSignatory || ''} onChange={(e) => setContract({ ...contract, egbeSignatory: e.target.value })} /></label>
          <label>Renewal notice (days)
            <input
              type="number"
              min="0"
              disabled={!user.caps.contractWrite}
              value={contract.renewalNoticeDays || 90}
              onChange={(e) => setContract({ ...contract, renewalNoticeDays: e.target.value })}
            />
          </label>
          <label className="check"><input type="checkbox" disabled={!user.caps.contractWrite} checked={contract.timesheetApproval} onChange={(e) => setContract({ ...contract, timesheetApproval: e.target.checked })} /> Client must approve timesheets</label>
        </div>
        {user.caps.contractWrite ? (
          <div className="actions">
            <button className="button" type="submit">{t('Save')}</button>
          </div>
        ) : null}
      </form>
      </SectionCard>
      </>
      ) : null}

      {tab === 'rates' ? (
        <SectionCard title={t('Rate cards')} lede="Do not edit an old card to change a price — add a new one with a new effective-from date.">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Trade')}</th>
                  <th>{t('Effective')}</th>
                  <th>{t('Bill')}</th>
                  <th>{t('Pay')}</th>
                  {user.caps.contractWrite ? <th></th> : null}
                </tr>
              </thead>
              <tbody>
                {(contract.rates || []).map((row) => (
                  <tr key={row.id}>
                    <td><strong>{row.trade}</strong></td>
                    <td>{row.effectiveFrom}{row.effectiveTo ? ` → ${row.effectiveTo}` : ''}</td>
                    <td>N {row.billNormal || '—'} · OT {row.billOt || '—'}</td>
                    <td>N {row.payNormal || '—'} · OT {row.payOt || '—'}</td>
                    {user.caps.contractWrite ? (
                      <td>
                        <IconButton name="trash" tone="danger" label="Delete rate card" onClick={async () => {
                          if (!window.confirm('Delete this rate card?')) return;
                          try {
                            await api.deleteRate(contract.id, row.id);
                            load();
                          } catch (err) {
                            setError(err.message);
                          }
                        }} />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!contract.rates?.length ? <div className="empty-card">No rate cards yet.</div> : null}

          {user.caps.contractWrite ? (
            <form onSubmit={addRate} style={{ marginTop: '1rem' }}>
              <h3>{t('Add rate card')}</h3>
              <div className="grid">
                <label>{t('Trade')}<input required value={rate.trade} onChange={(e) => setRate({ ...rate, trade: e.target.value })} /></label>
                <label>{t('Effective from')}<input type="date" required value={rate.effectiveFrom} onChange={(e) => setRate({ ...rate, effectiveFrom: e.target.value })} /></label>
                <label>{t('Effective to')}<input type="date" value={rate.effectiveTo} onChange={(e) => setRate({ ...rate, effectiveTo: e.target.value })} /></label>
                <label>{t('Bill normal')}<input value={rate.billNormal} onChange={(e) => setRate({ ...rate, billNormal: e.target.value })} /></label>
                <label>{t('Bill OT')}<input value={rate.billOt} onChange={(e) => setRate({ ...rate, billOt: e.target.value })} /></label>
                <label>{t('Bill night')}<input value={rate.billNight} onChange={(e) => setRate({ ...rate, billNight: e.target.value })} /></label>
                <label>{t('Bill holiday')}<input value={rate.billHoliday} onChange={(e) => setRate({ ...rate, billHoliday: e.target.value })} /></label>
                <label>{t('Pay normal')}<input value={rate.payNormal} onChange={(e) => setRate({ ...rate, payNormal: e.target.value })} /></label>
                <label>{t('Pay OT')}<input value={rate.payOt} onChange={(e) => setRate({ ...rate, payOt: e.target.value })} /></label>
                <label>{t('Pay night')}<input value={rate.payNight} onChange={(e) => setRate({ ...rate, payNight: e.target.value })} /></label>
                <label>{t('Pay holiday')}<input value={rate.payHoliday} onChange={(e) => setRate({ ...rate, payHoliday: e.target.value })} /></label>
              </div>
              <div className="actions"><button className="button" type="submit">{t('Add rate card')}</button></div>
            </form>
          ) : null}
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
