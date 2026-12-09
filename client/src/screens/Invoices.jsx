import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { useToast } from '../toast';
import { PdfPreviewModal } from './PdfPreviewModal';

function monthNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

const emptyLine = () => ({ description: '', hours: '', billRate: '', amount: '' });

function money(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function moneyText(value) {
  return money(value).toFixed(2);
}

function lineAmount(line) {
  if (line.amount !== undefined && line.amount !== '') return money(line.amount);
  return money(line.hours) * money(line.billRate);
}

function totalsFromLines(lines, vatValue = '0') {
  const subtotal = (lines || []).reduce((sum, line) => sum + lineAmount(line), 0);
  const vat = money(vatValue);
  return {
    subtotal: moneyText(subtotal),
    vat: moneyText(vat),
    total: moneyText(subtotal + vat),
  };
}

export function Invoices() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [draft, setDraft] = useState({
    clientId: '',
    period: monthNow(),
    notes: '',
    lines: [emptyLine()],
    subtotal: '0.00',
    vat: '',
    total: '0.00',
  });
  const [error, setError] = useState('');
  const [prefillWarnings, setPrefillWarnings] = useState([]);
  const [jobOrderSummaries, setJobOrderSummaries] = useState([]);
  const [billingMode, setBillingMode] = useState('');
  const [pdfPreview, setPdfPreview] = useState(null);
  const [aged, setAged] = useState(null);
  const [margin, setMargin] = useState(null);
  const canWrite = user.caps.clientWrite || user.caps.workerEditPay;

  function load() {
    api.invoices().then((data) => setRows(data.invoices || [])).catch((err) => setError(err.message));
    api.clients().then((data) => setClients(data.clients || [])).catch(() => {});
    api.invoicesAged().then(setAged).catch(() => setAged(null));
    api.marginReport(draft.period).then(setMargin).catch(() => setMargin(null));
  }

  useEffect(() => {
    if (user.caps.clientRead) load();
  }, [user]);

  if (!user.caps.clientRead) return <p className="page">You do not have access to this screen.</p>;

  function applyTotals(nextDraft) {
    const totals = totalsFromLines(nextDraft.lines, nextDraft.vat);
    return {
      ...nextDraft,
      subtotal: totals.subtotal,
      total: totals.total,
      // Keep VAT blank until someone types it; blank means 0 on the invoice.
      vat: nextDraft.vat === '' || nextDraft.vat === undefined ? '' : totals.vat,
    };
  }

  async function prefill() {
    if (!draft.clientId) {
      setError('Choose a client first.');
      toast.error('Choose a client first.');
      return;
    }
    setError('');
    try {
      const data = await api.invoicePrefill({ clientId: draft.clientId, period: draft.period });
      setBillingMode(data.billingMode || '');
      setJobOrderSummaries(data.jobOrders || []);
      const warnings = Array.isArray(data.warnings) ? data.warnings : [];
      setPrefillWarnings(warnings);
      setDraft(applyTotals({
        ...draft,
        clientId: String(data.clientId),
        period: data.period,
        lines: data.lines.length
          ? data.lines.map((line) => ({
            description: line.description,
            hours: String(line.hours ?? ''),
            billRate: line.billRate,
            amount: line.amount,
            timesheetLineId: line.timesheetLineId,
            jobOrderId: line.jobOrderId,
            sourceKey: line.sourceKey,
            payCost: line.payCost,
          }))
          : [emptyLine()],
        vat: draft.vat || '',
        notes: draft.notes,
      }));
      if (warnings.length) toast.error(warnings[0]);
      else {
        toast.success(data.lines.length
          ? `Prefillied ${data.lines.length} line(s) (${data.billingMode === 'job_orders' ? 'job orders' : 'hours'}).`
          : 'No billable lines — add manually.');
      }
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  function updateLine(index, patch) {
    setDraft((current) => {
      const lines = current.lines.map((line, i) => {
        if (i !== index) return line;
        const next = { ...line, ...patch };
        if ((patch.hours !== undefined || patch.billRate !== undefined) && patch.amount === undefined) {
          const hours = money(next.hours);
          const rate = money(next.billRate);
          if (hours && rate) next.amount = moneyText(hours * rate);
        }
        return next;
      });
      return applyTotals({ ...current, lines });
    });
  }

  async function create(event, { preview = false } = {}) {
    event.preventDefault();
    setError('');
    try {
      const totals = totalsFromLines(draft.lines, draft.vat);
      const body = {
        clientId: Number(draft.clientId),
        period: draft.period,
        notes: draft.notes,
        lines: draft.lines
          .filter((line) => line.description || line.amount)
          .map((line) => ({
            description: line.description,
            hours: Number(line.hours || 0),
            billRate: line.billRate,
            amount: moneyText(lineAmount(line)),
            timesheetLineId: line.timesheetLineId || null,
            jobOrderId: line.jobOrderId || null,
            sourceKey: line.sourceKey || '',
            payCost: line.payCost || '0',
          })),
        vat: draft.vat === '' || draft.vat === undefined ? '' : totals.vat,
      };
      const created = await api.generateInvoice(body);
      toast.success(`Draft ${created.number} created · total ${created.total} AED.`);
      load();
      if (preview) {
        setPdfPreview({
          title: created.number,
          src: api.invoicePdfUrl(created.id),
          downloadHref: api.invoicePdfUrl(created.id, { download: true }),
        });
      }
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">{t('Finance')}</p>
          <h1>{t('invoices.title')}</h1>
          <p className="lede">Prefers job-order worker-days; falls back to locked hours. Company details come from Settings.</p>
        </div>
      </div>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {prefillWarnings.length ? (
        <div className="banner banner-bad">
          {prefillWarnings.map((warning) => <p key={warning}>{warning}</p>)}
        </div>
      ) : null}
      {billingMode ? <p className="hint">{t('Last prefill mode:')}<strong>{billingMode === 'job_orders' ? 'Job orders' : 'Hours'}</strong></p> : null}
      {jobOrderSummaries.length ? (
        <div className="facts">
          {jobOrderSummaries.map((jo) => (
            <article className="fact" key={jo.jobOrderId}>
              <span>JO#{jo.jobOrderId} · {jo.trade || 'trade'}</span>
              <strong>{jo.workersSupplied} workers · {jo.lineCount} days</strong>
            </article>
          ))}
        </div>
      ) : null}
      {aged?.buckets ? (
        <div className="facts">
          <article className="fact"><span>AR 0–30</span><strong>{aged.buckets.d0_30}</strong></article>
          <article className="fact"><span>AR 31–60</span><strong>{aged.buckets.d31_60}</strong></article>
          <article className="fact"><span>AR 61–90</span><strong>{aged.buckets.d61_90}</strong></article>
          <article className="fact"><span>AR 90+</span><strong>{aged.buckets.d90_plus}</strong></article>
        </div>
      ) : null}
      {margin?.rows?.length ? (
        <div className="panel">
          <h2>Margin · {margin.period}</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>{t('Client')}</th><th>{t('Site')}</th><th>{t('Bill')}</th><th>{t('Pay cost')}</th><th>{t('Margin')}</th></tr></thead>
              <tbody>
                {margin.rows.slice(0, 12).map((row, index) => (
                  <tr key={`${row.clientId}-${row.siteId}-${index}`}>
                    <td>{row.clientName}</td>
                    <td>{row.siteName}</td>
                    <td>{row.bill}</td>
                    <td>{row.payCost}</td>
                    <td>{row.margin}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      {canWrite ? (
        <form className="panel form-card" onSubmit={(event) => create(event)}>
          <h2>{t('Generate invoice')}</h2>
          <div className="grid">
            <label>Client
              <select required value={draft.clientId} onChange={(e) => setDraft({ ...draft, clientId: e.target.value })}>
                <option value="">Choose…</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.legalName}</option>)}
              </select>
            </label>
            <label>Period
              <input type="month" value={draft.period} onChange={(e) => setDraft({ ...draft, period: e.target.value })} />
            </label>
            <label>Notes
              <input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
            </label>
            <label>VAT (optional — enter only if charging VAT)
              <input
                value={draft.vat}
                placeholder="0.00"
                onChange={(e) => {
                  setDraft((current) => applyTotals({ ...current, vat: e.target.value }));
                }}
              />
            </label>
          </div>
          <div className="actions">
            <button className="button button-quiet" type="button" onClick={prefill}>{t('Prefill unbilled hours')}</button>
            <button className="button button-quiet" type="button" onClick={() => setDraft(applyTotals({ ...draft, lines: [...draft.lines, emptyLine()] }))}>{t('Add line')}</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>{t('Description')}</th><th>{t('Hours')}</th><th>{t('Rate')}</th><th>{t('Amount')}</th></tr>
              </thead>
              <tbody>
                {draft.lines.map((line, index) => (
                  <tr key={index}>
                    <td><input value={line.description} onChange={(e) => updateLine(index, { description: e.target.value })} /></td>
                    <td><input value={line.hours} onChange={(e) => updateLine(index, { hours: e.target.value })} /></td>
                    <td><input value={line.billRate} onChange={(e) => updateLine(index, { billRate: e.target.value })} /></td>
                    <td><input value={line.amount} onChange={(e) => updateLine(index, { amount: e.target.value })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="facts">
            <article className="fact"><span>{t('Subtotal')}</span><strong>{draft.subtotal}</strong></article>
            <article className="fact"><span>{t('VAT')}</span><strong>{draft.vat || '0.00'}</strong></article>
            <article className="fact"><span>{t('Invoice total')}</span><strong>{draft.total}</strong></article>
          </div>
          <div className="actions">
            <button className="button" type="submit">{t('Save draft')}</button>
            <button className="button button-quiet" type="button" onClick={(event) => create(event, { preview: true })}>{t('Save & preview PDF')}</button>
          </div>
        </form>
      ) : null}
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('Number')}</th><th>{t('Client')}</th><th>{t('Total')}</th><th>{t('Paid')}</th><th>{t('Balance')}</th><th>{t('Status')}</th><th /></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td><Link to={`/hr/invoices/${row.id}`}>{row.number}</Link></td>
                <td>{row.clientName}</td>
                <td>{row.total}</td>
                <td>{row.paidTotal}</td>
                <td>{row.balance}</td>
                <td><span className="pill">{statusLabel(t, row.status)}</span></td>
                <td className="row-actions">
                  {row.status === 'final' && Number(row.balance) > 0 ? (
                    <Link className="button" to={`/hr/invoices/${row.id}`}>{t('Record payment')}</Link>
                  ) : null}
                  <button
                    className="button button-quiet"
                    type="button"
                    onClick={() => setPdfPreview({
                      title: row.number,
                      src: api.invoicePdfUrl(row.id),
                      downloadHref: api.invoicePdfUrl(row.id, { download: true }),
                    })}
                  >
                    {t('Preview')}
                  </button>
                  <a className="button button-quiet" href={api.invoicePdfUrl(row.id, { download: true })}>{t('Download')}</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </section>
  );
}
