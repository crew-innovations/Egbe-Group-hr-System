import { useT } from '../i18n';
import { IconButton } from '../icons';

export function PdfPreviewModal({ title, src, downloadHref, onClose }) {
  const { t } = useT();
  if (!src) return null;
  return (
    <div className="modal-backdrop pdf-modal-backdrop" role="dialog" aria-modal="true" aria-label={title || 'PDF preview'}>
      <div className="modal-card pdf-modal">
        <div className="modal-head pdf-modal-head">
          <div>
            <p className="eyebrow">{t('Document')}</p>
            <h2>{title || 'PDF preview'}</h2>
          </div>
          <div className="actions">
            {downloadHref ? (
              <a className="button" href={downloadHref} download>
                {t('Download PDF')}
              </a>
            ) : null}
            <IconButton name="close" label="Close" onClick={onClose} />
          </div>
        </div>
        <div className="pdf-modal-body">
          <iframe className="pdf-frame" src={src} title={title || 'PDF'} />
          <p className="hint pdf-mobile-fallback">
            If the preview does not scroll here,{' '}
            {downloadHref ? <a href={downloadHref}>download the PDF</a> : <a href={src} target="_blank" rel="noreferrer">open it</a>}
            .
          </p>
        </div>
      </div>
    </div>
  );
}
