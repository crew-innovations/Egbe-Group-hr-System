import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { PremiumDrawer } from '../components/PremiumDrawer';
import { Notice } from '../toast';

export function RecruitmentInterviews() {
  const { user } = useAuth();
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);

  function load() {
    api.recruitmentInterviews()
      .then((data) => setRows(data.interviews || []))
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.recruitmentRead && !user.caps.candidateRead) return;
    load();
  }, [user]);

  async function saveInterview({ notifyCandidate = false } = {}) {
    setSaving(true);
    setError('');
    try {
      const result = await api.updateRecruitmentInterview(selected.id, {
        ...form,
        notifyCandidate,
      });
      if (notifyCandidate && result.candidateEmailed) {
        setError('');
      }
      setSelected(null);
      load();
      window.dispatchEvent(new Event('egbe-queues'));
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function emailOnly() {
    setSaving(true);
    setError('');
    try {
      await api.emailRecruitmentInterviewCandidate(selected.id);
      load();
      const refreshed = await api.recruitmentInterviews();
      const next = (refreshed.interviews || []).find((row) => row.id === selected.id);
      if (next) {
        setSelected(next);
        setForm((current) => ({ ...current }));
      }
      window.dispatchEvent(new Event('egbe-queues'));
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (!user.caps.recruitmentRead && !user.caps.candidateRead) {
    return <p className="page">{t('You do not have access to this screen.')}</p>;
  }

  const canWrite = Boolean(user.caps.recruitmentWrite);

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Interviews')}
      lede={t('Schedule client interview requests and email the candidate at the address on their profile.')}
      stats={[
        { key: 'all', label: 'Interviews', value: rows.length, tone: 'green' },
        {
          key: 'open',
          label: 'Need schedule',
          value: rows.filter((r) => !r.scheduledAt).length,
          tone: 'amber',
        },
      ]}
    >
      <Notice error={error} onShown={() => setError('')} />
      {!rows.length ? (
        <div className="empty-card">
          <p>{t('No interviews scheduled.')}</p>
          <p className="hint">{t('Clients request interviews from shared candidate profiles.')}</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Reference')}</th>
                <th>{t('Candidate')}</th>
                <th>{t('Type')}</th>
                <th>{t('When')}</th>
                <th>{t('Email')}</th>
                <th>{t('Attendance')}</th>
                <th>{t('Result')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={selected?.id === row.id ? 'is-selected' : ''}>
                  <td><strong>{row.interviewReference}</strong><div className="hint">R{row.roundNumber}</div></td>
                  <td>
                    {row.candidateName || row.anonymousCode}
                    <div className="hint">{row.clientName}</div>
                    {row.candidateEmail ? <div className="hint">{row.candidateEmail}</div> : (
                      <div className="hint">{t('No email on candidate profile')}</div>
                    )}
                  </td>
                  <td>{row.interviewType}</td>
                  <td>{row.scheduledAt ? String(row.scheduledAt).slice(0, 16) : `${row.preferredDate || ''} ${row.preferredTime || ''}`.trim() || '—'}</td>
                  <td>
                    {row.candidateNotifiedAt
                      ? <span className="hint">{t('Sent')} {String(row.candidateNotifiedAt).slice(0, 16)}</span>
                      : <span className="hint">{t('Not sent')}</span>}
                  </td>
                  <td>{String(row.attendanceStatus || '').replace(/_/g, ' ')}</td>
                  <td>{row.result || '—'}</td>
                  <td>
                    <button
                      className="button"
                      type="button"
                      onClick={() => {
                        setSelected(row);
                        setError('');
                        setForm({
                          scheduledAt: row.scheduledAt ? String(row.scheduledAt).slice(0, 16) : '',
                          location: row.location || '',
                          meetingLink: row.meetingLink || '',
                          meetingPlatform: row.meetingPlatform || '',
                          interviewerName: row.interviewerName || '',
                          instructions: row.instructions || '',
                          candidateConfirmation: row.candidateConfirmation || 'awaiting',
                          clientConfirmation: row.clientConfirmation || 'awaiting',
                          attendanceStatus: row.attendanceStatus || 'awaiting_confirmation',
                          internalNotes: row.internalNotes || '',
                        });
                      }}
                    >
                      {t('Manage')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <PremiumDrawer
        open={Boolean(selected)}
        wide
        title={selected ? `${t('Coordinate')} ${selected.interviewReference}` : t('Interview')}
        subtitle={selected ? (selected.candidateName || selected.anonymousCode) : ''}
        onClose={() => setSelected(null)}
        footer={selected && canWrite ? (
          <div className="dossier-actions">
            <button
              className="button"
              type="button"
              disabled={saving}
              onClick={() => saveInterview({ notifyCandidate: true })}
            >
              {t('Save & email candidate')}
            </button>
            <button
              className="button button-quiet"
              type="button"
              disabled={saving}
              onClick={() => saveInterview({ notifyCandidate: false })}
            >
              {t('Save')}
            </button>
            {selected.scheduledAt || form.scheduledAt ? (
              <button
                className="button button-quiet"
                type="button"
                disabled={saving || !selected.candidateEmail}
                onClick={emailOnly}
              >
                {t('Email candidate again')}
              </button>
            ) : null}
          </div>
        ) : null}
      >
        {selected ? (
          <>
            <p className="hint">
              {selected.candidateEmail
                ? selected.candidateEmail
                : t('Add an email on the candidate profile before sending an invite.')}
              {selected.candidateNotifiedAt
                ? ` · ${t('Last emailed')} ${String(selected.candidateNotifiedAt).slice(0, 16)}`
                : ''}
            </p>
            <div className="form-grid">
              <label>{t('Scheduled at')}
                <input type="datetime-local" value={form.scheduledAt || ''} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} />
              </label>
              <label>{t('Location / office')}
                <input value={form.location || ''} onChange={(e) => setForm({ ...form, location: e.target.value })} />
              </label>
              <label>{t('Meeting platform')}
                <input value={form.meetingPlatform || ''} onChange={(e) => setForm({ ...form, meetingPlatform: e.target.value })} />
              </label>
              <label>{t('Meeting link')}
                <input value={form.meetingLink || ''} onChange={(e) => setForm({ ...form, meetingLink: e.target.value })} />
              </label>
              <label>{t('Interviewer')}
                <input value={form.interviewerName || ''} onChange={(e) => setForm({ ...form, interviewerName: e.target.value })} />
              </label>
              <label>{t('Instructions')}
                <textarea rows={2} value={form.instructions || ''} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
              </label>
              <label>{t('Candidate confirmation')}
                <select value={form.candidateConfirmation} onChange={(e) => setForm({ ...form, candidateConfirmation: e.target.value })}>
                  <option value="awaiting">Awaiting</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="declined">Declined</option>
                </select>
              </label>
              <label>{t('Client confirmation')}
                <select value={form.clientConfirmation} onChange={(e) => setForm({ ...form, clientConfirmation: e.target.value })}>
                  <option value="awaiting">Awaiting</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="declined">Declined</option>
                </select>
              </label>
              <label>{t('Attendance')}
                <select value={form.attendanceStatus} onChange={(e) => setForm({ ...form, attendanceStatus: e.target.value })}>
                  <option value="awaiting_confirmation">Awaiting confirmation</option>
                  <option value="both_confirmed">Both confirmed</option>
                  <option value="candidate_attended">Candidate attended</option>
                  <option value="candidate_did_not_attend">Did not attend</option>
                  <option value="client_cancelled">Client cancelled</option>
                  <option value="candidate_cancelled">Candidate cancelled</option>
                  <option value="rescheduled">Rescheduled</option>
                  <option value="completed">Completed</option>
                </select>
              </label>
              <label className="recruit-form-span">{t('Internal notes')}
                <textarea rows={3} value={form.internalNotes || ''} onChange={(e) => setForm({ ...form, internalNotes: e.target.value })} />
              </label>
            </div>
          </>
        ) : null}
      </PremiumDrawer>
    </ListShell>
  );
}
