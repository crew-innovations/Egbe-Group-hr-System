import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { Notice, useToast } from '../toast';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PageSkeleton } from './Skeleton';

function monthNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(month, delta) {
  const [year, mon] = month.split('-').map(Number);
  const date = new Date(year, mon - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(month) {
  const [year, mon] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(year, mon - 1, 1));
}

export function Payslips() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const month = params.get('month') || monthNow();
  const workerFilter = params.get('worker') || '';
  const [payslips, setPayslips] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pdfPreview, setPdfPreview] = useState(null);

  function setParam(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  function load() {
    setLoading(true);
    setError('');
    api.payroll(month)
      .then((data) => setPayslips(data.payslips || []))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    if (!user.caps.workerEditPay) return;
    load();
  }, [user.caps.workerEditPay, month]);

  useEffect(() => {
    if (!user.caps.workerEditPay) return;
    api.workers({ basic: '1' }).then((data) => setWorkers(data.workers || [])).catch(() => setWorkers([]));
  }, [user.caps.workerEditPay]);

  const visible = useMemo(() => {
    if (!workerFilter) return payslips;
    return payslips.filter((row) => String(row.workerId) === String(workerFilter));
  }, [payslips, workerFilter]);

  const workersWithoutSlip = useMemo(() => {
    const issued = new Set(payslips.map((row) => String(row.workerId)));
    return workers.filter((worker) => !issued.has(String(worker.id)));
  }, [workers, payslips]);

  const [editSlip, setEditSlip] = useState(null);
  const slipFields = [
    ['basic', 'Basic salary'],
    ['allowHousing', 'Housing allowance'],
    ['allowTransport', 'Transport allowance'],
    ['allowFood', 'Food allowance'],
    ['allowOther', 'Other allowance'],
    ['overtimePay', 'Overtime'],
    ['leavePay', 'Leave pay'],
    ['advanceRecovery', 'Advance recovery (deduct)'],
    ['otherDeductions', 'Other deductions (deduct)'],
    ['unpaidDeduction', 'Unpaid leave (deduct)'],
  ];
  const slipNumber = (value) => Number(String(value ?? '').replace(/,/g, '')) || 0;
  const editGross = editSlip
    ? ['basic', 'allowHousing', 'allowTransport', 'allowFood', 'allowOther', 'overtimePay', 'leavePay']
      .reduce((sum, key) => sum + slipNumber(editSlip[key]), 0)
    : 0;
  const editNet = editSlip
    ? Math.max(0, editGross - slipNumber(editSlip.advanceRecovery) - slipNumber(editSlip.otherDeductions) - slipNumber(editSlip.unpaidDeduction))
    : 0;

  function openSlipEdit(row) {
    const next = { id: row.id, workerId: row.workerId, workerName: row.workerName, period: row.period };
    for (const [key] of slipFields) next[key] = String(row[key] ?? '0').replace(/^-/, '');
    setEditSlip(next);
    setTimeout(() => document.getElementById('payslip-edit')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  async function saveSlipEdit(event) {
    event.preventDefault();
    setBusyId(editSlip.workerId);
    try {
      const body = { workerId: editSlip.workerId, period: editSlip.period, issue: true };
      for (const [key] of slipFields) body[key] = editSlip[key] || '0';
      await api.generatePayslip(body);
      toast.success(`Payslip for ${editSlip.workerName || 'worker'} (${editSlip.period}) updated.`);
      setEditSlip(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function removeSlip(row) {
    if (!window.confirm(`Delete the ${row.period} payslip for ${row.workerName || 'this worker'}? The worker will no longer see it. This cannot be undone.`)) return;
    setBusyId(row.workerId);
    try {
      await api.deletePayslip(row.id);
      toast.success('Payslip deleted.');
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function issueForWorker(workerId) {
    setBusyId(workerId);
    setError('');
    try {
      const draft = await api.payslipPrefill({ workerId, period: month });
      const saved = await api.generatePayslip({ ...draft, issue: true });
      toast.success(`Payslip issued for ${saved.workerName || 'worker'}.`);
      setPdfPreview({
        title: `Payslip · ${saved.period}`,
        src: api.payslipPdfUrl(saved.id),
        downloadHref: api.payslipPdfUrl(saved.id, { download: true }),
      });
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  }

  if (!user.caps.workerEditPay) return <p className="page">You do not have access to this screen.</p>;

  return (
    <ListShell
      eyebrow={t('common.people')}
      title={t('payslips.title')}
      lede="Issue and download employee payslips by month. Finance still runs WPS and mark-paid for the whole payroll."
      primary={<Link className="button button-quiet" to="/hr/finance/own">{t('Finance · Own')}</Link>}
      stats={[
        { key: 'issued', label: t('Issued'), value: payslips.length, tone: 'green', icon: 'P' },
        { key: 'missing', label: t('No slip yet'), value: workersWithoutSlip.length, tone: workersWithoutSlip.length ? 'warn' : 'green', icon: '!' },
      ]}
      toolbar={(
        <>
          <div className="cal-toolbar att-month-nav">
            <button className="button button-quiet" type="button" onClick={() => setParam('month', shiftMonth(month, -1))}>{t('Previous')}</button>
            <strong>{monthLabel(month)}</strong>
            <button className="button button-quiet" type="button" onClick={() => setParam('month', shiftMonth(month, 1))}>{t('Next')}</button>
          </div>
          <label>Month
            <input type="month" value={month} onChange={(e) => setParam('month', e.target.value)} />
          </label>
          <label>Worker
            <select value={workerFilter} onChange={(e) => setParam('worker', e.target.value)}>
              <option value="">{t('All workers')}</option>
              {workers.map((worker) => (
                <option key={worker.id} value={worker.id}>{worker.name}</option>
              ))}
            </select>
          </label>
        </>
      )}
    >
      <Notice error={error} onShown={() => setError('')} />
      {loading ? <PageSkeleton rows={6} /> : null}

      {!loading ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Worker')}</th>
                <th>{t('Period')}</th>
                <th>{t('Gross')}</th>
                <th>{t('Net')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link to={`/hr/workers/${row.workerId}`}><strong>{row.workerName || row.name}</strong></Link>
                  </td>
                  <td>{row.period}</td>
                  <td>{row.gross}</td>
                  <td><strong>{row.net}</strong></td>
                  <td><span className="pill">{row.status || 'issued'}</span></td>
                  <td className="row-actions">
                    <button
                      className="button button-quiet"
                      type="button"
                      onClick={() => setPdfPreview({
                        title: `Payslip · ${row.period}`,
                        src: api.payslipPdfUrl(row.id),
                        downloadHref: api.payslipPdfUrl(row.id, { download: true }),
                      })}
                    >
                      {t('Preview')}
                    </button>
                    <a className="button button-quiet" href={api.payslipPdfUrl(row.id, { download: true })}>{t('PDF')}</a>
                    <Link className="button button-quiet" to={`/hr/workers/${row.workerId}`}>{t('Profile')}</Link>
                    <button className="button button-quiet" type="button" onClick={() => openSlipEdit(row)}>{t('Edit')}</button>
                    <button
                      className="button button-quiet button-danger-quiet"
                      type="button"
                      disabled={busyId === row.workerId}
                      onClick={() => removeSlip(row)}
                    >
                      {t('Delete')}
                    </button>
                  </td>
                </tr>
              ))}
              {!visible.length ? (
                <tr>
                  <td colSpan={6}><div className="empty-card">No payslips for this month yet.</div></td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      {editSlip ? (
        <form id="payslip-edit" className="panel form-card" style={{ marginTop: '1rem' }} onSubmit={saveSlipEdit}>
          <h2>{t('Edit payslip')} · {editSlip.workerName} · {editSlip.period}</h2>
          <p className="hint">{t('Saving re-issues this payslip with the new amounts and notifies the worker.')}</p>
          <div className="grid">
            {slipFields.map(([key, label]) => (
              <label key={key}>{t(label)}
                <input
                  inputMode="decimal"
                  value={editSlip[key]}
                  onChange={(e) => setEditSlip({ ...editSlip, [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <div className="facts">
            <article className="fact"><span>{t('Gross')}</span><strong>{editGross.toFixed(2)}</strong></article>
            <article className="fact"><span>{t('Net')}</span><strong>{editNet.toFixed(2)}</strong></article>
          </div>
          <div className="actions">
            <button className="button" type="submit" disabled={busyId === editSlip.workerId}>
              {busyId === editSlip.workerId ? t('Saving…') : t('Save & re-issue')}
            </button>
            <button className="button button-quiet" type="button" onClick={() => setEditSlip(null)}>{t('Cancel')}</button>
          </div>
        </form>
      ) : null}

      {!loading && workersWithoutSlip.length ? (
        <div className="section-card" style={{ marginTop: '1rem' }}>
          <div className="section-card-head">
            <h3>{t('Issue missing payslips')}</h3>
          </div>
          <p className="hint">Generate a PDF payslip for one employee. Use Finance → Own for the full payroll / WPS run.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>{t('Worker')}</th><th>{t('Trade')}</th><th /></tr>
              </thead>
              <tbody>
                {workersWithoutSlip
                  .filter((worker) => !workerFilter || String(worker.id) === String(workerFilter))
                  .slice(0, 40)
                  .map((worker) => (
                    <tr key={worker.id}>
                      <td><Link to={`/hr/workers/${worker.id}`}>{worker.name}</Link></td>
                      <td>{worker.trade || '—'}</td>
                      <td className="row-actions">
                        <button
                          className="button"
                          type="button"
                          disabled={busyId === worker.id}
                          onClick={() => issueForWorker(worker.id)}
                        >
                          {busyId === worker.id ? 'Working…' : 'Generate PDF'}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <PdfPreviewModal
        title={pdfPreview?.title || 'Payslip'}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </ListShell>
  );
}
