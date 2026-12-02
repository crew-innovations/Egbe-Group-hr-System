import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';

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
  const [tab, setTab] = useState('list');

  function load() {
    api.myLetters().then((data) => setLetters(data.letters || [])).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  const counts = useMemo(() => ({
    all: letters.length,
    pending: letters.filter((l) => l.status === 'pending').length,
    ready: letters.filter((l) => l.status === 'approved').length,
  }), [letters]);

  async function send(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.requestLetter({ type, note });
      setNote('');
      setMessage('Request sent. HR will mark it ready or refused.');
      setTab('list');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <ListShell
      eyebrow="Letters"
      title="Ask HR for a letter"
      lede="Salary certificate, NOC, or experience letter."
      primary={<button className="button" type="button" onClick={() => setTab('request')}>New request</button>}
      stats={[
        { key: 'all', label: 'All', value: counts.all, tone: 'green', icon: 'L' },
        { key: 'pending', label: 'Pending', value: counts.pending, tone: 'gold', icon: '…' },
        { key: 'ready', label: 'Ready', value: counts.ready, tone: 'green', icon: '✓' },
      ]}
      tabs={[
        { value: 'list', label: 'Requests', count: counts.all },
        { value: 'request', label: 'New request' },
      ]}
      tab={tab}
      onTab={setTab}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      {tab === 'request' ? (
        <SectionCard title="New letter request">
          <form className="grid" onSubmit={send}>
            <label>Letter
              <select value={type} onChange={(event) => setType(event.target.value)}>
                <option value="salary">Salary certificate</option>
                <option value="noc">No-objection certificate</option>
                <option value="experience">Experience letter</option>
              </select>
            </label>
            <label style={{ gridColumn: '1 / -1' }}>Note
              <textarea value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <div className="form-actions">
              <button className="button" type="submit">Request letter</button>
              <button className="button button-quiet" type="button" onClick={() => setTab('list')}>Cancel</button>
            </div>
          </form>
        </SectionCard>
      ) : (
        <SectionCard title="Your letters">
          {letters.length === 0 ? <div className="empty-card">No letters yet.</div> : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Type</th><th>Status</th><th>File</th></tr>
                </thead>
                <tbody>
                  {letters.map((letter) => (
                    <tr key={letter.id}>
                      <td><Link to={`/me/letters/${letter.id}`}><strong>{letter.typeLabel}</strong></Link></td>
                      <td><span className={letter.status === 'refused' ? 'pill pill-bad' : letter.status === 'approved' ? 'pill' : 'pill pill-warn'}>{statusText(letter.status)}</span></td>
                      <td>
                        {letter.status === 'approved' && letter.hasFile
                          ? <a href={api.letterFileUrl(letter.id)} target="_blank" rel="noreferrer">Download</a>
                          : '—'}
                        {letter.reason ? <div className="hint">{letter.reason}</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}
    </ListShell>
  );
}
