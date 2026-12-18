import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { PremiumDrawer } from '../components/PremiumDrawer';
import { PageSkeleton } from './Skeleton';
import { PdfPreviewModal } from './PdfPreviewModal';
import { Notice } from '../toast';

const EMPTY_INTERVIEW = {
  submissionId: '', interviewType: 'online', preferredDate: '', preferredTime: '',
  location: '', interviewerName: '', instructions: '',
};
const EMPTY_FEEDBACK = { strengths: '', concerns: '', overall: '', decision: 'further_interview' };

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
          <p className="hint">{t('Accept hiring fee terms and track advance or final fee invoices inside recruitment.')}</p>
          <p className="client-action-meta">
            {Number(data.invoices?.issued || 0) + Number(data.invoices?.awaiting_payment || 0)} {t('open invoices')}
          </p>
          <div className="form-actions">
            <Link className="button" to="/client/recruitment/finance">{t('Open fees')}</Link>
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
      secondary={<Link className="button button-quiet" to="/client/recruitment/finance">{t('Fees & agreements')}</Link>}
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
      <Notice error={error} />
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
  if (['filled', 'accepted', 'completed', 'selected'].includes(s)) return 'pill-ok';
  if (['closed', 'cancelled', 'rejected', 'not_selected'].includes(s)) return 'pill-bad';
  if (['draft', 'pending_review', 'awaiting_client', 'awaiting_review', 'shortlisted'].includes(s)) return 'pill-warn';
  return '';
}

/** Final client decisions — no further Shortlist / Reject / Interview / Select actions. */
function clientDecisionLocked(status) {
  return ['selected', 'rejected', 'not_selected'].includes(String(status || ''));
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
          {t('Your company must be verified by EGBE before you can submit a hiring request.')}
        </p>
        <div className="form-actions">
          <Link className="button" to="/client/kyc">{t('Company documents')}</Link>
          <Link className="button button-quiet" to="/client/profile?hiring=1">{t('Company profile')}</Link>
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
      <Notice error={error} />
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

function profileSkills(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item : item?.name || item?.title || ''))
      .map((s) => String(s).trim())
      .filter(Boolean)
      .slice(0, 12);
  }
  if (typeof value === 'string' && value.trim()) {
    return value.split(/[,|;/•·]+/).map((s) => s.trim()).filter(Boolean).slice(0, 12);
  }
  return [];
}

function profileBlocks(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.slice(0, 12).map((item) => {
      if (typeof item === 'string') return { title: item, meta: '', bullets: [] };
      return {
        title: item.title || item.degree || item.name || '—',
        meta: [item.company || item.school, item.dates].filter(Boolean).join(' · '),
        bullets: Array.isArray(item.bullets)
          ? item.bullets.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 10)
          : [],
      };
    });
  }
  const text = String(value).trim();
  if (!text) return [];
  return text.split(/\n{2,}/).map((chunk) => chunk.trim()).filter(Boolean).slice(0, 12).map((chunk) => {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return { title: '—', meta: '', bullets: [] };
    let title = lines[0];
    let meta = '';
    let bulletStart = 1;
    const headParts = title.split(/\s+[—–-]\s+/).map((p) => p.trim()).filter(Boolean);
    if (headParts.length >= 2 && !/^[-*•]/.test(lines[0])) {
      title = headParts[0];
      meta = headParts.slice(1).join(' · ');
    }
    if (lines[1] && /\b((?:19|20)\d{2}|present|current)\b/i.test(lines[1]) && lines[1].length < 60 && !/^[-*•]/.test(lines[1])) {
      meta = [meta, lines[1]].filter(Boolean).join(' · ');
      bulletStart = 2;
    }
    const bullets = lines.slice(bulletStart)
      .map((line) => line.replace(/^[-*•·]+\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 10);
    return { title, meta, bullets };
  });
}

function shortText(value, max = 220) {
  const text = formatProfileField(value);
  if (!text || text === '—') return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function ClientRecruitmentRequestDetail() {
  const { id } = useParams();
  const { t } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('overview');
  const [interviewForm, setInterviewForm] = useState(EMPTY_INTERVIEW);
  const [feedbackForm, setFeedbackForm] = useState(EMPTY_FEEDBACK);
  const [openCandidateId, setOpenCandidateId] = useState(null);
  const [openInterviewId, setOpenInterviewId] = useState(null);
  const [editingClose, setEditingClose] = useState(false);
  const [lastInterview, setLastInterview] = useState(null);
  const [pdfPreview, setPdfPreview] = useState(null);
  const [payingId, setPayingId] = useState(null);
  const [editReq, setEditReq] = useState(null);
  const navigateTo = useNavigate();

  function openRequestEdit() {
    const r = data.request;
    setEditReq({
      title: r.title || '',
      jobTitle: r.jobTitle || '',
      department: r.department || '',
      location: r.location || '',
      numberOfOpenings: String(r.numberOfOpenings || 1),
      employmentType: r.employmentType || 'full-time',
      priority: r.priority || 'normal',
      salaryMin: r.salaryMin || '',
      salaryMax: r.salaryMax || '',
      workingHours: r.workingHours || '',
      requiredJoiningDate: r.requiredJoiningDate || '',
      requiredSkills: r.requiredSkills || '',
      jobDescription: r.jobDescription || '',
    });
  }

  async function saveRequestEdit(submit) {
    try {
      await api.updateClientRecruitmentRequest(id, { ...editReq, submit });
      setMessage(submit ? t('Request updated and sent to EGBE.') : t('Changes saved.'));
      setEditReq(null);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function withdrawRequest() {
    const r = data.request;
    const isDraft = r.status === 'draft';
    const question = isDraft
      ? `Delete draft ${r.requestReference}? This cannot be undone.`
      : `Cancel request ${r.requestReference}? EGBE will stop working on it.`;
    if (!window.confirm(question)) return;
    try {
      const result = await api.deleteClientRecruitmentRequest(id);
      if (result?.removed) {
        navigateTo('/client/recruitment/requests');
        return;
      }
      setMessage(t('Request cancelled.'));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  function load() {
    return api.clientRecruitmentRequest(id)
      .then((payload) => {
        setData(payload);
        window.dispatchEvent(new Event('egbe-queues'));
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (!data) return error ? <p className="page banner banner-bad">{error}</p> : <PageSkeleton />;
  const request = data.request;
  const profile = (s) => s.anonymousProfile || {};

  async function markFeePaid(row) {
    const due = Number(row.amountDue || 0);
    const paid = Number(row.amountPaid || 0);
    const balance = Math.max(0, due - paid);
    if (balance <= 0) return;
    setPayingId(row.id);
    setError('');
    try {
      await api.recordRecruitmentPayment(row.id, {
        amount: balance,
        paymentMethod: 'bank',
        notes: 'Marked paid by client',
      });
      setMessage(t('Marked as paid. EGBE will verify the payment.'));
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setPayingId(null);
    }
  }

  return (
    <DetailShell
      crumbs={[
        { to: '/client/recruitment/requests', label: t('Employee requests') },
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
      onTab={(next) => {
        setTab(next);
        setOpenCandidateId(null);
        setOpenInterviewId(null);
        setEditingClose(false);
      }}
    >
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      {request.changeRequestNotes ? (
        <p className="banner">{t('Agency requested changes')}: {request.changeRequestNotes}</p>
      ) : null}

      {tab === 'overview' && (['draft', 'changes_requested'].includes(request.status)
        || (['submitted', 'under_review'].includes(request.status) && !(data.submissions || []).length)) ? (
        <SectionCard
          title={['draft', 'changes_requested'].includes(request.status) ? t('Edit or delete this request') : t('Cancel this request')}
          lede={['draft', 'changes_requested'].includes(request.status)
            ? t('You can change this request until EGBE starts working on it.')
            : t('EGBE has not shared candidates yet, so you can still cancel.')}
        >
          {editReq ? (
            <form
              className="form-grid client-request-form"
              onSubmit={(event) => { event.preventDefault(); saveRequestEdit(true); }}
            >
              {[
                ['title', 'Request title', true],
                ['jobTitle', 'Job title', true],
                ['department', 'Department'],
                ['location', 'Location'],
                ['salaryMin', 'Salary min'],
                ['salaryMax', 'Salary max'],
                ['workingHours', 'Working hours'],
              ].map(([key, label, required]) => (
                <label key={key}>{t(label)}
                  <input required={required} value={editReq[key]} onChange={(e) => setEditReq({ ...editReq, [key]: e.target.value })} />
                </label>
              ))}
              <label>{t('Openings')}
                <input type="number" min="1" value={editReq.numberOfOpenings} onChange={(e) => setEditReq({ ...editReq, numberOfOpenings: e.target.value })} />
              </label>
              <label>{t('Employment type')}
                <select value={editReq.employmentType} onChange={(e) => setEditReq({ ...editReq, employmentType: e.target.value })}>
                  <option value="full-time">Full-time</option>
                  <option value="part-time">Part-time</option>
                  <option value="contract">Contract</option>
                  <option value="temporary">Temporary</option>
                </select>
              </label>
              <label>{t('Priority')}
                <select value={editReq.priority} onChange={(e) => setEditReq({ ...editReq, priority: e.target.value })}>
                  <option value="normal">Normal</option>
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                </select>
              </label>
              <label>{t('Required joining date')}
                <input type="date" value={editReq.requiredJoiningDate} onChange={(e) => setEditReq({ ...editReq, requiredJoiningDate: e.target.value })} />
              </label>
              <label>{t('Skills')}<textarea rows={2} value={editReq.requiredSkills} onChange={(e) => setEditReq({ ...editReq, requiredSkills: e.target.value })} /></label>
              <label>{t('Job description')}<textarea rows={4} value={editReq.jobDescription} onChange={(e) => setEditReq({ ...editReq, jobDescription: e.target.value })} /></label>
              <div className="form-actions client-request-actions">
                <button className="button" type="submit">{t('Save & send to EGBE')}</button>
                <button className="button button-quiet" type="button" onClick={() => saveRequestEdit(false)}>{t('Save draft')}</button>
                <button className="button button-quiet" type="button" onClick={() => setEditReq(null)}>{t('Cancel')}</button>
              </div>
            </form>
          ) : (
            <div className="form-actions">
              {['draft', 'changes_requested'].includes(request.status) ? (
                <button className="button" type="button" onClick={openRequestEdit}>{t('Edit request')}</button>
              ) : null}
              <button className="button button-quiet button-danger-quiet" type="button" onClick={withdrawRequest}>
                {request.status === 'draft' ? t('Delete draft') : t('Cancel request')}
              </button>
            </div>
          )}
        </SectionCard>
      ) : null}

      {tab === 'overview' ? (
        <div className="detail-grid recruit-detail-grid">
          <SectionCard title={t('Your requirement')} lede={t('Role details you submitted to EGBE.')}>
            <div className="facts">
              <article className="fact"><span>{t('Job title')}</span><strong>{request.jobTitle || request.title || '—'}</strong></article>
              <article className="fact"><span>{t('Openings')}</span><strong>{request.numberOfOpenings}</strong></article>
              <article className="fact"><span>{t('Location')}</span><strong>{request.location || '—'}</strong></article>
              <article className="fact"><span>{t('Priority')}</span><strong>{request.priority || '—'}</strong></article>
              <article className="fact"><span>{t('Employment')}</span><strong>{request.employmentType || '—'}</strong></article>
              <article className="fact"><span>{t('Join by')}</span><strong>{request.requiredJoiningDate || '—'}</strong></article>
            </div>
            <div className="recruit-prose">
              <p>{request.jobDescription || request.responsibilities || '—'}</p>
              <p className="hint">{request.requiredSkills}</p>
            </div>
          </SectionCard>
          <SectionCard
            title={t('Close without selection')}
            lede={t('If no candidate is hired after interviews, close the request so refund rules can apply.')}
            actions={(
              <button className="button button-quiet" type="button" onClick={() => setEditingClose((v) => !v)}>
                {editingClose ? t('Cancel') : t('Edit')}
              </button>
            )}
          >
            {editingClose ? (
              <div className="recruit-action-bar">
                <button
                  className="button"
                  type="button"
                  onClick={async () => {
                    try {
                      await api.closeRecruitmentNoSelection(id, { reason: 'No candidate selected after interview process' });
                      setMessage(t('Request closed. Refund will follow if advance terms apply.'));
                      setEditingClose(false);
                      load();
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                >
                  {t('Confirm no selection')}
                </button>
              </div>
            ) : (
              <p className="hint recruit-edit-hint">{t('Click Edit only when you are ready to close this request.')}</p>
            )}
          </SectionCard>
        </div>
      ) : null}

      {tab === 'candidates' ? (
        <div className="desk-panel">
          <div className="desk-toolbar">
            <div>
              <h3 className="desk-title">{t('Submitted candidates')}</h3>
              <p className="hint">{t('Anonymous profiles only — no name or contact. Open a row to review, then decide.')}</p>
            </div>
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
          </div>

          {!data.submissions?.length ? (
            <div className="empty-card" style={{ margin: 0 }}>
              <p>{t('No profiles shared yet.')}</p>
              <p className="hint">{t('EGBE will send anonymous profiles here once sourcing starts.')}</p>
            </div>
          ) : (
            <div className="dossier-list">
              {data.submissions.map((s, index) => {
                const p = profile(s);
                const salary = formatProfileField(p.expectedSalary);
                const years = formatProfileField(p.yearsExperience);
                const location = formatProfileField(p.location);
                const facts = [
                  years && years !== '—' ? years : null,
                  location && location !== '—' ? location : null,
                  salary && salary !== '—' ? salary : null,
                ].filter(Boolean);
                return (
                  <article key={s.id} className={`dossier-row${openCandidateId === s.id ? ' is-selected' : ''}`}>
                    <header className="dossier-row-head">
                      <div className="dossier-identity">
                        <span className="dossier-index">{t('Profile')} {index + 1}</span>
                        <h3>{s.anonymousCode}</h3>
                        <p className="dossier-facts">
                          {facts.length ? facts.join(' · ') : t('Quick facts not set')}
                        </p>
                      </div>
                      <div className="dossier-row-tools">
                        <span className={`pill ${requestStatusTone(s.clientStatus)}`}>
                          {String(s.clientStatus || '').replace(/_/g, ' ')}
                        </span>
                        <button
                          className="button"
                          type="button"
                          onClick={() => setOpenCandidateId(s.id)}
                        >
                          {t('Review')}
                        </button>
                      </div>
                    </header>
                  </article>
                );
              })}
            </div>
          )}

          {(() => {
            const s = (data.submissions || []).find((row) => row.id === openCandidateId);
            if (!s) return null;
            const p = profile(s);
            const skills = profileSkills(p.skills || p.skillsList);
            const experience = profileBlocks(p.experienceList || p.experience);
            const education = profileBlocks(p.educationList || p.education);
            const summary = shortText(p.summary || p.recruiterSummary, 420);
            const locked = clientDecisionLocked(s.clientStatus);
            return (
              <PremiumDrawer
                open
                wide
                title={s.anonymousCode}
                subtitle={t('Candidate profile')}
                onClose={() => setOpenCandidateId(null)}
                footer={locked ? (
                  <p className="hint" style={{ margin: 0 }}>
                    {String(s.clientStatus) === 'selected'
                      ? t('This candidate is selected. No further review actions are available.')
                      : t('This candidate decision is final. No further review actions are available.')}
                  </p>
                ) : (
                  <div className="dossier-actions">
                    <button className="button button-quiet" type="button" onClick={async () => { await api.clientRecruitmentAction(s.id, { action: 'shortlist' }); setMessage(t('Candidate shortlisted.')); load(); }}>{t('Shortlist')}</button>
                    <button className="button button-quiet" type="button" onClick={async () => { await api.clientRecruitmentAction(s.id, { action: 'reject', reason: 'Not a fit' }); setMessage(t('Candidate rejected.')); setOpenCandidateId(null); load(); }}>{t('Reject')}</button>
                    <button className="button button-quiet" type="button" onClick={() => { setInterviewForm({ ...EMPTY_INTERVIEW, submissionId: String(s.id) }); setOpenCandidateId(null); setTab('interviews'); }}>{t('Interview')}</button>
                    <button className="button" type="button" onClick={async () => { try { await api.clientRecruitmentAction(s.id, { action: 'select' }); setMessage(t('Candidate selected.')); setOpenCandidateId(null); load(); } catch (err) { setError(err.message); } }}>{t('Select')}</button>
                  </div>
                )}
              >
                <div className="dossier-body">
                  <section className="dossier-section">
                    <h4>{t('About')}</h4>
                    <p>{summary || t('No summary shared yet.')}</p>
                  </section>
                  <section className="dossier-section">
                    <h4>{t('Experience')}</h4>
                    {!experience.length ? <p className="hint">{t('No experience listed.')}</p> : (
                      <ul className="dossier-entries">
                        {experience.map((row, i) => (
                          <li key={`${s.id}-exp-${i}`}>
                            <strong>{row.title}</strong>
                            {row.meta ? <span className="dossier-entry-meta">{row.meta}</span> : null}
                            {row.bullets?.length ? <ul className="dossier-bullets">{row.bullets.map((b, bi) => <li key={bi}>{b}</li>)}</ul> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                  <section className="dossier-section">
                    <h4>{t('Education')}</h4>
                    {!education.length ? <p className="hint">{t('No education listed.')}</p> : (
                      <ul className="dossier-entries">
                        {education.map((row, i) => (
                          <li key={`${s.id}-edu-${i}`}>
                            <strong>{row.title}</strong>
                            {row.meta ? <span className="dossier-entry-meta">{row.meta}</span> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                  <section className="dossier-section">
                    <h4>{t('Skills')}</h4>
                    {!skills.length ? <p className="hint">{t('No skills listed.')}</p> : (
                      <div className="dossier-skills">{skills.map((skill) => <span key={skill}>{skill}</span>)}</div>
                    )}
                  </section>
                </div>
              </PremiumDrawer>
            );
          })()}
        </div>
      ) : null}

      {tab === 'interviews' ? (
        <div className="desk-panel">
          {interviewForm.submissionId ? (
            <div className="desk-sheet">
              <div className="desk-toolbar">
                <div>
                  <h3 className="desk-title">{t('Interview request')}</h3>
                  <p className="hint">{t('Tell EGBE when and how you want to meet this candidate.')}</p>
                </div>
              </div>
              <form
                className="form-grid"
                onSubmit={async (event) => {
                  event.preventDefault();
                  try {
                    const created = await api.createRecruitmentInterview({
                      ...interviewForm,
                      submissionId: Number(interviewForm.submissionId),
                    });
                    setLastInterview(created.interview || { interviewReference: t('Interview requested') });
                    setInterviewForm(EMPTY_INTERVIEW);
                    setMessage(t('Interview requested. Form cleared.'));
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                <label>{t('Type')}
                  <select value={interviewForm.interviewType} onChange={(e) => setInterviewForm({ ...interviewForm, interviewType: e.target.value })}>
                    <option value="online">Online</option>
                    <option value="physical">Physical (our office)</option>
                  </select>
                </label>
                <label>{t('Preferred date')}<input type="date" required value={interviewForm.preferredDate} onChange={(e) => setInterviewForm({ ...interviewForm, preferredDate: e.target.value })} /></label>
                <label>{t('Preferred time')}<input type="time" value={interviewForm.preferredTime} onChange={(e) => setInterviewForm({ ...interviewForm, preferredTime: e.target.value })} /></label>
                {interviewForm.interviewType === 'physical' ? (
                  <label>{t('Office address')}<input value={interviewForm.location} onChange={(e) => setInterviewForm({ ...interviewForm, location: e.target.value })} /></label>
                ) : null}
                <label>{t('Interviewer')}<input value={interviewForm.interviewerName} onChange={(e) => setInterviewForm({ ...interviewForm, interviewerName: e.target.value })} /></label>
                <label>{t('Instructions')}<textarea rows={2} value={interviewForm.instructions} onChange={(e) => setInterviewForm({ ...interviewForm, instructions: e.target.value })} /></label>
                <div className="form-actions recruit-form-span">
                  <button className="button" type="submit">{t('Submit interview request')}</button>
                  <button className="button button-quiet" type="button" onClick={() => setInterviewForm(EMPTY_INTERVIEW)}>{t('Cancel')}</button>
                </div>
              </form>
            </div>
          ) : null}

          {lastInterview ? (
            <div className="recruit-result-panel">
              <div>
                <strong>{lastInterview.interviewReference || t('Interview requested')}</strong>
                <p className="hint">{t('Shown below in your interview list.')}</p>
              </div>
              <button className="button button-quiet" type="button" onClick={() => setLastInterview(null)}>{t('Dismiss')}</button>
            </div>
          ) : null}

          <div className="desk-toolbar">
            <div>
              <h3 className="desk-title">{t('Interview schedule')}</h3>
              <p className="hint">{t('Confirm slots, mark attendance, then open a row to leave feedback.')}</p>
            </div>
          </div>

          {!data.interviews?.length ? (
            <div className="empty-card" style={{ margin: 0 }}>
              <p>{t('No interviews scheduled yet.')}</p>
              <p className="hint">{t('Request an interview from the Candidates tab.')}</p>
            </div>
          ) : (
            <div className="schedule-list">
              {data.interviews.map((i) => {
                const status = String(i.attendanceStatus || i.interviewType || '').replace(/_/g, ' ');
                const linked = (data.submissions || []).find((s) => s.id === i.submissionId);
                const decisionDone = clientDecisionLocked(linked?.clientStatus)
                  || ['selected', 'rejected'].includes(String(i.result || ''));
                return (
                  <article key={i.id} className={`schedule-row${openInterviewId === i.id ? ' is-selected' : ''}`}>
                    <div className="schedule-rail" aria-hidden="true" />
                    <div className="schedule-body">
                      <header className="schedule-row-head">
                        <div>
                          <strong>{i.interviewReference}</strong>
                          <p className="schedule-meta">
                            {[i.preferredDate, i.preferredTime].filter(Boolean).join(' · ') || t('Date TBC')}
                            {' · '}
                            {i.location || i.meetingLink || String(i.interviewType || '').replace(/_/g, ' ')}
                          </p>
                        </div>
                        <div className="dossier-row-tools">
                          <span className="pill">{status}</span>
                          {decisionDone ? (
                            <span className="hint">{t('Closed')}</span>
                          ) : (
                            <button
                              className="button"
                              type="button"
                              onClick={() => {
                                setOpenInterviewId(i.id);
                                setFeedbackForm(EMPTY_FEEDBACK);
                              }}
                            >
                              {t('Manage')}
                            </button>
                          )}
                        </div>
                      </header>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {(() => {
            const i = (data.interviews || []).find((row) => row.id === openInterviewId);
            if (!i) return null;
            const linked = (data.submissions || []).find((s) => s.id === i.submissionId);
            const decisionDone = clientDecisionLocked(linked?.clientStatus)
              || ['selected', 'rejected'].includes(String(i.result || ''));
            return (
              <PremiumDrawer
                open
                title={i.interviewReference}
                subtitle={t('Interview')}
                onClose={() => setOpenInterviewId(null)}
              >
                {decisionDone ? (
                  <p className="hint">
                    {String(linked?.clientStatus || i.result) === 'selected'
                      ? t('Candidate selected — interview actions are closed.')
                      : t('Decision recorded — interview actions are closed.')}
                  </p>
                ) : (
                  <>
                    <div className="schedule-compact-actions" style={{ marginBottom: '1rem' }}>
                      <button className="button button-quiet" type="button" onClick={async () => { await api.updateRecruitmentInterview(i.id, { clientConfirmation: 'confirmed' }); setMessage(t('Slot confirmed.')); load(); }}>{t('Confirm slot')}</button>
                      <button className="button button-quiet" type="button" onClick={async () => { await api.updateRecruitmentInterview(i.id, { attendanceStatus: 'candidate_attended' }); setMessage(t('Attendance marked.')); load(); }}>{t('Mark attended')}</button>
                    </div>
                    <form
                      className="form-grid schedule-feedback"
                      onSubmit={async (event) => {
                        event.preventDefault();
                        try {
                          await api.updateRecruitmentInterview(i.id, {
                            attendanceStatus: 'completed',
                            feedback: feedbackForm,
                            result: feedbackForm.decision === 'selected' ? 'selected' : feedbackForm.decision === 'rejected' ? 'rejected' : 'further_interview',
                          });
                          setFeedbackForm(EMPTY_FEEDBACK);
                          setOpenInterviewId(null);
                          setMessage(t('Feedback saved.'));
                          load();
                        } catch (err) {
                          setError(err.message);
                        }
                      }}
                    >
                      <label>{t('Strengths')}<input value={feedbackForm.strengths} onChange={(e) => setFeedbackForm({ ...feedbackForm, strengths: e.target.value })} /></label>
                      <label>{t('Concerns')}<input value={feedbackForm.concerns} onChange={(e) => setFeedbackForm({ ...feedbackForm, concerns: e.target.value })} /></label>
                      <label>{t('Decision')}
                        <select value={feedbackForm.decision} onChange={(e) => setFeedbackForm({ ...feedbackForm, decision: e.target.value })}>
                          <option value="selected">Selected</option>
                          <option value="rejected">Rejected</option>
                          <option value="further_interview">Further interview</option>
                        </select>
                      </label>
                      <div className="form-actions recruit-form-span">
                        <button className="button" type="submit">{t('Save feedback')}</button>
                      </div>
                    </form>
                  </>
                )}
              </PremiumDrawer>
            );
          })()}
        </div>
      ) : null}

      {tab === 'fees' ? (
        <div className="desk-panel">
          <div className="desk-toolbar">
            <div>
              <h3 className="desk-title">{t('Agreement')}</h3>
              <p className="hint">{t('Fee terms for this hiring request.')}</p>
            </div>
            <Link className="button button-quiet" to="/client/recruitment/finance">{t('Fees & agreements')}</Link>
          </div>

          {!data.agreement ? (
            <div className="empty-card" style={{ margin: 0 }}>
              <p>{t('No agreement linked yet.')}</p>
              <p className="hint">{t('EGBE will share terms here before billable profiles move forward.')}</p>
            </div>
          ) : (
            <article className="agreement-sheet">
              <header className="agreement-sheet-head">
                <div>
                  <p className="dossier-index">{t('Agreement')}</p>
                  <h3>{data.agreement.agreementReference}</h3>
                </div>
                <span className={`pill ${data.agreement.status === 'accepted' ? 'pill-ok' : 'pill-warn'}`}>
                  {String(data.agreement.status || '').replace(/_/g, ' ')}
                </span>
              </header>
              <dl className="agreement-defs">
                <div>
                  <dt>{t('Fee')}</dt>
                  <dd>{data.agreement.feeMethod} {data.agreement.feeValue} {data.agreement.currency}</dd>
                </div>
                <div>
                  <dt>{t('Advance')}</dt>
                  <dd>{data.agreement.advanceEnabled ? `${data.agreement.advancePercentage}%` : t('Standard')}</dd>
                </div>
                <div>
                  <dt>{t('Trigger')}</dt>
                  <dd>{String(data.agreement.feeTrigger || '').replace(/_/g, ' ')}</dd>
                </div>
              </dl>
              {data.agreement.termsText ? (
                <div className="agreement-terms">
                  <h4>{t('Terms')}</h4>
                  <p>{data.agreement.termsText}</p>
                </div>
              ) : null}
              <div className="agreement-sheet-actions">
                <button
                  className="button button-quiet"
                  type="button"
                  onClick={() => setPdfPreview({
                    title: data.agreement.agreementReference,
                    src: api.recruitmentAgreementPdfUrl(data.agreement.id),
                    downloadHref: api.recruitmentAgreementPdfUrl(data.agreement.id, { download: true }),
                  })}
                >
                  {t('Open PDF')}
                </button>
                <a className="button button-quiet" href={api.recruitmentAgreementPdfUrl(data.agreement.id, { download: true })}>
                  {t('Download')}
                </a>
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
              </div>
            </article>
          )}

          <div className="desk-toolbar" style={{ marginTop: '1.5rem' }}>
            <div>
              <h3 className="desk-title">{t('Fee invoices')}</h3>
              <p className="hint">{t('Advance and final fees for this request.')}</p>
            </div>
          </div>

          {!data.invoices?.length ? (
            <div className="empty-card" style={{ margin: 0 }}>
              <p>{t('No fee invoices for this request yet.')}</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Number')}</th>
                    <th>{t('Type')}</th>
                    <th>{t('Due')}</th>
                    <th>{t('Paid')}</th>
                    <th>{t('Balance')}</th>
                    <th>{t('Status')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.invoices.map((row) => {
                    const due = Number(row.amountDue || 0);
                    const paid = Number(row.amountPaid || 0);
                    const balance = Math.max(0, due - paid);
                    const canPay = balance > 0 && !['paid', 'cancelled', 'void'].includes(String(row.status || ''));
                    return (
                      <tr key={row.id}>
                        <td><strong>{row.invoiceReference}</strong></td>
                        <td>{String(row.invoiceType || '').replace(/_/g, ' ')}</td>
                        <td>{due} {row.currency || 'AED'}</td>
                        <td>{paid}</td>
                        <td>{balance}</td>
                        <td>
                          <span className={`pill ${row.status === 'paid' ? 'pill-ok' : 'pill-warn'}`}>
                            {String(row.status || '').replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="row-actions">
                          <button
                            className="button button-quiet"
                            type="button"
                            onClick={() => setPdfPreview({
                              title: row.invoiceReference,
                              src: api.recruitmentInvoicePdfUrl(row.id),
                              downloadHref: api.recruitmentInvoicePdfUrl(row.id, { download: true }),
                            })}
                          >
                            {t('Preview')}
                          </button>
                          <a className="button button-quiet" href={api.recruitmentInvoicePdfUrl(row.id, { download: true })}>
                            {t('Download')}
                          </a>
                          {canPay ? (
                            <button
                              className="button"
                              type="button"
                              disabled={payingId === row.id}
                              onClick={() => markFeePaid(row)}
                            >
                              {payingId === row.id ? t('Saving…') : t('Mark paid')}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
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

      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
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
  const [tab, setTab] = useState('agreements');
  const [pdfPreview, setPdfPreview] = useState(null);
  const [payingId, setPayingId] = useState(null);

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

  const pendingAccept = agreements.filter((a) => a.status === 'pending_acceptance').length;
  const openFees = invoices.filter((row) => !['paid', 'cancelled', 'void'].includes(String(row.status || ''))).length;

  async function markInvoicePaid(row) {
    const due = Number(row.amountDue || 0);
    const paid = Number(row.amountPaid || 0);
    const balance = Math.max(0, due - paid);
    if (balance <= 0) return;
    setPayingId(row.id);
    setError('');
    try {
      await api.recordRecruitmentPayment(row.id, {
        amount: balance,
        paymentMethod: 'bank',
        notes: 'Marked paid by client',
      });
      setMessage(t('Marked as paid. EGBE will verify the payment.'));
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setPayingId(null);
    }
  }

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Fees & agreements')}
      lede={t('Fee agreements and recruitment invoices — separate from operations billing.')}
      secondary={<Link className="button button-quiet" to="/client/recruitment/requests">{t('Employee requests')}</Link>}
      stats={[
        { key: 'a', label: 'Agreements', value: agreements.length, tone: 'green' },
        { key: 'p', label: 'Awaiting accept', value: pendingAccept, tone: pendingAccept ? 'amber' : 'green' },
        { key: 'i', label: 'Fee invoices', value: invoices.length, tone: 'amber' },
        { key: 'o', label: 'Open fees', value: openFees, tone: openFees ? 'amber' : 'green' },
      ]}
      tabs={[
        { value: 'agreements', label: t('Agreements'), count: agreements.length },
        { value: 'invoices', label: t('Fee invoices'), count: invoices.length },
        { value: 'refunds', label: t('Refunds'), count: refunds.length },
      ]}
      tab={tab}
      onTab={setTab}
    >
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />

      {tab === 'agreements' ? (
        !agreements.length ? (
          <div className="empty-card">
            <p>{t('No agreements yet.')}</p>
            <p className="hint">{t('They appear when EGBE shares fee terms for a hiring request.')}</p>
            <div className="form-actions">
              <Link className="button button-quiet" to="/client/recruitment/requests">{t('Open my requests')}</Link>
            </div>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Reference')}</th>
                  <th>{t('Fee')}</th>
                  <th>{t('Advance')}</th>
                  <th>{t('Trigger')}</th>
                  <th>{t('Status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {agreements.map((a) => (
                  <tr key={a.id}>
                    <td><strong>{a.agreementReference}</strong></td>
                    <td>{a.feeMethod} {a.feeValue} {a.currency}</td>
                    <td>{a.advanceEnabled ? `${a.advancePercentage}%` : '—'}</td>
                    <td>{String(a.feeTrigger || '').replace(/_/g, ' ')}</td>
                    <td>
                      <span className={`pill ${a.status === 'accepted' ? 'pill-ok' : a.status === 'pending_acceptance' ? 'pill-warn' : ''}`}>
                        {String(a.status || '').replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="row-actions">
                      <button
                        className="button button-quiet"
                        type="button"
                        onClick={() => setPdfPreview({
                          title: a.agreementReference,
                          src: api.recruitmentAgreementPdfUrl(a.id),
                          downloadHref: api.recruitmentAgreementPdfUrl(a.id, { download: true }),
                        })}
                      >
                        {t('Open PDF')}
                      </button>
                      <a className="button button-quiet" href={api.recruitmentAgreementPdfUrl(a.id, { download: true })}>
                        {t('Download')}
                      </a>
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {tab === 'invoices' ? (
        !invoices.length ? (
          <div className="empty-card">
            <p>{t('No recruitment fee invoices yet.')}</p>
            <p className="hint">{t('Advance and final hiring fees appear here once EGBE issues them.')}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Number')}</th>
                  <th>{t('Type')}</th>
                  <th>{t('Due')}</th>
                  <th>{t('Paid')}</th>
                  <th>{t('Balance')}</th>
                  <th>{t('Status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invoices.map((row) => {
                  const due = Number(row.amountDue || 0);
                  const paid = Number(row.amountPaid || 0);
                  const balance = Math.max(0, due - paid);
                  const canPay = balance > 0 && !['paid', 'cancelled', 'void'].includes(String(row.status || ''));
                  return (
                    <tr key={row.id}>
                      <td><strong>{row.invoiceReference}</strong></td>
                      <td>{String(row.invoiceType || '').replace(/_/g, ' ')}</td>
                      <td>{due} {row.currency || 'AED'}</td>
                      <td>{paid}</td>
                      <td>{balance}</td>
                      <td>
                        <span className={`pill ${row.status === 'paid' ? 'pill-ok' : 'pill-warn'}`}>
                          {String(row.status || '').replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="row-actions">
                        <button
                          className="button button-quiet"
                          type="button"
                          onClick={() => setPdfPreview({
                            title: row.invoiceReference,
                            src: api.recruitmentInvoicePdfUrl(row.id),
                            downloadHref: api.recruitmentInvoicePdfUrl(row.id, { download: true }),
                          })}
                        >
                          {t('Preview')}
                        </button>
                        <a className="button button-quiet" href={api.recruitmentInvoicePdfUrl(row.id, { download: true })}>
                          {t('Download')}
                        </a>
                        {canPay ? (
                          <button
                            className="button"
                            type="button"
                            disabled={payingId === row.id}
                            onClick={() => markInvoicePaid(row)}
                          >
                            {payingId === row.id ? t('Saving…') : t('Mark paid')}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {tab === 'refunds' ? (
        !refunds.length ? (
          <div className="empty-card">
            <p>{t('No refunds recorded.')}</p>
            <p className="hint">{t('Refundable advances show here if a request closes with no selection.')}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Amount')}</th>
                  <th>{t('Status')}</th>
                  <th>{t('Reason')}</th>
                </tr>
              </thead>
              <tbody>
                {refunds.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.amount} {r.currency || 'AED'}</strong></td>
                    <td>{String(r.approvalStatus || '').replace(/_/g, ' ')}</td>
                    <td>{r.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </ListShell>
  );
}
