import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';

export function RecruitmentRequestDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [vacancyForm, setVacancyForm] = useState({ visibility: 'internal', applicationDeadline: '' });
  const [candidates, setCandidates] = useState([]);
  const [submitForm, setSubmitForm] = useState({ candidateId: '', recruiterSummary: '' });

  function load() {
    api.recruitmentRequest(id)
      .then((payload) => {
        setData(payload);
        setNotes(payload.request?.internalNotes || '');
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    load();
    if (user.caps.candidateRead) {
      api.candidates().then((res) => setCandidates(res.candidates || res || [])).catch(() => {});
    }
  }, [id, user]);

  async function setStatus(status) {
    setError('');
    setMessage('');
    try {
      await api.updateRecruitmentRequest(id, { status, statusNotes: notes, internalNotes: notes });
      setMessage(t('Request updated.'));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!data) return error ? <p className="page banner banner-bad">{error}</p> : <PageSkeleton />;
  const request = data.request;

  return (
    <DetailShell
      crumbs={[
        { to: '/hr/recruitment', label: t('Recruitment') },
        { to: '/hr/recruitment/requests', label: t('Requests') },
        { label: request.requestReference },
      ]}
      title={request.title || request.jobTitle}
      subtitle={`${request.clientName} · ${request.requestReference}`}
      pills={[
        { label: request.status.replace(/_/g, ' ') },
        { label: request.priority },
      ]}
      primaryAction={user.caps.recruitmentApprove && request.status === 'submitted' ? (
        <button className="button" type="button" onClick={() => setStatus('under_review')}>{t('Start review')}</button>
      ) : null}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      <div className="detail-grid">
        <SectionCard title={t('Requirement')}>
          <div className="facts">
            <article className="fact"><span>{t('Job title')}</span><strong>{request.jobTitle || '—'}</strong></article>
            <article className="fact"><span>{t('Openings')}</span><strong>{request.numberOfOpenings}</strong></article>
            <article className="fact"><span>{t('Location')}</span><strong>{request.location || '—'}</strong></article>
            <article className="fact"><span>{t('Employment')}</span><strong>{request.employmentType || '—'}</strong></article>
            <article className="fact"><span>{t('Salary')}</span><strong>{[request.salaryMin, request.salaryMax].filter(Boolean).join(' – ') || '—'} {request.currency}</strong></article>
            <article className="fact"><span>{t('Join by')}</span><strong>{request.requiredJoiningDate || '—'}</strong></article>
          </div>
          <p><strong>{t('Skills')}</strong><br />{request.requiredSkills || '—'}</p>
          <p><strong>{t('Description')}</strong><br />{request.jobDescription || request.responsibilities || '—'}</p>
          {request.additionalRequirements ? <p><strong>{t('Additional')}</strong><br />{request.additionalRequirements}</p> : null}
        </SectionCard>

        <SectionCard title={t('Admin actions')}>
          {user.caps.recruitmentWrite ? (
            <label>{t('Internal notes')}
              <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          ) : null}
          <div className="form-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
            {user.caps.recruitmentApprove ? (
              <>
                <button className="button" type="button" onClick={() => setStatus('approved')}>{t('Approve')}</button>
                <button className="button button-quiet" type="button" onClick={() => setStatus('changes_requested')}>{t('Request changes')}</button>
                <button className="button button-quiet" type="button" onClick={() => setStatus('rejected')}>{t('Reject')}</button>
              </>
            ) : null}
            {user.caps.recruitmentWrite ? (
              <button className="button button-quiet" type="button" onClick={() => setStatus('on_hold')}>{t('Hold')}</button>
            ) : null}
            {user.caps.recruitmentWrite ? (
              <button
                className="button button-quiet"
                type="button"
                onClick={async () => {
                  try {
                    await api.closeRecruitmentNoSelection(id, { reason: 'Closed with no selection' });
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                {t('Close — no selection')}
              </button>
            ) : null}
          </div>
        </SectionCard>

        {user.caps.recruitmentWrite && ['approved', 'vacancy_published', 'sourcing', 'candidates_submitted', 'interviews'].includes(request.status) ? (
          <SectionCard title={t('Publish vacancy')}>
            <div className="form-grid">
              <label>{t('Visibility')}
                <select value={vacancyForm.visibility} onChange={(e) => setVacancyForm({ ...vacancyForm, visibility: e.target.value })}>
                  <option value="internal">Internal only</option>
                  <option value="candidate_portal">Candidate portal</option>
                  <option value="public">Public careers</option>
                </select>
              </label>
              <label>{t('Deadline')}
                <input type="date" value={vacancyForm.applicationDeadline} onChange={(e) => setVacancyForm({ ...vacancyForm, applicationDeadline: e.target.value })} />
              </label>
            </div>
            <button
              className="button"
              type="button"
              onClick={async () => {
                try {
                  await api.createRecruitmentVacancy(id, vacancyForm);
                  setMessage(t('Vacancy created.'));
                  load();
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              {t('Create vacancy')}
            </button>
            {request.vacancyId ? <p className="hint">{t('Linked vacancy')} #{request.vacancyId} · <Link to="/hr/vacancies">{t('Vacancies')}</Link></p> : null}
          </SectionCard>
        ) : null}

        {user.caps.recruitmentWrite ? (
          <SectionCard title={t('Submit candidate for client')}>
            <div className="form-grid">
              <label>{t('Candidate')}
                <select value={submitForm.candidateId} onChange={(e) => setSubmitForm({ ...submitForm, candidateId: e.target.value })}>
                  <option value="">{t('Select…')}</option>
                  {(Array.isArray(candidates) ? candidates : []).map((c) => (
                    <option key={c.id} value={c.id}>{c.reference || c.id} — {c.name}</option>
                  ))}
                </select>
              </label>
              <label>{t('Recruiter summary')}
                <textarea rows={3} value={submitForm.recruiterSummary} onChange={(e) => setSubmitForm({ ...submitForm, recruiterSummary: e.target.value })} />
              </label>
            </div>
            <button
              className="button"
              type="button"
              onClick={async () => {
                try {
                  const created = await api.createRecruitmentSubmission({
                    recruitmentRequestId: Number(id),
                    candidateId: Number(submitForm.candidateId),
                    recruiterSummary: submitForm.recruiterSummary,
                  });
                  window.location.href = `/hr/recruitment/submissions/${created.submission.id}`;
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              {t('Create anonymous submission')}
            </button>
          </SectionCard>
        ) : null}

        <SectionCard title={t('Submissions')}>
          {!data.submissions?.length ? <p className="hint">{t('No candidates submitted yet.')}</p> : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Code')}</th>
                    <th>{t('Candidate')}</th>
                    <th>{t('Screening')}</th>
                    <th>{t('Approval')}</th>
                    <th>{t('Client')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.submissions.map((s) => (
                    <tr key={s.id}>
                      <td>{s.anonymousCode}</td>
                      <td>{s.candidateName}</td>
                      <td>{String(s.screeningStatus || '').replace(/_/g, ' ')}</td>
                      <td>{String(s.approvalStatus || '').replace(/_/g, ' ')}</td>
                      <td>{String(s.clientStatus || '').replace(/_/g, ' ')}</td>
                      <td><Link to={`/hr/recruitment/submissions/${s.id}`}>{t('Open')}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionCard title={t('Status history')}>
          {!data.history?.length ? <p className="hint">—</p> : (
            <ul className="plain-list">
              {data.history.map((h) => (
                <li key={h.id}>
                  <strong>{String(h.toStatus || '').replace(/_/g, ' ')}</strong>
                  <span className="hint"> · {h.actorName || 'System'} · {String(h.createdAt || '').slice(0, 16)}</span>
                  {h.notes ? <div className="hint">{h.notes}</div> : null}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {data.agreement ? (
          <SectionCard title={t('Agreement')}>
            <p>{data.agreement.agreementReference} · {data.agreement.status}</p>
            <p className="hint">{data.agreement.feeMethod} {data.agreement.feeValue} {data.agreement.currency} · trigger {data.agreement.feeTrigger}</p>
            <p className="hint">{data.agreement.advanceEnabled ? `Advance ${data.agreement.advancePercentage}%` : 'Standard payment'}</p>
          </SectionCard>
        ) : (
          <SectionCard title={t('Agreement')}>
            <p className="hint">{t('No accepted agreement yet.')} <Link to="/hr/recruitment/finance">{t('Create one')}</Link></p>
          </SectionCard>
        )}
      </div>
    </DetailShell>
  );
}
