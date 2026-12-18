import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { Notice } from '../toast';

export function Expenses() {
  const { user } = useAuth();
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  function load() {
    api.expenses().then((data) => setRows(data.expenses || [])).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.requestManage || user.caps.workerEditPay) load();
  }, [user]);

  if (!user.caps.requestManage && !user.caps.workerEditPay) {
    return <p className="page">You do not have access to this screen.</p>;
  }

  return (
    <section className="page">
      <p className="eyebrow">{t('Payroll')}</p>
      <h1>Expense claims</h1>
      <Notice error={error} onShown={() => setError('')} />
      <div className="stack">
        {rows.map((row) => (
          <article className="panel" key={row.id}>
            <h2>{row.workerName} · {row.amount} AED</h2>
            <p>{row.note || 'No note'} · <span className="pill">{statusLabel(t, row.status)}</span></p>
            {row.status === 'requested' ? (
              <div className="actions">
                <button className="button" type="button" onClick={async () => { await api.decideExpense(row.id, { status: 'paid' }); load(); }}>{t('Pay')}</button>
                <button className="button button-quiet" type="button" onClick={async () => {
                  const reason = window.prompt('Reason') || '';
                  await api.decideExpense(row.id, { status: 'refused', reason });
                  load();
                }}>{t('Refuse')}</button>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}
