import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { Notice, useToast } from '../toast';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PageSkeleton } from './Skeleton';

export function Invoice() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [invoice, setInvoice] = useState(null);
  const [pay, setPay] = useState({ amount: '', method: 'transfer', chequeDate: '', note: '' });
  const [error, setError] = useState('');
  const [pdfPreview, setPdfPreview] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);

  function load() {
    api.invoice(id).then(setInvoice).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  const isAdmin = user.role === 'administrator';
  const canBill = user.caps.clientWrite || user.caps.workerEditPay || isAdmin;
  const canEdit = Boolean(invoice) && canBill
    && (invoice.status === 'draft' || (isAdmin && Number(invoice.paidTotal || 0) <= 0));
  const linesLocked = Boolean(invoice) && invoice.status !== 'draft'
    && (invoice.lines || []).some((line) => Number(line.jobOrderId) > 0);
  const canDelete = Boolean(invoice) && (invoice.status === 'draft' ? (user.caps.clientWrite || isAdmin) : isAdmin);

  function openEdit() {
    setEdit({
      number: invoice.number,
      period: invoice.period || '',
      notes: invoice.notes || '',
      vat: invoice.vat,
      autoVat: false,
      deduction: invoice.deduction || '0',
      lines: (invoice.lines || []).map((line) => ({
        id: line.id,
        description: line.description,
        hours: String(line.hours ?? ''),
        billRate: String(line.billRate ?? ''),
        amount: String(line.amount ?? ''),
        linked: Boolean(line.timesheetLineId || line.jobOrderId),
      })),
    });
  }

  // Opened from the invoice list's "Edit" link.
  useEffect(() => {
    if (invoice && searchParams.get('edit') === '1' && !edit && canEdit) openEdit();
  }, [invoice, searchParams]);

  function closeEdit() {
    setEdit(null);
    if (searchParams.get('edit')) setSearchParams({}, { replace: true });
  }

  function setLine(index, patch) {
    setEdit((current) => {
      const lines = current.lines.map((line, i) => {
        if (i !== index) return line;
        const next = { ...line, ...patch };
        // Standard invoices: keep amount = days/hours × rate while those are being typed.
        if (invoice.format !== 'monthly_prorata' && ('hours' in patch || 'billRate' in patch)) {
          const hours = Number(next.hours || 0);
          const rate = Number(next.billRate || 0);
          next.amount = (Math.max(0, hours) * Math.max(0, rate)).toFixed(2);
        }
        return next;
      });
      return { ...current, lines };
    });
  }

  async function saveEdit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      if (!linesLocked) {
        const proRata = invoice.format === 'monthly_prorata';
        const badLine = edit.lines.find((line) => {
          const hours = Number(line.hours || 0);
          if (proRata) return hours <= 0 || hours > 31;
          return hours < 0;
        });
        if (badLine) {
          throw new Error(
            proRata
              ? 'Duty days must be between 1 and 31 on each invoice line.'
              : 'Hours cannot be negative on an invoice line.',
          );
        }
      }
      const body = {
        number: edit.number,
        period: edit.period,
        notes: edit.notes,
        vat: edit.autoVat ? '' : edit.vat,
        deduction: edit.deduction,
      };
      if (!linesLocked) {
        body.lines = edit.lines.map((line) => ({
          id: line.id || undefined,
          description: line.description,
          hours: line.hours,
          billRate: line.billRate,
          amount: invoice.format === 'monthly_prorata' ? '' : line.amount,
        }));
      }
      await api.updateInvoice(invoice.id, body);
      toast.success(`Invoice ${edit.number} updated.`);
      closeEdit();
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeInvoice() {
    const paidNote = Number(invoice.paidTotal || 0) > 0
      ? ` Its ${invoice.paidTotal} AED of recorded payments will also be removed from the client statement.`
      : '';
    if (!window.confirm(`Delete invoice ${invoice.number}? This cannot be undone.${paidNote}`)) return;
    try {
      await api.deleteInvoice(invoice.id);
      toast.success(`Invoice ${invoice.number} deleted.`);
      navigate('/hr/invoices');
    } catch (err) {
      toast.error(err.message);
    }
  }

  if (error && !invoice) return <p className="page banner banner-bad">{error}</p>;
  if (!invoice) return <PageSkeleton />;

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/invoices">{t('Invoices')}</Link></p>
      <h1>{invoice.number}</h1>
      <p className="lede">{invoice.clientName} · {invoice.status} · margin {invoice.margin} AED</p>
      <Notice error={error} />
      <div className="facts">
        <article className="fact"><span>Subtotal (line amounts)</span><strong>{invoice.subtotal}</strong></article>
        <article className="fact"><span>{t('VAT')}</span><strong>{invoice.vat}</strong></article>
        {invoice.format === 'monthly_prorata' ? (
          <article className="fact"><span>{t('Deduction')}</span><strong>{invoice.deduction}</strong></article>
        ) : null}
        <article className="fact"><span>{t('Total')}</span><strong>{invoice.total}</strong></article>
        <article className="fact"><span>{t('Balance')}</span><strong>{invoice.balance}</strong></article>
      </div>
      <p className="hint">{t('Invoice PDF uses your company address, TRN, VAT number, and bank details from')}<Link to="/hr/settings">{t('Settings')}</Link>.</p>
      <div className="actions">
        <button
          className="button button-quiet"
          type="button"
          onClick={() => setPdfPreview({
            title: invoice.number,
            src: api.invoicePdfUrl(invoice.id),
            downloadHref: api.invoicePdfUrl(invoice.id, { download: true }),
          })}
        >
          {t('Preview PDF')}
        </button>
        <a className="button button-quiet" href={api.invoicePdfUrl(invoice.id, { download: true })}>{t('Download PDF')}</a>
        {invoice.status === 'draft' && (user.caps.clientWrite || user.role === 'administrator') ? (
          <button className="button" type="button" onClick={async () => {
            try {
              await api.finaliseInvoice(invoice.id);
              toast.success('Invoice finalised.');
              load();
            } catch (err) {
              const late = /14 days/i.test(err.message || '');
              if (late && window.confirm(`${err.message}\n\nFinalise anyway as a late issue?`)) {
                try {
                  await api.finaliseInvoice(invoice.id, { confirmLateIssue: true });
                  toast.success('Invoice finalised (late issue confirmed).');
                  load();
                  return;
                } catch (retryErr) {
                  setError(retryErr.message);
                  toast.error(retryErr.message);
                  return;
                }
              }
              setError(err.message);
              toast.error(err.message);
            }
          }}>{t('Finalise')}</button>
        ) : null}
        {canEdit && !edit ? (
          <button className="button button-quiet" type="button" onClick={openEdit}>{t('Edit')}</button>
        ) : null}
        {canDelete ? (
          <button className="button button-quiet button-danger-quiet" type="button" onClick={removeInvoice}>{t('Delete')}</button>
        ) : null}
      </div>
      {invoice.status !== 'draft' && !isAdmin ? (
        <p className="hint">{t('Final invoices can only be changed or deleted by an administrator.')}</p>
      ) : null}
      {edit ? (
        <form className="panel form-card" onSubmit={saveEdit}>
          <h2>{t('Edit invoice')}</h2>
          {invoice.status !== 'draft' ? (
            <p className="hint">{t('This invoice is final. Saving updates the charge on the client statement to the new total.')}</p>
          ) : null}
          <div className="grid">
            <label>{t('Invoice number')}<input required value={edit.number} onChange={(e) => setEdit({ ...edit, number: e.target.value })} /></label>
            <label>{t('Period')}<input type="month" value={edit.period} onChange={(e) => setEdit({ ...edit, period: e.target.value })} /></label>
            <label>{t('VAT')}
              <input
                value={edit.autoVat ? '' : edit.vat}
                disabled={edit.autoVat}
                placeholder={edit.autoVat ? t('Calculated on save') : ''}
                onChange={(e) => setEdit({ ...edit, vat: e.target.value })}
              />
            </label>
            {invoice.format === 'monthly_prorata' ? (
              <label>{t('Deduction')}<input value={edit.deduction} onChange={(e) => setEdit({ ...edit, deduction: e.target.value })} /></label>
            ) : null}
          </div>
          {invoice.format === 'monthly_prorata' ? (
            <label className="check">
              <input type="checkbox" checked={edit.autoVat} onChange={(e) => setEdit({ ...edit, autoVat: e.target.checked })} />
              {t('Recalculate VAT from the new subtotal')}
            </label>
          ) : null}
          <label>{t('Notes')}<textarea rows={2} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label>
          {linesLocked ? (
            <p className="hint">{t('Lines of a final job-order invoice cannot be changed. Delete the invoice and bill the job orders again to change them.')}</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Line')}</th>
                    <th>{invoice.format === 'monthly_prorata' ? t('Days') : t('Hours')}</th>
                    <th>{t('Rate')}</th>
                    <th>{t('Amount')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {edit.lines.map((line, index) => (
                    <tr key={line.id || `new-${index}`}>
                      <td><input aria-label={t('Line')} value={line.description} onChange={(e) => setLine(index, { description: e.target.value })} /></td>
                      <td><input aria-label={t('Hours')} inputMode="decimal" value={line.hours} onChange={(e) => setLine(index, { hours: e.target.value })} /></td>
                      <td><input aria-label={t('Rate')} inputMode="decimal" value={line.billRate} onChange={(e) => setLine(index, { billRate: e.target.value })} /></td>
                      <td>
                        {invoice.format === 'monthly_prorata' ? (
                          <span className="hint">{t('Calculated on save')}</span>
                        ) : (
                          <input aria-label={t('Amount')} inputMode="decimal" value={line.amount} onChange={(e) => setLine(index, { amount: e.target.value })} />
                        )}
                      </td>
                      <td className="row-actions">
                        <button
                          className="button button-quiet button-danger-quiet"
                          type="button"
                          disabled={edit.lines.length <= 1}
                          title={line.linked ? t('Removing this line frees its timesheet hours to be billed again.') : undefined}
                          onClick={() => setEdit({ ...edit, lines: edit.lines.filter((_, i) => i !== index) })}
                        >
                          {t('Remove')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="actions">
            {!linesLocked ? (
              <button
                className="button button-quiet"
                type="button"
                onClick={() => setEdit({ ...edit, lines: [...edit.lines, { id: null, description: '', hours: '', billRate: '', amount: '', linked: false }] })}
              >
                {t('Add line')}
              </button>
            ) : null}
            <button className="button" type="submit" disabled={saving}>{saving ? t('Saving…') : t('Save changes')}</button>
            <button className="button button-quiet" type="button" onClick={closeEdit}>{t('Cancel')}</button>
          </div>
        </form>
      ) : null}
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('Line')}</th><th>{t('Hours')}</th><th>{t('Rate')}</th><th>{t('Amount')}</th></tr></thead>
          <tbody>
            {(invoice.lines || []).map((line) => (
              <tr key={line.id}>
                <td>{line.description}</td>
                <td>{line.hours}</td>
                <td>{line.billRate}</td>
                <td>{line.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {invoice.status === 'final' && Number(invoice.balance) > 0.001 ? (
        <form className="panel form-card" onSubmit={async (event) => {
          event.preventDefault();
          try {
            const result = await api.payInvoice(invoice.id, {
              ...pay,
              amount: pay.amount || invoice.balance,
            });
            toast.success(result.payment?.fullyPaid
              ? 'Full amount received — invoice cleared.'
              : 'Client payment recorded.');
            setPay({ amount: '', method: 'transfer', chequeDate: '', note: '' });
            load();
          } catch (err) {
            setError(err.message);
            toast.error(err.message);
          }
        }}>
          <h2>{t('Record amount received from client')}</h2>
          <p className="hint">
            Open balance <strong>{invoice.balance}</strong> AED. Recording payment reduces open AR for this client.
          </p>
          <div className="grid">
            <label>Amount received
              <input
                required
                value={pay.amount}
                placeholder={invoice.balance}
                onChange={(e) => setPay({ ...pay, amount: e.target.value })}
              />
            </label>
            <label>Method
              <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                <option value="transfer">{t('Transfer')}</option>
                <option value="cheque">{t('Cheque')}</option>
                <option value="cash">{t('Cash')}</option>
              </select>
            </label>
            <label>{t('Cheque date')}<input type="date" value={pay.chequeDate} onChange={(e) => setPay({ ...pay, chequeDate: e.target.value })} /></label>
            <label>{t('Note / bank ref')}<input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></label>
          </div>
          <div className="actions">
            <button className="button" type="submit">{t('Save client payment')}</button>
            <button
              className="button button-quiet"
              type="button"
              onClick={() => setPay({ ...pay, amount: invoice.balance })}
            >
              Fill full balance
            </button>
          </div>
        </form>
      ) : null}
      {invoice.status === 'final' && Number(invoice.balance) <= 0.001 ? (
        <p className="banner">Fully received from client — open balance is 0.</p>
      ) : null}
      {(invoice.payments || []).length ? (
        <ul className="plain">
          {invoice.payments.map((p) => <li key={p.id}>{p.paidAt}: {p.amount} via {p.method}</li>)}
        </ul>
      ) : null}
      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </section>
  );
}
