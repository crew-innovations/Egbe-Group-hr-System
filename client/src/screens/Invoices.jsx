import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { Notice, useToast } from '../toast';
import { PdfPreviewModal } from './PdfPreviewModal';

function monthNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

const emptyLine = () => ({ description: '', hours: '', billRate: '', amount: '' });
const DEFAULT_WORKING_DAYS = 28;
/** EGBE paper-template invoice: monthly salary pro-rated by duty days. */
const PRORATA = 'monthly_prorata';
const PRORATA_DAYS = 28;

/** Template daily rate: monthly ÷ 28, cut (not rounded) to 2 decimals — 1650 ÷ 28 = 58.92. */
function proRataDaily(monthly, divisor = PRORATA_DAYS) {
  const value = money(monthly);
  if (value <= 0) return 0;
  return Math.floor((value / divisor) * 100 + 1e-7) / 100;
}

function money(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function moneyText(value) {
  return money(value).toFixed(2);
}

/** Official tax invoice: Amount = Duty days × (Monthly salary ÷ working days). */
function lineAmount(line, workingDays = DEFAULT_WORKING_DAYS, format = 'standard') {
  const days = money(line.hours);
  const monthly = money(line.billRate);
  if (format === PRORATA && days > 0 && monthly > 0) {
    return Math.round(days * proRataDaily(monthly) * 100) / 100;
  }
  const daysDivisor = Number(workingDays) > 0 ? Number(workingDays) : DEFAULT_WORKING_DAYS;
  if (days > 0 && monthly > 0) {
    return days * (monthly / daysDivisor);
  }
  if (line.amount !== undefined && line.amount !== '') return money(line.amount);
  return 0;
}

/** Standard: VAT only when typed. Pro-rata: blank VAT = vatPercent of subtotal; deduction comes off the total. */
function totalsFromLines(lines, vatValue = '0', workingDays = DEFAULT_WORKING_DAYS, opts = {}) {
  const format = opts.format || 'standard';
  const subtotal = (lines || []).reduce((sum, line) => sum + lineAmount(line, workingDays, format), 0);
  const vatBlank = vatValue === '' || vatValue === undefined;
  const vat = format === PRORATA && vatBlank
    ? Math.round(subtotal * Number(opts.vatPercent ?? 5)) / 100
    : money(vatValue);
  const deduction = format === PRORATA ? Math.max(0, money(opts.deduction)) : 0;
  return {
    subtotal: moneyText(subtotal),
    vat: moneyText(vat),
    deduction: moneyText(deduction),
    total: moneyText(Math.max(0, subtotal + vat - deduction)),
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
    format: 'standard',
    deduction: '',
  });
  const [error, setError] = useState('');
  const [prefillWarnings, setPrefillWarnings] = useState([]);
  const [jobOrderSummaries, setJobOrderSummaries] = useState([]);
  const [billingMode, setBillingMode] = useState('');
  const [pdfPreview, setPdfPreview] = useState(null);
  const [aged, setAged] = useState(null);
  const [margin, setMargin] = useState(null);
  const [workingDays, setWorkingDays] = useState(DEFAULT_WORKING_DAYS);
  const [vatPercent, setVatPercent] = useState(5);
  const canWrite = user.caps.clientWrite;

  const isAdmin = user?.role === 'administrator';

  async function removeInvoice(row) {
    const paidNote = Number(row.paidTotal || 0) > 0 ? ` Its ${row.paidTotal} AED of payments will also be removed from the client statement.` : '';
    if (!window.confirm(`Delete invoice ${row.number}? This cannot be undone.${paidNote}`)) return;
    try {
      await api.deleteInvoice(row.id);
      toast.success(`Invoice ${row.number} deleted.`);
      load();
    } catch (err) {
      toast.error(err.message);
    }
  }

  function load() {
    api.invoices().then((data) => setRows(data.invoices || [])).catch((err) => setError(err.message));
    api.clients().then((data) => setClients(data.clients || [])).catch(() => {});
    api.invoicesAged().then(setAged).catch(() => setAged(null));
    api.marginReport(draft.period).then(setMargin).catch(() => setMargin(null));
    api.settings().then((data) => {
      const days = Number(data.invoiceWorkingDays || DEFAULT_WORKING_DAYS);
      setWorkingDays(days > 0 ? days : DEFAULT_WORKING_DAYS);
      const pct = Number(data.vatPercent);
      if (Number.isFinite(pct) && pct >= 0) setVatPercent(pct);
    }).catch(() => {});
  }

  useEffect(() => {
    if (user.caps.clientRead) load();
  }, [user]);

  if (!user.caps.clientRead) return <p className="page">You do not have access to this screen.</p>;

  function totalsOpts(d) {
    return { format: d.format, deduction: d.deduction, vatPercent };
  }

  function applyTotals(nextDraft) {
    const totals = totalsFromLines(nextDraft.lines, nextDraft.vat, workingDays, totalsOpts(nextDraft));
    return {
      ...nextDraft,
      subtotal: totals.subtotal,
      total: totals.total,
      autoVat: totals.vat,
      // Keep VAT blank until someone types it; blank means 0 on the invoice.
      vat: nextDraft.vat === '' || nextDraft.vat === undefined ? '' : moneyText(money(nextDraft.vat)),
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
          const computed = lineAmount(next, workingDays, current.format);
          next.amount = moneyText(Math.max(0, computed));
        }
        return next;
      });
      return applyTotals({ ...current, lines });
    });
  }

  function setFormat(format) {
    setDraft((current) => {
      const lines = current.lines.map((line) => {
        const computed = lineAmount({ ...line, amount: '' }, workingDays, format);
        return computed > 0 ? { ...line, amount: moneyText(computed) } : line;
      });
      return applyTotals({ ...current, format, lines });
    });
  }

  function applyVatPercent() {
    const subtotal = money(totalsFromLines(draft.lines, '0', workingDays, { format: draft.format }).subtotal);
    const vat = moneyText(subtotal * (vatPercent / 100));
    setDraft((current) => applyTotals({ ...current, vat }));
  }

  async function create(event, { preview = false } = {}) {
    event.preventDefault();
    setError('');
    try {
      const badLine = draft.lines.find((line) => {
        if (!line.description && !line.amount) return false;
        const hours = Number(line.hours || 0);
        if (draft.format === PRORATA) return hours <= 0 || hours > 31;
        return hours < 0;
      });
      if (badLine) {
        throw new Error(
          draft.format === PRORATA
            ? 'Duty days must be between 1 and 31 on each invoice line.'
            : 'Hours cannot be negative on an invoice line.',
        );
      }
      const totals = totalsFromLines(draft.lines, draft.vat, workingDays, totalsOpts(draft));
      const body = {
        clientId: Number(draft.clientId),
        period: draft.period,
        notes: draft.notes,
        format: draft.format,
        deduction: draft.format === PRORATA ? moneyText(money(draft.deduction)) : '0',
        total: totals.total,
        lines: draft.lines
          .filter((line) => line.description || line.amount)
          .map((line) => ({
            description: line.description,
            hours: Number(line.hours || 0),
            billRate: line.billRate,
            amount: moneyText(lineAmount(line, workingDays, draft.format)),
            timesheetLineId: line.timesheetLineId || null,
            jobOrderId: line.jobOrderId || null,
            sourceKey: line.sourceKey || '',
            payCost: line.payCost || '0',
          })),
        vat: draft.vat === '' || draft.vat === undefined ? '' : moneyText(money(draft.vat)),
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
          <p className="lede">
            Tax invoice lines use <strong>Duty days</strong> × (Monthly salary ÷ {workingDays}). Prefill can still pull job-order / hours data.
          </p>
        </div>
      </div>
      <Notice error={error} onShown={() => setError('')} />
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
          <div className="chips" role="group" aria-label={t('Invoice format')}>
            <button type="button" className={draft.format !== PRORATA ? 'chip chip-on' : 'chip'} aria-pressed={draft.format !== PRORATA} onClick={() => setFormat('standard')}>
              {t('Standard')}
            </button>
            <button type="button" className={draft.format === PRORATA ? 'chip chip-on' : 'chip'} aria-pressed={draft.format === PRORATA} onClick={() => setFormat(PRORATA)}>
              {t('EGBE monthly pro-rata')}
            </button>
          </div>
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
            <label>{draft.format === PRORATA ? `VAT (blank = ${vatPercent}%)` : 'VAT (optional)'}
              <input
                value={draft.vat}
                placeholder={draft.format === PRORATA ? draft.autoVat || '0.00' : '0.00'}
                onChange={(e) => {
                  setDraft((current) => applyTotals({ ...current, vat: e.target.value }));
                }}
              />
            </label>
            {draft.format === PRORATA ? (
              <label>{t('Deduction')}
                <input
                  value={draft.deduction}
                  placeholder="0.00"
                  onChange={(e) => {
                    setDraft((current) => applyTotals({ ...current, deduction: e.target.value }));
                  }}
                />
              </label>
            ) : null}
          </div>
          {draft.format === PRORATA ? (
            <p className="hint">
              Matches the EGBE paper invoice: daily rate = monthly salary ÷ {PRORATA_DAYS}, cut to 2 decimals
              (1650 ÷ {PRORATA_DAYS} = 58.92), amount = duty days × daily rate. Example: 29 days × 58.92 = 1708.68.
              VAT is added at {vatPercent}% unless you type a value; deduction comes off the total.
            </p>
          ) : (
            <p className="hint">
              Enter employee name, duty days, and monthly salary. Amount auto-fills as days × (salary ÷ {workingDays}).
              Example: 11 days × (1650 ÷ {workingDays}) = {moneyText(11 * (1650 / workingDays))}.
            </p>
          )}
          <div className="actions">
            {draft.format !== PRORATA ? (
              <button className="button button-quiet" type="button" onClick={prefill}>{t('Prefill unbilled hours')}</button>
            ) : null}
            <button className="button button-quiet" type="button" onClick={() => setDraft(applyTotals({ ...draft, lines: [...draft.lines, emptyLine()] }))}>{t('Add line')}</button>
            {draft.format !== PRORATA ? (
              <button className="button button-quiet" type="button" onClick={applyVatPercent}>{t('Apply')} {vatPercent}% {t('VAT')}</button>
            ) : null}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Employees')}</th>
                  <th>{t('Duty days')}</th>
                  <th>{t('Monthly salary (AED)')}</th>
                  <th>{t('Amount (AED)')}</th>
                </tr>
              </thead>
              <tbody>
                {draft.lines.map((line, index) => (
                  <tr key={index}>
                    <td><input value={line.description} onChange={(e) => updateLine(index, { description: e.target.value })} placeholder="Employee name" /></td>
                    <td><input value={line.hours} onChange={(e) => updateLine(index, { hours: e.target.value })} placeholder="e.g. 29" /></td>
                    <td><input value={line.billRate} onChange={(e) => updateLine(index, { billRate: e.target.value })} placeholder="e.g. 1650" /></td>
                    <td>
                      <input
                        value={line.amount}
                        readOnly={draft.format === PRORATA && money(line.hours) > 0 && money(line.billRate) > 0}
                        onChange={(e) => updateLine(index, { amount: e.target.value })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="facts">
            <article className="fact"><span>{t('Subtotal')}</span><strong>{draft.subtotal}</strong></article>
            <article className="fact"><span>{t('VAT')}</span><strong>{draft.format === PRORATA ? (draft.autoVat || '0.00') : (draft.vat || '0.00')}</strong></article>
            {draft.format === PRORATA ? (
              <article className="fact"><span>{t('Deduction')}</span><strong>{moneyText(money(draft.deduction))}</strong></article>
            ) : null}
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
                  {(canWrite || isAdmin) && (row.status === 'draft' || (isAdmin && Number(row.paidTotal || 0) <= 0)) ? (
                    <Link className="button button-quiet" to={`/hr/invoices/${row.id}?edit=1`}>{t('Edit')}</Link>
                  ) : null}
                  {(canWrite || isAdmin) && (row.status === 'draft' || isAdmin) ? (
                    <button className="button button-quiet button-danger-quiet" type="button" onClick={() => removeInvoice(row)}>
                      {t('Delete')}
                    </button>
                  ) : null}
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
