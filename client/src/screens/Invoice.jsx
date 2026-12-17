import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { useToast } from '../toast';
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

  function load() {
    api.invoice(id).then(setInvoice).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (error && !invoice) return <p className="page banner banner-bad">{error}</p>;
  if (!invoice) return <PageSkeleton />;

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/invoices">{t('Invoices')}</Link></p>
      <h1>{invoice.number}</h1>
      <p className="lede">{invoice.clientName} · {invoice.status} · margin {invoice.margin} AED</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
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
      </div>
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
