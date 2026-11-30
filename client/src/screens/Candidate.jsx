import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

export function Candidate() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [candidate, setCandidate] = useState(null);
  const [relationship, setRelationship] = useState('supplied');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    api.candidate(id).then(setCandidate).catch((err) => setError(err.message));
  }, [id]);

  if (error && !candidate) return <p className="page banner banner-bad">{error}</p>;
  if (!candidate) return <p className="page">Opening the candidate…</p>;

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

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/candidates">Candidates</Link></p>
      <h1>{candidate.name}</h1>
      <p className="lede">{candidate.reference}{candidate.vacancyTitle ? ` · ${candidate.vacancyTitle}` : ''}</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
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
          <div className="actions">
            <button className="button" type="submit">Save</button>
            <button className="button button-quiet" type="button" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="grid">
          <p><strong>Email</strong><br />{candidate.email || '—'}</p>
          <p><strong>Phone</strong><br />{candidate.phone || '—'}</p>
          <p><strong>Nationality</strong><br />{candidate.nationality || '—'}</p>
          <p><strong>Trade</strong><br />{candidate.trade || '—'}</p>
          <p><strong>Visa note</strong><br />{candidate.visaNote || '—'}</p>
          <p><strong>CV</strong><br />{candidate.hasCv ? <a href={`/api/candidates/${candidate.id}/cv`}>{candidate.cvName || 'Download CV'}</a> : '—'}</p>
        </div>
      )}
      {user.caps.candidateWrite ? (
        <div className="row-actions">
          {editing ? null : <IconButton name="edit" label={`Edit ${candidate.name}`} onClick={() => setEditing(true)} />}
          <IconButton name="trash" tone="danger" label={`Delete ${candidate.name}`} onClick={async () => {
            if (!window.confirm(`Delete ${candidate.name}?`)) return;
            try {
              await api.deleteCandidate(candidate.id);
              navigate('/hr/candidates');
            } catch (err) {
              setError(err.message);
            }
          }} />
        </div>
      ) : null}
      {candidate.status === 'placed' && candidate.workerId ? (
        <p><Link to={`/hr/workers/${candidate.workerId}`}>Open the worker profile</Link></p>
      ) : null}
      {user.caps.candidateWrite && candidate.status !== 'placed' ? (
        <div className="panel">
          <label>Status
            <select value={candidate.status} onChange={(event) => changeStatus(event.target.value)}>
              <option value="new">New</option>
              <option value="screening">Screening</option>
              <option value="hold">On hold</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
          <form className="grid" onSubmit={convert}>
            <label>Relationship
              <select value={relationship} onChange={(event) => setRelationship(event.target.value)}>
                <option value="supplied">Supplied worker</option>
                <option value="own">Own employee</option>
              </select>
            </label>
            <button className="button" type="submit" disabled={busy}>{busy ? 'Creating profile…' : 'Create worker profile'}</button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
