import { SiteMapPicker } from './SiteMapPicker';

function statusTone(status) {
  if (status === 'rejected') return 'pill-bad';
  if (status === 'pending') return 'pill-wait';
  return '';
}

export function ShiftDetailModal({ shift, onClose, onRespond, busy, rejectReason, onRejectReason }) {
  if (!shift) return null;
  const hasMap = Number.isFinite(Number(shift.siteLat)) && Number.isFinite(Number(shift.siteLng));
  const pending = shift.assignmentStatus === 'pending';

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Shift details" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">{shift.clientName}</p>
            <h2>{shift.siteName}</h2>
            <p className="hint">{shift.workDate} · {shift.startTime}–{shift.endTime}</p>
          </div>
          <button className="button button-quiet" type="button" onClick={onClose}>Close</button>
        </div>

        <div className="stack" style={{ padding: '0 1.1rem 1.1rem' }}>
          <div className="row-actions" style={{ justifyContent: 'space-between' }}>
            <span className={`pill ${statusTone(shift.assignmentStatus)}`}>{shift.assignmentStatus || '—'}</span>
            {shift.payAmount ? <strong>AED {shift.payAmount} / day</strong> : null}
          </div>

          <div className="facts">
            <article className="fact"><span>Client</span><strong>{shift.clientName || '—'}</strong></article>
            <article className="fact"><span>Site</span><strong>{shift.siteName || '—'}</strong></article>
            <article className="fact"><span>Date</span><strong>{shift.workDate}</strong></article>
            <article className="fact"><span>Time</span><strong>{shift.startTime}–{shift.endTime}</strong></article>
            <article className="fact"><span>Pay</span><strong>{shift.payAmount ? `AED ${shift.payAmount}/day` : 'Not set'}</strong></article>
            <article className="fact"><span>Type</span><strong>{shift.indoorOutdoor || '—'}</strong></article>
          </div>

          {shift.siteAddress ? <p><strong>Address:</strong> {shift.siteAddress}</p> : null}
          {shift.siteSupervisor ? <p><strong>Supervisor:</strong> {shift.siteSupervisor}</p> : null}
          {shift.siteInduction ? <p><strong>Induction:</strong> {shift.siteInduction}</p> : null}
          {shift.notes ? <p><strong>Notes:</strong> {shift.notes}</p> : null}
          {shift.rejectReason ? <p className="banner banner-bad">Rejected: {shift.rejectReason}</p> : null}

          <div>
            <h3 style={{ marginBottom: '0.4rem' }}>Site location</h3>
            {hasMap ? (
              <SiteMapPicker
                lat={shift.siteLat}
                lng={shift.siteLng}
                radiusM={shift.siteRadiusM || 150}
                disabled
              />
            ) : (
              <div className="empty-card">No map pin is set for this site yet. Ask office to set the site location.</div>
            )}
          </div>

          {pending ? (
            <div className="stack">
              <label>Reject reason (required to reject)
                <input
                  value={rejectReason || ''}
                  onChange={(event) => onRejectReason?.(event.target.value)}
                  placeholder="Why you cannot take this shift"
                />
              </label>
              <div className="actions">
                <button className="button" type="button" disabled={busy} onClick={() => onRespond?.('accepted')}>
                  {busy ? '…' : 'Accept shift'}
                </button>
                <button className="button button-quiet" type="button" disabled={busy} onClick={() => onRespond?.('rejected')}>
                  Reject
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
