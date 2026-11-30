import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { IconButton } from '../icons';

const empty = {
  title: '', trade: '', location: '', description: '', employmentType: '', salary: '', openings: '',
};
const employmentTypes = ['Full-time', 'Part-time', 'Temporary', 'Project-based', 'Contract'];

export function Vacancies() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState(empty);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.vacancies().then((data) => setRows(data.vacancies)).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.candidateRead) load();
  }, [user.caps.candidateRead]);

  if (!user.caps.candidateRead) return <p className="page">You do not have access to this screen.</p>;

  function setField(key, value) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function edit(row) {
    setEditingId(row.id);
    setDraft({
      title: row.title,
      trade: row.trade,
      location: row.location,
      description: row.description,
      employmentType: row.employmentType,
      salary: row.salary,
      openings: row.openings,
    });
    setError('');
    setMessage('');
  }

  async function publish(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const saved = editingId ? await api.updateVacancy(editingId, draft) : await api.createVacancy(draft);
      setDraft(empty);
      setEditingId(null);
      setMessage(saved.websiteError
        ? `Saved in the office. The website did not update: ${saved.websiteError}`
        : 'Vacancy saved. Open jobs appear on the website vacancy page.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function setStatus(row, status) {
    setError('');
    try {
      const saved = await api.updateVacancy(row.id, { status });
      if (saved.websiteError) setError(saved.websiteError);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(row) {
    if (!window.confirm(`Delete “${row.title}”? It will also leave the website.`)) return;
    setError('');
    try {
      await api.deleteVacancy(row.id);
      if (editingId === row.id) {
        setEditingId(null);
        setDraft(empty);
      }
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Recruitment</p>
      <h1>Vacancies</h1>
      <p className="lede">An open vacancy is published on the website vacancy page. Closing it removes it from that page.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      {user.caps.candidateWrite ? (
        <form className="grid" onSubmit={publish}>
          <h2>{editingId ? 'Edit vacancy' : 'Publish a vacancy'}</h2>
          <label>Title<input value={draft.title} onChange={(event) => setField('title', event.target.value)} required /></label>
          <label>Trade<input value={draft.trade} onChange={(event) => setField('trade', event.target.value)} /></label>
          <label>Employment type
            <select value={draft.employmentType} onChange={(event) => setField('employmentType', event.target.value)}>
              <option value="">—</option>
              {draft.employmentType && !employmentTypes.includes(draft.employmentType) ? <option>{draft.employmentType}</option> : null}
              {employmentTypes.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label>Location<input value={draft.location} onChange={(event) => setField('location', event.target.value)} /></label>
          <label>Salary<input value={draft.salary} onChange={(event) => setField('salary', event.target.value)} /></label>
          <label>Openings<input value={draft.openings} onChange={(event) => setField('openings', event.target.value)} /></label>
          <label>Description<textarea value={draft.description} onChange={(event) => setField('description', event.target.value)} /></label>
          <div className="actions">
            <button className="button" type="submit">{editingId ? 'Save vacancy' : 'Publish vacancy'}</button>
            {editingId ? <button className="button button-quiet" type="button" onClick={() => { setEditingId(null); setDraft(empty); }}>Cancel</button> : null}
          </div>
        </form>
      ) : null}
      <ul className="plain">
        {rows.map((row) => (
          <li key={row.id}>
            <strong>{row.title}</strong> · {row.trade || 'Any trade'} · {row.location || 'Location not set'} · {row.status}
            {row.employmentType || row.salary || row.openings ? (
              <p>{[row.employmentType, row.salary, row.openings && `${row.openings} openings`].filter(Boolean).join(' · ')}</p>
            ) : null}
            {row.description ? <p>{row.description}</p> : null}
            {user.caps.candidateWrite ? (
              <div className="row-actions">
                <IconButton name="edit" label={`Edit ${row.title}`} onClick={() => edit(row)} />
                <IconButton
                  name={row.status === 'open' ? 'close' : 'reopen'}
                  label={row.status === 'open' ? `Close ${row.title}` : `Reopen ${row.title}`}
                  onClick={() => setStatus(row, row.status === 'open' ? 'closed' : 'open')}
                />
                <IconButton name="trash" tone="danger" label={`Delete ${row.title}`} onClick={() => remove(row)} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {rows.length === 0 ? <p>No vacancies yet.</p> : null}
    </section>
  );
}
