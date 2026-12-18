import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { Notice } from '../toast';

const STATUSES = [
  'selected_by_client', 'offer_in_progress', 'offer_sent', 'offer_accepted',
  'offer_declined', 'joining_pending', 'joined', 'placement_completed', 'placement_cancelled',
];

export function RecruitmentPlacements() {
  const { user } = useAuth();
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({});

  function load() {
    api.recruitmentPlacements()
      .then((data) => setRows(data.placements || []))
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
      title={t('Placements')}
      lede={t('Selection, offer, joining, and fee trigger — separate from ops worker placements.')}
      stats={[
        { key: 'all', label: 'Placements', value: rows.length, tone: 'green' },
        {
          key: 'open',
          label: 'In progress',
          value: rows.filter((r) => !['completed', 'cancelled', 'failed'].includes(String(r.status || ''))).length,
          tone: 'amber',
        },
      ]}
    >
      <Notice error={error} onShown={() => setError('')} />
      {!rows.length ? (
        <div className="empty-card">
          <p>{t('No recruitment placements yet.')}</p>
          <p className="hint">{t('Placements appear after a client selects a shared candidate.')}</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Candidate')}</th>
                <th>{t('Client')}</th>
                <th>{t('Request')}</th>
                <th>{t('Offer')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.anonymousCode || row.candidateName}</strong>
                    {row.candidateName ? <div className="hint">{row.candidateName}</div> : null}
                  </td>
                  <td>{row.clientName}</td>
                  <td>{row.requestReference}</td>
                  <td>{row.offerSalary || '—'}<div className="hint">{row.expectedJoiningDate || row.actualJoiningDate}</div></td>
                  <td>{String(row.status || '').replace(/_/g, ' ')}</td>
                  <td>
                    <button
                      className="button button-quiet"
                      type="button"
                      onClick={() => {
                        setSelected(row);
                        setForm({
                          status: row.status,
                          offerStatus: row.offerStatus,
                          offerSalary: row.offerSalary || '',
                          expectedJoiningDate: row.expectedJoiningDate || '',
                          actualJoiningDate: row.actualJoiningDate || '',
                          notes: row.notes || '',
                          identityReveal: false,
                        });
                      }}
                    >
                      {t('Update')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected ? (
        <SectionCard title={`${t('Placement')} · ${selected.anonymousCode || selected.candidateName}`}>
          <div className="form-grid">
            <label>{t('Status')}
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
              </select>
            </label>
            <label>{t('Offer salary')}<input value={form.offerSalary} onChange={(e) => setForm({ ...form, offerSalary: e.target.value })} /></label>
            <label>{t('Expected joining')}<input type="date" value={form.expectedJoiningDate} onChange={(e) => setForm({ ...form, expectedJoiningDate: e.target.value })} /></label>
            <label>{t('Actual joining')}<input type="date" value={form.actualJoiningDate} onChange={(e) => setForm({ ...form, actualJoiningDate: e.target.value })} /></label>
            <label>{t('Notes')}<textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
            {user.caps.recruitmentApprove ? (
              <label className="check-row">
                <input type="checkbox" checked={form.identityReveal} onChange={(e) => setForm({ ...form, identityReveal: e.target.checked })} />
                {t('Reveal candidate identity to client (agreement required)')}
              </label>
            ) : null}
          </div>
          <div className="form-actions">
            <button
              className="button"
              type="button"
              onClick={async () => {
                try {
                  await api.updateRecruitmentPlacement(selected.id, form);
                  setSelected(null);
                  load();
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              {t('Save')}
            </button>
            <button className="button button-quiet" type="button" onClick={() => setSelected(null)}>{t('Close')}</button>
          </div>
        </SectionCard>
      ) : null}
    </ListShell>
  );
}
