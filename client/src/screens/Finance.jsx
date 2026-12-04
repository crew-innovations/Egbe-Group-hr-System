import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { LedgerSummary, LedgerTable } from '../components/LedgerTable';
import { useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

function monthNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function mondayOf(dateIso) {
  const d = new Date(`${dateIso}T12:00:00`);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

const TABS = [
  { value: 'own', label: 'Own employees' },
  { value: 'supplied', label: 'Supplied workers' },
  { value: 'clients', label: 'Clients' },
];

export function Finance() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((item) => item.value === params.get('tab')) ? params.get('tab') : 'own';
  const [period, setPeriod] = useState(monthNow);
  const [rows, setRows] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [ledger, setLedger] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [advanceDraft, setAdvanceDraft] = useState({ amount: '', note: '', kind: 'advance', markPaid: true });
  const [runs, setRuns] = useState([]);
  const [suppliedMode, setSuppliedMode] = useState('weekly');
  const [suppliedPeriod, setSuppliedPeriod] = useState(mondayOf(todayIso()));
  const [suppliedPreview, setSuppliedPreview] = useState(null);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [receiptDraft, setReceiptDraft] = useState({});
  const [pendingAdvances, setPendingAdvances] = useState([]);
  const [pendingExpenses, setPendingExpenses] = useState([]);
  const [pendingAllowances, setPendingAllowances] = useState([]);
  const [markPaidBusyId, setMarkPaidBusyId] = useState(null);
  const [clientJobOrders, setClientJobOrders] = useState([]);

  const canWorkers = user.caps.requestManage || user.caps.workerEditPay;
  const canPay = user.caps.workerEditPay;
  const canClients = user.caps.clientRead || user.caps.workerEditPay;
  const canCollect = user.caps.clientWrite || user.caps.workerEditPay;
  const queueFilter = ['all', 'advances', 'loans', 'expenses', 'allowances'].includes(params.get('queue'))
    ? params.get('queue')
    : 'all';

  const selected = useMemo(
    () => rows.find((row) => String(row.id) === String(selectedId)) || null,
    [rows, selectedId],
  );

  const tabRelationship = tab === 'supplied' ? 'supplied' : 'own';
  const advancesForTab = useMemo(
    () => pendingAdvances.filter((row) => (row.relationship || 'own') === tabRelationship && (row.kind || 'advance') !== 'loan'),
    [pendingAdvances, tabRelationship],
  );
  const loansForTab = useMemo(
    () => pendingAdvances.filter((row) => (row.relationship || 'own') === tabRelationship && row.kind === 'loan'),
    [pendingAdvances, tabRelationship],
  );
  const expensesForTab = useMemo(
    () => pendingExpenses.filter((row) => (row.relationship || 'own') === tabRelationship),
    [pendingExpenses, tabRelationship],
  );
  const allowancesForTab = useMemo(
    () => (tab === 'own' ? pendingAllowances.filter((row) => (row.relationship || 'own') === 'own') : []),
    [pendingAllowances, tab],
  );

  function setQueue(nextQueue) {
    const next = new URLSearchParams(params);
    next.set('tab', tab);
    if (!nextQueue || nextQueue === 'all') next.delete('queue');
    else next.set('queue', nextQueue);
    setParams(next, { replace: true });
  }

  function setTab(next) {
    const nextParams = new URLSearchParams(params);
    nextParams.set('tab', next);
    if (next === 'supplied' && nextParams.get('queue') === 'allowances') nextParams.delete('queue');
    if (next === 'clients') nextParams.delete('queue');
    setParams(nextParams, { replace: true });
    setSelectedId('');
    setLedger(null);
    setSuppliedPreview(null);
  }

  async function loadList() {
    setError('');
    try {
      if (tab === 'clients') {
        if (!canClients) return;
        const data = await api.financeClients();
        const list = data.clients || [];
        setRows(list);
        setSelectedId((current) => (
          list.some((row) => String(row.id) === String(current))
            ? current
            : (list[0] ? String(list[0].id) : '')
        ));
        if (canCollect) {
          const invoices = await api.invoices();
          setOpenInvoices(
            (invoices.invoices || []).filter((row) => {
              const balance = Number(row.balance ?? (Number(row.total) - Number(row.paidTotal || 0)));
              return row.status === 'final' && balance > 0.001;
            }),
          );
        }
      } else {
        if (!canWorkers) return;
        const data = await api.financeWorkers({ relationship: tab, period });
        const list = data.workers || [];
        setRows(list);
        setSelectedId((current) => (
          list.some((row) => String(row.id) === String(current))
            ? current
            : (list[0] ? String(list[0].id) : '')
        ));
      }
      if (canPay && tab === 'own') {
        const runData = await api.payrollRuns();
        setRuns(runData.runs || []);
      }
      if ((tab === 'own' || tab === 'supplied') && canWorkers) {
        const [adv, exp, allw] = await Promise.all([
          api.advances().catch(() => ({ advances: [] })),
          api.expenses().catch(() => ({ expenses: [] })),
          tab === 'own'
            ? api.allowanceClaims({ status: 'requested' }).catch(() => ({ claims: [] }))
            : Promise.resolve({ claims: [] }),
        ]);
        setPendingAdvances((adv.advances || []).filter((row) => ['requested', 'supervisor_ok', 'hr_ok'].includes(row.status)));
        setPendingExpenses((exp.expenses || []).filter((row) => ['requested', 'submitted', 'manager_approved'].includes(row.status)));
        setPendingAllowances(allw.claims || []);
      } else {
        setPendingAdvances([]);
        setPendingExpenses([]);
        setPendingAllowances([]);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadLedger(id = selectedId) {
    if (!id) {
      setLedger(null);
      setClientJobOrders([]);
      return;
    }
    try {
      if (tab === 'clients') {
        setLedger(await api.clientLedger(id));
        const orders = await api.jobOrders({ clientId: id });
        setClientJobOrders(orders.orders || []);
      } else {
        setLedger(await api.workerLedger(id, period));
        setClientJobOrders([]);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  function downloadLedgerCsv() {
    if (!ledger?.entries?.length || !selected) {
      toast.error('No ledger lines to download.');
      return;
    }
    const header = ['Date', 'Type', 'Notes', 'Period', 'Amount', 'Paid', 'Remaining', 'Balance'];
    const lines = [
      header,
      ...ledger.entries.map((row) => {
        const amount = row.signedAmount != null && row.signedAmount !== ''
          ? row.signedAmount
          : (row.credit ? `+${row.credit}` : (row.debit ? `-${row.debit}` : ''));
        return [
          row.date ? String(row.date).slice(0, 10) : '',
          row.label || row.kind || '',
          row.note || '',
          row.period || '',
          amount,
          row.settledAmount || '0.00',
          row.remainingAmount || '',
          row.balance || '',
        ];
      }),
    ];
    const csv = lines.map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `egbe-ledger-${String(selected.name || selected.id).replace(/\s+/g, '-').toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function invoiceJobOrders(ids) {
    if (!selectedId || !canCollect) return;
    setBusy(true);
    setError('');
    try {
      const created = await api.invoiceFromJobOrders({
        clientId: Number(selectedId),
        jobOrderIds: ids,
        period,
      });
      toast.success(`Invoice ${created.number} billed to ledger.`);
      await loadLedger(selectedId);
      await loadList();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    loadList();
  }, [tab, period, user]);

  useEffect(() => {
    loadLedger(selectedId);
  }, [selectedId, tab, period]);

  useEffect(() => {
    if (tab !== 'supplied' || !canPay) return;
    api.suppliedPayPreview({ mode: suppliedMode, period: suppliedPeriod })
      .then(setSuppliedPreview)
      .catch(() => setSuppliedPreview(null));
  }, [tab, suppliedMode, suppliedPeriod, canPay]);

  if (tab !== 'clients' && !canWorkers) return <p className="page">You do not have access to this screen.</p>;
  if (tab === 'clients' && !canClients) return <p className="page">You do not have access to this screen.</p>;
  if (error && !rows.length && !ledger) return <p className="page banner banner-bad">{error}</p>;
  if (!rows.length && !error && tab !== 'clients') {
    // still loading first paint
  }

  async function createAdvance(event) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError('');
    try {
      await api.createAdvance({
        workerId: Number(selectedId),
        amount: advanceDraft.amount,
        note: advanceDraft.note,
        kind: advanceDraft.kind,
        markPaid: advanceDraft.markPaid,
      });
      toast.success(advanceDraft.markPaid ? 'Advance recorded and deducted on ledger.' : 'Advance saved.');
      setAdvanceDraft({ amount: '', note: '', kind: 'advance', markPaid: true });
      await loadList();
      await loadLedger(selectedId);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function generateOwnPayslip() {
    if (!canPay) return;
    setBusy(true);
    setError('');
    try {
      const created = await api.createPayrollRun({ period, runType: 'monthly' });
      await api.advancePayrollRun(created.run.id, { step: 'approve' });
      toast.success(`Payslips generated and locked for ${period}.`);
      const runData = await api.payrollRuns();
      setRuns(runData.runs || []);
      await loadList();
      if (selectedId) await loadLedger(selectedId);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  function ledgerPartyType() {
    return tab === 'clients' ? 'client' : 'worker';
  }

  async function settleLedgerEntry(row, payload) {
    const canSettle = tab === 'clients' ? canCollect : canPay;
    if (!canSettle || !selectedId) return;
    setMarkPaidBusyId(row.id);
    setError('');
    try {
      const result = await api.settleLedgerEntry(ledgerPartyType(), selectedId, row.id, {
        mode: payload.mode,
        amount: Number(payload.amount),
        note: payload.note,
        kind: row.kind,
        refType: row.refType,
        refId: row.refId,
      });
      if (result.ledger) {
        setLedger(result.ledger);
        setRows((current) => current.map((item) => (
          String(item.id) === String(selectedId)
            ? {
              ...item,
              balance: result.ledger.summary.balance,
              credits: result.ledger.summary.credits,
              debits: result.ledger.summary.debits,
            }
            : item
        )));
      } else await loadLedger(selectedId);
      toast.success(payload.mode === 'partial'
        ? `Paid AED ${result.paidAmount}. Remaining AED ${result.remainingAmount}.`
        : 'Marked fully paid.');
      loadList().catch(() => {});
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
      throw err;
    } finally {
      setMarkPaidBusyId(null);
    }
  }

  async function saveLedgerEntry(row, draft) {
    const canManage = tab === 'clients' ? canCollect : canPay;
    if (!canManage || !selectedId) return;
    setMarkPaidBusyId(row.id);
    setError('');
    try {
      const result = await api.updateLedgerEntry(ledgerPartyType(), selectedId, row.id, {
        amount: Number(draft.amount),
        direction: draft.direction,
        note: draft.note,
        period: draft.period,
        date: draft.date,
        settledAmount: draft.settledAmount,
        kind: row.kind,
        refType: row.refType,
        refId: row.refId,
      });
      if (result.ledger) {
        setLedger(result.ledger);
        setRows((current) => current.map((item) => (
          String(item.id) === String(selectedId)
            ? {
              ...item,
              balance: result.ledger.summary.balance,
              credits: result.ledger.summary.credits,
              debits: result.ledger.summary.debits,
            }
            : item
        )));
      } else await loadLedger(selectedId);
      toast.success('Ledger entry updated. Balance recalculated.');
      loadList().catch(() => {});
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
      throw err;
    } finally {
      setMarkPaidBusyId(null);
    }
  }

  async function deleteLedgerEntry(row) {
    const canManage = tab === 'clients' ? canCollect : canPay;
    if (!canManage || !selectedId) return;
    setMarkPaidBusyId(row.id);
    setError('');
    try {
      const result = await api.deleteLedgerEntry(ledgerPartyType(), selectedId, row.id);
      if (result.ledger) {
        setLedger(result.ledger);
        setRows((current) => current.map((item) => (
          String(item.id) === String(selectedId)
            ? {
              ...item,
              balance: result.ledger.summary.balance,
              credits: result.ledger.summary.credits,
              debits: result.ledger.summary.debits,
            }
            : item
        )));
      } else await loadLedger(selectedId);
      toast.success('Ledger entry deleted. Balance recalculated.');
      loadList().catch(() => {});
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
      throw err;
    } finally {
      setMarkPaidBusyId(null);
    }
  }

  async function markRunPaid(runId) {
    setBusy(true);
    setError('');
    try {
      await api.advancePayrollRun(runId, { step: 'paid' });
      toast.success('Salary marked paid.');
      const runData = await api.payrollRuns();
      setRuns(runData.runs || []);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function paySuppliedPeriod() {
    setBusy(true);
    setError('');
    try {
      const result = await api.suppliedPayPay({
        mode: suppliedMode,
        period: suppliedPeriod,
        lines: (suppliedPreview?.lines || []).map((line) => ({
          workerId: line.workerId,
          amount: line.amount || line.suggestedAmount,
        })),
      });
      toast.success(`Paid ${result.lines.length} supplied worker(s).`);
      setSuppliedPreview(await api.suppliedPayPreview({ mode: suppliedMode, period: suppliedPeriod }));
      await loadList();
      if (selectedId) await loadLedger(selectedId);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function recordClientReceipt(invoice, event) {
    event.preventDefault();
    const draft = receiptDraft[invoice.id] || {};
    setBusy(true);
    setError('');
    try {
      await api.payInvoice(invoice.id, {
        amount: draft.amount || invoice.balance,
        method: draft.method || 'transfer',
        chequeDate: draft.chequeDate || '',
        note: draft.note || 'Client payment received',
      });
      toast.success(`Recorded payment on ${invoice.number}.`);
      await loadList();
      if (selectedId) await loadLedger(selectedId);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  const lockedRuns = (runs || []).filter((run) => run.status === 'locked');
  const periodRun = (runs || []).find((run) => run.period === period && ['locked', 'paid', 'draft', 'hr_checked', 'finance_approved', 'director_approved'].includes(run.status));

  return (
    <ListShell
      eyebrow="Finance"
      title="Finance"
      lede="Own employees, supplied workers, and clients — ledgers first. Advances reduce the balance automatically."
      secondary={<Link className="button button-quiet" to="/hr/invoices">Invoices</Link>}
      tabs={TABS.filter((item) => {
        if (item.value === 'clients') return canClients;
        return canWorkers;
      })}
      tab={tab}
      onTab={setTab}
      toolbar={tab !== 'clients' ? (
        <label>Month
          <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </label>
      ) : null}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      {tab === 'clients' && !rows.length ? (
        <div className="empty-card">No clients yet.</div>
      ) : (
        <div className="finance-layout">
          <SectionCard title={tab === 'clients' ? 'Clients' : 'Workers'} lede="Select a row to open the ledger.">
            {!rows.length ? (
              <div className="empty-card">No {tab === 'own' ? 'own' : 'supplied'} workers yet.</div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      {tab === 'clients' ? <th>Open AR</th> : <th>Trade</th>}
                      {tab !== 'clients' ? <th>Monthly</th> : null}
                      <th>Balance</th>
                      <th title={tab === 'clients' ? 'Unpaid final invoices' : 'Advance/loan amounts still outstanding (requested, approved, or recovering)'}>
                        {tab === 'clients' ? 'Open invoices' : 'Advances open'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.id}
                        className={String(selectedId) === String(row.id) ? 'is-selected' : ''}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSelectedId(String(row.id))}
                      >
                        <td><strong>{row.name}</strong></td>
                        {tab === 'clients' ? <td>{row.openAr}</td> : <td>{row.trade || '—'}</td>}
                        {tab !== 'clients' ? <td>{row.basic || '—'}</td> : null}
                        <td><strong>{row.balance}</strong></td>
                        <td>{tab === 'clients' ? row.openInvoices : row.advancesOpen}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          <div className="stack">
            {selected && ledger ? (
              <SectionCard
                title={`${selected.name} · ledger`}
                lede={tab === 'clients'
                  ? 'Job order bills post as debit (−). Payment received posts as credit (+).'
                  : 'Basic salary and accepted shift pay add (+). Payments, advances and recoveries subtract (−). Advances open is cash still owed back (not yet fully recovered).'}
                actions={(
                  <button className="button button-quiet" type="button" onClick={downloadLedgerCsv}>
                    Download ledger
                  </button>
                )}
              >
                <LedgerSummary
                  summary={ledger.summary}
                  extra={tab === 'clients'
                    ? [{ key: 'ar', label: 'Open AR', value: selected.openAr }]
                    : [{
                      key: 'adv',
                      label: 'Advances open',
                      value: selected.advancesOpen || ledger.summary.pending,
                      hint: 'Outstanding advances/loans still to recover',
                    }]}
                />
                <LedgerTable
                  entries={ledger.entries}
                  summary={ledger.summary}
                  settleBusy={Boolean(markPaidBusyId)}
                  canManage={tab === 'clients' ? canCollect : canPay}
                  onSettle={(tab === 'clients' ? canCollect : canPay) ? settleLedgerEntry : undefined}
                  onSave={(tab === 'clients' ? canCollect : canPay) ? saveLedgerEntry : undefined}
                  onDelete={(tab === 'clients' ? canCollect : canPay) ? deleteLedgerEntry : undefined}
                />
              </SectionCard>
            ) : selectedId ? <PageSkeleton rows={4} /> : null}

            {tab === 'clients' && selectedId ? (
              <SectionCard
                title="Job orders"
                lede="Invoice posts the agreed bill as a ledger debit. Receipts credit the ledger."
                actions={canCollect ? (
                  <button
                    className="button"
                    type="button"
                    disabled={busy || !clientJobOrders.some((row) => (row.billingStatus || 'unbilled') === 'unbilled')}
                    onClick={() => invoiceJobOrders([])}
                  >
                    Invoice all unbilled
                  </button>
                ) : null}
              >
                {!clientJobOrders.length ? (
                  <div className="empty-card">No job orders for this client yet.</div>
                ) : (
                  <div className="table-wrap finance-jo-wrap">
                    <table className="finance-jo-table">
                      <thead>
                        <tr>
                          <th>Order</th>
                          <th>Supply</th>
                          <th>Bill</th>
                          <th>Status</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {clientJobOrders.map((row) => (
                          <tr key={row.id}>
                            <td>
                              <Link to={`/hr/job-orders/${row.id}`}><strong>{row.ref}</strong></Link>
                              <div className="hint">{row.trade || 'Any trade'}{row.contractId ? ` · ${row.contractReference || 'Contract'}` : ''}</div>
                            </td>
                            <td>
                              {row.headcount}/day × {row.dayCount || 1}d
                              <div className="hint">{row.workersSupplied || 0} supplied</div>
                            </td>
                            <td><strong>{row.clientBillAmount || '—'}</strong></td>
                            <td><span className={`pill${(row.billingStatus || 'unbilled') === 'unbilled' ? ' pill-warn' : ''}`}>{row.billingStatus || 'unbilled'}</span></td>
                            <td className="row-actions">
                              {canCollect && (row.billingStatus || 'unbilled') === 'unbilled' ? (
                                <button
                                  className="button button-quiet"
                                  type="button"
                                  disabled={busy}
                                  onClick={() => invoiceJobOrders([row.id])}
                                >
                                  Invoice
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            ) : null}

            {tab === 'own' && canPay ? (
              <SectionCard title="Payslip / WPS" lede="Generate locked payslips for the month, download WPS, then mark paid after bank transfer.">
                <div className="actions">
                  <button className="button" type="button" disabled={busy} onClick={generateOwnPayslip}>
                    {busy ? 'Working…' : `Generate payslip · ${period}`}
                  </button>
                  {periodRun?.status === 'locked' || periodRun?.status === 'paid' ? (
                    <a className="button button-quiet" href={api.payrollWpsUrl(periodRun.id)}>Download WPS</a>
                  ) : null}
                  {periodRun?.status === 'locked' ? (
                    <button className="button" type="button" disabled={busy} onClick={() => markRunPaid(periodRun.id)}>
                      Mark salary paid
                    </button>
                  ) : null}
                </div>
                {lockedRuns.length ? (
                  <div className="table-wrap" style={{ marginTop: '0.85rem' }}>
                    <table>
                      <thead><tr><th>Period</th><th>Status</th><th /></tr></thead>
                      <tbody>
                        {lockedRuns.map((run) => (
                          <tr key={run.id}>
                            <td>{run.period}</td>
                            <td><span className="pill pill-warn">locked</span></td>
                            <td className="row-actions">
                              <a className="button button-quiet" href={api.payrollWpsUrl(run.id)}>WPS</a>
                              <button className="button" type="button" disabled={busy} onClick={() => markRunPaid(run.id)}>Mark paid</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="hint">No locked runs waiting to mark paid.</p>}
              </SectionCard>
            ) : null}

            {tab === 'supplied' && canPay ? (
              <SectionCard title="Pay unpaid accepted shifts" lede="Settles shift pay on the ledger for the selected period.">
                <div className="filters">
                  <label>Mode
                    <select
                      value={suppliedMode}
                      onChange={(e) => {
                        const mode = e.target.value;
                        setSuppliedMode(mode);
                        if (mode === 'monthly') setSuppliedPeriod(monthNow());
                        else if (mode === 'weekly') setSuppliedPeriod(mondayOf(todayIso()));
                        else setSuppliedPeriod(todayIso());
                      }}
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                    </select>
                  </label>
                  <label>Period
                    <input
                      type={suppliedMode === 'monthly' ? 'month' : 'date'}
                      value={suppliedPeriod}
                      onChange={(e) => setSuppliedPeriod(e.target.value)}
                    />
                  </label>
                </div>
                {!suppliedPreview?.lines?.length ? (
                  <div className="empty-card">No unpaid accepted shifts in this period.</div>
                ) : (
                  <>
                    <div className="table-wrap">
                      <table>
                        <thead><tr><th>Worker</th><th>Shifts</th><th>Suggested</th></tr></thead>
                        <tbody>
                          {suppliedPreview.lines.map((line) => (
                            <tr key={line.workerId}>
                              <td>{line.workerName}</td>
                              <td>{line.shiftCount}</td>
                              <td>{line.suggestedAmount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="actions" style={{ marginTop: '0.75rem' }}>
                      <button className="button" type="button" disabled={busy} onClick={paySuppliedPeriod}>
                        {busy ? 'Paying…' : 'Pay period'}
                      </button>
                    </div>
                  </>
                )}
              </SectionCard>
            ) : null}

            {tab === 'clients' && canCollect ? (
              <SectionCard title="Record amount received" lede="Final invoices with an open balance.">
                {!openInvoices.length ? (
                  <div className="empty-card">
                    No open balances. <Link to="/hr/invoices">Create or finalise an invoice</Link> first.
                  </div>
                ) : (
                  <div className="stack">
                    {openInvoices
                      .filter((invoice) => !selectedId || String(invoice.clientId) === String(selectedId))
                      .map((invoice) => {
                        const draft = receiptDraft[invoice.id] || {
                          amount: invoice.balance,
                          method: 'transfer',
                          chequeDate: '',
                          note: '',
                        };
                        return (
                          <form key={invoice.id} className="panel form-card" onSubmit={(event) => recordClientReceipt(invoice, event)}>
                            <h3><Link to={`/hr/invoices/${invoice.id}`}>{invoice.number}</Link> · {invoice.clientName}</h3>
                            <p className="hint">Balance <strong>{invoice.balance}</strong> AED</p>
                            <div className="grid">
                              <label>Amount
                                <input
                                  required
                                  value={draft.amount}
                                  onChange={(e) => setReceiptDraft((prev) => ({ ...prev, [invoice.id]: { ...draft, amount: e.target.value } }))}
                                />
                              </label>
                              <label>Method
                                <select
                                  value={draft.method}
                                  onChange={(e) => setReceiptDraft((prev) => ({ ...prev, [invoice.id]: { ...draft, method: e.target.value } }))}
                                >
                                  <option value="transfer">Transfer</option>
                                  <option value="cheque">Cheque</option>
                                  <option value="cash">Cash</option>
                                </select>
                              </label>
                              <label>Note
                                <input
                                  value={draft.note}
                                  onChange={(e) => setReceiptDraft((prev) => ({ ...prev, [invoice.id]: { ...draft, note: e.target.value } }))}
                                />
                              </label>
                            </div>
                            <div className="form-actions">
                              <button className="button" type="submit" disabled={busy}>Save client payment</button>
                            </div>
                          </form>
                        );
                      })}
                  </div>
                )}
              </SectionCard>
            ) : null}
          </div>

          {tab !== 'clients' && canWorkers ? (
            <div className="finance-advance-row">
              <SectionCard
                title="Worker requests"
                lede={`${tab === 'supplied' ? 'Supplied' : 'Own'} workers’ advance, loan, and expense requests from the Pay portal.`}
              >
                <div className="filter-tabs finance-request-tabs">
                  {[
                    { id: 'all', label: `All (${advancesForTab.length + loansForTab.length + expensesForTab.length + allowancesForTab.length})` },
                    { id: 'advances', label: `Advance (${advancesForTab.length})` },
                    { id: 'loans', label: `Loan (${loansForTab.length})` },
                    { id: 'expenses', label: `Expenses (${expensesForTab.length})` },
                    ...(tab === 'own' ? [{ id: 'allowances', label: `Allowances (${allowancesForTab.length})` }] : []),
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`filter-tab${queueFilter === item.id ? ' is-on' : ''}`}
                      onClick={() => setQueue(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {(queueFilter === 'all' || queueFilter === 'advances') ? (
                  <div className="table-wrap" style={{ marginBottom: '1rem' }}>
                    <h3>Advances</h3>
                    {advancesForTab.length ? (
                      <table>
                        <thead><tr><th>Worker</th><th>Amount</th><th>Status</th><th /></tr></thead>
                        <tbody>
                          {advancesForTab.map((row) => (
                            <tr key={row.id}>
                              <td>{row.workerName}</td>
                              <td>{row.amount}</td>
                              <td><span className="pill">{row.status}</span></td>
                              <td className="row-actions">
                                {row.status === 'requested' ? (
                                  <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                    try {
                                      await api.decideAdvance(row.id, { status: 'hr_ok' });
                                      toast.success('Marked HR OK');
                                      loadList();
                                    } catch (err) { toast.error(err.message); }
                                  }}>HR OK</button>
                                ) : null}
                                <button className="button" type="button" disabled={busy} onClick={async () => {
                                  try {
                                    await api.decideAdvance(row.id, { status: 'finance_paid' });
                                    toast.success('Marked paid — ledger updated');
                                    window.dispatchEvent(new Event('egbe-queues'));
                                    await loadList();
                                    if (selectedId) await loadLedger(selectedId);
                                  } catch (err) { toast.error(err.message); }
                                }}>Mark paid</button>
                                {row.status === 'requested' ? (
                                  <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                    const reason = window.prompt('Reason') || '';
                                    if (!reason) return;
                                    try {
                                      await api.decideAdvance(row.id, { status: 'refused', reason });
                                      toast.success('Refused');
                                      loadList();
                                    } catch (err) { toast.error(err.message); }
                                  }}>Refuse</button>
                                ) : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : <p className="hint">No advance requests waiting.</p>}
                  </div>
                ) : null}

                {(queueFilter === 'all' || queueFilter === 'loans') ? (
                  <div className="table-wrap" style={{ marginBottom: '1rem' }}>
                    <h3>Loans</h3>
                    {loansForTab.length ? (
                      <table>
                        <thead><tr><th>Worker</th><th>Amount</th><th>Status</th><th /></tr></thead>
                        <tbody>
                          {loansForTab.map((row) => (
                            <tr key={row.id}>
                              <td>{row.workerName}</td>
                              <td>{row.amount}</td>
                              <td><span className="pill">{row.status}</span></td>
                              <td className="row-actions">
                                {row.status === 'requested' ? (
                                  <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                    try {
                                      await api.decideAdvance(row.id, { status: 'hr_ok' });
                                      toast.success('Marked HR OK');
                                      loadList();
                                    } catch (err) { toast.error(err.message); }
                                  }}>HR OK</button>
                                ) : null}
                                <button className="button" type="button" disabled={busy} onClick={async () => {
                                  try {
                                    await api.decideAdvance(row.id, { status: 'finance_paid' });
                                    toast.success('Marked paid — ledger updated');
                                    window.dispatchEvent(new Event('egbe-queues'));
                                    await loadList();
                                    if (selectedId) await loadLedger(selectedId);
                                  } catch (err) { toast.error(err.message); }
                                }}>Mark paid</button>
                                {row.status === 'requested' ? (
                                  <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                    const reason = window.prompt('Reason') || '';
                                    if (!reason) return;
                                    try {
                                      await api.decideAdvance(row.id, { status: 'refused', reason });
                                      toast.success('Refused');
                                      loadList();
                                    } catch (err) { toast.error(err.message); }
                                  }}>Refuse</button>
                                ) : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : <p className="hint">No loan requests waiting.</p>}
                  </div>
                ) : null}

                {(queueFilter === 'all' || queueFilter === 'expenses') ? (
                  <div className="table-wrap" style={{ marginBottom: '1rem' }}>
                    <h3>Expenses</h3>
                    {expensesForTab.length ? (
                      <table>
                        <thead><tr><th>Worker</th><th>Amount</th><th>Note</th><th>Proof</th><th /></tr></thead>
                        <tbody>
                          {expensesForTab.map((row) => (
                            <tr key={row.id}>
                              <td>{row.workerName}</td>
                              <td>{row.amount}</td>
                              <td>{row.note || '—'}</td>
                              <td>
                                {row.hasReceipt || row.receiptName
                                  ? <a className="button button-quiet" href={api.expenseReceiptUrl(row.id)}>Download</a>
                                  : '—'}
                              </td>
                              <td className="row-actions">
                                <button className="button" type="button" disabled={busy} onClick={async () => {
                                  try {
                                    await api.decideExpense(row.id, { status: 'paid' });
                                    toast.success('Expense paid');
                                    window.dispatchEvent(new Event('egbe-queues'));
                                    await loadList();
                                    if (selectedId) await loadLedger(selectedId);
                                  } catch (err) { toast.error(err.message); }
                                }}>Pay</button>
                                <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                  const reason = window.prompt('Reason') || '';
                                  if (!reason) return;
                                  try {
                                    await api.decideExpense(row.id, { status: 'refused', reason });
                                    toast.success('Refused');
                                    loadList();
                                  } catch (err) { toast.error(err.message); }
                                }}>Refuse</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : <p className="hint">No expense claims waiting.</p>}
                  </div>
                ) : null}

                {tab === 'own' && (queueFilter === 'all' || queueFilter === 'allowances') ? (
                  <div className="table-wrap">
                    <h3>Allowances</h3>
                    {allowancesForTab.length ? (
                      <table>
                        <thead><tr><th>Worker</th><th>Type</th><th>Period</th><th>Amount</th><th>Proof</th><th /></tr></thead>
                        <tbody>
                          {allowancesForTab.map((row) => (
                            <tr key={row.id}>
                              <td>{row.workerName}</td>
                              <td>{row.kind}</td>
                              <td>{row.period}</td>
                              <td>{row.amount}</td>
                              <td>
                                {row.hasProof
                                  ? <a className="button button-quiet" href={api.allowanceClaimProofUrl(row.id)}>Download</a>
                                  : '—'}
                              </td>
                              <td className="row-actions">
                                <button className="button" type="button" disabled={busy} onClick={async () => {
                                  try {
                                    await api.decideAllowanceClaim(row.id, { status: 'approved' });
                                    toast.success('Allowance approved — credited to ledger');
                                    window.dispatchEvent(new Event('egbe-queues'));
                                    loadList();
                                  } catch (err) { toast.error(err.message); }
                                }}>Approve</button>
                                <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                  const reason = window.prompt('Reason') || '';
                                  if (!reason) return;
                                  try {
                                    await api.decideAllowanceClaim(row.id, { status: 'refused', reason });
                                    toast.success('Refused');
                                    loadList();
                                  } catch (err) { toast.error(err.message); }
                                }}>Refuse</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : <p className="hint">No allowance claims waiting.</p>}
                  </div>
                ) : null}
              </SectionCard>

              {selectedId ? (
                <SectionCard title="Record advance" lede="When marked paid, the amount is debited on the ledger immediately.">
                  <form className="grid" onSubmit={createAdvance}>
                    <label>Type
                      <select value={advanceDraft.kind} onChange={(e) => setAdvanceDraft({ ...advanceDraft, kind: e.target.value })}>
                        <option value="advance">Advance</option>
                        <option value="loan">Loan</option>
                      </select>
                    </label>
                    <label>Amount
                      <input required value={advanceDraft.amount} onChange={(e) => setAdvanceDraft({ ...advanceDraft, amount: e.target.value })} />
                    </label>
                    <label>Note
                      <input value={advanceDraft.note} onChange={(e) => setAdvanceDraft({ ...advanceDraft, note: e.target.value })} />
                    </label>
                    <label className="check-row">
                      <input
                        type="checkbox"
                        checked={advanceDraft.markPaid}
                        onChange={(e) => setAdvanceDraft({ ...advanceDraft, markPaid: e.target.checked })}
                      />
                      Mark paid now (debit ledger)
                    </label>
                    <div className="actions">
                      <button className="button" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save advance'}</button>
                    </div>
                  </form>
                </SectionCard>
              ) : (
                <SectionCard title="Record advance" lede="Select a worker to record an advance or loan.">
                  <p className="hint">Choose a worker from the list first.</p>
                </SectionCard>
              )}
            </div>
          ) : null}
        </div>
      )}
    </ListShell>
  );
}
