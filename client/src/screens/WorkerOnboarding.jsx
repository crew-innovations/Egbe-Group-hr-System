import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { PageSkeleton } from './Skeleton';

function when(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
}

export function WorkerOnboarding() {
  const { id } = useParams();
  const [board, setBoard] = useState(null);
  const [hireType, setHireType] = useState('');
  const [notes, setNotes] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function apply(data) {
    setBoard(data);
    setHireType(data.hireType || '');
    setNotes({});
  }

  useEffect(() => {
    api.onboardingOf(id).then(apply).catch((err) => setError(err.message));
  }, [id]);

  async function saveType(event) {
    event.preventDefault();
    if (!hireType) return;
    if (board.hireType && board.hireType !== hireType && !window.confirm('Change the hire type? Steps that do not apply to the new type are removed.')) {
      setHireType(board.hireType);
      return;
    }
    setError('');
    setMessage('');
    try {
      apply(await api.updateOnboarding(id, { hireType }));
      setMessage('Checklist updated.');
      window.dispatchEvent(new Event('egbe-queues'));
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveStep(step, done, note) {
    setError('');
    setMessage('');
    try {
      apply(await api.updateOnboarding(id, { step: step.key, done, note }));
      if (done !== step.done) setMessage(done ? `${step.label} ticked.` : `${step.label} cleared.`);
      else setMessage('Note saved.');
      window.dispatchEvent(new Event('egbe-queues'));
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !board) return <p className="page banner banner-bad">{error}</p>;
  if (!board) return <PageSkeleton />;

  const blocked = board.readiness.status === 'blocked';

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/onboarding">Onboarding</Link> · <Link to={`/hr/workers/${board.id}`}>{board.name}</Link></p>
      <h1>Checklist</h1>
      <p className={blocked ? 'pill pill-bad' : 'pill'}>{blocked ? 'Blocked' : 'Ready'}</p>
      {board.readiness.reasons?.length ? <ul>{board.readiness.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
      {board.readiness.warnings?.length ? <ul className="warn">{board.readiness.warnings.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <form className="panel form-card" onSubmit={saveType}>
        <h2>Hire type</h2>
        <p className="hint">Pick one list for this worker. The steps below change with the type.</p>
        <div className="field-stack">
          <label>
            Checklist
            <select value={hireType} disabled={!board.canSetType} onChange={(event) => setHireType(event.target.value)}>
              <option value="">Not started</option>
              {board.types.map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}
            </select>
          </label>
        </div>
        {board.canSetType ? (
          <div className="form-actions">
            <button className="button" type="submit" disabled={!hireType || hireType === board.hireType}>
              Use this checklist
            </button>
          </div>
        ) : null}
      </form>
      {board.progress.total
        ? <p>{board.progress.done} of {board.progress.total} ticked{board.progress.nextStep ? `. Next: ${board.progress.nextStep}` : ''}.</p>
        : <p className="lede">Still <strong>Not started</strong> — select Overseas hire, In-country transfer, Part-time, Emirati, Office staff, or GCC national, then save.</p>}
      <div className="steps">
        {board.steps.map((step) => (
          <article className={step.done ? 'step step-done' : 'step'} key={step.key}>
            <input
              type="checkbox"
              checked={step.done}
              disabled={!step.canTick}
              aria-label={step.label}
              onChange={(event) => saveStep(step, event.target.checked, notes[step.key] ?? step.note)}
            />
            <div>
              <div className="step-title">
                <strong>{step.label}</strong>
                {step.gate ? <span className="pill pill-wait">Required</span> : null}
              </div>
              <p className="step-meta">{step.done && step.doneBy ? `Ticked by ${step.doneBy}${step.doneAt ? ` · ${when(step.doneAt)}` : ''}` : 'Not ticked'}</p>
              <input
                type="text"
                value={notes[step.key] ?? step.note}
                disabled={!step.canTick}
                placeholder="Note"
                aria-label={`Note for ${step.label}`}
                onChange={(event) => setNotes({ ...notes, [step.key]: event.target.value })}
                onBlur={(event) => {
                  if (event.target.value !== step.note && step.canTick) saveStep(step, step.done, event.target.value);
                }}
              />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
