import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';

export function RecruitmentInterviews() {
  const { user } = useAuth();
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({});

  function load() {
    api.recruitmentInterviews()
      .then((data) => setRows(data.interviews || []))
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
      title={t('Interviews')}
      lede={t('Online and physical interviews — confirmations, attendance, and feedback.')}
      stats={[
        { key: 'all', label: 'Interviews', value: rows.length, tone: 'green' },
        {
          key: 'open',
          label: 'Open',
          value: rows.filter((r) => !['completed', 'cancelled', 'no_show'].includes(String(r.attendanceStatus || ''))).length,
          tone: 'amber',
        },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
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
                <th>{t('Attendance')}</th>
                <th>{t('Result')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.interviewReference}</strong><div className="hint">R{row.roundNumber}</div></td>
                  <td>{row.anonymousCode}<div className="hint">{row.clientName}</div></td>
                  <td>{row.interviewType}</td>
                  <td>{row.scheduledAt ? String(row.scheduledAt).slice(0, 16) : `${row.preferredDate} ${row.preferredTime}`}</td>
                  <td>{String(row.attendanceStatus || '').replace(/_/g, ' ')}</td>
                  <td>{row.result || '—'}</td>
                  <td>
                    <button
                      className="button button-quiet"
                      type="button"
                      onClick={() => {
                        setSelected(row);
                        setForm({
                          scheduledAt: row.scheduledAt ? String(row.scheduledAt).slice(0, 16) : '',
                          location: row.location || '',
                          meetingLink: row.meetingLink || '',
                          meetingPlatform: row.meetingPlatform || '',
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

      {selected ? (
        <SectionCard title={`${t('Coordinate')} ${selected.interviewReference}`}>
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
            <label>{t('Internal notes')}
              <textarea rows={3} value={form.internalNotes || ''} onChange={(e) => setForm({ ...form, internalNotes: e.target.value })} />
            </label>
          </div>
          <div className="form-actions">
            <button
              className="button"
              type="button"
              onClick={async () => {
                try {
                  await api.updateRecruitmentInterview(selected.id, form);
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
