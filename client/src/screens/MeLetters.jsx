import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';

function statusText(status) {
  if (status === 'approved') return 'Ready';
  if (status === 'refused') return 'Refused';
  return 'Pending';
}

export function MeLetters() {
  const [letters, setLetters] = useState([]);
  const [type, setType] = useState('salary');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.myLetters().then((data) => setLetters(data.letters)).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  async function send(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.requestLetter({ type, note });
      setNote('');
      setMessage('Request sent. HR will mark it ready or refused.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Letters</p>
      <h1>Ask HR for a letter</h1>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <form className="grid" onSubmit={send}>
        <label>Letter
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="salary">Salary certificate</option>
            <option value="noc">No-objection certificate</option>
            <option value="experience">Experience letter</option>
          </select>
        </label>
        <label>Note
          <textarea value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <button className="button" type="submit">Request letter</button>
      </form>
      <ul className="plain">
        {letters.map((letter) => (
          <li key={letter.id}>
            <Link to={`/me/letters/${letter.id}`}><strong>{letter.typeLabel}</strong></Link>
            {' · '}{statusText(letter.status)}
            {letter.status === 'approved' && letter.hasFile ? (
              <>
                {' · '}
                <a href={api.letterFileUrl(letter.id)} target="_blank" rel="noreferrer">Download</a>
              </>
            ) : null}
            {letter.reason ? <div>{letter.reason}</div> : null}
          </li>
        ))}
      </ul>
      {letters.length === 0 ? <div className="empty-card">No letters yet.</div> : null}
    </section>
  );
}
