import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';

export function MeAnnouncements() {
  const { t } = useT();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.announcements().then((data) => setRows(data.announcements || [])).catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="page banner banner-bad">{error}</p>;
  if (!rows) return <PageSkeleton />;

  return (
    <ListShell
      eyebrow={t('From HR')}
      title={t('Announcements')}
      lede={t('Notices from the office.')}
      stats={[
        { key: 'all', label: t('Notices'), value: rows.length, tone: 'green', icon: 'N' },
      ]}
    >
      <SectionCard title={t('All notices')}>
        {rows.length === 0 ? <div className="empty-card">{t('No announcements right now.')}</div> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>{t('Title')}</th><th>{t('Message')}</th><th>{t('When')}</th></tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td><strong>{row.title}</strong></td>
                    <td>{row.body}</td>
                    <td>
                      {row.createdAt ? new Date(row.createdAt).toLocaleString() : '—'}
                      {row.expiresAt ? <div className="hint">{t('Until')} {row.expiresAt}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </ListShell>
  );
}
