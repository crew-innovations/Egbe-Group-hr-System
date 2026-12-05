import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { ListTabs } from '../components/ListShell';
import { useToast } from '../toast';
import { PdfPreviewModal } from './PdfPreviewModal';

function monthNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function mondayOf(dateIso) {
  const d = new Date(`${dateIso}T12:00:00`);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

export function Payroll() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const viewParam = params.get('tab');
  const [view, setView] = useState(['profile', 'balances', 'runs', 'supplied', 'mark-paid'].includes(viewParam) ? viewParam : 'profile');
  const [period, setPeriod] = useState(monthNow);
  const [runType, setRunType] = useState('monthly');
  const [runs, setRuns] = useState([]);
  const [active, setActive] = useState(null);
  const [slips, setSlips] = useState([]);
  const [profilePay, setProfilePay] = useState([]);
  const [balances, setBalances] = useState([]);
  const [error, setError] = useState('');
  const [pdfPreview, setPdfPreview] = useState(null);
  const [suppliedMode, setSuppliedMode] = useState('weekly');
  const [suppliedPeriod, setSuppliedPeriod] = useState(mondayOf(todayIso()));
  const [suppliedPreview, setSuppliedPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (['profile', 'balances', 'runs', 'supplied', 'mark-paid'].includes(viewParam)) setView(viewParam);
  }, [viewParam]);

  const lockedRuns = useMemo(() => (runs || []).filter((run) => run.status === 'locked'), [runs]);

  function loadRuns() {
    api.payrollRuns().then((data) => setRuns(data.runs || [])).catch((err) => setError(err.message));
  }

  function loadProfilePay() {
    api.payrollProfilePay().then((data) => setProfilePay(data.workers || [])).catch((err) => setError(err.message));
  }

  function loadBalances() {
    api.payrollBalances(period).then((data) => setBalances(data.workers || [])).catch((err) => setError(err.message));
  }

  async function loadSuppliedPreview() {
    setError('');
    try {
      const data = await api.suppliedPayPreview({ mode: suppliedMode, period: suppliedPeriod });
      setSuppliedPreview(data);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function openRun(id) {
    const data = await api.payrollRun(id);
    setActive(data);
    if (['locked', 'paid'].includes(data.run.status)) {
      const slipData = await api.payroll(data.run.period);
      setSlips(slipData.payslips || []);
    } else {
      setSlips([]);
    }
  }

  useEffect(() => {
    if (user.caps.workerEditPay) {
      loadRuns();
      loadProfilePay();
    }
  }, [user.caps.workerEditPay]);

  useEffect(() => {
    if (user.caps.workerEditPay && view === 'balances') loadBalances();
  }, [user.caps.workerEditPay, view, period]);

  useEffect(() => {
    if (user.caps.workerEditPay && view === 'supplied') loadSuppliedPreview();
  }, [user.caps.workerEditPay, view, suppliedMode, suppliedPeriod]);

  if (!user.caps.workerEditPay) return <p className="page">You do not have access to this screen.</p>;

  async function calculate() {
    setError('');
    try {
      const created = await api.createPayrollRun({ period, runType });
      toast.success(`Draft ${created.run.runType} run for ${created.run.period} calculated (${created.lines.length} workers).`);
      loadRuns();
      await openRun(created.run.id);
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function step(action) {
    if (!active?.run) return;
    setError('');
    setBusy(true);
    try {
      await api.advancePayrollRun(active.run.id, { step: action });
      toast.success(action === 'approve'
        ? 'Run approved and locked — slips published.'
        : action === 'paid'
          ? 'Salary marked paid.'
          : `Run moved to ${action.replace(/_/g, ' ')}.`);
      loadRuns();
      await openRun(active.run.id);
      window.dispatchEvent(new Event('egbe-queues'));
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  function changeView(next) {
    setView(next);
    const nextParams = new URLSearchParams(params);
    if (next === 'profile') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setParams(nextParams, { replace: true });
  }

  async function paySupplied() {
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
      toast.success(`Paid ${result.lines.length} supplied worker(s) for ${result.periodKey}.`);
      await loadSuppliedPreview();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">{t('Payroll')}</p>
          <h1>{t('Payroll')}</h1>
          <p className="lede">
            Own staff: calculate → Approve → Mark paid. Supplied staff: pay unpaid accepted shifts.
            Queues: <Link to="/hr/money">{t('Money')}</Link> · Client receipts: <Link to="/hr/invoices">{t('Invoices')}</Link>.
          </p>
        </div>
      </div>
      {error ? <p className="banner banner-bad">{error}</p> : null}

      <ListTabs
        tabs={[
          { value: 'profile', label: t('Profile pay'), count: profilePay.length || undefined },
          { value: 'balances', label: t('Balances') },
          { value: 'runs', label: t('Own pay runs'), count: runs.length || undefined },
          { value: 'mark-paid', label: t('Mark paid'), count: lockedRuns.length || undefined },
          { value: 'supplied', label: t('Supplied pay') },
        ]}
        value={view}
        onChange={changeView}
      />

      {view === 'profile' ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Worker')}</th>
                <th>{t('Trade')}</th>
                <th>{t('Basis')}</th>
                <th>{t('Rate')}</th>
                <th>{t('Housing')}</th>
                <th>{t('Transport')}</th>
                <th>{t('Food')}</th>
                <th>{t('Other')}</th>
                <th>{t('Site overrides')}</th>
                <th>{t('Notes')}</th>
              </tr>
            </thead>
            <tbody>
              {profilePay.length ? profilePay.map((row) => (
                <tr key={row.workerId}>
                  <td><Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link></td>
                  <td>{row.trade || '—'}</td>
                  <td><span className="pill">{row.payBasis}</span></td>
                  <td><strong>{row.basic}</strong></td>
                  <td>{row.allowHousing}</td>
                  <td>{row.allowTransport}</td>
                  <td>{row.allowFood}</td>
                  <td>{row.allowOther}</td>
                  <td>{row.siteRateCount ? `${row.siteRateCount} site(s)` : '—'}</td>
                  <td>{row.warning ? <span className="pill pill-warn">{row.warning}</span> : '—'}</td>
                </tr>
              )) : (
                <tr><td colSpan={10}><div className="empty-card">No workers yet.</div></td></tr>
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      {view === 'balances' ? (
        <>
          <div className="filters">
            <label>Period
              <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
            </label>
            <button className="button button-quiet" type="button" onClick={loadBalances}>{t('Refresh')}</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Worker')}</th>
                  <th>{t('Basis')}</th>
                  <th>{t('Rate')}</th>
                  <th>{t('Site override')}</th>
                  <th>{t('Earned')}</th>
                  <th>{t('Paid')}</th>
                  <th>{t('Advances open')}</th>
                  <th>{t('Still to pay')}</th>
                  <th>{t('Status')}</th>
                </tr>
              </thead>
              <tbody>
                {balances.length ? balances.map((row) => (
                  <tr key={row.workerId}>
                    <td><Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link></td>
                    <td><span className="pill">{row.payBasis}</span></td>
                    <td>{row.rate}</td>
                    <td>{row.siteOverride || '—'}</td>
                    <td>{row.earned}</td>
                    <td>{row.paid}</td>
                    <td>{row.advancesOpen}</td>
                    <td><strong>{row.stillToPay}</strong></td>
                    <td>
                      <span className={
                        row.paidStatus === 'paid' ? 'pill'
                          : row.paidStatus === 'partial' ? 'pill pill-warn'
                            : row.paidStatus === 'unpaid' ? 'pill pill-bad'
                              : 'pill'
                      }>
                        {row.paidStatus}
                      </span>
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan={9}><div className="empty-card">No balance rows for this period.</div></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {view === 'runs' ? (
        <>
          <div className="filters">
            <label>Period
              <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
            </label>
            <label>Run type
              <select value={runType} onChange={(e) => setRunType(e.target.value)}>
                <option value="monthly">{t('Monthly')}</option>
                <option value="final">{t('Final settlement')}</option>
              </select>
            </label>
            <button className="button" type="button" onClick={calculate}>{t('Calculate / refresh draft')}</button>
          </div>

          <div className="table-wrap">
            <table>
              <thead><tr><th>{t('Period')}</th><th>{t('Type')}</th><th>{t('Status')}</th><th /></tr></thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td>{run.period}</td>
                    <td>{run.runType}</td>
                    <td><span className="pill">{statusLabel(t, run.status)}</span></td>
                    <td><button className="button button-quiet" type="button" onClick={() => openRun(run.id)}>{t('Open')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {active ? (
            <div className="panel form-card">
              <h2>{active.run.period} · {active.run.runType} · {active.run.status}</h2>
              <p className="hint">
                WPS bank/ID ready: {active.wpsReady ? 'yes' : `no (${active.wpsFailCount} missing)`}
                {' · '}target pay-by-1st {active.wpsOnTimeTarget}%
              </p>
              <div className="actions">
                {['draft', 'hr_checked', 'finance_approved', 'director_approved'].includes(active.run.status) ? (
                  <button className="button" type="button" disabled={busy} onClick={() => step('approve')}>
                    {busy ? 'Approving…' : 'Approve & lock'}
                  </button>
                ) : null}
                {active.run.status === 'locked' ? (
                  <>
                    <a className="button" href={api.payrollWpsUrl(active.run.id)}>{t('Download WPS SIF')}</a>
                    <button className="button" type="button" disabled={busy} onClick={() => step('paid')}>
                      {busy ? 'Saving…' : 'Mark salary paid'}
                    </button>
                  </>
                ) : null}
                {active.run.status === 'paid' ? (
                  <p className="hint">Salaries for this run are marked paid.</p>
                ) : null}
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('Worker')}</th>
                      <th>{t('Gross')}</th>
                      <th>{t('Net')}</th>
                      <th>Prior ({active.priorPeriod})</th>
                      <th>Δ</th>
                      <th>{t('WPS')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(active.lines || []).map((line) => (
                      <tr key={line.id || line.workerId}>
                        <td>{line.workerName}</td>
                        <td>{line.gross}</td>
                        <td>{line.net}</td>
                        <td>{line.priorNet ?? '—'}</td>
                        <td>{line.netDelta ?? '—'}</td>
                        <td>{line.wpsOk ? 'OK' : 'Missing'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {slips.length ? (
                <>
                  <h3>{t('Published payslips')}</h3>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>{t('Worker')}</th><th>{t('Net')}</th><th /></tr></thead>
                      <tbody>
                        {slips.map((slip) => (
                          <tr key={slip.id}>
                            <td>{slip.workerName}</td>
                            <td>{slip.net} {slip.currency}</td>
                            <td className="row-actions">
                              <button
                                className="button button-quiet"
                                type="button"
                                onClick={() => setPdfPreview({
                                  title: `Payslip · ${slip.workerName} · ${slip.period}`,
                                  src: api.payslipPdfUrl(slip.id),
                                  downloadHref: api.payslipPdfUrl(slip.id, { download: true }),
                                })}
                              >
                                {t('Preview')}
                              </button>
                              <a className="button button-quiet" href={api.payslipPdfUrl(slip.id, { download: true })}>{t('Download')}</a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {view === 'mark-paid' ? (
        <div className="stack">
          <p className="hint">Locked runs waiting for bank/WPS transfer. Mark paid after money leaves the company account.</p>
          {!lockedRuns.length ? (
            <div className="empty-card">No locked runs waiting. Approve a draft under Own pay runs first.</div>
          ) : (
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
                      <td><span className="pill pill-warn">locked</span></td>
                      <td className="row-actions">
                        <button className="button button-quiet" type="button" onClick={() => { changeView('runs'); openRun(run.id); }}>{t('Open')}</button>
                        <button
                          className="button"
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError('');
                            try {
                              await api.advancePayrollRun(run.id, { step: 'paid' });
                              toast.success(`Marked ${run.period} paid.`);
                              loadRuns();
                            } catch (err) {
                              setError(err.message);
                              toast.error(err.message);
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          Mark salary paid
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {view === 'supplied' ? (
        <>
          <p className="hint">Pay unpaid accepted shifts for supplied workers (daily / weekly / monthly). Own staff stay on Own pay runs.</p>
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
              {suppliedMode === 'monthly' ? (
                <input type="month" value={suppliedPeriod} onChange={(e) => setSuppliedPeriod(e.target.value)} />
              ) : (
                <input type="date" value={suppliedPeriod} onChange={(e) => setSuppliedPeriod(e.target.value)} />
              )}
            </label>
            <button className="button button-quiet" type="button" onClick={loadSuppliedPreview}>{t('Refresh')}</button>
            <button className="button" type="button" onClick={paySupplied} disabled={!suppliedPreview?.lines?.length}>{t('Pay period')}</button>
          </div>
          {suppliedPreview ? (
            <p className="hint">{suppliedPreview.from} → {suppliedPreview.to} · {suppliedPreview.lines.length} worker(s)</p>
          ) : null}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Worker')}</th>
                  <th>{t('Basis')}</th>
                  <th>{t('Rate')}</th>
                  <th>{t('Shifts')}</th>
                  <th>{t('Hours')}</th>
                  <th>{t('Suggested')}</th>
                  <th>{t('Pay amount')}</th>
                </tr>
              </thead>
              <tbody>
                {suppliedPreview?.lines?.length ? suppliedPreview.lines.map((line) => (
                  <tr key={line.workerId}>
                    <td><Link to={`/hr/workers/${line.workerId}`}>{line.workerName}</Link></td>
                    <td>{line.payBasis}</td>
                    <td>{line.rateAmount}</td>
                    <td>{line.shiftCount}</td>
                    <td>{line.hours}</td>
                    <td>{line.suggestedAmount}</td>
                    <td>
                      <input
                        value={line.amount}
                        onChange={(e) => {
                          const amount = e.target.value;
                          setSuppliedPreview((prev) => ({
                            ...prev,
                            lines: prev.lines.map((row) => (
                              row.workerId === line.workerId ? { ...row, amount } : row
                            )),
                          }));
                        }}
                      />
                    </td>
                  </tr>
                )) : (
                  <tr><td colSpan={7}><div className="empty-card">No unpaid supplied shifts in this period.</div></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </section>
  );
}
