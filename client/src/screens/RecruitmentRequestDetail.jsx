import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { DetailShell } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

const EMPTY_SUBMIT = { candidateId: '', recruiterSummary: '' };
const EMPTY_VACANCY = { visibility: 'internal', applicationDeadline: '' };

const STEPS = [
  { id: 'review', label: 'Review' },
  { id: 'agreement', label: 'Agreement' },
  { id: 'vacancy', label: 'Vacancy' },
  { id: 'candidates', label: 'Candidates' },
  { id: 'progress', label: 'Progress' },
];

function statusLabel(value) {
  return String(value || '—').replace(/_/g, ' ');
}

function computeNextStep(request, data) {
  const status = String(request?.status || '');
  const submissions = data?.submissions || [];
  const selected = submissions.filter((s) => s.clientStatus === 'selected').length;
  const openings = Math.max(1, Number(request?.numberOfOpenings) || 1);
  const shared = submissions.filter((s) => s.approvalStatus === 'shared').length;

  if (['completed', 'closed_no_selection', 'cancelled', 'rejected', 'refunded'].includes(status)) {
    return {
      id: 'progress',
      title: 'Request complete',
      body: 'No further hiring steps on this request.',
      cta: null,
    };
  }
  if (['submitted', 'under_review', 'changes_requested', 'draft'].includes(status)) {
    return {
      id: 'review',
      title: 'Approve this request',
      body: 'Review the requirement, then approve so vacancy and sourcing can continue.',
      cta: 'approve',
    };
  }
  if (selected >= openings) {
    return {
      id: 'progress',
      title: 'Openings filled',
      body: 'Required openings are selected. Status will show completed.',
      cta: null,
    };
  }
  if (!shared) {
    return {
      id: 'candidates',
      title: 'Share a candidate',
      body: 'Submit a candidate profile — it goes straight to the client (agreement optional).',
      cta: 'candidates',
    };
  }
  if (!data?.agreement) {
    return {
      id: 'agreement',
      title: 'Optional: fee agreement',
      body: 'Agreement is optional for sharing. Add terms when you are ready to bill.',
      cta: 'agreement',
    };
  }
  if (!request?.vacancyId && ['approved', 'vacancy_published', 'sourcing', 'candidates_submitted', 'interviews', 'candidate_selected', 'placement_in_progress'].includes(status)) {
    return {
      id: 'vacancy',
      title: 'Optional: publish vacancy',
      body: 'Post a vacancy if you still need more applicants — not required to share profiles.',
      cta: 'vacancy',
    };
  }
  return {
    id: 'progress',
    title: 'Track client decisions',
    body: 'Watch interviews and selections until openings are filled.',
    cta: 'progress',
  };
}

export function RecruitmentRequestDetail() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { t } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState('');
  const [vacancyForm, setVacancyForm] = useState(EMPTY_VACANCY);
  const [candidates, setCandidates] = useState([]);
  const [submitForm, setSubmitForm] = useState(EMPTY_SUBMIT);
  const [lastSubmission, setLastSubmission] = useState(null);
  const [lastVacancy, setLastVacancy] = useState(null);
  const [busy, setBusy] = useState(false);

  const activeStep = searchParams.get('step') || 'review';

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

  const nextStep = useMemo(
    () => (data ? computeNextStep(data.request, data) : null),
    [data],
  );

  useEffect(() => {
    if (!nextStep?.id || searchParams.get('step')) return;
    setSearchParams({ step: nextStep.id }, { replace: true });
  }, [nextStep?.id]);

  function goStep(stepId) {
    setSearchParams({ step: stepId }, { replace: true });
  }

  async function setStatus(status) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await api.updateRecruitmentRequest(id, { status, statusNotes: notes, internalNotes: notes });
      setMessage(t('Request updated.'));
      await load();
      if (status === 'approved') goStep('candidates');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const navigate = useNavigate();
  const [details, setDetails] = useState(null);

  function openDetails() {
    const r = data.request;
    setDetails({
      title: r.title || '',
      jobTitle: r.jobTitle || '',
      location: r.location || '',
      numberOfOpenings: String(r.numberOfOpenings || 1),
      salaryMin: r.salaryMin || '',
      salaryMax: r.salaryMax || '',
      workingHours: r.workingHours || '',
      requiredJoiningDate: r.requiredJoiningDate || '',
      priority: r.priority || 'normal',
      jobDescription: r.jobDescription || '',
    });
  }

  async function saveDetails(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.updateRecruitmentRequest(id, details);
      setMessage(t('Request details saved.'));
      setDetails(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeRequest() {
    const r = data.request;
    if (!window.confirm(`Delete request ${r.requestReference} for ${r.clientName}? This cannot be undone. If candidates were already shared, set it to Cancelled instead.`)) return;
    setBusy(true);
    try {
      await api.deleteRecruitmentRequest(id);
      navigate('/hr/recruitment/requests');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function saveNotes() {
    setBusy(true);
    setError('');
    try {
      await api.updateRecruitmentRequest(id, { internalNotes: notes });
      setMessage(t('Notes saved.'));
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
  const vacancyReady = ['approved', 'vacancy_published', 'sourcing', 'candidates_submitted', 'interviews', 'candidate_selected', 'placement_in_progress'].includes(request.status);
  const selectedCount = (data.submissions || []).filter((s) => s.clientStatus === 'selected').length;
  const openings = Math.max(1, Number(request.numberOfOpenings) || 1);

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
        { label: `${selectedCount}/${openings} ${t('selected')}` },
      ]}
      primaryAction={canApprove && ['submitted', 'under_review', 'changes_requested'].includes(request.status) ? (
        <button className="button" type="button" disabled={busy} onClick={() => setStatus('approved')}>
          {t('Approve')}
        </button>
      ) : null}
    >
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      <div className="guide-desk">
        <section className="guide-next premium-panel">
          <div>
            <p className="eyebrow">{t('Do next')}</p>
            <h2>{t(nextStep?.title || 'Continue')}</h2>
            <p className="hint">{t(nextStep?.body || '')}</p>
          </div>
          <div className="guide-next-actions">
            {nextStep?.cta === 'approve' && canApprove ? (
              <button className="button" type="button" disabled={busy} onClick={() => setStatus('approved')}>{t('Approve')}</button>
            ) : null}
            {nextStep?.cta && nextStep.cta !== 'approve' ? (
              <button className="button" type="button" onClick={() => goStep(nextStep.cta)}>{t('Go there')}</button>
            ) : null}
          </div>
        </section>

        <nav className="guide-steps" aria-label={t('Steps')}>
          {STEPS.map((step) => (
            <button
              key={step.id}
              type="button"
              className={`guide-step${activeStep === step.id ? ' is-active' : ''}${nextStep?.id === step.id ? ' is-next' : ''}`}
              onClick={() => goStep(step.id)}
            >
              {t(step.label)}
            </button>
          ))}
        </nav>

        {activeStep === 'review' ? (
          <section className="review-desk guide-section is-active" id="step-review">
            <div className="review-decision premium-panel">
              <div className="review-decision-main">
                <p className="eyebrow">{t('Status')}</p>
                <strong className="recruit-status-value">{statusLabel(request.status)}</strong>
              </div>
              <div className="review-decision-actions" role="group" aria-label={t('Status actions')}>
                {canApprove ? (
                  <div className="review-primary-actions">
                    <button
                      className={`button${request.status === 'approved' ? ' is-current' : ''}`}
                      type="button"
                      disabled={busy || request.status === 'approved'}
                      onClick={() => setStatus('approved')}
                    >
                      {t('Approve')}
                    </button>
                    <button
                      className={`button button-quiet${request.status === 'changes_requested' ? ' is-current' : ''}`}
                      type="button"
                      disabled={busy || request.status === 'changes_requested'}
                      onClick={() => setStatus('changes_requested')}
                    >
                      {t('Request changes')}
                    </button>
                    <button
                      className={`button button-quiet${request.status === 'rejected' ? ' is-current' : ''}`}
                      type="button"
                      disabled={busy || request.status === 'rejected'}
                      onClick={() => setStatus('rejected')}
                    >
                      {t('Reject')}
                    </button>
                  </div>
                ) : null}
                {canWrite ? (
                  <div className="review-more-actions">
                    <button
                      className={`button button-quiet${request.status === 'interviews' ? ' is-current' : ''}`}
                      type="button"
                      disabled={busy || request.status === 'interviews'}
                      onClick={() => setStatus('interviews')}
                    >
                      {t('Interviews')}
                    </button>
                    <button
                      className={`button button-quiet${request.status === 'completed' ? ' is-current' : ''}`}
                      type="button"
                      disabled={busy || request.status === 'completed'}
                      onClick={() => setStatus('completed')}
                    >
                      {t('Completed')}
                    </button>
                    <button
                      className={`button button-quiet${request.status === 'on_hold' ? ' is-current' : ''}`}
                      type="button"
                      disabled={busy || request.status === 'on_hold'}
                      onClick={() => setStatus('on_hold')}
                    >
                      {t('Hold')}
                    </button>
                    <button
                      className={`button button-quiet${request.status === 'closed_no_selection' ? ' is-current' : ''}`}
                      type="button"
                      disabled={busy || request.status === 'closed_no_selection'}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await api.closeRecruitmentNoSelection(id, { reason: 'Closed with no selection' });
                          setMessage(t('Request closed.'));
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
                  </div>
                ) : null}
              </div>
            </div>

            <div className="review-body">
              <article className="premium-panel review-brief">
                <header className="premium-panel-head">
                  <div>
                    <p className="eyebrow">{t('Requirement')}</p>
                    <h3>{request.jobTitle || request.title || t('Role')}</h3>
                  </div>
                  <span className="pill">{statusLabel(request.status)}</span>
                </header>
                <div className="review-metric-grid">
                  <div><span>{t('Openings')}</span><strong>{request.numberOfOpenings}</strong></div>
                  <div><span>{t('Location')}</span><strong>{request.location || '—'}</strong></div>
                  <div><span>{t('Employment')}</span><strong>{request.employmentType || '—'}</strong></div>
                  <div><span>{t('Salary')}</span><strong>{[request.salaryMin, request.salaryMax].filter(Boolean).join(' – ') || '—'}{request.currency ? ` ${request.currency}` : ''}</strong></div>
                  <div><span>{t('Join by')}</span><strong>{request.requiredJoiningDate || '—'}</strong></div>
                  <div><span>{t('Selected')}</span><strong>{selectedCount} / {openings}</strong></div>
                </div>
                <div className="review-copy">
                  <div>
                    <h4>{t('Skills')}</h4>
                    <p>{request.requiredSkills || '—'}</p>
                  </div>
                  <div>
                    <h4>{t('Description')}</h4>
                    <p>{request.jobDescription || request.responsibilities || '—'}</p>
                  </div>
                </div>
              </article>

              <aside className="review-side">
                {canWrite ? (
                  <div className="premium-panel">
                    <header className="premium-panel-head">
                      <div>
                        <p className="eyebrow">{t('Internal')}</p>
                        <h3>{t('Notes')}</h3>
                      </div>
                    </header>
                    <label className="recruit-notes-field">
                      <textarea rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('Internal notes')} />
                      <button className="button button-quiet" type="button" disabled={busy} onClick={saveNotes}>{t('Save notes')}</button>
                    </label>
                  </div>
                ) : null}

                {canWrite ? (
                  <div className="premium-panel">
                    <header className="premium-panel-head">
                      <div>
                        <p className="eyebrow">{t('Request')}</p>
                        <h3>{t('Edit or delete')}</h3>
                      </div>
                    </header>
                    {details ? (
                      <form className="recruit-notes-field" onSubmit={saveDetails}>
                        <label>{t('Title')}<input required value={details.title} onChange={(e) => setDetails({ ...details, title: e.target.value })} /></label>
                        <label>{t('Job title')}<input value={details.jobTitle} onChange={(e) => setDetails({ ...details, jobTitle: e.target.value })} /></label>
                        <label>{t('Location')}<input value={details.location} onChange={(e) => setDetails({ ...details, location: e.target.value })} /></label>
                        <label>{t('Openings')}<input type="number" min="1" value={details.numberOfOpenings} onChange={(e) => setDetails({ ...details, numberOfOpenings: e.target.value })} /></label>
                        <label>{t('Salary from')}<input value={details.salaryMin} onChange={(e) => setDetails({ ...details, salaryMin: e.target.value })} /></label>
                        <label>{t('Salary to')}<input value={details.salaryMax} onChange={(e) => setDetails({ ...details, salaryMax: e.target.value })} /></label>
                        <label>{t('Working hours')}<input value={details.workingHours} onChange={(e) => setDetails({ ...details, workingHours: e.target.value })} /></label>
                        <label>{t('Joining date')}<input type="date" value={details.requiredJoiningDate} onChange={(e) => setDetails({ ...details, requiredJoiningDate: e.target.value })} /></label>
                        <label>{t('Priority')}
                          <select value={details.priority} onChange={(e) => setDetails({ ...details, priority: e.target.value })}>
                            <option value="normal">{t('Normal')}</option>
                            <option value="urgent">{t('Urgent')}</option>
                            <option value="high">{t('High')}</option>
                          </select>
                        </label>
                        <label>{t('Job description')}<textarea rows={4} value={details.jobDescription} onChange={(e) => setDetails({ ...details, jobDescription: e.target.value })} /></label>
                        <div className="form-actions">
                          <button className="button" type="submit" disabled={busy}>{t('Save details')}</button>
                          <button className="button button-quiet" type="button" onClick={() => setDetails(null)}>{t('Cancel')}</button>
                        </div>
                      </form>
                    ) : (
                      <div className="form-actions">
                        <button className="button button-quiet" type="button" onClick={openDetails}>{t('Edit details')}</button>
                        <button className="button button-quiet button-danger-quiet" type="button" disabled={busy} onClick={removeRequest}>{t('Delete request')}</button>
                      </div>
                    )}
                  </div>
                ) : null}

                {data.history?.length ? (
                  <div className="premium-panel">
                    <header className="premium-panel-head">
                      <div>
                        <p className="eyebrow">{t('Activity')}</p>
                        <h3>{t('Status history')}</h3>
                      </div>
                    </header>
                    <ol className="recruit-timeline review-timeline">
                      {data.history.slice(0, 5).map((h) => (
                        <li key={h.id}>
                          <strong>{statusLabel(h.toStatus)}</strong>
                          <span className="hint">{h.actorName || 'System'} · {String(h.createdAt || '').slice(0, 16)}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}
              </aside>
            </div>
          </section>
        ) : null}

        {activeStep === 'agreement' ? (
          <section className="premium-panel guide-section is-active" id="step-agreement">
            <header className="premium-panel-head">
              <div>
                <p className="eyebrow">{t('Step 2 · Optional')}</p>
                <h3>{t('Agreement')}</h3>
                <p className="hint">{t('Not required to share candidates. Use when you need fee terms.')}</p>
              </div>
              <Link className="button button-quiet" to="/hr/recruitment/finance">{t('Fees & refunds')}</Link>
            </header>
            {data.agreement ? (
              <div className="facts">
                <article className="fact"><span>{t('Reference')}</span><strong>{data.agreement.agreementReference}</strong></article>
                <article className="fact"><span>{t('Status')}</span><strong>{statusLabel(data.agreement.status)}</strong></article>
                <article className="fact"><span>{t('Fee')}</span><strong>{data.agreement.feeMethod} {data.agreement.feeValue} {data.agreement.currency}</strong></article>
              </div>
            ) : (
              <div className="empty-card" style={{ margin: 0 }}>
                <p>{t('No agreement yet — you can still share profiles.')}</p>
                <Link
                  className="button"
                  to={`/hr/recruitment/finance?${new URLSearchParams({
                    clientId: String(request.clientId || ''),
                    requestId: String(id),
                    ref: request.requestReference || '',
                    client: request.clientName || '',
                  }).toString()}`}
                >
                  {t('Create agreement')}
                </Link>
              </div>
            )}
          </section>
        ) : null}

        {activeStep === 'vacancy' ? (
          <section className="premium-panel guide-section is-active" id="step-vacancy">
            <header className="premium-panel-head">
              <div>
                <p className="eyebrow">{t('Step 3 · Optional')}</p>
                <h3>{t('Vacancy')}</h3>
                <p className="hint">
                  {vacancyReady
                    ? t('Publish if you need more applicants. Not required to share candidates.')
                    : t('Approve the request first to publish a vacancy.')}
                </p>
              </div>
            </header>
            {canWrite && vacancyReady ? (
              <form
                className="form-grid"
                onSubmit={async (event) => {
                  event.preventDefault();
                  setBusy(true);
                  setError('');
                  try {
                    const result = await api.createRecruitmentVacancy(id, vacancyForm);
                    setLastVacancy(result.vacancy || { id: result.vacancyId || request.vacancyId });
                    setVacancyForm(EMPTY_VACANCY);
                    setMessage(t('Vacancy created.'));
                    await load();
                    goStep('candidates');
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
                <strong>{t('Linked vacancy')} #{request.vacancyId || lastVacancy?.id}</strong>
                <Link className="button button-quiet" to="/hr/vacancies">{t('Vacancies')}</Link>
              </div>
            ) : null}
          </section>
        ) : null}

        {activeStep === 'candidates' ? (
          <section className="premium-panel guide-section is-active" id="step-candidates">
            <header className="premium-panel-head">
              <div>
                <p className="eyebrow">{t('Step 4')}</p>
                <h3>{t('Candidates')}</h3>
                <p className="hint">{t('Create a submission, scan the CV, then Share with client — no separate approval step.')}</p>
              </div>
            </header>

            {canWrite ? (
              <form
                className="form-grid"
                onSubmit={async (event) => {
                  event.preventDefault();
                  setBusy(true);
                  setError('');
                  try {
                    const created = await api.createRecruitmentSubmission({
                      recruitmentRequestId: Number(id),
                      candidateId: Number(submitForm.candidateId),
                      recruiterSummary: submitForm.recruiterSummary,
                    });
                    setLastSubmission(created.submission);
                    setSubmitForm(EMPTY_SUBMIT);
                    setMessage(t('Submission created — open it to share with the client.'));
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
                  <textarea rows={2} value={submitForm.recruiterSummary} onChange={(e) => setSubmitForm({ ...submitForm, recruiterSummary: e.target.value })} />
                </label>
                <div className="form-actions recruit-form-span">
                  <button className="button" type="submit" disabled={busy || !submitForm.candidateId}>{t('Create submission')}</button>
                </div>
              </form>
            ) : null}

            {lastSubmission ? (
              <div className="recruit-result-panel">
                <strong>{lastSubmission.anonymousCode}</strong>
                <Link className="button" to={`/hr/recruitment/submissions/${lastSubmission.id}`}>{t('Open & share')}</Link>
              </div>
            ) : null}

            {!data.submissions?.length ? (
              <p className="hint">{t('No candidates submitted yet.')}</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Code')}</th>
                      <th>{t('Candidate')}</th>
                      <th>{t('Share')}</th>
                      <th>{t('Client')}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.submissions.map((s) => (
                      <tr key={s.id}>
                        <td><strong>{s.anonymousCode}</strong></td>
                        <td>{s.candidateName}</td>
                        <td>{statusLabel(s.approvalStatus)}</td>
                        <td>{statusLabel(s.clientStatus)}</td>
                        <td><Link className="button button-quiet" to={`/hr/recruitment/submissions/${s.id}`}>{t('Open')}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}

        {activeStep === 'progress' ? (
          <section className="premium-panel guide-section is-active" id="step-progress">
            <header className="premium-panel-head">
              <div>
                <p className="eyebrow">{t('Step 5')}</p>
                <h3>{t('Progress')}</h3>
                <p className="hint">{t('When selected candidates reach the opening count, this request completes automatically.')}</p>
              </div>
              <Link className="button button-quiet" to="/hr/recruitment/interviews">{t('Interviews')}</Link>
            </header>
            <div className="facts">
              <article className="fact"><span>{t('Shared')}</span><strong>{(data.submissions || []).filter((s) => s.approvalStatus === 'shared').length}</strong></article>
              <article className="fact"><span>{t('Selected')}</span><strong>{selectedCount} / {openings}</strong></article>
              <article className="fact"><span>{t('Status')}</span><strong>{statusLabel(request.status)}</strong></article>
            </div>
          </section>
        ) : null}
      </div>
    </DetailShell>
  );
}
