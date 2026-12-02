import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { IconButton } from '../icons';
import { PageSkeleton } from './Skeleton';

const STAGES = ['new', 'screening', 'hold', 'placed', 'rejected'];

function stageState(current, stage) {
  const order = { new: 0, screening: 1, hold: 2, placed: 3, rejected: 3 };
  const cur = order[current] ?? 0;
  const at = order[stage] ?? 0;
  if (current === 'rejected' && stage === 'rejected') return 'current';
  if (current === 'rejected' && stage !== 'rejected' && stage !== 'new') return 'todo';
  if (current === 'placed' && stage === 'placed') return 'done';
  if (stage === current) return 'current';
  if (at < cur && stage !== 'rejected') return 'done';
  return 'todo';
}

export function Candidate() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [candidate, setCandidate] = useState(null);
  const [relationship, setRelationship] = useState('supplied');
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
      const created = await api.convertCandidate(candidate.id, relationship);
      navigate(`/hr/workers/${created.workerId}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const progress = {
    title: 'Progress',
    steps: [
      { key: 'new', label: 'New enquiry', hint: 'Application received', state: stageState(candidate.status, 'new') },
      { key: 'screening', label: 'Screening', hint: 'Review CV and contact', state: stageState(candidate.status, 'screening') },
      { key: 'hold', label: 'On hold / decide', hint: 'Waiting or parked', state: stageState(candidate.status, 'hold') },
      {
        key: 'end',
        label: candidate.status === 'rejected' ? 'Rejected' : 'Placed as worker',
        hint: candidate.status === 'placed' && candidate.workerId ? 'Worker profile exists' : 'Convert when ready',
        state: stageState(candidate.status, candidate.status === 'rejected' ? 'rejected' : 'placed'),
      },
    ],
  };

  return (
    <DetailShell
      crumbs={[
        { label: 'Candidates', to: '/hr/candidates' },
        { label: candidate.reference || candidate.name },
      ]}
      title={candidate.name}
      subtitle={`${candidate.reference || '—'}${candidate.vacancyTitle ? ` · ${candidate.vacancyTitle}` : ''}`}
      pills={[
        { label: candidate.status, tone: candidate.status === 'rejected' ? 'bad' : candidate.status === 'new' ? 'warn' : undefined },
        candidate.wpId ? { label: 'From website' } : { label: 'Manual' },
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
          ? <Link className="button" to={`/hr/workers/${candidate.workerId}`}>Open worker</Link>
          : (user.caps.candidateWrite && candidate.status !== 'placed'
            ? <button className="button" type="button" onClick={() => setTab('convert')}>Convert to worker</button>
            : null)
      }
      tabs={[
        { value: 'details', label: 'Details' },
        { value: 'convert', label: 'Convert' },
        { value: 'history', label: 'Notes' },
      ]}
      tab={tab}
      onTab={setTab}
      progress={progress}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      {tab === 'details' ? (
        <>
          <SectionCard
            title="Contact"
            actions={user.caps.candidateWrite && !editing ? (
              <button className="button button-quiet" type="button" onClick={() => setEditing(true)}>Edit</button>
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
                <label>Name<input name="name" defaultValue={candidate.name} required /></label>
                <label>Email<input name="email" type="email" defaultValue={candidate.email} /></label>
                <label>Phone<input name="phone" defaultValue={candidate.phone} /></label>
                <label>Nationality<input name="nationality" defaultValue={candidate.nationality} /></label>
                <label>Trade<input name="trade" defaultValue={candidate.trade} /></label>
                <label>Visa note<textarea name="visaNote" defaultValue={candidate.visaNote} /></label>
                <div className="form-actions">
                  <button className="button" type="submit">Save changes</button>
                  <button className="button button-quiet" type="button" onClick={() => setEditing(false)}>Cancel</button>
                </div>
              </form>
            ) : (
              <div className="grid">
                <p><strong>Email</strong><br />{candidate.email || '—'}</p>
                <p><strong>Phone</strong><br />{candidate.phone || '—'}</p>
                <p><strong>Nationality</strong><br />{candidate.nationality || '—'}</p>
                <p><strong>Trade</strong><br />{candidate.trade || '—'}</p>
              </div>
            )}
          </SectionCard>

          <SectionCard title="Application">
            <div className="grid">
              <p><strong>Vacancy</strong><br />{candidate.vacancyTitle || '—'}</p>
              <p><strong>Visa note</strong><br />{candidate.visaNote || '—'}</p>
              <p>
                <strong>CV</strong><br />
                {candidate.hasCv
                  ? <a href={`/api/candidates/${candidate.id}/cv`}>{candidate.cvName || 'Download CV'}</a>
                  : '—'}
              </p>
              {user.caps.candidateWrite ? (
                <label>Stage
                  <select value={candidate.status} onChange={(event) => changeStatus(event.target.value)}>
                    {STAGES.filter((s) => s !== 'placed').map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <p><strong>Stage</strong><br />{candidate.status}</p>
              )}
            </div>
          </SectionCard>
        </>
      ) : null}

      {tab === 'convert' ? (
        <SectionCard title="Convert to worker" lede="Creates a worker profile from this application. The candidate is marked placed.">
          {candidate.status === 'placed' && candidate.workerId ? (
            <p><Link to={`/hr/workers/${candidate.workerId}`}>Open the worker profile</Link></p>
          ) : user.caps.candidateWrite ? (
            <form className="grid" onSubmit={convert}>
              <label>Relationship
                <select value={relationship} onChange={(event) => setRelationship(event.target.value)}>
                  <option value="supplied">Supplied worker</option>
                  <option value="own">Own employee</option>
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
        <SectionCard title="Notes">
          <p className="hint">Visa and application notes for this candidate.</p>
          <p>{candidate.visaNote || 'No notes yet.'}</p>
        </SectionCard>
      ) : null}
    </DetailShell>
  );
}
