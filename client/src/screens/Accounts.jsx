import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { ListShell, StatCard } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

function money(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export function Accounts() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [tab, setTab] = useState('settle');
  const [summary, setSummary] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [lockedRuns, setLockedRuns] = useState([]);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [receiptDraft, setReceiptDraft] = useState({});

  const canPay = user.caps.workerEditPay;
  const canCollect = user.caps.clientWrite || user.caps.workerEditPay;

  function loadSummary() {
    return api.accountsSummary().then(setSummary).catch((err) => setError(err.message));
  }

  function loadSettle() {
    if (canPay) {
      api.payrollRuns()
        .then((data) => setLockedRuns((data.runs || []).filter((run) => run.status === 'locked')))
        .catch(() => setLockedRuns([]));
    }
    if (canCollect) {
      api.invoices()
        .then((data) => setOpenInvoices(
          (data.invoices || []).filter((row) => row.status === 'final' && money(row.balance) > 0.001),
        ))
        .catch(() => setOpenInvoices([]));
    }
  }

  useEffect(() => {
    if (!user.caps.clientRead && !user.caps.workerEditPay) return;
    loadSummary();
    loadSettle();
  }, [user]);

  const maxSeries = useMemo(() => {
    if (!summary?.series?.length) return 1;
    return Math.max(1, ...summary.series.map((row) => Math.max(row.billed || 0, row.received || 0, row.payCost || 0)));
  }, [summary]);

  if (!user.caps.clientRead && !user.caps.workerEditPay) {
    return <p className="page">You do not have access to this screen.</p>;
  }
  if (error && !summary) return <p className="page banner banner-bad">{error}</p>;
  if (!summary) return <PageSkeleton />;

  const totals = summary.totals || {
    billed: '0.00', received: '0.00', openAr: '0.00', advancesOpen: '0.00',
    pendingAdvances: 0, pendingExpenses: 0,
  };
  const moneyWaiting = Number(totals.pendingAdvances || 0) + Number(totals.pendingExpenses || 0);

  function exportCsv() {
    const rows = tab === 'clients'
      ? [
        ['Client', 'Supplied', 'Locked hours', 'Billed', 'Paid', 'Open AR'],
        ...summary.clients.map((row) => [
          row.legalName, row.suppliedHeadcount, row.lockedHours, row.billed, row.paid, row.openAr,
        ]),
      ]
      : tab === 'workers'
        ? [
          ['Worker', 'Relationship', 'Paid net', 'Advances', 'Deductions', 'Current placements'],
          ...summary.workers.map((row) => [
            row.name, row.relationship, row.paidNet, row.advancesOpen, row.deductionsActive, row.currentPlacements,
          ]),
        ]
        : [
          ['Type', 'Ref', 'Amount / status'],
          ...lockedRuns.map((run) => ['Salary run', run.period, run.status]),
          ...openInvoices.map((inv) => ['Client invoice', inv.number, inv.balance]),
        ];
    const csv = rows.map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egbe-accounts-${tab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function markSalaryPaid(runId) {
    setError('');
    try {
      await api.advancePayrollRun(runId, { step: 'paid' });
      toast.success('Worker salaries marked paid for that run.');
      loadSettle();
      loadSummary();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function recordClientReceipt(invoice, event) {
    event.preventDefault();
    const draft = receiptDraft[invoice.id] || {};
    const amount = draft.amount || invoice.balance;
    setError('');
    try {
      await api.payInvoice(invoice.id, {
        amount,
        method: draft.method || 'transfer',
        chequeDate: draft.chequeDate || '',
        note: draft.note || 'Client payment received',
      });
      toast.success(`Recorded ${amount} AED received on ${invoice.number}.`);
      setReceiptDraft((prev) => ({ ...prev, [invoice.id]: undefined }));
      loadSettle();
      loadSummary();
      if (detail?.client?.id === invoice.clientId) {
        setDetail(await api.accountsClient(invoice.clientId));
      }
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  return (
    <ListShell
      eyebrow={t('Finance')}
      title={t('Accounts')}
      lede="Mark worker salaries paid, record money received from clients, then review billed vs collected."
      secondary={<button className="button button-quiet" type="button" onClick={exportCsv}>{t('Export')}</button>}
      primary={<Link className="button" to="/hr/payroll">{t('Payroll')}</Link>}
      stats={[
        { key: 'billed', label: t('Billed'), value: totals.billed, hint: 'Final invoices', tone: 'green', icon: 'B' },
        { key: 'received', label: t('Received'), value: totals.received, hint: 'Client payments recorded', tone: 'gold', icon: 'R' },
        {
          key: 'ar',
          label: t('To collect'),
          value: totals.openAr,
          hint: 'Open AR',
          to: '/hr/invoices',
          tone: Number(totals.openAr) > 0 ? 'warn' : 'green',
          icon: 'C',
        },
        {
          key: 'adv',
          label: t('Advances open'),
          value: totals.advancesOpen,
          hint: moneyWaiting ? `${moneyWaiting} waiting in queues` : 'Outstanding advances',
          to: '/hr/money',
          tone: moneyWaiting ? 'bad' : 'green',
          icon: 'A',
        },
      ]}
      tabs={[
        { value: 'settle', label: t('Mark paid / received'), count: lockedRuns.length + openInvoices.length },
        { value: 'clients', label: t('By client'), count: summary.clients.length },
        { value: 'workers', label: t('By worker'), count: summary.workers.length },
      ]}
      tab={tab}
      onTab={(value) => { setTab(value); setDetail(null); }}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      <div className="hub-links">
        <Link className="hub-link" to="/hr/payroll">
          <strong>{t('Payroll')}</strong>
          <span>{t('Own pay runs → Lock → Mark salary paid')}</span>
        </Link>
        <Link className="hub-link" to="/hr/invoices">
          <strong>{t('Invoices')}</strong>
          <span>{t('Finalise → Record payment received from client')}</span>
        </Link>
        <Link className="hub-link" to="/hr/money">
          <strong>{t('Money queues')}</strong>
          <span>Advances, expenses · {moneyWaiting} waiting</span>
        </Link>
      </div>

      {tab === 'settle' ? (
        <div className="stack">
          <SectionCard
            title="1. Mark worker salaries paid"
            lede="After WPS/bank transfer is done, mark the locked payroll run as paid. This updates payslips to paid."
          >
            {!canPay ? (
              <p className="hint">You need payroll access to mark salaries paid.</p>
            ) : lockedRuns.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>{t('Period')}</th><th>{t('Type')}</th><th>{t('Status')}</th><th /></tr>
                  </thead>
                  <tbody>
                    {lockedRuns.map((run) => (
                      <tr key={run.id}>
                        <td>{run.period}</td>
                        <td>{run.runType || 'monthly'}</td>
                        <td><span className="pill pill-warn">locked — ready to pay</span></td>
                        <td className="row-actions">
                          <Link className="button button-quiet" to="/hr/payroll">{t('Open run')}</Link>
                          <button className="button" type="button" onClick={() => markSalaryPaid(run.id)}>
                            Mark salary paid
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-card">
                No locked pay runs waiting. Go to Payroll → Own pay runs → calculate → approve → Lock & publish slips, then return here (or mark paid on Payroll).
              </div>
            )}
            <p className="hint" style={{ marginTop: '0.75rem' }}>
              Supplied workers: pay them under Payroll → Supplied pay (that already records payment when you click Pay period).
            </p>
          </SectionCard>

          <SectionCard
            title="2. Record amount received from client"
            lede="Final invoices with an open balance. Enter what the client paid — Accounts “Received” and open AR update immediately."
          >
            {!canCollect ? (
              <p className="hint">You need finance/client write access to record receipts.</p>
            ) : openInvoices.length ? (
              <div className="stack">
                {openInvoices.map((invoice) => {
                  const draft = receiptDraft[invoice.id] || {
                    amount: invoice.balance,
                    method: 'transfer',
                    chequeDate: '',
                    note: '',
                  };
                  return (
                    <form
                      key={invoice.id}
                      className="panel form-card"
                      onSubmit={(event) => recordClientReceipt(invoice, event)}
                    >
                      <div className="page-head">
                        <div>
                          <h3>
                            <Link to={`/hr/invoices/${invoice.id}`}>{invoice.number}</Link>
                            {' · '}
                            {invoice.clientName}
                          </h3>
                          <p className="hint">
                            Total {invoice.total} · already paid {invoice.paidTotal} · balance <strong>{invoice.balance}</strong> AED
                          </p>
                        </div>
                      </div>
                      <div className="grid">
                        <label>Amount received
                          <input
                            required
                            value={draft.amount}
                            onChange={(e) => setReceiptDraft((prev) => ({
                              ...prev,
                              [invoice.id]: { ...draft, amount: e.target.value },
                            }))}
                          />
                        </label>
                        <label>Method
                          <select
                            value={draft.method}
                            onChange={(e) => setReceiptDraft((prev) => ({
                              ...prev,
                              [invoice.id]: { ...draft, method: e.target.value },
                            }))}
                          >
                            <option value="transfer">{t('Transfer')}</option>
                            <option value="cheque">{t('Cheque')}</option>
                            <option value="cash">{t('Cash')}</option>
                          </select>
                        </label>
                        <label>Cheque date
                          <input
                            type="date"
                            value={draft.chequeDate}
                            onChange={(e) => setReceiptDraft((prev) => ({
                              ...prev,
                              [invoice.id]: { ...draft, chequeDate: e.target.value },
                            }))}
                          />
                        </label>
                        <label>Note
                          <input
                            value={draft.note}
                            placeholder="Bank ref / receipt no."
                            onChange={(e) => setReceiptDraft((prev) => ({
                              ...prev,
                              [invoice.id]: { ...draft, note: e.target.value },
                            }))}
                          />
                        </label>
                      </div>
                      <div className="form-actions">
                        <button className="button" type="submit">{t('Save client payment')}</button>
                        <Link className="button button-quiet" to={`/hr/invoices/${invoice.id}`}>{t('Open invoice')}</Link>
                      </div>
                    </form>
                  );
                })}
              </div>
            ) : (
              <div className="empty-card">
                No open client balances. Finalise an invoice first (Invoices → open draft → Finalise), then record payment here.
              </div>
            )}
          </SectionCard>
        </div>
      ) : null}

      {tab !== 'settle' ? (
        <SectionCard title={t('Revenue vs pay cost')} lede="Last 12 months — billed invoices vs payslip net.">
          <div className="series-bars" aria-hidden="true">
            {(summary.series || []).map((row) => {
              const height = Math.round(((row.billed || 0) / maxSeries) * 100);
              return (
                <div className="series-bar" key={row.period} title={`${row.period}: billed ${row.billed}, pay ${row.payCost}`}>
                  <span style={{ height: `${Math.max(4, height)}%` }} />
                  <small>{row.period.slice(5)}</small>
                </div>
              );
            })}
          </div>
          <div className="stat-grid" style={{ marginTop: '1rem' }}>
            <StatCard label="Pay out (slips)" value={totals.payOut || '0.00'} hint="Worker net paid" tone="gold" icon="P" />
            <StatCard label="Received" value={totals.received} hint="Invoice paid total" tone="green" icon="+" />
            <StatCard label="Open AR" value={totals.openAr} to="/hr/invoices" tone="warn" icon="!" />
            <StatCard label="Queues" value={moneyWaiting} to="/hr/money" hint="Pending advances + expenses" tone={moneyWaiting ? 'bad' : 'green'} icon="Q" />
          </div>
        </SectionCard>
      ) : null}

      {tab === 'clients' ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Client')}</th><th>{t('Supplied now')}</th><th>{t('Locked hours')}</th><th>{t('Billed')}</th><th>{t('Paid')}</th><th>{t('Open AR')}</th><th />
              </tr>
            </thead>
            <tbody>
              {summary.clients.map((row) => (
                <tr key={row.id}>
                  <td><Link to={`/hr/clients/${row.id}`}>{row.legalName}</Link></td>
                  <td>{row.suppliedHeadcount}</td>
                  <td>{row.lockedHours}</td>
                  <td>{row.billed}</td>
                  <td>{row.paid}</td>
                  <td>{row.openAr}</td>
                  <td>
                    <button className="button button-quiet" type="button" onClick={async () => {
                      try {
                        setDetail(await api.accountsClient(row.id));
                      } catch (err) {
                        setError(err.message);
                      }
                    }}>{t('Statement')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'workers' ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Worker')}</th><th>{t('Type')}</th><th>{t('Paid net')}</th><th>{t('Advances open')}</th><th>{t('Deductions')}</th><th>{t('Placements')}</th><th>{t('Still to watch')}</th><th />
              </tr>
            </thead>
            <tbody>
              {summary.workers.map((row) => (
                <tr key={row.id}>
                  <td><Link to={`/hr/workers/${row.id}`}>{row.name}</Link></td>
                  <td>{row.relationship}</td>
                  <td>{row.paidNet}</td>
                  <td>{row.advancesOpen}</td>
                  <td>{row.deductionsActive}</td>
                  <td>{row.currentPlacements}</td>
                  <td>
                    {Number(row.advancesOpen) > 0
                      ? <span className="pill pill-warn">{t('Advance open')}</span>
                      : <span className="pill">{t('Clear')}</span>}
                  </td>
                  <td>
                    <button className="button button-quiet" type="button" onClick={async () => {
                      try {
                        setDetail(await api.accountsWorker(row.id));
                      } catch (err) {
                        setError(err.message);
                      }
                    }}>{t('Statement')}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {detail?.client ? (
        <SectionCard title={`${detail.client.legalName} · supply & invoices`}>
          {detail.ledger ? (
            <>
              <h3>{t('Client ledger')}</h3>
              <div className="facts">
                <article className="fact"><span>Billed (debit)</span><strong>{detail.ledger.summary.debits} AED</strong></article>
                <article className="fact"><span>Received (credit)</span><strong>{detail.ledger.summary.credits} AED</strong></article>
                <article className="fact"><span>AR balance</span><strong>{detail.ledger.summary.balance} AED</strong></article>
              </div>
            </>
          ) : null}
          <h3>{t('Invoices')}</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>{t('Number')}</th><th>{t('Total')}</th><th>{t('Paid')}</th><th>{t('Balance')}</th><th>{t('Status')}</th><th /></tr></thead>
              <tbody>
                {detail.invoices.map((row) => (
                  <tr key={row.id}>
                    <td><Link to={`/hr/invoices/${row.id}`}>{row.number}</Link></td>
                    <td>{row.total}</td>
                    <td>{row.paidTotal}</td>
                    <td>{row.balance}</td>
                    <td>{statusLabel(t, row.status)}</td>
                    <td>
                      {row.status === 'final' && money(row.balance) > 0 ? (
                        <Link className="button button-quiet" to={`/hr/invoices/${row.id}`}>{t('Record payment')}</Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      ) : null}

      {detail?.worker ? (
        <SectionCard title={`${detail.worker.name} · pay trail`}>
          <h3>{t('Payslips')}</h3>
          <ul className="plain">
            {detail.payslips.map((row) => (
              <li key={row.id}>{row.period} · net {row.net} · {row.status || 'issued'}</li>
            ))}
          </ul>
          <p className="hint">Salary is marked paid on Accounts → Mark paid / received (or Payroll after lock).</p>
        </SectionCard>
      ) : null}
    </ListShell>
  );
}
