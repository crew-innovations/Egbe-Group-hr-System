import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { api } from '../api';

export function ClientTimesheets() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.clientTimesheets().then((data) => setRows(data.timesheets || [])).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, []);

  return (
    <section className="page">
      <h1>{t('Timesheets')}</h1>
      <p className="lede">Approve lines when your contract requires client sign-off before billing.</p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('Date')}</th><th>{t('Worker')}</th><th>{t('Site')}</th><th>{t('Hours')}</th><th>{t('Status')}</th><th /></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.workDate}</td>
                <td>{row.workerName}</td>
                <td>{row.siteName}</td>
                <td>{Number(row.normalHours) + Number(row.otHours)}</td>
                <td>{row.clientApproved ? 'Client OK' : row.status}</td>
                <td>
                  {!row.clientApproved ? (
                    <button className="button button-quiet" type="button" onClick={async () => {
                      await api.clientApproveTimesheet(row.id);
                      setMessage('Approved.');
                      load();
                    }}>{t('Approve')}</button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
