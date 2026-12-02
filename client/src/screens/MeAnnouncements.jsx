import { useEffect, useState } from 'react';
import { api } from '../api';
import { PageSkeleton } from './Skeleton';

export function MeAnnouncements() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.announcements().then((data) => setRows(data.announcements || [])).catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="page banner banner-bad">{error}</p>;
  if (!rows) return <PageSkeleton />;

  return (
    <section className="page">
      <p className="eyebrow">From HR</p>
      <h1>Announcements</h1>
      <p className="lede">Notices from the office.</p>
      {rows.length === 0 ? <div className="empty-card">No announcements right now.</div> : (
        <div className="queue">
          {rows.map((row) => (
            <article className="queue-card" key={row.id}>
              <strong>{row.title}</strong>
              <p>{row.body}</p>
              <p className="hint">
                {row.createdAt ? new Date(row.createdAt).toLocaleString() : ''}
                {row.expiresAt ? ` · Until ${row.expiresAt}` : ''}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
