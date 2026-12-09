import { useT } from '../i18n';
import { IconButton } from '../icons';
import { SiteMapPicker } from './SiteMapPicker';

function statusTone(status) {
  if (status === 'rejected') return 'pill-bad';
  if (status === 'pending') return 'pill-wait';
  return '';
}

export function ShiftDetailModal({ shift, onClose, onRespond, busy, rejectReason, onRejectReason }) {
  const { t } = useT();
  if (!shift) return null;
  const hasMap = Number.isFinite(Number(shift.siteLat)) && Number.isFinite(Number(shift.siteLng));
  const pending = shift.assignmentStatus === 'pending';

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-card shift-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('Shift details')}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head shift-detail-head">
          <div className="shift-detail-title">
            <p className="eyebrow">{shift.clientName}</p>
            <h2>{shift.siteName}</h2>
            <p className="hint">{shift.workDate} · {shift.startTime}–{shift.endTime}</p>
          </div>
          <IconButton name="close" label="Close" onClick={onClose} />
        </div>

        <div className="shift-detail-body">
          <div className="shift-detail-status">
            <span className={`pill ${statusTone(shift.assignmentStatus)}`}>{shift.assignmentStatus || '—'}</span>
            {shift.payAmount ? <strong>AED {shift.payAmount} / day</strong> : null}
          </div>

          <div className="shift-detail-facts">
            <article className="shift-detail-fact"><span>{t('Client')}</span><strong>{shift.clientName || '—'}</strong></article>
            <article className="shift-detail-fact"><span>{t('Site')}</span><strong>{shift.siteName || '—'}</strong></article>
            <article className="shift-detail-fact"><span>{t('Date')}</span><strong>{shift.workDate}</strong></article>
            <article className="shift-detail-fact"><span>{t('Time')}</span><strong>{shift.startTime}–{shift.endTime}</strong></article>
            <article className="shift-detail-fact"><span>{t('Pay')}</span><strong>{shift.payAmount ? `${t('AED')} ${shift.payAmount}/${t('day')}` : t('Not set')}</strong></article>
            <article className="shift-detail-fact"><span>{t('Type')}</span><strong>{shift.indoorOutdoor || '—'}</strong></article>
          </div>

          {shift.siteAddress ? <p className="shift-detail-note"><strong>{t('Address:')}</strong> {shift.siteAddress}</p> : null}
          {shift.siteSupervisor ? <p className="shift-detail-note"><strong>{t('Supervisor:')}</strong> {shift.siteSupervisor}</p> : null}
          {shift.siteInduction ? <p className="shift-detail-note"><strong>{t('Induction:')}</strong> {shift.siteInduction}</p> : null}
          {shift.notes ? <p className="shift-detail-note"><strong>{t('Notes:')}</strong> {shift.notes}</p> : null}
          {shift.rejectReason ? <p className="banner banner-bad">{t('Rejected: ')}{shift.rejectReason}</p> : null}

          <div className="shift-detail-map-block">
            <h3>{t('Site location')}</h3>
            {hasMap ? (
              <div className="shift-detail-map">
                <SiteMapPicker
                  lat={shift.siteLat}
                  lng={shift.siteLng}
                  radiusM={shift.siteRadiusM || 150}
                  disabled
                />
              </div>
            ) : (
              <div className="empty-card">{t('No map pin is set for this site yet. Ask office to set the site location.')}</div>
            )}
          </div>
        </div>

        {pending ? (
          <div className="shift-detail-respond">
            <label>{t('Reject reason (required to reject)')}
              <input
                value={rejectReason || ''}
                onChange={(event) => onRejectReason?.(event.target.value)}
                placeholder={t('Why you cannot take this shift')}
              />
            </label>
            <div className="actions shift-detail-actions">
              <button className="button" type="button" disabled={busy} onClick={() => onRespond?.('accepted')}>
                {busy ? '…' : t('Accept shift')}
              </button>
              <button className="button button-quiet" type="button" disabled={busy} onClick={() => onRespond?.('rejected')}>
                {t('Reject')}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
