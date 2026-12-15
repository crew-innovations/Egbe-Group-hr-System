import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';

export function ClientTimesheets() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState(null);

  function load() {
    api.clientTimesheets()
      .then((data) => setRows(data.timesheets || []))
      .catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  const pending = useMemo(() => rows.filter((row) => !row.clientApproved).length, [rows]);

  return (
    <ListShell
      eyebrow={t('Operations')}
      title={t('Timesheets')}
      lede={t('Approve lines when your contract requires client sign-off before billing.')}
      stats={[
        { key: 'all', label: 'Lines', value: rows.length, tone: 'green' },
        { key: 'pending', label: 'Awaiting your approval', value: pending, tone: 'amber' },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}

      {!rows.length ? (
        <p className="empty-card">{t('No timesheets to review yet.')}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Date')}</th>
                <th>{t('Worker')}</th>
                <th>{t('Site')}</th>
                <th>{t('Hours')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.workDate}</td>
                  <td><strong>{row.workerName}</strong></td>
                  <td>{row.siteName}</td>
                  <td>{Number(row.normalHours) + Number(row.otHours)}</td>
                  <td>
                    <span className={`pill ${row.clientApproved ? 'pill-ok' : 'pill-warn'}`}>
                      {row.clientApproved ? t('Client OK') : statusSoft(row.status)}
                    </span>
                  </td>
                  <td>
                    {!row.clientApproved ? (
                      <button
                        className="button"
                        type="button"
                        disabled={busyId === row.id}
                        onClick={async () => {
                          setBusyId(row.id);
                          setError('');
                          try {
                            await api.clientApproveTimesheet(row.id);
                            setMessage(t('Approved.'));
                            load();
                          } catch (err) {
                            setError(err.message);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      >
                        {busyId === row.id ? t('Saving…') : t('Approve')}
                      </button>
                    ) : (
                      <span className="hint">{t('Done')}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}

function statusSoft(status) {
  return String(status || '').replace(/_/g, ' ');
}
