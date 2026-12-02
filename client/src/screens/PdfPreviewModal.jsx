export function PdfPreviewModal({ title, src, downloadHref, onClose }) {
  if (!src) return null;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title || 'PDF preview'}>
      <div className="modal-card pdf-modal">
        <div className="modal-head">
          <div>
            <p className="eyebrow">Document</p>
            <h2>{title || 'PDF preview'}</h2>
          </div>
          <div className="actions">
            {downloadHref ? (
              <a className="button" href={downloadHref} download>
                Download PDF
              </a>
            ) : null}
            <button className="button button-quiet" type="button" onClick={onClose}>Close</button>
          </div>
        </div>
        <object className="pdf-frame" data={src} type="application/pdf" title={title || 'PDF'}>
          <p className="hint">
            Preview unavailable in this browser.{' '}
            {downloadHref ? <a href={downloadHref}>Download the PDF</a> : null}
          </p>
        </object>
      </div>
    </div>
  );
}
