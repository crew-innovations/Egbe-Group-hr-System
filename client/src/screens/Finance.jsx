import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { LedgerSummary, LedgerTable } from '../components/LedgerTable';
import { useToast } from '../toast';
import { PdfPreviewModal } from './PdfPreviewModal';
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
  { value: 'own', labelKey: 'nav.financeOwn' },
  { value: 'supplied', labelKey: 'nav.financeSupplied' },
  { value: 'clients', labelKey: 'nav.financeClients' },
];

const TAB_META = {
  own: {
    titleKey: 'nav.financeOwn',
    ledeKey: 'finance.ledeOwn',
  },
  supplied: {
    titleKey: 'nav.financeSupplied',
    ledeKey: 'finance.ledeSupplied',
  },
  clients: {
    titleKey: 'nav.financeClients',
    ledeKey: 'finance.ledeClients',
  },
};

export function Finance({ forcedTab } = {}) {
  const { t } = useT();
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((item) => item.value === forcedTab)
    ? forcedTab
    : (TABS.some((item) => item.value === params.get('tab')) ? params.get('tab') : 'own');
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
  const [pdfPreview, setPdfPreview] = useState(null);
  const [partySearch, setPartySearch] = useState('');
  const [panel, setPanel] = useState('ledger');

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

  const filteredRows = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => (
      String(row.name || '').toLowerCase().includes(q)
      || String(row.trade || '').toLowerCase().includes(q)
    ));
  }, [rows, partySearch]);

  const panelTabs = useMemo(() => {
    if (tab === 'clients') {
      return [
        { id: 'ledger', label: t('Ledger') },
        { id: 'jobs', label: t('Job orders') },
        { id: 'receipts', label: t('Receipts') },
      ];
    }
    if (tab === 'supplied') {
      return [
        { id: 'ledger', label: t('Ledger') },
        { id: 'pay', label: t('Shift pay') },
        { id: 'queue', label: t('Approvals') },
      ];
    }
    return [
      { id: 'ledger', label: t('Ledger') },
      { id: 'payroll', label: t('Payslips') },
      { id: 'queue', label: t('Approvals') },
    ];
  }, [tab]);

  useEffect(() => {
    setPanel('ledger');
    setPartySearch('');
  }, [tab]);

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

  async function generateSelectedPayslipPdf() {
    if (!canPay || !selectedId) {
      toast.error(t('Select a worker first.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const draft = await api.payslipPrefill({ workerId: selectedId, period });
      const saved = await api.generatePayslip({ ...draft, issue: true });
      toast.success(t('Payslip PDF ready for {name}.', { name: saved.workerName || selected?.name || t('selected worker') }));
      setPdfPreview({
        title: `Payslip · ${saved.period}`,
        src: api.payslipPdfUrl(saved.id),
        downloadHref: api.payslipPdfUrl(saved.id, { download: true }),
      });
      await loadList();
      if (selectedId) await loadLedger(selectedId);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function generateAllPayslips() {
    if (!canPay) return;
    setBusy(true);
    setError('');
    try {
      const created = await api.createPayrollRun({ period, runType: 'monthly' });
      await api.advancePayrollRun(created.run.id, { step: 'approve' });
      toast.success(`Payslips generated and locked for all employees · ${period}.`);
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
        chequeDate: draft.chequeDate || draft.pdcDueDate || '',
        note: draft.note || 'Client payment received',
        reference: draft.reference || '',
        pdcChequeNo: draft.pdcChequeNo || '',
        pdcBank: draft.pdcBank || '',
        pdcDueDate: draft.pdcDueDate || '',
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

  const meta = TAB_META[tab] || TAB_META.own;

  return (
    <ListShell
      eyebrow={t('common.finance')}
      title={t(meta.titleKey || 'finance.title')}
      lede={t(meta.ledeKey || 'finance.lede')}
      secondary={(
        <>
          {tab === 'own' ? <Link className="button button-quiet" to="/hr/payslips">{t('nav.payslips')}</Link> : null}
          {tab === 'clients' ? <Link className="button button-quiet" to="/hr/invoices">{t('nav.invoices')}</Link> : null}
          {tab === 'clients' && canCollect ? (
            <button
              className="button button-quiet"
              type="button"
              onClick={async () => {
                try {
                  const data = await api.financeAgedDebtors();
                  const total = Object.values(data.buckets || {}).reduce((sum, list) => sum + (list?.length || 0), 0);
                  toast.success(total
                    ? `Aged debtors: ${total} open invoice(s) across age buckets.`
                    : 'No aged debtor balances.');
                } catch (err) {
                  toast.error(err.message);
                }
              }}
            >
              Aged debtors
            </button>
          ) : null}
          {tab === 'clients' && canCollect ? (
            <button
              className="button button-quiet"
              type="button"
              onClick={async () => {
                try {
                  const data = await api.contractRenewalReminders();
                  toast.success(`Queued ${data.sent || 0} renewal reminder(s).`);
                } catch (err) {
                  toast.error(err.message);
                }
              }}
            >
              Renewal reminders
            </button>
          ) : null}
          {!forcedTab ? null : (
            <>
              {tab !== 'own' && canWorkers ? <Link className="button button-quiet" to="/hr/finance/own">{t('Own')}</Link> : null}
              {tab !== 'supplied' && canWorkers ? <Link className="button button-quiet" to="/hr/finance/supplied">{t('Supplied')}</Link> : null}
              {tab !== 'clients' && canClients ? <Link className="button button-quiet" to="/hr/finance/clients">{t('Clients')}</Link> : null}
            </>
          )}
        </>
      )}
      tabs={forcedTab ? undefined : TABS.filter((item) => {
        if (item.value === 'clients') return canClients;
        return canWorkers;
      }).map((item) => ({ ...item, label: t(item.labelKey) }))}
      tab={forcedTab ? undefined : tab}
      onTab={forcedTab ? undefined : setTab}
      toolbar={(
        <>
          {tab !== 'clients' ? (
            <label>Month
              <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
            </label>
          ) : null}
          <label className="finance-search">
            Search {tab === 'clients' ? 'client' : 'worker'}
            <input
              value={partySearch}
              placeholder={t('Name…')}
              onChange={(e) => setPartySearch(e.target.value)}
            />
          </label>
        </>
      )}
      stats={[
        { key: 'parties', label: tab === 'clients' ? t('Clients') : t('Workers'), value: filteredRows.length, tone: 'green', icon: 'P' },
        {
          key: 'balance',
          label: selected ? t('Selected balance') : t('Pick a row'),
          value: selected?.balance ?? '—',
          tone: 'gold',
          icon: 'B',
        },
        {
          key: 'open',
          label: tab === 'clients' ? t('Open invoices') : t('Advances open'),
          value: selected
            ? (tab === 'clients' ? selected.openInvoices : selected.advancesOpen)
            : '—',
          tone: 'warn',
          icon: '!',
        },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      {tab === 'clients' && !rows.length ? (
        <div className="empty-card">{t('No clients yet.')}</div>
      ) : (
        <div className="finance-layout finance-workspace">
          <SectionCard
            title={tab === 'clients' ? t('Clients') : t('People')}
            lede={t('Tap a card to open their workspace.')}
          >
            {!rows.length ? (
              <div className="empty-card">{tab === 'own' ? t('No own workers yet.') : t('No supplied workers yet.')}</div>
            ) : !filteredRows.length ? (
              <div className="empty-card">{t('No matches for “{q}”.', { q: partySearch })}</div>
            ) : (
              <div className="finance-party-list">
                {filteredRows.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    className={`finance-party-card${String(selectedId) === String(row.id) ? ' is-selected' : ''}`}
                    onClick={() => {
                      setSelectedId(String(row.id));
                      setPanel('ledger');
                    }}
                  >
                    <div className="finance-party-main">
                      <strong>{row.name}</strong>
                      <span className="hint">
                        {tab === 'clients'
                          ? `AR ${row.openAr || '0.00'} · ${row.openInvoices || 0} open`
                          : `${row.trade || 'Worker'} · basic ${row.basic || '—'}`}
                      </span>
                    </div>
                    <div className="finance-party-balance">
                      <span>{t('Balance')}</span>
                      <strong>{row.balance}</strong>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </SectionCard>

          <div className="stack finance-workspace-main">
            {selected ? (
              <div className="finance-focus-bar">
                <div>
                  <p className="eyebrow">{tab === 'clients' ? 'Client' : 'Worker'}</p>
                  <h2>{selected.name}</h2>
                  <p className="hint">
                    Balance <strong>{selected.balance}</strong>
                    {tab === 'clients'
                      ? ` · AR ${selected.openAr || '0.00'}`
                      : ` · Advances open ${selected.advancesOpen || '0.00'}`}
                  </p>
                </div>
                <div className="filter-tabs finance-panel-tabs">
                  {panelTabs.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`filter-tab${panel === item.id ? ' is-on' : ''}`}
                      onClick={() => setPanel(item.id)}
                    >
                      {t(item.label)}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="empty-card">Select someone on the left to open their ledger and actions.</div>
            )}

            {selected && panel === 'ledger' ? (
              ledger ? (
                <SectionCard
                  title={t('Ledger')}
                  lede={tab === 'clients'
                    ? 'Bills debit (−). Payments credit (+).'
                    : 'Pay credits (+). Payments, advances and recoveries debit (−).'}
                  actions={(
                    <button className="button button-quiet" type="button" onClick={downloadLedgerCsv}>
                      {t('Download CSV')}
                    </button>
                  )}
                >
                  <LedgerSummary
                    summary={ledger.summary}
                    extra={tab === 'clients'
                      ? [{ key: 'ar', label: t('Open AR'), value: selected.openAr }]
                      : [{
                        key: 'adv',
                        label: t('Advances open'),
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
              ) : <PageSkeleton rows={4} />
            ) : null}

            {tab === 'clients' && selectedId && panel === 'jobs' ? (
              <SectionCard
                title={t('Job orders')}
                lede={t('Invoice posts the agreed bill as a ledger debit. Receipts credit the ledger.')}
                actions={canCollect ? (
                  <button
                    className="button"
                    type="button"
                    disabled={busy || !clientJobOrders.some((row) => (row.billingStatus || 'unbilled') === 'unbilled')}
                    onClick={() => invoiceJobOrders([])}
                  >
                    {t('Invoice all unbilled')}
                  </button>
                ) : null}
              >
                {!clientJobOrders.length ? (
                  <div className="empty-card">{t('No job orders for this client yet.')}</div>
                ) : (
                  <div className="table-wrap finance-jo-wrap">
                    <table className="finance-jo-table">
                      <thead>
                        <tr>
                          <th>{t('Order')}</th>
                          <th>{t('Supply')}</th>
                          <th>{t('Bill')}</th>
                          <th>{t('Status')}</th>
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
                                  {t('Invoice')}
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

            {tab === 'own' && canPay && panel === 'payroll' ? (
              <SectionCard title={t('Payslip / WPS')} lede={t('Generate a PDF for the selected employee, or run payroll for everyone. WPS and mark-paid stay on the full run.')}>
                <div className="actions">
                  <button className="button" type="button" disabled={busy || !selectedId} onClick={generateSelectedPayslipPdf}>
                    {busy ? t('Working…') : t('Generate PDF · {name}', { name: selected?.name || t('selected worker') })}
                  </button>
                  <button className="button button-quiet" type="button" disabled={busy} onClick={generateAllPayslips}>
                    {busy ? t('Working…') : t('Generate all · {period}', { period })}
                  </button>
                  {periodRun?.status === 'locked' || periodRun?.status === 'paid' ? (
                    <a className="button button-quiet" href={api.payrollWpsUrl(periodRun.id)}>{t('Download WPS')}</a>
                  ) : null}
                  {periodRun?.status === 'locked' ? (
                    <button className="button" type="button" disabled={busy} onClick={() => markRunPaid(periodRun.id)}>
                      {t('Mark salary paid')}
                    </button>
                  ) : null}
                </div>
                {lockedRuns.length ? (
                  <div className="table-wrap" style={{ marginTop: '0.85rem' }}>
                    <table>
                      <thead><tr><th>{t('Period')}</th><th>{t('Status')}</th><th /></tr></thead>
                      <tbody>
                        {lockedRuns.map((run) => (
                          <tr key={run.id}>
                            <td>{run.period}</td>
                            <td><span className="pill pill-warn">locked</span></td>
                            <td className="row-actions">
                              <a className="button button-quiet" href={api.payrollWpsUrl(run.id)}>{t('WPS')}</a>
                              <button className="button" type="button" disabled={busy} onClick={() => markRunPaid(run.id)}>{t('Mark paid')}</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="hint">No locked runs waiting to mark paid.</p>}
              </SectionCard>
            ) : null}

            {tab === 'supplied' && canPay && panel === 'pay' ? (
              <SectionCard title={t('Pay unpaid accepted shifts')} lede={t('Settles shift pay on the ledger for the selected period.')}>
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
                      <option value="daily">{t('Daily')}</option>
                      <option value="weekly">{t('Weekly')}</option>
                      <option value="monthly">{t('Monthly')}</option>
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
                        <thead><tr><th>{t('Worker')}</th><th>{t('Shifts')}</th><th>{t('Suggested')}</th></tr></thead>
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

            {tab === 'clients' && canCollect && panel === 'receipts' ? (
              <SectionCard title={t('Record amount received')} lede={t('Final invoices with an open balance.')}>
                {!openInvoices.length ? (
                  <div className="empty-card">
                    No open balances. <Link to="/hr/invoices">{t('Create or finalise an invoice')}</Link> first.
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
                          pdcChequeNo: '',
                          pdcBank: '',
                          pdcDueDate: '',
                          reference: '',
                        };
                        return (
                          <form key={invoice.id} className="panel form-card" onSubmit={(event) => recordClientReceipt(invoice, event)}>
                            <h3><Link to={`/hr/invoices/${invoice.id}`}>{invoice.number}</Link> · {invoice.clientName}</h3>
                            <p className="hint">{t('Balance')}<strong>{invoice.balance}</strong> AED</p>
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
                                  <option value="transfer">{t('Transfer')}</option>
                                  <option value="cheque">{t('Cheque')}</option>
                                  <option value="pdc">{t('PDC')}</option>
                                  <option value="cash">{t('Cash')}</option>
                                </select>
                              </label>
                              <label>Reference
                                <input
                                  value={draft.reference}
                                  onChange={(e) => setReceiptDraft((prev) => ({ ...prev, [invoice.id]: { ...draft, reference: e.target.value } }))}
                                />
                              </label>
                              {draft.method === 'pdc' || draft.method === 'cheque' ? (
                                <>
                                  <label>Cheque no
                                    <input
                                      value={draft.pdcChequeNo}
                                      onChange={(e) => setReceiptDraft((prev) => ({ ...prev, [invoice.id]: { ...draft, pdcChequeNo: e.target.value } }))}
                                    />
                                  </label>
                                  <label>Bank
                                    <input
                                      value={draft.pdcBank}
                                      onChange={(e) => setReceiptDraft((prev) => ({ ...prev, [invoice.id]: { ...draft, pdcBank: e.target.value } }))}
                                    />
                                  </label>
                                  <label>Due date
                                    <input
                                      type="date"
                                      value={draft.pdcDueDate || draft.chequeDate}
                                      onChange={(e) => setReceiptDraft((prev) => ({
                                        ...prev,
                                        [invoice.id]: { ...draft, pdcDueDate: e.target.value, chequeDate: e.target.value },
                                      }))}
                                    />
                                  </label>
                                </>
                              ) : null}
                              <label>Note
                                <input
                                  value={draft.note}
                                  onChange={(e) => setReceiptDraft((prev) => ({ ...prev, [invoice.id]: { ...draft, note: e.target.value } }))}
                                />
                              </label>
                            </div>
                            <div className="form-actions">
                              <button className="button" type="submit" disabled={busy}>{t('Save client payment')}</button>
                            </div>
                          </form>
                        );
                      })}
                  </div>
                )}
              </SectionCard>
            ) : null}

            {tab !== 'clients' && canWorkers && panel === 'queue' ? (
            <div className="finance-advance-row">
              <SectionCard
                title={t('Worker requests')}
                lede={tab === 'supplied'
                  ? t('Supplied workers’ advance, loan, and expense requests from the Pay portal.')
                  : t('Own workers’ advance, loan, and expense requests from the Pay portal.')}
              >
                <div className="filter-tabs finance-request-tabs">
                  {[
                    { id: 'all', label: t('All ({n})', { n: advancesForTab.length + loansForTab.length + expensesForTab.length + allowancesForTab.length }) },
                    { id: 'advances', label: t('Advance ({n})', { n: advancesForTab.length }) },
                    { id: 'loans', label: t('Loan ({n})', { n: loansForTab.length }) },
                    { id: 'expenses', label: t('Expenses ({n})', { n: expensesForTab.length }) },
                    ...(tab === 'own' ? [{ id: 'allowances', label: t('Allowances ({n})', { n: allowancesForTab.length }) }] : []),
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`filter-tab${queueFilter === item.id ? ' is-on' : ''}`}
                      onClick={() => setQueue(item.id)}
                    >
                      {t(item.label)}
                    </button>
                  ))}
                </div>

                {(queueFilter === 'all' || queueFilter === 'advances') ? (
                  <div className="table-wrap" style={{ marginBottom: '1rem' }}>
                    <h3>{t('Advances')}</h3>
                    {advancesForTab.length ? (
                      <table>
                        <thead><tr><th>{t('Worker')}</th><th>{t('Amount')}</th><th>{t('Status')}</th><th /></tr></thead>
                        <tbody>
                          {advancesForTab.map((row) => (
                            <tr key={row.id}>
                              <td>{row.workerName}</td>
                              <td>{row.amount}</td>
                              <td><span className="pill">{statusLabel(t, row.status)}</span></td>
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
                                }}>{t('Mark paid')}</button>
                                {row.status === 'requested' ? (
                                  <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                    const reason = window.prompt('Reason') || '';
                                    if (!reason) return;
                                    try {
                                      await api.decideAdvance(row.id, { status: 'refused', reason });
                                      toast.success('Refused');
                                      loadList();
                                    } catch (err) { toast.error(err.message); }
                                  }}>{t('Refuse')}</button>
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
                    <h3>{t('Loans')}</h3>
                    {loansForTab.length ? (
                      <table>
                        <thead><tr><th>{t('Worker')}</th><th>{t('Amount')}</th><th>{t('Status')}</th><th /></tr></thead>
                        <tbody>
                          {loansForTab.map((row) => (
                            <tr key={row.id}>
                              <td>{row.workerName}</td>
                              <td>{row.amount}</td>
                              <td><span className="pill">{statusLabel(t, row.status)}</span></td>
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
                                }}>{t('Mark paid')}</button>
                                {row.status === 'requested' ? (
                                  <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                    const reason = window.prompt('Reason') || '';
                                    if (!reason) return;
                                    try {
                                      await api.decideAdvance(row.id, { status: 'refused', reason });
                                      toast.success('Refused');
                                      loadList();
                                    } catch (err) { toast.error(err.message); }
                                  }}>{t('Refuse')}</button>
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
                    <h3>{t('Expenses')}</h3>
                    {expensesForTab.length ? (
                      <table>
                        <thead><tr><th>{t('Worker')}</th><th>{t('Amount')}</th><th>{t('Note')}</th><th>{t('Proof')}</th><th /></tr></thead>
                        <tbody>
                          {expensesForTab.map((row) => (
                            <tr key={row.id}>
                              <td>{row.workerName}</td>
                              <td>{row.amount}</td>
                              <td>{row.note || '—'}</td>
                              <td>
                                {row.hasReceipt || row.receiptName
                                  ? <a className="button button-quiet" href={api.expenseReceiptUrl(row.id)}>{t('Download')}</a>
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
                                }}>{t('Pay')}</button>
                                <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                  const reason = window.prompt('Reason') || '';
                                  if (!reason) return;
                                  try {
                                    await api.decideExpense(row.id, { status: 'refused', reason });
                                    toast.success('Refused');
                                    loadList();
                                  } catch (err) { toast.error(err.message); }
                                }}>{t('Refuse')}</button>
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
                    <h3>{t('Allowances')}</h3>
                    {allowancesForTab.length ? (
                      <table>
                        <thead><tr><th>{t('Worker')}</th><th>{t('Type')}</th><th>{t('Period')}</th><th>{t('Amount')}</th><th>{t('Proof')}</th><th /></tr></thead>
                        <tbody>
                          {allowancesForTab.map((row) => (
                            <tr key={row.id}>
                              <td>{row.workerName}</td>
                              <td>{row.kind}</td>
                              <td>{row.period}</td>
                              <td>{row.amount}</td>
                              <td>
                                {row.hasProof
                                  ? <a className="button button-quiet" href={api.allowanceClaimProofUrl(row.id)}>{t('Download')}</a>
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
                                }}>{t('Approve')}</button>
                                <button className="button button-quiet" type="button" disabled={busy} onClick={async () => {
                                  const reason = window.prompt('Reason') || '';
                                  if (!reason) return;
                                  try {
                                    await api.decideAllowanceClaim(row.id, { status: 'refused', reason });
                                    toast.success('Refused');
                                    loadList();
                                  } catch (err) { toast.error(err.message); }
                                }}>{t('Refuse')}</button>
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
                <SectionCard title={t('Record advance')} lede={t('When marked paid, the amount is debited on the ledger immediately.')}>
                  <form className="grid" onSubmit={createAdvance}>
                    <label>Type
                      <select value={advanceDraft.kind} onChange={(e) => setAdvanceDraft({ ...advanceDraft, kind: e.target.value })}>
                        <option value="advance">{t('Advance')}</option>
                        <option value="loan">{t('Loan')}</option>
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
                <SectionCard title={t('Record advance')} lede={t('Select a worker to record an advance or loan.')}>
                  <p className="hint">Choose a worker from the list first.</p>
                </SectionCard>
              )}
            </div>
            ) : null}
          </div>
        </div>
      )}
      <PdfPreviewModal
        title={pdfPreview?.title || 'Payslip'}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </ListShell>
  );
}
