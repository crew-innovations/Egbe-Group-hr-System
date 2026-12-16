import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';

const EMPTY_SUBMIT = { candidateId: '', recruiterSummary: '' };
const EMPTY_VACANCY = { visibility: 'internal', applicationDeadline: '' };

/** Manual pipeline statuses available in Status & decisions. */
const MANUAL_STATUS_OPTIONS = [
  { value: 'submitted', label: 'Submitted' },
  { value: 'under_review', label: 'Under review' },
  { value: 'approved', label: 'Approved' },
  { value: 'sourcing', label: 'Sourcing' },
  { value: 'candidates_submitted', label: 'Candidates submitted' },
  { value: 'interviews', label: 'Interviews' },
  { value: 'candidate_selected', label: 'Candidate selected' },
  { value: 'placement_in_progress', label: 'Placement in progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'changes_requested', label: 'Changes requested' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'closed_no_selection', label: 'Closed — no selection' },
  { value: 'cancelled', label: 'Cancelled' },
];

function statusLabel(value) {
  return String(value || '—').replace(/_/g, ' ');
}

export function RecruitmentRequestDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('overview');
  const [notes, setNotes] = useState('');
  const [editingStatus, setEditingStatus] = useState(false);
  const [vacancyForm, setVacancyForm] = useState(EMPTY_VACANCY);
  const [candidates, setCandidates] = useState([]);
  const [submitForm, setSubmitForm] = useState(EMPTY_SUBMIT);
  const [lastSubmission, setLastSubmission] = useState(null);
  const [lastVacancy, setLastVacancy] = useState(null);
  const [busy, setBusy] = useState(false);

  function load() {
    return api.recruitmentRequest(id)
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
    setBusy(true);
    try {
      await api.updateRecruitmentRequest(id, { status, statusNotes: notes, internalNotes: notes });
      setMessage(t('Request updated.'));
      setEditingStatus(false);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <p className="page banner banner-bad">{error}</p> : <PageSkeleton />;
  const request = data.request;
  const canWrite = user.caps.recruitmentWrite;
  const canApprove = user.caps.recruitmentApprove;
  const vacancyReady = ['approved', 'vacancy_published', 'sourcing', 'candidates_submitted', 'interviews'].includes(request.status);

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
        { label: statusLabel(request.status) },
        { label: request.priority },
      ]}
      primaryAction={canApprove && request.status === 'submitted' && !editingStatus ? (
        <button className="button" type="button" disabled={busy} onClick={() => setStatus('under_review')}>
          {t('Start review')}
        </button>
      ) : null}
      tabs={[
        { value: 'overview', label: t('Overview') },
        { value: 'workflow', label: t('Workflow') },
        { value: 'candidates', label: t('Candidates'), count: (data.submissions || []).length },
        { value: 'vacancy', label: t('Vacancy') },
        { value: 'agreement', label: t('Agreement') },
      ]}
      tab={tab}
      onTab={(next) => {
        setTab(next);
        setEditingStatus(false);
        setError('');
      }}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner banner-ok">{message}</p> : null}

      {tab === 'overview' ? (
        <div className="detail-grid recruit-detail-grid">
          <SectionCard title={t('Requirement')} lede={t('What the client asked EGBE to fill.')}>
            <div className="facts">
              <article className="fact"><span>{t('Job title')}</span><strong>{request.jobTitle || '—'}</strong></article>
              <article className="fact"><span>{t('Openings')}</span><strong>{request.numberOfOpenings}</strong></article>
              <article className="fact"><span>{t('Location')}</span><strong>{request.location || '—'}</strong></article>
              <article className="fact"><span>{t('Employment')}</span><strong>{request.employmentType || '—'}</strong></article>
              <article className="fact"><span>{t('Salary')}</span><strong>{[request.salaryMin, request.salaryMax].filter(Boolean).join(' – ') || '—'} {request.currency}</strong></article>
              <article className="fact"><span>{t('Join by')}</span><strong>{request.requiredJoiningDate || '—'}</strong></article>
            </div>
            <div className="recruit-prose">
              <p><strong>{t('Skills')}</strong><br />{request.requiredSkills || '—'}</p>
              <p><strong>{t('Description')}</strong><br />{request.jobDescription || request.responsibilities || '—'}</p>
              {request.additionalRequirements ? <p><strong>{t('Additional')}</strong><br />{request.additionalRequirements}</p> : null}
            </div>
          </SectionCard>

          <SectionCard title={t('At a glance')} lede={t('Pipeline snapshot for this request.')}>
            <div className="facts">
              <article className="fact"><span>{t('Status')}</span><strong>{statusLabel(request.status)}</strong></article>
              <article className="fact"><span>{t('Submissions')}</span><strong>{(data.submissions || []).length}</strong></article>
              <article className="fact"><span>{t('Vacancy')}</span><strong>{request.vacancyId ? `#${request.vacancyId}` : t('Not published')}</strong></article>
              <article className="fact"><span>{t('Agreement')}</span><strong>{data.agreement ? data.agreement.status : t('None')}</strong></article>
            </div>
            <div className="form-actions">
              <button className="button button-quiet" type="button" onClick={() => setTab('workflow')}>{t('Open workflow')}</button>
              <button className="button button-quiet" type="button" onClick={() => setTab('candidates')}>{t('Open candidates')}</button>
            </div>
          </SectionCard>
        </div>
      ) : null}

      {tab === 'workflow' ? (
        <div className="detail-grid recruit-detail-grid">
          <SectionCard
            title={t('Status & decisions')}
            lede={t('Status advances automatically when progress is fulfilled (candidates, interviews, selection, placement). Edit to change it manually.')}
            actions={(
              (canApprove || canWrite) ? (
                <button
                  className="button button-quiet"
                  type="button"
                  onClick={() => setEditingStatus((v) => !v)}
                >
                  {editingStatus ? t('Done') : t('Edit')}
                </button>
              ) : null
            )}
          >
            <div className="recruit-status-panel">
              <div>
                <span className="hint">{t('Current status')}</span>
                <strong className="recruit-status-value">{statusLabel(request.status)}</strong>
              </div>
              {request.priority ? (
                <div>
                  <span className="hint">{t('Priority')}</span>
                  <strong>{request.priority}</strong>
                </div>
              ) : null}
            </div>

            <div className="recruit-pipeline-pills" aria-label={t('Pipeline')}>
              {['submitted', 'interviews', 'candidate_selected', 'completed'].map((step) => (
                <span
                  key={step}
                  className={`pill${request.status === step ? ' pill-ok' : ''}`}
                >
                  {statusLabel(step)}
                </span>
              ))}
            </div>

            {canWrite ? (
              <label className="recruit-notes-field">{t('Internal notes')}
                <textarea
                  rows={4}
                  value={notes}
                  disabled={!editingStatus}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
            ) : null}

            {editingStatus ? (
              <div className="recruit-action-stack">
                {(canWrite || canApprove) ? (
                  <label className="recruit-status-select">{t('Set status')}
                    <select
                      value={request.status}
                      disabled={busy}
                      onChange={(e) => setStatus(e.target.value)}
                    >
                      {!MANUAL_STATUS_OPTIONS.some((o) => o.value === request.status) ? (
                        <option value={request.status}>{statusLabel(request.status)}</option>
                      ) : null}
                      {MANUAL_STATUS_OPTIONS
                        .filter((opt) => {
                          if (['approved', 'rejected', 'changes_requested'].includes(opt.value)) return canApprove;
                          return canWrite || canApprove;
                        })
                        .map((opt) => (
                          <option key={opt.value} value={opt.value}>{t(opt.label)}</option>
                        ))}
                    </select>
                  </label>
                ) : null}

                <div className="recruit-action-bar">
                  {canApprove ? (
                    <>
                      <button className="button" type="button" disabled={busy} onClick={() => setStatus('approved')}>{t('Approve')}</button>
                      <button className="button button-quiet" type="button" disabled={busy} onClick={() => setStatus('changes_requested')}>{t('Request changes')}</button>
                      <button className="button button-quiet" type="button" disabled={busy} onClick={() => setStatus('rejected')}>{t('Reject')}</button>
                    </>
                  ) : null}
                  {canWrite ? (
                    <>
                      <button className="button button-quiet" type="button" disabled={busy} onClick={() => setStatus('submitted')}>{t('Submitted')}</button>
                      <button className="button button-quiet" type="button" disabled={busy} onClick={() => setStatus('interviews')}>{t('Interviews')}</button>
                      <button className="button button-quiet" type="button" disabled={busy} onClick={() => setStatus('completed')}>{t('Completed')}</button>
                      <button className="button button-quiet" type="button" disabled={busy} onClick={() => setStatus('on_hold')}>{t('Hold')}</button>
                      <button
                        className="button button-quiet"
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setError('');
                          try {
                            await api.closeRecruitmentNoSelection(id, { reason: 'Closed with no selection' });
                            setMessage(t('Request closed.'));
                            setEditingStatus(false);
                            await load();
                          } catch (err) {
                            setError(err.message);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        {t('Close — no selection')}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="hint recruit-edit-hint">{t('Click Edit to set status manually (Submitted, Interviews, Completed, and more).')}</p>
            )}
          </SectionCard>

          <SectionCard title={t('Status history')}>
            {!data.history?.length ? <p className="hint">—</p> : (
              <ol className="recruit-timeline">
                {data.history.map((h) => (
                  <li key={h.id}>
                    <strong>{statusLabel(h.toStatus)}</strong>
                    <span className="hint"> · {h.actorName || 'System'} · {String(h.createdAt || '').slice(0, 16)}</span>
                    {h.notes ? <div className="hint">{h.notes}</div> : null}
                  </li>
                ))}
              </ol>
            )}
          </SectionCard>
        </div>
      ) : null}

      {tab === 'candidates' ? (
        <div className="detail-grid recruit-detail-grid">
          {canWrite ? (
            <SectionCard title={t('Submit candidate for client')} lede={t('Creates an anonymous submission. Scan the CV on the next screen.')}>
              <form
                className="form-grid"
                onSubmit={async (event) => {
                  event.preventDefault();
                  setError('');
                  setMessage('');
                  setBusy(true);
                  try {
                    const created = await api.createRecruitmentSubmission({
                      recruitmentRequestId: Number(id),
                      candidateId: Number(submitForm.candidateId),
                      recruiterSummary: submitForm.recruiterSummary,
                    });
                    setLastSubmission(created.submission);
                    setSubmitForm(EMPTY_SUBMIT);
                    setMessage(t('Submission created. Form cleared — open it below to scan the CV.'));
                    await load();
                  } catch (err) {
                    setError(err.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>{t('Candidate')}
                  <select required value={submitForm.candidateId} onChange={(e) => setSubmitForm({ ...submitForm, candidateId: e.target.value })}>
                    <option value="">{t('Select…')}</option>
                    {(Array.isArray(candidates) ? candidates : []).map((c) => (
                      <option key={c.id} value={c.id}>{c.reference || c.id} — {c.name}</option>
                    ))}
                  </select>
                </label>
                <label>{t('Recruiter summary')}
                  <textarea rows={3} value={submitForm.recruiterSummary} onChange={(e) => setSubmitForm({ ...submitForm, recruiterSummary: e.target.value })} />
                </label>
                <div className="form-actions recruit-form-span">
                  <button className="button" type="submit" disabled={busy || !submitForm.candidateId}>{t('Create anonymous submission')}</button>
                </div>
              </form>
              {lastSubmission ? (
                <div className="recruit-result-panel">
                  <div>
                    <strong>{lastSubmission.anonymousCode || t('Submission created')}</strong>
                    <p className="hint">{t('Ready for CV scan and client share.')}</p>
                  </div>
                  <Link className="button" to={`/hr/recruitment/submissions/${lastSubmission.id}`}>{t('Open submission')}</Link>
                </div>
              ) : null}
            </SectionCard>
          ) : null}

          <SectionCard title={t('Submissions')} lede={t('All candidates linked to this request.')}>
            {!data.submissions?.length ? (
              <div className="empty-card" style={{ margin: 0 }}>
                <p>{t('No candidates submitted yet.')}</p>
              </div>
            ) : (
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
                        <td><strong>{s.anonymousCode}</strong></td>
                        <td>{s.candidateName}</td>
                        <td>{statusLabel(s.screeningStatus)}</td>
                        <td>{statusLabel(s.approvalStatus)}</td>
                        <td>{statusLabel(s.clientStatus)}</td>
                        <td><Link className="button button-quiet" to={`/hr/recruitment/submissions/${s.id}`}>{t('Open')}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      ) : null}

      {tab === 'vacancy' ? (
        <div className="detail-grid recruit-detail-grid">
          <SectionCard
            title={t('Publish vacancy')}
            lede={vacancyReady
              ? t('Create a vacancy from this approved request.')
              : t('Approve the request in Workflow before publishing a vacancy.')}
          >
            {canWrite && vacancyReady ? (
              <form
                className="form-grid"
                onSubmit={async (event) => {
                  event.preventDefault();
                  setError('');
                  setBusy(true);
                  try {
                    const result = await api.createRecruitmentVacancy(id, vacancyForm);
                    setLastVacancy(result.vacancy || { id: result.vacancyId || request.vacancyId });
                    setVacancyForm(EMPTY_VACANCY);
                    setMessage(t('Vacancy created. Form cleared.'));
                    await load();
                  } catch (err) {
                    setError(err.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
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
                <div className="form-actions recruit-form-span">
                  <button className="button" type="submit" disabled={busy}>{t('Create vacancy')}</button>
                </div>
              </form>
            ) : null}

            {request.vacancyId || lastVacancy?.id ? (
              <div className="recruit-result-panel">
                <div>
                  <strong>{t('Linked vacancy')} #{request.vacancyId || lastVacancy?.id}</strong>
                  <p className="hint">{t('Manage listings from Vacancies.')}</p>
                </div>
                <Link className="button button-quiet" to="/hr/vacancies">{t('Vacancies')}</Link>
              </div>
            ) : (
              <p className="hint">{t('No vacancy linked yet.')}</p>
            )}
          </SectionCard>
        </div>
      ) : null}

      {tab === 'agreement' ? (
        <div className="detail-grid recruit-detail-grid">
          {data.agreement ? (
            <SectionCard title={t('Agreement')}>
              <div className="facts">
                <article className="fact"><span>{t('Reference')}</span><strong>{data.agreement.agreementReference}</strong></article>
                <article className="fact"><span>{t('Status')}</span><strong>{statusLabel(data.agreement.status)}</strong></article>
                <article className="fact"><span>{t('Fee')}</span><strong>{data.agreement.feeMethod} {data.agreement.feeValue} {data.agreement.currency}</strong></article>
                <article className="fact"><span>{t('Trigger')}</span><strong>{data.agreement.feeTrigger}</strong></article>
              </div>
              <p className="hint">{data.agreement.advanceEnabled ? `Advance ${data.agreement.advancePercentage}%` : t('Standard payment')}</p>
              <div className="form-actions">
                <Link className="button button-quiet" to="/hr/recruitment/finance">{t('Open finance')}</Link>
              </div>
            </SectionCard>
          ) : (
            <SectionCard title={t('Agreement')} lede={t('No accepted agreement yet.')}>
              <div className="empty-card" style={{ margin: 0 }}>
                <p>{t('Create fee terms before sharing billable profiles.')}</p>
                <div className="form-actions">
                  <Link className="button" to="/hr/recruitment/finance">{t('Create agreement')}</Link>
                </div>
              </div>
            </SectionCard>
          )}
        </div>
      ) : null}
    </DetailShell>
  );
}
