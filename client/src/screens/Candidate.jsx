import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, downloadAuthedFile } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { IconButton } from '../icons';
import { PageSkeleton } from './Skeleton';
import { useToast } from '../toast';

const STAGES = ['new', 'screening', 'interview', 'offer', 'hold', 'placed', 'rejected'];

function stageState(current, stage) {
  const order = { new: 0, screening: 1, interview: 2, offer: 3, hold: 3.5, placed: 4, rejected: 4 };
  const cur = order[current] ?? 0;
  const at = order[stage] ?? 0;
  if (current === 'rejected' && stage === 'rejected') return 'current';
  if (current === 'rejected' && stage !== 'rejected' && stage !== 'new') return 'todo';
  if (current === 'placed' && stage === 'placed') return 'done';
  if (stage === current) return 'current';
  if (at < cur && stage !== 'rejected' && stage !== 'hold') return 'done';
  return 'todo';
}

export function Candidate() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [candidate, setCandidate] = useState(null);
  const [relationship, setRelationship] = useState('supplied');
  const [hireType, setHireType] = useState('transfer');
  const [offerLang, setOfferLang] = useState('en');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState('details');

  useEffect(() => {
    api.candidate(id).then(setCandidate).catch((err) => setError(err.message));
  }, [id]);

  if (error && !candidate) return <p className="page banner banner-bad">{error}</p>;
  if (!candidate) return <PageSkeleton />;

  async function changeStatus(status) {
    setError('');
    try {
      setCandidate(await api.updateCandidate(candidate.id, { status }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function convert(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await api.convertCandidate(candidate.id, relationship, hireType);
      navigate(`/hr/workers/${created.workerId}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function openOfferPdf() {
    setError('');
    try {
      const url = await api.candidateOfferPdf(candidate.id, { language: offerLang });
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err.message);
    }
  }

  const progress = {
    title: 'Pipeline',
    steps: [
      { key: 'new', label: t('Applied'), hint: 'Application received', state: stageState(candidate.status, 'new') },
      { key: 'screening', label: t('Screened'), hint: 'CV reviewed', state: stageState(candidate.status, 'screening') },
      { key: 'interview', label: t('Interview'), hint: 'Interview arranged', state: stageState(candidate.status, 'interview') },
      { key: 'offer', label: t('Offer'), hint: 'Offer sent', state: stageState(candidate.status, 'offer') },
      {
        key: 'end',
        label: candidate.status === 'rejected' ? t('Rejected') : t('Hired'),
        hint: candidate.status === 'placed' && candidate.workerId ? t('Worker profile exists') : t('Convert when ready'),
        state: stageState(candidate.status, candidate.status === 'rejected' ? 'rejected' : 'placed'),
      },
    ],
  };

  return (
    <DetailShell
      crumbs={[
        { label: t('Candidates'), to: '/hr/candidates' },
        { label: candidate.reference || candidate.name },
      ]}
      title={candidate.name}
      subtitle={`${candidate.reference || '—'}${candidate.vacancyTitle ? ` · ${candidate.vacancyTitle}` : ''}`}
      pills={[
        { label: statusLabel(t, candidate.status), tone: candidate.status === 'rejected' ? 'bad' : candidate.status === 'new' ? 'warn' : undefined },
        candidate.wpId ? { label: t('From website') } : { label: t('Manual') },
        candidate.trade ? { label: candidate.trade } : null,
      ].filter(Boolean)}
      moreActions={user.caps.candidateWrite ? (
        <>
          {!editing ? <IconButton name="edit" label={`Edit ${candidate.name}`} onClick={() => setEditing(true)} /> : null}
          <IconButton name="trash" tone="danger" label={`Delete ${candidate.name}`} onClick={async () => {
            if (!window.confirm(`Delete ${candidate.name}?`)) return;
            try {
              await api.deleteCandidate(candidate.id);
              navigate('/hr/candidates');
            } catch (err) {
              setError(err.message);
            }
          }} />
        </>
      ) : null}
      primaryAction={
        candidate.status === 'placed' && candidate.workerId
          ? <Link className="button" to={`/hr/workers/${candidate.workerId}`}>{t('Open worker')}</Link>
          : (user.caps.candidateWrite && candidate.status !== 'placed'
            ? <button className="button" type="button" onClick={() => setTab('convert')}>{t('Convert to worker')}</button>
            : null)
      }
      tabs={[
        { value: 'details', label: t('Details') },
        { value: 'convert', label: t('Convert') },
        { value: 'history', label: t('Notes') },
      ]}
      tab={tab}
      onTab={setTab}
      progress={progress}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      {tab === 'details' ? (
        <>
          <SectionCard
            title={t('Contact')}
            actions={user.caps.candidateWrite && !editing ? (
              <button className="button button-quiet" type="button" onClick={() => setEditing(true)}>{t('Edit')}</button>
            ) : null}
          >
            {editing ? (
              <form className="grid" onSubmit={async (event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                setError('');
                try {
                  setCandidate(await api.updateCandidate(candidate.id, {
                    name: String(form.get('name') || ''),
                    email: String(form.get('email') || ''),
                    phone: String(form.get('phone') || ''),
                    nationality: String(form.get('nationality') || ''),
                    trade: String(form.get('trade') || ''),
                    visaNote: String(form.get('visaNote') || ''),
                  }));
                  setEditing(false);
                } catch (err) {
                  setError(err.message);
                }
              }}>
                <label>{t('Name')}<input name="name" defaultValue={candidate.name} required /></label>
                <label>{t('Email')}<input name="email" type="email" defaultValue={candidate.email} /></label>
                <label>{t('Phone')}<input name="phone" defaultValue={candidate.phone} /></label>
                <label>{t('Nationality')}<input name="nationality" defaultValue={candidate.nationality} /></label>
                <label>{t('Trade')}<input name="trade" defaultValue={candidate.trade} /></label>
                <label>{t('Visa note')}<textarea name="visaNote" defaultValue={candidate.visaNote} /></label>
                <div className="form-actions">
                  <button className="button" type="submit">{t('Save changes')}</button>
                  <button className="button button-quiet" type="button" onClick={() => setEditing(false)}>{t('Cancel')}</button>
                </div>
              </form>
            ) : (
              <div className="grid">
                <p><strong>{t('Email')}</strong><br />{candidate.email || '—'}</p>
                <p><strong>{t('Phone')}</strong><br />{candidate.phone || '—'}</p>
                <p><strong>{t('Nationality')}</strong><br />{candidate.nationality || '—'}</p>
                <p><strong>{t('Trade')}</strong><br />{candidate.trade || '—'}</p>
                {candidate.whatsappUrl ? (
                  <p>
                    <strong>{t('WhatsApp')}</strong><br />
                    <a className="wa-link" href={candidate.whatsappUrl} target="_blank" rel="noreferrer">{t('Message on WhatsApp')}</a>
                  </p>
                ) : null}
              </div>
            )}
          </SectionCard>

          <SectionCard title={t('Application')}>
            <div className="grid">
              <p><strong>{t('Vacancy')}</strong><br />{candidate.vacancyTitle || '—'}</p>
              <p><strong>{t('Visa note')}</strong><br />{candidate.visaNote || '—'}</p>
              <p><strong>{t('Current location')}</strong><br />{candidate.location || '—'}</p>
              <p><strong>{t('Educational qualifications')}</strong><br />{candidate.education || '—'}</p>
              <p><strong>{t('Work experience')}</strong><br />{candidate.experience || '—'}</p>
              <p><strong>{t('Expected salary')}</strong><br />{candidate.expectedSalary || '—'}</p>
              <p>
                <strong>CV</strong><br />
                {candidate.hasCv
                  ? (
                    <button
                      className="button-link"
                      type="button"
                      onClick={async () => {
                        try {
                          await downloadAuthedFile(
                            `/candidates/${candidate.id}/cv`,
                            candidate.cvName || 'cv.pdf',
                            'hr',
                          );
                        } catch (err) {
                          setError(err.message);
                          toast.error(err.message);
                        }
                      }}
                    >
                      {candidate.cvName || t('Download CV')}
                    </button>
                  )
                  : '—'}
              </p>
              {(candidate.docs || []).length ? (
                <div>
                  <strong>{t('Documents')}</strong>
                  <ul>
                    {candidate.docs.map((doc) => (
                      <li key={doc.index}>
                        {doc.hasFile
                          ? (
                            <button
                              className="button-link"
                              type="button"
                              onClick={async () => {
                                try {
                                  await downloadAuthedFile(
                                    `/candidates/${candidate.id}/docs/${doc.index}`,
                                    doc.name || 'document',
                                    'hr',
                                  );
                                } catch (err) {
                                  setError(err.message);
                                  toast.error(err.message);
                                }
                              }}
                            >
                              {doc.label}: {doc.name}
                            </button>
                          )
                          : `${doc.label}: ${doc.name}`}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <p><strong>{t('Stage since')}</strong><br />{candidate.stageAt ? new Date(candidate.stageAt).toLocaleString() : '—'}</p>
              {user.caps.candidateWrite ? (
                <label>Stage
                  <select value={candidate.status} onChange={(event) => changeStatus(event.target.value)}>
                    {STAGES.filter((s) => s !== 'placed').map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <p><strong>{t('Stage')}</strong><br />{statusLabel(t, candidate.status)}</p>
              )}
              {user.caps.candidateWrite ? (
                <div className="actions">
                  <label>Offer language
                    <select value={offerLang} onChange={(e) => setOfferLang(e.target.value)}>
                      <option value="en">{t('English')}</option>
                      <option value="ar">{t('Arabic')}</option>
                    </select>
                  </label>
                  <button className="button button-quiet" type="button" onClick={openOfferPdf}>{t('Offer PDF')}</button>
                </div>
              ) : null}
            </div>
          </SectionCard>

          {candidate.profile && Object.keys(candidate.profile).length ? (
            <SectionCard title={t('Website profile')}>
              <div className="grid">
                {Object.entries(candidate.profile).map(([label, value]) => (
                  <p key={label}><strong>{label}</strong><br />{String(value || '—')}</p>
                ))}
              </div>
            </SectionCard>
          ) : null}
        </>
      ) : null}

      {tab === 'convert' ? (
        <SectionCard title={t('Convert to worker')} lede="Creates a worker profile from this application. The candidate is marked placed.">
          {candidate.status === 'placed' && candidate.workerId ? (
            <p><Link to={`/hr/workers/${candidate.workerId}`}>{t('Open the worker profile')}</Link></p>
          ) : user.caps.candidateWrite ? (
            <form className="grid" onSubmit={convert}>
              <label>Relationship
                <select value={relationship} onChange={(event) => setRelationship(event.target.value)}>
                  <option value="supplied">{t('Supplied worker')}</option>
                  <option value="own">{t('Own employee')}</option>
                </select>
              </label>
              <label>Hire type
                <select value={hireType} onChange={(event) => setHireType(event.target.value)}>
                  <option value="transfer">{t('In-country transfer')}</option>
                  <option value="overseas">{t('Overseas hire')}</option>
                  <option value="partTime">{t('Part-time')}</option>
                  <option value="emirati">{t('Emirati')}</option>
                  <option value="office">{t('Office staff')}</option>
                  <option value="gcc">{t('GCC national')}</option>
                </select>
              </label>
              <div className="form-actions">
                <button className="button" type="submit" disabled={busy}>
                  {busy ? 'Creating profile…' : 'Create worker profile'}
                </button>
              </div>
            </form>
          ) : (
            <p className="hint">You do not have permission to convert candidates.</p>
          )}
        </SectionCard>
      ) : null}

      {tab === 'history' ? (
        <SectionCard title={t('Notes')}>
          <p className="hint">Visa and application notes for this candidate.</p>
          <p>{candidate.visaNote || 'No notes yet.'}</p>
        </SectionCard>
      ) : null}
    </DetailShell>
  );
}
