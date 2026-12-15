import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useT, statusLabel } from '../i18n';
import { ListShell } from '../components/ListShell';
import { PdfPreviewModal } from './PdfPreviewModal';

export function ClientInvoices() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [pdfPreview, setPdfPreview] = useState(null);

  useEffect(() => {
    api.clientInvoices()
      .then((data) => setRows(data.invoices || []))
      .catch((err) => setError(err.message));
  }, []);

  const openBalance = useMemo(
    () => rows.reduce((sum, row) => sum + Number(row.balance || 0), 0),
    [rows],
  );

  if (error) return <p className="page banner banner-bad">{error}</p>;

  return (
    <ListShell
      eyebrow={t('Billing')}
      title={t('Invoices')}
      lede={t('Preview or download branded tax invoices for your company.')}
      secondary={(
        <Link className="button button-quiet" to="/client/recruitment/finance">
          {t('Recruitment fees')}
        </Link>
      )}
      stats={[
        { key: 'count', label: 'Invoices', value: rows.length, tone: 'green' },
        { key: 'bal', label: 'Open balance', value: `${openBalance.toFixed(2)} AED`, tone: 'amber' },
      ]}
    >
      {!rows.length ? (
        <p className="empty-card">{t('No invoices yet.')}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Number')}</th>
                <th>{t('Total')}</th>
                <th>{t('Paid')}</th>
                <th>{t('Balance')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.number}</strong></td>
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
                    <a className="button button-quiet" href={api.invoicePdfUrl(row.id, { download: true })}>
                      {t('Download')}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </ListShell>
  );
}
