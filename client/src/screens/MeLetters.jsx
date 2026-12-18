import { useEffect, useMemo, useState } from 'react';
import { useT } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { Notice } from '../toast';

function statusText(t, status) {
  if (status === 'approved') return t('Ready');
  if (status === 'refused') return t('Refused');
  return t('Pending');
}

export function MeLetters() {
  const { t } = useT();
  const [letters, setLetters] = useState([]);
  const [type, setType] = useState('salary');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [tab, setTab] = useState('list');
  // Set while changing a pending request instead of sending a new one.
  const [editingId, setEditingId] = useState(null);

  function startEdit(letter) {
    setEditingId(letter.id);
    setType(letter.type || 'salary');
    setNote(letter.note || '');
    setTab('request');
  }

  function resetForm() {
    setEditingId(null);
    setNote('');
    setTab('list');
  }

  async function cancelLetter(letter) {
    if (!window.confirm(t('Cancel this letter request?'))) return;
    try {
      await api.deleteMyLetter(letter.id);
      setMessage(t('Letter request cancelled.'));
      if (editingId === letter.id) resetForm();
      load();
    } catch (err) {
      setError(err.message);
    }
  }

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
      if (editingId) {
        await api.updateMyLetter(editingId, { type, note });
        setMessage(t('Letter request updated.'));
      } else {
        await api.requestLetter({ type, note });
        setMessage(t('Request sent. HR will mark it ready or refused.'));
      }
      resetForm();
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <ListShell
      eyebrow={t('Letters')}
      title={t('Ask HR for a letter')}
      lede={t('Salary certificate, NOC, experience, or other letter.')}
      primary={<button className="button" type="button" onClick={() => setTab('request')}>{t('New request')}</button>}
      stats={[
        { key: 'all', label: t('All'), value: counts.all, tone: 'green', icon: 'L' },
        { key: 'pending', label: t('Pending'), value: counts.pending, tone: 'gold', icon: '…' },
        { key: 'ready', label: t('Ready'), value: counts.ready, tone: 'green', icon: '✓' },
      ]}
      tabs={[
        { value: 'list', label: t('Requests'), count: counts.all },
        { value: 'request', label: t('New request') },
      ]}
      tab={tab}
      onTab={setTab}
    >
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />

      {tab === 'request' ? (
        <SectionCard title={editingId ? t('Change letter request') : t('New letter request')}>
          <form className="grid" onSubmit={send}>
            <label>{t('Letter')}
              <select value={type} onChange={(event) => setType(event.target.value)}>
                <option value="salary">{t('Salary certificate')}</option>
                <option value="noc">{t('No-objection certificate')}</option>
                <option value="experience">{t('Experience letter')}</option>
                <option value="other">{t('Other / general letter')}</option>
              </select>
            </label>
            <label style={{ gridColumn: '1 / -1' }}>{t('Note')}
              <textarea value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <div className="form-actions">
              <button className="button" type="submit">{editingId ? t('Save changes') : t('Request letter')}</button>
              <button className="button button-quiet" type="button" onClick={resetForm}>{t('Cancel')}</button>
            </div>
          </form>
        </SectionCard>
      ) : (
        <SectionCard title={t('Your letters')}>
          {letters.length === 0 ? <div className="empty-card">{t('No letters yet.')}</div> : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>{t('Type')}</th><th>{t('Status')}</th><th>{t('File')}</th><th /></tr>
                </thead>
                <tbody>
                  {letters.map((letter) => (
                    <tr key={letter.id}>
                      <td><Link to={`/me/letters/${letter.id}`}><strong>{letter.typeLabel}</strong></Link></td>
                      <td><span className={letter.status === 'refused' ? 'pill pill-bad' : letter.status === 'approved' ? 'pill' : 'pill pill-warn'}>{statusText(t, letter.status)}</span></td>
                      <td>
                        {letter.status === 'approved' && letter.hasFile
                          ? <Link to={`/me/letters/${letter.id}`}>{t('Preview / download')}</Link>
                          : '—'}
                        {letter.reason ? <div className="hint">{letter.reason}</div> : null}
                      </td>
                      <td className="row-actions">
                        {letter.status === 'pending' ? (
                          <>
                            <button className="button button-quiet" type="button" onClick={() => startEdit(letter)}>{t('Edit')}</button>
                            <button className="button button-quiet button-danger-quiet" type="button" onClick={() => cancelLetter(letter)}>{t('Cancel request')}</button>
                          </>
                        ) : null}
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
