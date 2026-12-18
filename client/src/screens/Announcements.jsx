import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { IconButton } from '../icons';
import { Notice } from '../toast';

export function Announcements() {
  const { user } = useAuth();
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState({ title: '', body: '', expiresAt: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const canManage = user.caps.requestManage || user.caps.staffManage;

  function load() {
    api.announcements().then((data) => setRows(data.announcements || [])).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (canManage) load();
  }, [canManage]);

  if (!canManage) return <p className="page">You do not have access to this screen.</p>;

  async function publish(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.createAnnouncement(draft);
      setDraft({ title: '', body: '', expiresAt: '' });
      setMessage('Announcement published. Workers were notified.');
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">Communications</p>
      <h1>{t('announcements.title')}</h1>
      <p className="lede">Publish a notice to all workers. It appears on their home and Announcements page.</p>
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />

      <form className="panel form-card" onSubmit={publish}>
        <h2>New announcement</h2>
        <div className="grid">
          <label>Title
            <input required value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label>Expires
            <input type="date" value={draft.expiresAt} onChange={(e) => setDraft({ ...draft, expiresAt: e.target.value })} />
          </label>
          <label style={{ gridColumn: '1 / -1' }}>Message
            <textarea required rows={4} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </label>
        </div>
        <div className="actions"><button className="button" type="submit">{t('Publish')}</button></div>
      </form>

      <div className="queue">
        {rows.length === 0 ? <div className="empty-card">No announcements yet.</div> : null}
        {rows.map((row) => (
          <article className="queue-card" key={row.id}>
            <div className="queue-head">
              <div>
                <strong>{row.title}</strong>
                {row.expiresAt ? <span className="pill">Expires {row.expiresAt}</span> : null}
              </div>
              <IconButton
                name="trash"
                tone="danger"
                label={`Delete ${row.title}`}
                onClick={async () => {
                  if (!window.confirm('Delete this announcement?')) return;
                  try {
                    await api.deleteAnnouncement(row.id);
                    load();
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              />
            </div>
            <p>{row.body}</p>
            <p className="hint">{row.createdAt ? new Date(row.createdAt).toLocaleString() : ''}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
