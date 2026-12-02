import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { ListShell, StatCard } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';

export function Accounts() {
  const { user } = useAuth();
  const [tab, setTab] = useState('clients');
  const [summary, setSummary] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user.caps.clientRead && !user.caps.workerEditPay) return;
    api.accountsSummary().then(setSummary).catch((err) => setError(err.message));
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
      : [
        ['Worker', 'Relationship', 'Paid net', 'Advances', 'Deductions', 'Current placements'],
        ...summary.workers.map((row) => [
          row.name, row.relationship, row.paidNet, row.advancesOpen, row.deductionsActive, row.currentPlacements,
        ]),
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

  return (
    <ListShell
      eyebrow="Finance"
      title="Accounts"
      lede="Money in and out for supply — billed, received, open AR, worker pay and advances. Not a company general ledger."
      secondary={<button className="button button-quiet" type="button" onClick={exportCsv}>Export</button>}
      primary={<Link className="button" to="/hr/money">Open money queues</Link>}
      stats={[
        { key: 'billed', label: 'Billed', value: totals.billed, hint: 'Final invoices', tone: 'green', icon: 'B' },
        { key: 'received', label: 'Received', value: totals.received, hint: 'Paid on invoices', tone: 'gold', icon: 'R' },
        {
          key: 'ar',
          label: 'To collect',
          value: totals.openAr,
          hint: 'Open AR',
          to: '/hr/invoices',
          tone: Number(totals.openAr) > 0 ? 'warn' : 'green',
          icon: 'C',
        },
        {
          key: 'adv',
          label: 'Advances open',
          value: totals.advancesOpen,
          hint: moneyWaiting ? `${moneyWaiting} waiting in queues` : 'Outstanding advances',
          to: '/hr/money',
          tone: moneyWaiting ? 'bad' : 'green',
          icon: 'A',
        },
      ]}
      tabs={[
        { value: 'clients', label: 'By client', count: summary.clients.length },
        { value: 'workers', label: 'By worker', count: summary.workers.length },
      ]}
      tab={tab}
      onTab={(value) => { setTab(value); setDetail(null); }}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}

      <div className="hub-links">
        <Link className="hub-link" to="/hr/money">
          <strong>Money queues</strong>
          <span>Advances, expenses, deductions · {moneyWaiting} waiting</span>
        </Link>
        <Link className="hub-link" to="/hr/invoices">
          <strong>Invoices</strong>
          <span>Client billing and collections</span>
        </Link>
        {user.caps.workerEditPay ? (
          <Link className="hub-link" to="/hr/payroll">
            <strong>Payroll</strong>
            <span>Profile pay, runs, balances</span>
          </Link>
        ) : null}
        <Link className="hub-link" to="/hr/reports">
          <strong>Reports</strong>
          <span>Attendance CSV exports</span>
        </Link>
      </div>

      <SectionCard title="Revenue vs pay cost" lede="Last 12 months — billed invoices vs payslip net.">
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

      {tab === 'clients' ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Client</th><th>Supplied now</th><th>Locked hours</th><th>Billed</th><th>Paid</th><th>Open AR</th><th />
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
                    }}>Statement</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Worker</th><th>Type</th><th>Paid net</th><th>Advances open</th><th>Deductions</th><th>Placements</th><th>Still to watch</th><th />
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
                      ? <span className="pill pill-warn">Advance open</span>
                      : <span className="pill">Clear</span>}
                  </td>
                  <td>
                    <button className="button button-quiet" type="button" onClick={async () => {
                      try {
                        setDetail(await api.accountsWorker(row.id));
                      } catch (err) {
                        setError(err.message);
                      }
                    }}>Statement</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail?.client ? (
        <SectionCard title={`${detail.client.legalName} · supply & invoices`}>
          <h3>Placements</h3>
          <ul className="plain">
            {detail.placements.map((row) => (
              <li key={row.id}>{row.workerName} · {row.siteName || '—'} · {row.status}</li>
            ))}
          </ul>
          <h3>Invoices</h3>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Number</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead>
              <tbody>
                {detail.invoices.map((row) => (
                  <tr key={row.id}>
                    <td><Link to={`/hr/invoices/${row.id}`}>{row.number}</Link></td>
                    <td>{row.total}</td>
                    <td>{row.paidTotal}</td>
                    <td>{row.balance}</td>
                    <td>{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      ) : null}

      {detail?.worker ? (
        <SectionCard title={`${detail.worker.name} · pay trail`}>
          <h3>Payslips</h3>
          <ul className="plain">
            {detail.payslips.map((row) => (
              <li key={row.id}>{row.period} · net {row.net}</li>
            ))}
          </ul>
          <h3>Placements</h3>
          <ul className="plain">
            {detail.placements.map((row) => (
              <li key={row.id}>{row.clientName || '—'} / {row.siteName || '—'} · {row.status}</li>
            ))}
          </ul>
          <h3>Advances</h3>
          <ul className="plain">
            {detail.advances.map((row) => (
              <li key={row.id}>{row.amount} · {row.status}</li>
            ))}
          </ul>
        </SectionCard>
      ) : null}
    </ListShell>
  );
}
