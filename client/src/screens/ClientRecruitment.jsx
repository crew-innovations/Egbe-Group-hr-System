import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';

export function ClientRecruitmentHome() {
  const { t } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.clientRecruitmentOverview().then(setData).catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="page banner banner-bad">{error}</p>;
  if (!data) return <PageSkeleton cards={4} />;

  const sum = (obj) => Object.values(obj || {}).reduce((n, v) => n + Number(v || 0), 0);

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Hiring with EGBE')}
      lede={t('Request employees, review anonymous candidate profiles, interviews, and fees — complete your company profile first.')}
      primary={<Link className="button" to="/client/recruitment/requests/new">{t('Request an employee')}</Link>}
      secondary={<Link className="button button-quiet" to="/client/profile?hiring=1">{t('Company profile')}</Link>}
      stats={[
        { key: 'r', label: 'Active requests', value: sum(data.requests), to: '/client/recruitment/requests', tone: 'green' },
        { key: 's', label: 'Candidates to review', value: Number(data.submissions?.awaiting_review || 0) + Number(data.submissions?.viewed || 0), to: '/client/recruitment/requests', tone: 'amber' },
        { key: 'i', label: 'Interviews', value: sum(data.interviews), tone: 'blue' },
        { key: 'f', label: 'Open invoices', value: Number(data.invoices?.issued || 0) + Number(data.invoices?.awaiting_payment || 0), to: '/client/recruitment/finance', tone: 'amber' },
      ]}
    >
      <div className="client-home-grid">
        <article className="section-card client-action-card">
          <h3>{t('Employee requests')}</h3>
          <p className="hint">{t('Track open roles and review structured anonymous profiles EGBE shares with you.')}</p>
          <p className="client-action-meta">{sum(data.requests)} {t('active')}</p>
          <div className="form-actions">
            <Link className="button" to="/client/recruitment/requests">{t('Open my requests')}</Link>
            <Link className="button button-quiet" to="/client/recruitment/requests/new">{t('New request')}</Link>
          </div>
        </article>
        <article className="section-card client-action-card">
          <h3>{t('Fees & agreements')}</h3>
          <p className="hint">{t('Accept terms and follow advance or final fee invoices.')}</p>
          <p className="client-action-meta">
            {Number(data.invoices?.issued || 0) + Number(data.invoices?.awaiting_payment || 0)} {t('open invoices')}
          </p>
          <div className="form-actions">
            <Link className="button" to="/client/recruitment/finance">{t('Open finance')}</Link>
          </div>
        </article>
      </div>
    </ListShell>
  );
}

export function ClientRecruitmentRequests() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api.clientRecruitmentRequests()
      .then((data) => setRows(data.requests || []))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('My employee requests')}
      lede={t('Every role you asked EGBE to fill.')}
      primary={<Link className="button" to="/client/recruitment/requests/new">{t('New request')}</Link>}
      secondary={<Link className="button button-quiet" to="/client/recruitment">{t('Recruitment home')}</Link>}
      stats={[
        { key: 'all', label: 'Requests', value: rows.length, tone: 'green' },
        {
          key: 'open',
          label: 'In progress',
          value: rows.filter((r) => !['filled', 'closed', 'cancelled', 'draft'].includes(r.status)).length,
          tone: 'amber',
        },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {!rows.length ? (
        <div className="empty-card">
          <p>{t('No requests yet.')}</p>
          <p className="hint">{t('Tell us the role you need and EGBE will start sourcing.')}</p>
          <div className="form-actions">
            <Link className="button" to="/client/recruitment/requests/new">{t('Request an employee')}</Link>
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Reference')}</th>
                <th>{t('Role')}</th>
                <th>{t('Openings')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.requestReference}</strong></td>
                  <td>{row.jobTitle || row.title}</td>
                  <td>{row.numberOfOpenings}</td>
                  <td>
                    <span className={`pill ${requestStatusTone(row.status)}`}>
                      {String(row.status || '').replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td>
                    <Link className="button button-quiet" to={`/client/recruitment/requests/${row.id}`}>
                      {t('Open')}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}

function requestStatusTone(status) {
  const s = String(status || '');
  if (['filled', 'accepted', 'completed'].includes(s)) return 'pill-ok';
  if (['closed', 'cancelled', 'rejected'].includes(s)) return 'pill-bad';
  if (['draft', 'pending_review', 'awaiting_client'].includes(s)) return 'pill-warn';
  return '';
}

export function ClientRecruitmentRequestNew() {
  const { t } = useT();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [ready, setReady] = useState(null);
  const [form, setForm] = useState({
    title: '', jobTitle: '', department: '', numberOfOpenings: 1, location: '',
    employmentType: 'full-time', experienceRequired: '', educationRequired: '',
    requiredSkills: '', responsibilities: '', salaryMin: '', salaryMax: '',
    currency: 'AED', workingHours: '', requiredJoiningDate: '', jobDescription: '',
    additionalRequirements: '', priority: 'normal',
  });

  useEffect(() => {
    api.clientHiringReady()
      .then(setReady)
      .catch((err) => setError(err.message));
  }, []);

  if (ready && !ready.ready) {
    return (
      <ListShell
        eyebrow={t('Recruitment')}
        title={t('Request an employee')}
        lede={t('Complete your company profile before hiring.')}
        secondary={<Link className="button button-quiet" to="/client/recruitment/requests">{t('Back to requests')}</Link>}
      >
        <p className="banner banner-bad">
          {t('Your profile or KYC documents are incomplete. Finish them (or wait for EGBE verification) before submitting a hiring request.')}
        </p>
        <div className="form-actions">
          <Link className="button" to="/client/profile?hiring=1">{t('Complete company profile')}</Link>
        </div>
      </ListShell>
    );
  }

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Request an employee')}
      lede={t('Tell us the role you need. EGBE will review and start sourcing.')}
      secondary={<Link className="button button-quiet" to="/client/recruitment/requests">{t('Back to requests')}</Link>}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {ready === null ? <p className="hint">{t('Checking profile…')}</p> : null}
      <form
        className="section-card form-grid client-request-form"
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            const created = await api.createClientRecruitmentRequest({ ...form, submit: true });
            navigate(`/client/recruitment/requests/${created.request.id}`);
          } catch (err) {
            setError(err.message);
          }
        }}
      >
        {[
          ['title', 'Request title', true],
          ['jobTitle', 'Job title', true],
          ['department', 'Department'],
          ['location', 'Location'],
          ['experienceRequired', 'Experience'],
          ['educationRequired', 'Education'],
          ['salaryMin', 'Salary min'],
          ['salaryMax', 'Salary max'],
          ['workingHours', 'Working hours'],
        ].map(([key, label, required]) => (
          <label key={key}>{t(label)}
            <input required={required} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
          </label>
        ))}
        <label>{t('Openings')}
          <input type="number" min="1" value={form.numberOfOpenings} onChange={(e) => setForm({ ...form, numberOfOpenings: e.target.value })} />
        </label>
        <label>{t('Employment type')}
          <select value={form.employmentType} onChange={(e) => setForm({ ...form, employmentType: e.target.value })}>
            <option value="full-time">Full-time</option>
            <option value="part-time">Part-time</option>
            <option value="contract">Contract</option>
            <option value="temporary">Temporary</option>
          </select>
        </label>
        <label>{t('Priority')}
          <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
            <option value="normal">Normal</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
          </select>
        </label>
        <label>{t('Required joining date')}
          <input type="date" value={form.requiredJoiningDate} onChange={(e) => setForm({ ...form, requiredJoiningDate: e.target.value })} />
        </label>
        <label>{t('Skills')}<textarea rows={2} value={form.requiredSkills} onChange={(e) => setForm({ ...form, requiredSkills: e.target.value })} /></label>
        <label>{t('Responsibilities')}<textarea rows={3} value={form.responsibilities} onChange={(e) => setForm({ ...form, responsibilities: e.target.value })} /></label>
        <label>{t('Job description')}<textarea rows={4} value={form.jobDescription} onChange={(e) => setForm({ ...form, jobDescription: e.target.value })} /></label>
        <label>{t('Additional requirements')}<textarea rows={2} value={form.additionalRequirements} onChange={(e) => setForm({ ...form, additionalRequirements: e.target.value })} /></label>
        <div className="form-actions client-request-actions">
          <button className="button" type="submit">{t('Submit request')}</button>
          <button
            className="button button-quiet"
            type="button"
            onClick={async () => {
              try {
                const created = await api.createClientRecruitmentRequest({ ...form, submit: false });
                navigate(`/client/recruitment/requests/${created.request.id}`);
              } catch (err) {
                setError(err.message);
              }
            }}
          >
            {t('Save draft')}
          </button>
        </div>
      </form>
    </ListShell>
  );
}

function formatProfileField(value) {
  if (value == null || value === '') return '—';
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        return [item.title, item.company, item.school, item.name, item.dates, item.degree]
          .filter(Boolean)
          .join(' · ') || JSON.stringify(item);
      }
      return String(item);
    }).filter(Boolean).join('; ') || '—';
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function ClientRecruitmentRequestDetail() {
  const { id } = useParams();
  const { t } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('overview');
  const [interviewForm, setInterviewForm] = useState({
    submissionId: '', interviewType: 'online', preferredDate: '', preferredTime: '',
    location: '', interviewerName: '', instructions: '',
  });
  const [feedbackForm, setFeedbackForm] = useState({ strengths: '', concerns: '', overall: '', decision: 'further_interview' });

  function load() {
    api.clientRecruitmentRequest(id).then(setData).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (!data) return error ? <p className="page banner banner-bad">{error}</p> : <PageSkeleton />;
  const request = data.request;
  const profile = (s) => s.anonymousProfile || {};

  return (
    <DetailShell
      crumbs={[
        { to: '/client/recruitment', label: t('Recruitment') },
        { to: '/client/recruitment/requests', label: t('Requests') },
        { label: request.requestReference },
      ]}
      title={request.title || request.jobTitle}
      subtitle={request.requestReference}
      pills={[{ label: String(request.status || '').replace(/_/g, ' ') }]}
      tabs={[
        { value: 'overview', label: t('Overview') },
        { value: 'candidates', label: t('Candidates'), count: (data.submissions || []).length },
        { value: 'interviews', label: t('Interviews'), count: (data.interviews || []).length },
        { value: 'fees', label: t('Agreement & fees') },
        { value: 'contracts', label: t('Contracts & orders'), count: (data.contracts || []).length + (data.jobOrders || []).length },
      ]}
      tab={tab}
      onTab={setTab}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      {request.changeRequestNotes ? (
        <p className="banner">{t('Agency requested changes')}: {request.changeRequestNotes}</p>
      ) : null}

      {tab === 'overview' ? (
        <div className="detail-grid">
          <SectionCard title={t('Your requirement')}>
            <div className="facts">
              <article className="fact"><span>{t('Job title')}</span><strong>{request.jobTitle || request.title || '—'}</strong></article>
              <article className="fact"><span>{t('Openings')}</span><strong>{request.numberOfOpenings}</strong></article>
              <article className="fact"><span>{t('Location')}</span><strong>{request.location || '—'}</strong></article>
              <article className="fact"><span>{t('Priority')}</span><strong>{request.priority || '—'}</strong></article>
              <article className="fact"><span>{t('Employment')}</span><strong>{request.employmentType || '—'}</strong></article>
              <article className="fact"><span>{t('Join by')}</span><strong>{request.requiredJoiningDate || '—'}</strong></article>
            </div>
            <p>{request.jobDescription || request.responsibilities || '—'}</p>
            <p className="hint">{request.requiredSkills}</p>
          </SectionCard>
          <SectionCard title={t('Close without selection')} lede={t('If no candidate is hired after interviews, close the request so refund rules can apply.')}>
            <button
              className="button button-quiet"
              type="button"
              onClick={async () => {
                try {
                  await api.closeRecruitmentNoSelection(id, { reason: 'No candidate selected after interview process' });
                  setMessage(t('Request closed. Refund will follow if advance terms apply.'));
                  load();
                } catch (err) {
                  setError(err.message);
                }
              }}
            >
              {t('Confirm no selection')}
            </button>
          </SectionCard>
        </div>
      ) : null}

      {tab === 'candidates' ? (
        <div className="detail-grid">
          <SectionCard
            title={t('Submitted candidates')}
            lede={t('Structured anonymous profiles — name and contact are never shown.')}
            actions={(
              <button
                className="button button-quiet"
                type="button"
                onClick={async () => {
                  try {
                    await api.clientRequestMoreCandidates(id, { feedback: 'Please send more profiles' });
                    setMessage(t('Agency notified.'));
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                {t('Request more candidates')}
              </button>
            )}
          >
            {!data.submissions?.length ? (
              <div className="empty-card" style={{ margin: 0 }}>
                <p>{t('No profiles shared yet.')}</p>
                <p className="hint">{t('EGBE will send anonymous profiles here once sourcing starts.')}</p>
              </div>
            ) : (
              data.submissions.map((s) => {
                const p = profile(s);
                return (
                  <article key={s.id} className="client-candidate-card">
                    <div className="client-candidate-head">
                      <h3>{s.anonymousCode}</h3>
                      <span className={`pill ${requestStatusTone(s.clientStatus)}`}>
                        {String(s.clientStatus || '').replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="facts">
                      <article className="fact"><span>{t('Summary')}</span><strong>{formatProfileField(p.summary || p.recruiterSummary)}</strong></article>
                      <article className="fact"><span>{t('Skills')}</span><strong>{formatProfileField(p.skills)}</strong></article>
                      <article className="fact"><span>{t('Experience')}</span><strong>{formatProfileField(p.experience)}</strong></article>
                      <article className="fact"><span>{t('Education')}</span><strong>{formatProfileField(p.education)}</strong></article>
                      <article className="fact"><span>{t('Projects')}</span><strong>{formatProfileField(p.projects)}</strong></article>
                      <article className="fact"><span>{t('Expected salary')}</span><strong>{formatProfileField(p.expectedSalary)}</strong></article>
                    </div>
                    <div className="form-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <button className="button button-quiet" type="button" onClick={async () => { await api.clientRecruitmentAction(s.id, { action: 'shortlist' }); load(); }}>{t('Shortlist')}</button>
                      <button className="button button-quiet" type="button" onClick={async () => { await api.clientRecruitmentAction(s.id, { action: 'reject', reason: 'Not a fit' }); load(); }}>{t('Reject')}</button>
                      <button
                        className="button"
                        type="button"
                        onClick={() => {
                          setInterviewForm({ ...interviewForm, submissionId: String(s.id) });
                          setTab('interviews');
                        }}
                      >
                        {t('Request interview')}
                      </button>
                      <button
                        className="button"
                        type="button"
                        onClick={async () => {
                          try {
                            await api.clientRecruitmentAction(s.id, { action: 'select' });
                            setMessage(t('Candidate selected.'));
                            load();
                          } catch (err) {
                            setError(err.message);
                          }
                        }}
                      >
                        {t('Select')}
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </SectionCard>
        </div>
      ) : null}

      {tab === 'interviews' ? (
        <div className="detail-grid">
          {interviewForm.submissionId ? (
            <SectionCard title={t('Interview request')}>
              <div className="form-grid">
                <label>{t('Type')}
                  <select value={interviewForm.interviewType} onChange={(e) => setInterviewForm({ ...interviewForm, interviewType: e.target.value })}>
                    <option value="online">Online</option>
                    <option value="physical">Physical (our office)</option>
                  </select>
                </label>
                <label>{t('Preferred date')}<input type="date" value={interviewForm.preferredDate} onChange={(e) => setInterviewForm({ ...interviewForm, preferredDate: e.target.value })} /></label>
                <label>{t('Preferred time')}<input type="time" value={interviewForm.preferredTime} onChange={(e) => setInterviewForm({ ...interviewForm, preferredTime: e.target.value })} /></label>
                {interviewForm.interviewType === 'physical' ? (
                  <label>{t('Office address')}<input value={interviewForm.location} onChange={(e) => setInterviewForm({ ...interviewForm, location: e.target.value })} /></label>
                ) : null}
                <label>{t('Interviewer')}<input value={interviewForm.interviewerName} onChange={(e) => setInterviewForm({ ...interviewForm, interviewerName: e.target.value })} /></label>
                <label>{t('Instructions')}<textarea rows={2} value={interviewForm.instructions} onChange={(e) => setInterviewForm({ ...interviewForm, instructions: e.target.value })} /></label>
              </div>
              <div className="form-actions">
                <button
                  className="button"
                  type="button"
                  onClick={async () => {
                    try {
                      await api.createRecruitmentInterview({
                        ...interviewForm,
                        submissionId: Number(interviewForm.submissionId),
                      });
                      setInterviewForm({ ...interviewForm, submissionId: '' });
                      setMessage(t('Interview requested.'));
                      load();
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                >
                  {t('Submit interview request')}
                </button>
                <button className="button button-quiet" type="button" onClick={() => setInterviewForm({ ...interviewForm, submissionId: '' })}>{t('Cancel')}</button>
              </div>
            </SectionCard>
          ) : null}
          <SectionCard title={t('Interviews')}>
            {!data.interviews?.length ? (
              <div className="empty-card" style={{ margin: 0 }}>
                <p>{t('No interviews scheduled yet.')}</p>
                <p className="hint">{t('Request an interview from the Candidates tab.')}</p>
              </div>
            ) : data.interviews.map((i) => (
              <article key={i.id} className="client-candidate-card">
                <div className="client-candidate-head">
                  <strong>{i.interviewReference}</strong>
                  <span className="pill">{String(i.attendanceStatus || i.interviewType || '').replace(/_/g, ' ')}</span>
                </div>
                <div className="hint">{i.preferredDate} {i.preferredTime} · {i.location || i.meetingLink || i.interviewType}</div>
                <div className="form-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <button className="button button-quiet" type="button" onClick={async () => { await api.updateRecruitmentInterview(i.id, { clientConfirmation: 'confirmed' }); load(); }}>{t('Confirm slot')}</button>
                  <button className="button button-quiet" type="button" onClick={async () => { await api.updateRecruitmentInterview(i.id, { attendanceStatus: 'candidate_attended' }); load(); }}>{t('Mark attended')}</button>
                  <button
                    className="button"
                    type="button"
                    onClick={async () => {
                      try {
                        await api.updateRecruitmentInterview(i.id, {
                          attendanceStatus: 'completed',
                          feedback: feedbackForm,
                          result: feedbackForm.decision === 'selected' ? 'selected' : feedbackForm.decision === 'rejected' ? 'rejected' : 'further_interview',
                        });
                        setMessage(t('Feedback saved.'));
                        load();
                      } catch (err) {
                        setError(err.message);
                      }
                    }}
                  >
                    {t('Save feedback')}
                  </button>
                </div>
                <div className="form-grid">
                  <label>{t('Strengths')}<input value={feedbackForm.strengths} onChange={(e) => setFeedbackForm({ ...feedbackForm, strengths: e.target.value })} /></label>
                  <label>{t('Concerns')}<input value={feedbackForm.concerns} onChange={(e) => setFeedbackForm({ ...feedbackForm, concerns: e.target.value })} /></label>
                  <label>{t('Decision')}
                    <select value={feedbackForm.decision} onChange={(e) => setFeedbackForm({ ...feedbackForm, decision: e.target.value })}>
                      <option value="selected">Selected</option>
                      <option value="rejected">Rejected</option>
                      <option value="further_interview">Further interview</option>
                    </select>
                  </label>
                </div>
              </article>
            ))}
          </SectionCard>
        </div>
      ) : null}

      {tab === 'fees' ? (
        <div className="detail-grid">
          <SectionCard title={t('Agreement')}>
            {!data.agreement ? (
              <p className="hint">{t('No agreement linked yet.')}</p>
            ) : (
              <>
                <p>{data.agreement.agreementReference} · {data.agreement.status}</p>
                <p className="hint">{data.agreement.feeMethod} {data.agreement.feeValue} {data.agreement.currency}</p>
                <p>{data.agreement.termsText}</p>
                {data.agreement.status === 'pending_acceptance' ? (
                  <button
                    className="button"
                    type="button"
                    onClick={async () => {
                      try {
                        await api.acceptRecruitmentAgreement(data.agreement.id);
                        setMessage(t('Agreement accepted.'));
                        load();
                      } catch (err) {
                        setError(err.message);
                      }
                    }}
                  >
                    {t('Accept terms')}
                  </button>
                ) : null}
              </>
            )}
          </SectionCard>
          <SectionCard title={t('Fee invoices')} actions={<Link className="button button-quiet" to="/client/recruitment/finance">{t('All finance')}</Link>}>
            {!data.invoices?.length ? (
              <p className="hint">{t('No fee invoices for this request yet.')}</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Reference')}</th>
                      <th>{t('Type')}</th>
                      <th>{t('Due')}</th>
                      <th>{t('Status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.invoices.map((row) => (
                      <tr key={row.id}>
                        <td>{row.invoiceReference}</td>
                        <td>{row.invoiceType}</td>
                        <td>{row.amountDue} {row.currency}</td>
                        <td>{String(row.status || '').replace(/_/g, ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      ) : null}

      {tab === 'contracts' ? (
        <div className="detail-grid">
          <SectionCard title={t('Contracts')} actions={<Link className="button button-quiet" to="/client/contracts">{t('All contracts')}</Link>}>
            {!data.contracts?.length ? (
              <p className="hint">{t('No commercial contracts on your account yet.')}</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Reference')}</th>
                      <th>{t('Type')}</th>
                      <th>{t('Status')}</th>
                      <th>{t('Dates')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.contracts.map((row) => (
                      <tr key={row.id}>
                        <td><Link to={`/client/contracts/${row.id}`}>{row.reference || `#${row.id}`}</Link></td>
                        <td>{row.type}</td>
                        <td>{String(row.status || '').replace(/_/g, ' ')}</td>
                        <td>{row.startDate} – {row.endDate || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
          <SectionCard title={t('Job orders')} actions={<Link className="button button-quiet" to="/client/job-orders">{t('All job orders')}</Link>}>
            {!data.jobOrders?.length ? (
              <p className="hint">{t('No job orders on your account yet.')}</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Reference')}</th>
                      <th>{t('Title')}</th>
                      <th>{t('Headcount')}</th>
                      <th>{t('Status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.jobOrders.map((row) => (
                      <tr key={row.id}>
                        <td><Link to={`/client/job-orders/${row.id}`}>{row.reference || `#${row.id}`}</Link></td>
                        <td>{row.title}</td>
                        <td>{row.headcountNeeded}</td>
                        <td>{String(row.status || '').replace(/_/g, ' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      ) : null}
    </DetailShell>
  );
}

export function ClientRecruitmentFinance() {
  const { t } = useT();
  const [agreements, setAgreements] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    Promise.all([
      api.recruitmentAgreements(),
      api.recruitmentInvoices(),
      api.recruitmentRefunds(),
    ]).then(([a, i, r]) => {
      setAgreements(a.agreements || []);
      setInvoices(i.invoices || []);
      setRefunds(r.refunds || []);
    }).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Agreements & invoices')}
      lede={t('Accepted terms, advance and final invoices, and refund status.')}
      secondary={<Link className="button button-quiet" to="/client/recruitment">{t('Back')}</Link>}
      stats={[
        { key: 'a', label: 'Agreements', value: agreements.length, tone: 'green' },
        { key: 'i', label: 'Fee invoices', value: invoices.length, tone: 'amber' },
        { key: 'r', label: 'Refunds', value: refunds.length, tone: 'blue' },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      <SectionCard title={t('Agreements')}>
        {!agreements.length ? (
          <p className="hint">{t('No agreements yet. They appear when EGBE shares fee terms for a request.')}</p>
        ) : agreements.map((a) => (
          <article key={a.id} className="client-candidate-card">
            <div className="client-candidate-head">
              <strong>{a.agreementReference}</strong>
              <span className={`pill ${a.status === 'accepted' ? 'pill-ok' : a.status === 'pending_acceptance' ? 'pill-warn' : ''}`}>
                {String(a.status || '').replace(/_/g, ' ')}
              </span>
            </div>
            <p className="hint">{a.feeMethod} {a.feeValue} {a.currency} · {a.advanceEnabled ? `Advance ${a.advancePercentage}%` : 'Standard'} · trigger {a.feeTrigger}</p>
            <p>{a.termsText}</p>
            {a.status === 'pending_acceptance' ? (
              <button
                className="button"
                type="button"
                onClick={async () => {
                  try {
                    await api.acceptRecruitmentAgreement(a.id);
                    setMessage(t('Agreement accepted.'));
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                {t('Accept')}
              </button>
            ) : null}
          </article>
        ))}
      </SectionCard>

      <SectionCard title={t('Invoices')}>
        {!invoices.length ? (
          <p className="hint">{t('No recruitment fee invoices yet.')}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Reference')}</th>
                  <th>{t('Type')}</th>
                  <th>{t('Amount due')}</th>
                  <th>{t('Paid')}</th>
                  <th>{t('Status')}</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((row) => (
                  <tr key={row.id}>
                    <td><strong>{row.invoiceReference}</strong></td>
                    <td>{String(row.invoiceType || '').replace(/_/g, ' ')}</td>
                    <td>{row.amountDue} {row.currency}</td>
                    <td>{row.amountPaid}</td>
                    <td><span className="pill">{String(row.status || '').replace(/_/g, ' ')}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SectionCard title={t('Refunds')}>
        {!refunds.length ? (
          <p className="hint">{t('No refunds recorded.')}</p>
        ) : (
          <ul className="plain-list">
            {refunds.map((r) => (
              <li key={r.id}>{r.amount} {r.currency} · {String(r.approvalStatus || '').replace(/_/g, ' ')} · {r.reason}</li>
            ))}
          </ul>
        )}
      </SectionCard>
    </ListShell>
  );
}
