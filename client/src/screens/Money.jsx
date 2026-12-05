import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { ListShell } from '../components/ListShell';
import { useToast } from '../toast';

const TABS = [
  { id: 'advances', label: 'Advances' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'deductions', label: 'Deductions' },
  { id: 'ledger', label: 'Ledger' },
];

export function Money() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [advances, setAdvances] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [deductions, setDeductions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [workers, setWorkers] = useState([]);
  const [ledgerWorkerId, setLedgerWorkerId] = useState('');
  const [ledger, setLedger] = useState(null);
  const [draft, setDraft] = useState({
    workerId: '', category: 'advance_recovery', amount: '', period: '', note: '', consentAt: true, consentRef: '',
  });
  const [loanDraft, setLoanDraft] = useState({
    workerId: '', kind: 'advance', amount: '', note: '', markPaid: true, recoveryAmount: '',
  });
  const [error, setError] = useState('');

  const canMoney = user.caps.requestManage || user.caps.workerEditPay;
  const canDeductions = user.caps.workerEditPay;
  const requestedTab = params.get('tab');
  const defaultTab = user.caps.requestManage || !canDeductions ? 'advances' : 'deductions';
  const tab = TABS.some((item) => item.id === requestedTab) ? requestedTab : defaultTab;

  function load() {
    if (canMoney) {
      api.advances().then((data) => setAdvances(data.advances || [])).catch((err) => setError(err.message));
      api.expenses().then((data) => setExpenses(data.expenses || [])).catch((err) => setError(err.message));
    }
    if (canDeductions || canMoney) {
      api.workers({ basic: '1' }).then((data) => setWorkers(data.workers || [])).catch(() => {});
    }
    if (canDeductions) {
      api.deductions().then((data) => {
        setDeductions(data.deductions || []);
        setCategories(data.categories || []);
      }).catch((err) => setError(err.message));
    }
  }

  async function loadLedger(workerId) {
    if (!workerId) {
      setLedger(null);
      return;
    }
    try {
      setLedger(await api.workerLedger(workerId));
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    if (canMoney || canDeductions) load();
  }, [user]);

  const visibleTabs = useMemo(() => TABS.filter((item) => {
    if (item.id === 'deductions') return canDeductions;
    if (item.id === 'ledger') return canMoney;
    return canMoney;
  }), [canMoney, canDeductions]);

  if (!canMoney && !canDeductions) {
    return <p className="page">You do not have access to this screen.</p>;
  }

  async function decideAdvance(row, status) {
    setError('');
    try {
      await api.decideAdvance(row.id, { status, reason: status === 'refused' ? window.prompt('Reason') || '' : '' });
      toast.success(`${row.kind === 'loan' ? 'Loan' : 'Advance'} updated.`);
      window.dispatchEvent(new Event('egbe-queues'));
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function createOfficeAdvance(event) {
    event.preventDefault();
    setError('');
    try {
      await api.createAdvance({
        workerId: Number(loanDraft.workerId),
        kind: loanDraft.kind,
        amount: loanDraft.amount,
        note: loanDraft.note,
        markPaid: loanDraft.markPaid,
        recoveryAmount: loanDraft.recoveryAmount || loanDraft.amount,
      });
      toast.success(`${loanDraft.kind === 'loan' ? 'Loan' : 'Advance'} saved.`);
      setLoanDraft({ workerId: '', kind: 'advance', amount: '', note: '', markPaid: true, recoveryAmount: '' });
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function createDeduction(event) {
    event.preventDefault();
    setError('');
    try {
      await api.createDeduction({ ...draft, workerId: Number(draft.workerId) });
      toast.success('Deduction saved.');
      setDraft({ workerId: '', category: 'advance_recovery', amount: '', period: '', note: '', consentAt: true, consentRef: '' });
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  const advanceWaiting = advances.filter((row) => ['requested', 'hr_approved'].includes(row.status)).length;
  const expenseWaiting = expenses.filter((row) => ['requested', 'submitted', 'manager_approved'].includes(row.status)).length;

  return (
    <ListShell
      eyebrow={t('Finance')}
      title={t('Money')}
      lede="Transactions queue — advances, expense claims, deductions, and paid/recovered ledgers."
      secondary={<Link className="button button-quiet" to="/hr/accounts">{t('Accounts hub')}</Link>}
      primary={user.caps.workerEditPay ? <Link className="button" to="/hr/payroll">{t('Payroll')}</Link> : null}
      stats={[
        { key: 'adv', label: t('Advances waiting'), value: advanceWaiting, tone: advanceWaiting ? 'warn' : 'green', icon: 'A' },
        { key: 'exp', label: t('Expenses waiting'), value: expenseWaiting, tone: expenseWaiting ? 'bad' : 'green', icon: 'E' },
        { key: 'ded', label: t('Deductions'), value: deductions.length, tone: 'gold', icon: 'D' },
        { key: 'all', label: t('Advance rows'), value: advances.length, tone: 'green', icon: 'Σ' },
      ]}
      tabs={visibleTabs.map((item) => ({
        value: item.id,
        label: item.label,
        count: item.id === 'advances' ? advanceWaiting
          : item.id === 'expenses' ? expenseWaiting
            : item.id === 'deductions' ? deductions.length
              : undefined,
      }))}
      tab={tab}
      onTab={(value) => setParams(value === 'advances' ? {} : { tab: value })}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      {tab === 'advances' && canMoney ? (
        <div className="stack">
          {canDeductions || canMoney ? (
            <form className="panel form-card" onSubmit={createOfficeAdvance}>
              <h2>Create advance / loan (own staff)</h2>
              <div className="grid">
                <label>Worker
                  <select required value={loanDraft.workerId} onChange={(e) => setLoanDraft({ ...loanDraft, workerId: e.target.value })}>
                    <option value="">{t('Select')}</option>
                    {workers.filter((w) => String(w.identity?.relationship || w.relationship || 'own') !== 'supplied').map((w) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                </label>
                <label>Type
                  <select value={loanDraft.kind} onChange={(e) => setLoanDraft({ ...loanDraft, kind: e.target.value })}>
                    <option value="advance">{t('Advance')}</option>
                    <option value="loan">{t('Loan')}</option>
                  </select>
                </label>
                <label>{t('Amount')}<input required value={loanDraft.amount} onChange={(e) => setLoanDraft({ ...loanDraft, amount: e.target.value })} /></label>
                <label>{t('Recovery amount')}<input value={loanDraft.recoveryAmount} placeholder={t('Same as amount')} onChange={(e) => setLoanDraft({ ...loanDraft, recoveryAmount: e.target.value })} /></label>
                <label>{t('Note')}<input value={loanDraft.note} onChange={(e) => setLoanDraft({ ...loanDraft, note: e.target.value })} /></label>
                <label className="check">
                  <input type="checkbox" checked={loanDraft.markPaid} onChange={(e) => setLoanDraft({ ...loanDraft, markPaid: e.target.checked })} />
                  Mark paid now (start recovery)
                </label>
              </div>
              <div className="form-actions"><button className="button" type="submit">{t('Save')}</button></div>
            </form>
          ) : null}
          <div className="table-wrap">
            <table>
              <thead><tr><th>{t('Worker')}</th><th>{t('Type')}</th><th>{t('Amount')}</th><th>{t('Earned')}</th><th>{t('Status')}</th><th /></tr></thead>
              <tbody>
                {advances.length ? advances.map((row) => (
                  <tr key={row.id}>
                    <td>{row.workerName}</td>
                    <td><span className="pill">{row.kind || 'advance'}</span></td>
                    <td>{row.amount}</td>
                    <td>{row.earnedBasis}</td>
                    <td><span className="pill">{statusLabel(t, row.status)}</span></td>
                    <td className="row-actions">
                      {row.status === 'requested' ? <button className="button button-quiet" type="button" onClick={() => decideAdvance(row, 'hr_ok')}>HR OK</button> : null}
                      {['requested', 'supervisor_ok', 'hr_ok'].includes(row.status) ? <button className="button" type="button" onClick={() => decideAdvance(row, 'finance_paid')}>{t('Mark paid')}</button> : null}
                      {row.status === 'requested' ? <button className="button button-quiet" type="button" onClick={() => decideAdvance(row, 'refused')}>{t('Refuse')}</button> : null}
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan={6}><div className="empty-card">No advances in the queue.</div></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'expenses' && canMoney ? (
        <div className="stack">
          {expenses.length ? expenses.map((row) => (
            <article className="panel" key={row.id}>
              <h2>{row.workerName} · {row.amount} AED</h2>
              <p>{row.note || 'No note'} · <span className="pill">{statusLabel(t, row.status)}</span></p>
              {row.status === 'requested' ? (
                <div className="actions">
                  <button className="button" type="button" onClick={async () => {
                    await api.decideExpense(row.id, { status: 'paid' });
                    window.dispatchEvent(new Event('egbe-queues'));
                    load();
                  }}>{t('Pay')}</button>
                  <button className="button button-quiet" type="button" onClick={async () => {
                    const reason = window.prompt('Reason') || '';
                    await api.decideExpense(row.id, { status: 'refused', reason });
                    window.dispatchEvent(new Event('egbe-queues'));
                    load();
                  }}>{t('Refuse')}</button>
                </div>
              ) : null}
            </article>
          )) : <div className="empty-card">No expense claims waiting.</div>}
        </div>
      ) : null}

      {tab === 'deductions' && canDeductions ? (
        <>
          <form className="panel form-card" onSubmit={createDeduction}>
            <h2>{t('Add deduction')}</h2>
            <p className="hint">Legal categories only. Recruitment fees cannot be deducted. Consent is required.</p>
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
            <div className="actions"><button className="button" type="submit">Save deduction (needs second confirm)</button></div>
          </form>
          <div className="table-wrap">
            <table>
              <thead><tr><th>{t('Worker')}</th><th>{t('Category')}</th><th>{t('Amount')}</th><th>{t('Period')}</th><th>{t('Status')}</th><th /></tr></thead>
              <tbody>
                {deductions.map((row) => (
                  <tr key={row.id}>
                    <td>{row.workerName}</td>
                    <td>{row.category}</td>
                    <td>{row.amount}</td>
                    <td>{row.period || '—'}</td>
                    <td>{statusLabel(t, row.status)}</td>
                    <td>
                      {row.status === 'pending_confirm' ? (
                        <button
                          className="button button-quiet"
                          type="button"
                          onClick={async () => {
                            try {
                              await api.confirmDeduction(row.id);
                              setMessage('Deduction confirmed.');
                              load();
                            } catch (err) {
                              setError(err.message);
                            }
                          }}
                        >
                          Confirm
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {tab === 'ledger' && canMoney ? (
        <div className="stack">
          <div className="filters">
            <label>Worker
              <select
                value={ledgerWorkerId}
                onChange={(e) => {
                  setLedgerWorkerId(e.target.value);
                  loadLedger(e.target.value);
                }}
              >
                <option value="">Choose worker…</option>
                {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
          </div>
          {ledger ? (
            <>
              <div className="facts">
                <article className="fact"><span>{t('Credits')}</span><strong>{ledger.summary.credits || ledger.summary.paidOut} AED</strong></article>
                <article className="fact"><span>{t('Debits')}</span><strong>{ledger.summary.debits || ledger.summary.recovered} AED</strong></article>
                <article className="fact"><span>{t('Balance')}</span><strong>{ledger.summary.balance || ledger.summary.outstanding} AED</strong></article>
                <article className="fact"><span>{t('Pending advances')}</span><strong>{ledger.summary.pending} AED</strong></article>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>{t('When')}</th><th>{t('Entry')}</th><th>{t('Debit')}</th><th>{t('Credit')}</th><th>{t('Balance')}</th></tr></thead>
                  <tbody>
                    {ledger.entries.map((row) => (
                      <tr key={row.id}>
                        <td>{row.date ? new Date(row.date).toLocaleDateString() : '—'}</td>
                        <td>{t(row.label)}{row.note ? ` · ${row.note}` : ''}</td>
                        <td>{row.debit || (row.direction === 'debit' ? row.amount : '')}</td>
                        <td>{row.credit || (row.direction === 'credit' ? row.amount : '')}</td>
                        <td>{row.balance || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : <p className="empty-card">Choose a worker to open their money ledger.</p>}
        </div>
      ) : null}
    </ListShell>
  );
}
