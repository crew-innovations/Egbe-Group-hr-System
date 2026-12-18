import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { PageSkeleton } from './Skeleton';
import { Notice } from '../toast';

function when(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
}

export function OnboardingChecklist({ workerId, compact = false }) {
  const { t } = useT();
  const [board, setBoard] = useState(null);
  const [hireType, setHireType] = useState('');
  const [notes, setNotes] = useState({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function apply(data) {
    setBoard(data);
    setHireType(data.hireType || '');
    setNotes({});
  }

  useEffect(() => {
    if (!workerId) return;
    api.onboardingOf(workerId).then(apply).catch((err) => setError(err.message));
  }, [workerId]);

  async function saveType(event) {
    event.preventDefault();
    if (!hireType) return;
    if (board.hireType && board.hireType !== hireType && !window.confirm('Change the hire type? Steps that do not apply to the new type are removed.')) {
      setHireType(board.hireType);
      return;
    }
    setError('');
    setMessage('');
    setBusy(true);
    try {
      apply(await api.updateOnboarding(workerId, { hireType }));
      setMessage('Checklist updated.');
      window.dispatchEvent(new Event('egbe-queues'));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveStep(step, done, note) {
    setError('');
    setMessage('');
    try {
      apply(await api.updateOnboarding(workerId, { step: step.key, done, note }));
      if (done !== step.done) setMessage(done ? `${step.label} ticked.` : `${step.label} cleared.`);
      else setMessage('Note saved.');
      window.dispatchEvent(new Event('egbe-queues'));
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !board) return <p className="banner banner-bad">{error}</p>;
  if (!board) return <PageSkeleton cards={2} rows={3} />;

  const blocked = board.readiness.status === 'blocked';

  return (
    <div className={compact ? 'stack' : 'page'} style={compact ? undefined : undefined}>
      {!compact ? (
        <>
          <p className={blocked ? 'pill pill-bad' : 'pill'}>{blocked ? t('Blocked') : t('Ready')}</p>
          {board.readiness.reasons?.length ? <ul>{board.readiness.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
          {board.readiness.warnings?.length ? <ul className="warn">{board.readiness.warnings.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
        </>
      ) : (
        <p className={blocked ? 'pill pill-bad' : 'pill'}>{blocked ? t('Blocked') : t('Ready')} · {board.progress.done || 0}/{board.progress.total || 0}</p>
      )}
      <Notice error={error} />
      <Notice success={message} onShown={() => setMessage('')} />
      <form className={compact ? 'grid' : 'panel form-card'} onSubmit={saveType}>
        {!compact ? <h2>{t('Hire type')}</h2> : null}
        <p className="hint">{t('Pick one checklist for this worker. Steps change with the type.')}</p>
        <label>
          {t('Checklist')}
          <select value={hireType} disabled={!board.canSetType || busy} onChange={(event) => setHireType(event.target.value)}>
            <option value="">{t('Not started')}</option>
            {board.types.map((type) => <option key={type.key} value={type.key}>{t(type.label)}</option>)}
          </select>
        </label>
        {board.canSetType ? (
          <div className="actions">
            <button className="button" type="submit" disabled={busy || !hireType || hireType === board.hireType}>
              {busy ? t('Saving…') : t('Use this checklist')}
            </button>
          </div>
        ) : null}
      </form>
      {board.progress.total
        ? <p>{board.progress.done} of {board.progress.total} ticked{board.progress.nextStep ? `. Next: ${board.progress.nextStep}` : ''}.</p>
        : <p className="lede">Still <strong>{t('Not started')}</strong> — select Overseas hire, In-country transfer, Part-time, Emirati, Office staff, or GCC national, then save.</p>}
      <p className="hint">
        Upload passport, visa, EID and other files on the worker{' '}
        <Link to={`/hr/workers/${workerId}?section=documents`}>{t('Documents')}</Link> tab for each document step.
      </p>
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
                <strong>{t(step.label)}</strong>
                {step.gate ? <span className="pill pill-wait">{t('Required')}</span> : null}
              </div>
              <p className="step-meta">{step.done && step.doneBy ? `${t('Ticked by')} ${step.doneBy}${step.doneAt ? ` · ${when(step.doneAt)}` : ''}` : t('Not ticked')}</p>
              {['documents', 'eid', 'visa', 'permit', 'contract', 'insurance'].includes(step.key) ? (
                <p className="hint"><Link to={`/hr/workers/${workerId}?section=documents`}>Upload related files</Link></p>
              ) : null}
              <input
                type="text"
                value={notes[step.key] ?? step.note}
                disabled={!step.canTick}
                placeholder={t('Note')}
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
    </div>
  );
}
