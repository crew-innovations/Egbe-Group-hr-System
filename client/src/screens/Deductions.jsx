import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { Notice } from '../toast';

export function Deductions() {
  const { user } = useAuth();
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [draft, setDraft] = useState({ workerId: '', category: 'advance_recovery', amount: '', period: '', note: '', consentAt: true, consentRef: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.deductions().then((data) => {
      setRows(data.deductions || []);
      setCategories(data.categories || []);
    }).catch((err) => setError(err.message));
    api.workers({ basic: '1' }).then((data) => setWorkers(data.workers || [])).catch(() => {});
  }

  useEffect(() => {
    if (user.caps.workerEditPay) load();
  }, [user]);

  if (!user.caps.workerEditPay) return <p className="page">You do not have access to this screen.</p>;

  async function create(event) {
    event.preventDefault();
    setError('');
    try {
      await api.createDeduction({ ...draft, workerId: Number(draft.workerId) });
      setMessage('Deduction saved.');
      setDraft({ workerId: '', category: 'advance_recovery', amount: '', period: '', note: '', consentAt: true, consentRef: '' });
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow">{t('Payroll')}</p>
      <h1>{t('Deductions')}</h1>
      <p className="lede">Legal categories only. Recruitment fees cannot be deducted. Consent is required.</p>
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />
      <form className="panel form-card" onSubmit={create}>
        <div className="grid">
          <label>Worker
            <select required value={draft.workerId} onChange={(e) => setDraft({ ...draft, workerId: e.target.value })}>
              <option value="">Choose…</option>
              {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
          <label>Category
            <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>{t('Amount')}<input required value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} /></label>
          <label>{t('Period')}<input type="month" value={draft.period} onChange={(e) => setDraft({ ...draft, period: e.target.value })} /></label>
          <label>{t('Consent ref')}<input value={draft.consentRef} onChange={(e) => setDraft({ ...draft, consentRef: e.target.value })} /></label>
          <label>{t('Note')}<input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></label>
        </div>
        <div className="actions"><button className="button" type="submit">Save deduction</button></div>
      </form>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('Worker')}</th><th>{t('Category')}</th><th>{t('Amount')}</th><th>{t('Period')}</th><th>{t('Status')}</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.workerName}</td>
                <td>{row.category}</td>
                <td>{row.amount}</td>
                <td>{row.period || '—'}</td>
                <td>{statusLabel(t, row.status)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
