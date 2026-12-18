import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { Notice } from '../toast';

export function Advances() {
  const { user } = useAuth();
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.advances().then((data) => setRows(data.advances || [])).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.requestManage || user.caps.workerEditPay) load();
  }, [user]);

  if (!user.caps.requestManage && !user.caps.workerEditPay) {
    return <p className="page">You do not have access to this screen.</p>;
  }

  async function decide(row, status) {
    setError('');
    try {
      await api.decideAdvance(row.id, { status, reason: status === 'refused' ? window.prompt('Reason') || '' : '' });
      setMessage('Advance updated.');
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">{t('Payroll')}</p>
      <h1>{t('Advances')}</h1>
      <p className="lede">Second-person approval. Paid advances become recovery deductions on the next pay run.</p>
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('Worker')}</th><th>{t('Amount')}</th><th>{t('Earned')}</th><th>{t('Status')}</th><th /></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.workerName}</td>
                <td>{row.amount}</td>
                <td>{row.earnedBasis}</td>
                <td><span className="pill">{statusLabel(t, row.status)}</span></td>
                <td className="row-actions">
                  {row.status === 'requested' ? <button className="button button-quiet" type="button" onClick={() => decide(row, 'hr_ok')}>HR OK</button> : null}
                  {['requested', 'supervisor_ok', 'hr_ok'].includes(row.status) ? <button className="button" type="button" onClick={() => decide(row, 'finance_paid')}>{t('Mark paid')}</button> : null}
                  {row.status === 'requested' ? <button className="button button-quiet" type="button" onClick={() => decide(row, 'refused')}>{t('Refuse')}</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
