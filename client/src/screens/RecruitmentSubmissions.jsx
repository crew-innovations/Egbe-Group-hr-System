import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, downloadAuthedFile } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { ListShell } from '../components/ListShell';
import { PageSkeleton } from './Skeleton';

export function RecruitmentSubmissions() {
  const { user } = useAuth();
  const { t } = useT();
  const [params] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user.caps.recruitmentRead && !user.caps.candidateRead) return;
    const filters = {};
    if (params.get('approvalStatus')) filters.approvalStatus = params.get('approvalStatus');
    if (params.get('requestId')) filters.requestId = params.get('requestId');
    api.recruitmentSubmissions(filters)
      .then((data) => setRows(data.submissions || []))
      .catch((err) => setError(err.message));
  }, [user, params]);

  if (!user.caps.recruitmentRead && !user.caps.candidateRead) {
    return <p className="page">{t('You do not have access to this screen.')}</p>;
  }

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Candidate submissions')}
      lede={t('Anonymous profiles and redacted CVs prepared for clients.')}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {!rows.length ? <p className="empty-card">{t('No submissions yet.')}</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Code')}</th>
                <th>{t('Candidate')}</th>
                <th>{t('Request')}</th>
                <th>{t('Client')}</th>
                <th>{t('Redaction')}</th>
                <th>{t('Approval')}</th>
                <th>{t('Client status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.anonymousCode}</strong></td>
                  <td>{row.candidateName}<div className="hint">{row.candidateReference}</div></td>
                  <td>{row.requestReference}</td>
                  <td>{row.clientName}</td>
                  <td>{String(row.redactionStatus || '').replace(/_/g, ' ')}</td>
                  <td>{String(row.approvalStatus || '').replace(/_/g, ' ')}</td>
                  <td>{String(row.clientStatus || '').replace(/_/g, ' ')}</td>
                  <td><Link to={`/hr/recruitment/submissions/${row.id}`}>{t('Open')}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}

export function RecruitmentSubmissionDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [profile, setProfile] = useState({});
  const [checklist, setChecklist] = useState({
    nameRemoved: false,
    contactsRemoved: false,
    linksRemoved: false,
    employersReviewed: false,
    filenameSafe: false,
  });

  function load() {
    api.recruitmentSubmission(id)
      .then((payload) => {
        setData(payload);
        setProfile(payload.submission?.anonymousProfile || {});
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (!data) return error ? <p className="page banner banner-bad">{error}</p> : <PageSkeleton />;
  const s = data.submission;
  const checklistOk = Object.values(checklist).every(Boolean);

  return (
    <DetailShell
      crumbs={[
        { to: '/hr/recruitment', label: t('Recruitment') },
        { to: '/hr/recruitment/submissions', label: t('Submissions') },
        { label: s.anonymousCode },
      ]}
      title={s.anonymousCode}
      subtitle={`${s.clientName} · ${s.requestReference}`}
      pills={[
        { label: s.approvalStatus.replace(/_/g, ' ') },
        { label: s.clientStatus.replace(/_/g, ' ') },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      <div className="detail-grid">
        <SectionCard title={t('Internal candidate')}>
          <p><strong>{s.candidateName}</strong> · {s.candidateReference}</p>
          <p className="hint">{s.candidateEmail} · {s.candidatePhone}</p>
          {s.originalCvStored ? (
            <button
              className="button button-quiet"
              type="button"
              onClick={() => downloadAuthedFile(api.recruitmentOriginalCvUrl(s.id), s.originalCvName || 'cv.pdf')}
            >
              {t('Download original CV')}
            </button>
          ) : <p className="hint">{t('No original CV stored.')}</p>}
        </SectionCard>

        <SectionCard title={t('Anonymous profile')}>
          <div className="form-grid">
            {['experience', 'education', 'skills', 'previousIndustries', 'location', 'availability', 'expectedSalary', 'recruiterSummary'].map((key) => (
              <label key={key}>{t(key.replace(/([A-Z])/g, ' $1'))}
                <textarea
                  rows={key === 'recruiterSummary' || key === 'skills' ? 3 : 2}
                  value={profile[key] || ''}
                  disabled={!user.caps.recruitmentWrite}
                  onChange={(e) => setProfile({ ...profile, [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          {user.caps.recruitmentWrite ? (
            <button
              className="button"
              type="button"
              onClick={async () => {
                try {
                  await api.updateRecruitmentSubmission(id, { anonymousProfile: profile });
                  setMessage(t('Profile saved.'));
                  load();
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              {t('Save profile')}
            </button>
          ) : null}
        </SectionCard>

        <SectionCard title={t('Redacted CV (manual)')} lede={t('Upload a client-safe PDF. Automated redaction comes later.')}>
          <div className="form-grid">
            {Object.keys(checklist).map((key) => (
              <label key={key} className="check-row">
                <input
                  type="checkbox"
                  checked={checklist[key]}
                  onChange={(e) => setChecklist({ ...checklist, [key]: e.target.checked })}
                />
                {t(key.replace(/([A-Z])/g, ' $1'))}
              </label>
            ))}
          </div>
          {user.caps.recruitmentWrite ? (
            <label className="button button-quiet" style={{ display: 'inline-block' }}>
              {t('Upload redacted CV')}
              <input
                type="file"
                accept=".pdf,.doc,.docx"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    await api.uploadRedactedCv(id, file);
                    setMessage(t('Redacted CV uploaded.'));
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              />
            </label>
          ) : null}
          {s.redactedCvStored ? (
            <button
              className="button button-quiet"
              type="button"
              onClick={() => downloadAuthedFile(api.recruitmentRedactedCvUrl(s.id), s.redactedCvName || 'profile.pdf')}
            >
              {t('Preview redacted CV')}
            </button>
          ) : null}
          {user.caps.recruitmentWrite ? (
            <button
              className="button"
              type="button"
              disabled={!checklistOk || !s.redactedCvStored}
              onClick={async () => {
                try {
                  await api.updateRecruitmentSubmission(id, {
                    approvalStatus: 'pending_approval',
                    redactionStatus: 'ready_for_review',
                  });
                  setMessage(t('Submitted for admin approval.'));
                  load();
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              {t('Submit for approval')}
            </button>
          ) : null}
          {user.caps.recruitmentApprove ? (
            <div className="form-actions">
              <button
                className="button"
                type="button"
                onClick={async () => {
                  try {
                    await api.approveRecruitmentSubmission(id);
                    setMessage(t('Shared with client.'));
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                {t('Approve & share')}
              </button>
              <button
                className="button button-quiet"
                type="button"
                onClick={async () => {
                  try {
                    await api.rejectRecruitmentSubmission(id, { reason: 'Needs more redaction' });
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                {t('Reject profile')}
              </button>
            </div>
          ) : null}
        </SectionCard>

        <SectionCard title={t('Interviews')}>
          {!data.interviews?.length ? <p className="hint">{t('No interviews yet.')}</p> : (
            <ul className="plain-list">
              {data.interviews.map((i) => (
                <li key={i.id}>
                  <Link to="/hr/recruitment/interviews">{i.interviewReference}</Link>
                  {' · '}{i.interviewType} · {String(i.attendanceStatus || '').replace(/_/g, ' ')}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </DetailShell>
  );
}
