import { useEffect, useState } from 'react';
import { useT, statusLabel } from '../i18n';
import { api } from '../api';
import { PdfPreviewModal } from './PdfPreviewModal';

export function ClientInvoices() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [pdfPreview, setPdfPreview] = useState(null);

  useEffect(() => {
    api.clientInvoices().then((data) => setRows(data.invoices || [])).catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="page banner banner-bad">{error}</p>;

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Billing</p>
          <h1>{t('Invoices')}</h1>
          <p className="lede">Preview or download branded tax invoices for your company.</p>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('Number')}</th><th>{t('Total')}</th><th>{t('Paid')}</th><th>{t('Balance')}</th><th>{t('Status')}</th><th /></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.number}</td>
                <td>{row.total}</td>
                <td>{row.paidTotal}</td>
                <td>{row.balance}</td>
                <td>{statusLabel(t, row.status)}</td>
                <td className="row-actions">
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
