import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { Notice } from '../toast';

export function RecruitmentReports() {
  const { user } = useAuth();
  const { t } = useT();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  function load() {
    api.recruitmentReportSummary({ from, to })
      .then(setData)
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.recruitmentRead && !user.caps.candidateRead) return;
    load();
  }, [user]);

  if (!user.caps.recruitmentRead && !user.caps.candidateRead) {
    return <p className="page">{t('You do not have access to this screen.')}</p>;
  }

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Recruitment reports')}
      lede={t('Requests, placements, fees collected, and refunds.')}
      toolbar={(
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <label>{t('From')}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>{t('To')}<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <div className="form-actions"><button className="button" type="button" onClick={load}>{t('Refresh')}</button></div>
        </div>
      )}
    >
      <Notice error={error} onShown={() => setError('')} />
      {!data ? <p className="hint">{t('Loading…')}</p> : (
        <div className="facts">
          <article className="fact">
            <span>{t('Fees paid')}</span>
            <strong>{data.feesPaid} AED</strong>
          </article>
          <article className="fact">
            <span>{t('Fees due (invoiced)')}</span>
            <strong>{data.feesDue} AED</strong>
          </article>
          <article className="fact">
            <span>{t('Refunded')}</span>
            <strong>{data.refunded} AED</strong>
          </article>
          <article className="fact">
            <span>{t('Requests by status')}</span>
            {(data.requests || []).map((row) => (
              <p key={row.status}>{String(row.status).replace(/_/g, ' ')}: <strong>{row.count}</strong></p>
            ))}
          </article>
          <article className="fact">
            <span>{t('Placements by status')}</span>
            {(data.placements || []).map((row) => (
              <p key={row.status}>{String(row.status).replace(/_/g, ' ')}: <strong>{row.count}</strong></p>
            ))}
          </article>
        </div>
      )}
    </ListShell>
  );
}
