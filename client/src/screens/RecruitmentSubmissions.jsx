import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, downloadAuthedFile } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { ListShell } from '../components/ListShell';
import { PageSkeleton } from './Skeleton';

const PROFILE_TEXT_KEYS = [
  'summary',
  'skills',
  'experience',
  'education',
  'projects',
  'languages',
  'certifications',
  'yearsExperience',
  'previousIndustries',
  'location',
  'availability',
  'expectedSalary',
  'recruiterSummary',
];

/** Format structured CV blocks as heading + dates + bullets (matches scan output). */
function formatBlockText(item) {
  if (typeof item === 'string') return item;
  if (!item || typeof item !== 'object') return String(item || '');
  const title = String(item.title || item.degree || item.name || '').trim();
  const org = String(item.company || item.school || '').trim();
  const dates = String(item.dates || '').trim();
  const heading = [title, org].filter(Boolean).join(' — ');
  const lines = [];
  if (heading) lines.push(heading);
  if (dates) lines.push(dates);
  const bullets = Array.isArray(item.bullets) ? item.bullets : [];
  for (const bullet of bullets) {
    const text = String(bullet || '').trim();
    if (!text) continue;
    lines.push(text.startsWith('•') || text.startsWith('-') || text.startsWith('*')
      ? text.replace(/^[-*•·]\s*/, '• ')
      : `• ${text}`);
  }
  return lines.join('\n');
}

function asText(value) {
  if (value == null) return '';
  if (Array.isArray(value)) {
    if (!value.length) return '';
    if (typeof value[0] === 'string') return value.filter(Boolean).join(', ');
    return value.map(formatBlockText).filter(Boolean).join('\n\n');
  }
  if (typeof value === 'object') return formatBlockText(value);
  return String(value);
}

/** Rebuild structured lists from CV-style textarea text when saving. */
function parseBlocksFromText(text) {
  const raw = String(text || '').replace(/\r/g, '\n').trim();
  if (!raw) return [];
  const chunks = raw.split(/\n{2,}/).map((c) => c.trim()).filter(Boolean);
  const blocks = [];
  for (const chunk of chunks) {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    let title = lines[0];
    let company = '';
    let dates = '';
    let bulletStart = 1;
    const headParts = title.split(/\s+[—–-]\s+/).map((p) => p.trim()).filter(Boolean);
    if (headParts.length >= 2 && !/^[-*•]/.test(lines[0])) {
      title = headParts[0];
      company = headParts.slice(1).join(' — ');
    }
    if (lines[1] && /\b((?:19|20)\d{2}|present|current)\b/i.test(lines[1]) && lines[1].length < 60 && !/^[-*•]/.test(lines[1])) {
      dates = lines[1];
      bulletStart = 2;
    }
    const bullets = lines.slice(bulletStart)
      .map((line) => line.replace(/^[-*•·]+\s*/, '').trim())
      .filter(Boolean);
    blocks.push({
      title: title.replace(/^[-*•·]\s*/, ''),
      company,
      school: company,
      dates,
      bullets,
    });
  }
  return blocks.slice(0, 16);
}

function CvScanLoader({ active, label }) {
  const { t } = useT();
  if (!active) return null;
  return (
    <div className="cv-scan-overlay" role="status" aria-live="polite">
      <div className="cv-scan-panel">
        <div className="cv-scan-slide">
          <div className="cv-scan-beam" />
        </div>
        <p className="cv-scan-label">{label || t('Scanning CV…')}</p>
        <p className="hint">{t('Extracting skills, experience, education and projects. Name and contact stay hidden.')}</p>
      </div>
    </div>
  );
}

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

  const pending = rows.filter((r) => r.approvalStatus === 'pending_approval').length;
  const shared = rows.filter((r) => r.approvalStatus === 'shared').length;

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Candidate submissions')}
      lede={t('Scan CVs into anonymous profiles, review, and share with clients — no redacted PDF step.')}
      stats={[
        { key: 'all', label: 'Submissions', value: rows.length, tone: 'green' },
        { key: 'pending', label: 'Awaiting approval', value: pending, tone: 'amber' },
        { key: 'shared', label: 'Shared', value: shared, tone: 'blue' },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {!rows.length ? (
        <div className="empty-card">
          <p>{t('No submissions yet.')}</p>
          <p className="hint">{t('Create a submission from a recruitment request after candidates are sourced.')}</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Code')}</th>
                <th>{t('Candidate')}</th>
                <th>{t('Request')}</th>
                <th>{t('Client')}</th>
                <th>{t('Profile')}</th>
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
                  <td><Link className="button button-quiet" to={`/hr/recruitment/submissions/${row.id}`}>{t('Open')}</Link></td>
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
  const [scanning, setScanning] = useState(false);
  const [editingDecision, setEditingDecision] = useState(false);

  function load() {
    return api.recruitmentSubmission(id)
      .then((payload) => {
        setData(payload);
        const anon = payload.submission?.anonymousProfile || {};
        const next = { ...anon };
        PROFILE_TEXT_KEYS.forEach((key) => {
          if (key === 'skills' && anon.skillsList) next.skills = asText(anon.skillsList);
          else if (key === 'experience' && anon.experienceList) next.experience = asText(anon.experienceList);
          else if (key === 'education' && anon.educationList) next.education = asText(anon.educationList);
          else if (key === 'projects' && anon.projects) next.projects = asText(anon.projects);
          else if (key === 'languages' && anon.languages) next.languages = asText(anon.languages);
          else if (key === 'certifications' && anon.certifications) next.certifications = asText(anon.certifications);
          else next[key] = asText(anon[key]);
        });
        setProfile(next);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (!data) return error ? <p className="page banner banner-bad">{error}</p> : <PageSkeleton />;
  const s = data.submission;

  async function saveProfile() {
    const experienceList = parseBlocksFromText(profile.experience);
    const educationList = parseBlocksFromText(profile.education);
    const projectsList = parseBlocksFromText(profile.projects);
    const skillsList = String(profile.skills || '')
      .split(/[,|;/•·]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    await api.updateRecruitmentSubmission(id, {
      anonymousProfile: {
        ...profile,
        skills: profile.skills,
        skillsList,
        experience: profile.experience,
        experienceList: experienceList.length ? experienceList : undefined,
        education: profile.education,
        educationList: educationList.length ? educationList : undefined,
        projects: projectsList.length ? projectsList : profile.projects,
        summary: profile.summary,
        recruiterSummary: profile.recruiterSummary || profile.summary,
      },
      redactionStatus: 'not_required',
    });
  }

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
        { label: String(s.approvalStatus || '').replace(/_/g, ' ') },
        { label: String(s.clientStatus || '').replace(/_/g, ' ') },
      ]}
    >
      <CvScanLoader active={scanning} />
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner banner-ok">{message}</p> : null}

      <div className="detail-grid">
        <SectionCard title={t('Internal candidate')} lede={t('Office only — never shown to the client.')}>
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

        <SectionCard
          title={t('Anonymous profile for client')}
          lede={t('Scan the CV to fill fields, then edit. Name and contact are stripped automatically.')}
          actions={user.caps.recruitmentWrite ? (
            <button
              className="button"
              type="button"
              disabled={scanning || !s.originalCvStored}
              onClick={async () => {
                setError('');
                setMessage('');
                setScanning(true);
                try {
                  const result = await api.parseRecruitmentCv(id);
                  const parsed = result.parsed || {};
                  setProfile({
                    summary: asText(parsed.summary),
                    skills: asText(parsed.skillsList || parsed.skills),
                    experience: asText(parsed.experienceList || parsed.experience),
                    education: asText(parsed.educationList || parsed.education),
                    projects: asText(parsed.projects),
                    languages: asText(parsed.languages),
                    certifications: asText(parsed.certifications),
                    yearsExperience: asText(parsed.yearsExperience),
                    previousIndustries: asText(parsed.previousIndustries),
                    location: asText(parsed.location),
                    availability: asText(parsed.availability),
                    expectedSalary: asText(parsed.expectedSalary),
                    recruiterSummary: asText(parsed.recruiterSummary || parsed.summary),
                  });
                  setMessage(result.meta?.warning || t('CV scanned. Review fields, then submit for approval.'));
                  await load();
                } catch (err) {
                  setError(err.message);
                } finally {
                  setScanning(false);
                }
              }}
            >
              {t('Scan CV')}
            </button>
          ) : null}
        >
          <div className="form-grid">
            {PROFILE_TEXT_KEYS.map((key) => (
              <label key={key} className={['experience', 'education', 'projects'].includes(key) ? 'recruit-form-span' : undefined}>
                {t(key.replace(/([A-Z])/g, ' $1'))}
                <textarea
                  rows={key === 'experience' || key === 'education' || key === 'projects' ? 10
                    : (key === 'summary' || key === 'recruiterSummary' ? 4 : 2)}
                  value={profile[key] || ''}
                  disabled={!user.caps.recruitmentWrite}
                  onChange={(e) => setProfile({ ...profile, [key]: e.target.value })}
                  placeholder={['experience', 'education', 'projects'].includes(key)
                    ? 'Title — Company\n2020 – 2023\n• Achievement or duty\n• Another bullet\n\nNext role — Company\n…'
                    : undefined}
                />
              </label>
            ))}
          </div>
          {user.caps.recruitmentWrite ? (
            <div className="form-actions">
              <button
                className="button button-quiet"
                type="button"
                onClick={async () => {
                  try {
                    await saveProfile();
                    setMessage(t('Profile saved.'));
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                {t('Save profile')}
              </button>
              <button
                className="button"
                type="button"
                onClick={async () => {
                  try {
                    await saveProfile();
                    await api.updateRecruitmentSubmission(id, {
                      approvalStatus: 'pending_approval',
                      redactionStatus: 'not_required',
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
            </div>
          ) : null}
          {user.caps.recruitmentApprove ? (
            <div className="recruit-decision-block">
              <div className="recruit-status-panel">
                <div>
                  <span className="hint">{t('Approval')}</span>
                  <strong className="recruit-status-value">{String(s.approvalStatus || '—').replace(/_/g, ' ')}</strong>
                </div>
                <div>
                  <span className="hint">{t('Client')}</span>
                  <strong>{String(s.clientStatus || '—').replace(/_/g, ' ')}</strong>
                </div>
                <button
                  className="button button-quiet"
                  type="button"
                  onClick={() => setEditingDecision((v) => !v)}
                >
                  {editingDecision ? t('Done') : t('Edit')}
                </button>
              </div>
              {editingDecision ? (
                <div className="recruit-action-bar">
                  <button
                    className="button"
                    type="button"
                    onClick={async () => {
                      try {
                        await api.approveRecruitmentSubmission(id);
                        setEditingDecision(false);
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
                        await api.rejectRecruitmentSubmission(id, { reason: 'Needs profile updates' });
                        setEditingDecision(false);
                        setMessage(t('Profile rejected.'));
                        load();
                      } catch (err) {
                        setError(err.message);
                      }
                    }}
                  >
                    {t('Reject profile')}
                  </button>
                </div>
              ) : (
                <p className="hint recruit-edit-hint">{t('Click Edit to approve & share or reject this profile.')}</p>
              )}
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
