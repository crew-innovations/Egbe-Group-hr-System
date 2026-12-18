import { useEffect, useState } from 'react';
import { useT, statusLabel } from '../i18n';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { ListShell } from '../components/ListShell';
import { SectionCard } from '../components/DetailShell';
import { LedgerSummary, LedgerTable } from '../components/LedgerTable';
import { Notice, useToast } from '../toast';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PageSkeleton } from './Skeleton';

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

export function MePay() {
  const { t } = useT();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [advance, setAdvance] = useState({ kind: 'advance', amount: '', note: '' });
  const [expense, setExpense] = useState({ amount: '', note: '', fileName: '', fileData: '' });
  const [allowance, setAllowance] = useState({ kind: '', amount: '', note: '', fileName: '', fileData: '' });
  const [month, setMonth] = useState('');
  const [advances, setAdvances] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [allowanceMeta, setAllowanceMeta] = useState({ enabled: [], claims: [] });
  const [ledger, setLedger] = useState(null);
  const [pdfPreview, setPdfPreview] = useState(null);
  const [tab, setTab] = useState('overview');
  // Set while changing a still-pending advance request.
  const [editingAdvanceId, setEditingAdvanceId] = useState(null);

  async function cancelAdvance(row) {
    if (!window.confirm(t('Cancel this request? HR has not acted on it yet.'))) return;
    try {
      await api.deleteMyAdvance(row.id);
      toast.success(t('Request cancelled.'));
      if (editingAdvanceId === row.id) {
        setEditingAdvanceId(null);
        setAdvance({ kind: 'advance', amount: '', note: '' });
      }
      load();
      window.dispatchEvent(new Event('egbe-queues'));
    } catch (err) {
      toast.error(err.message);
    }
  }

  function load(nextMonth = month) {
    api.myPay(nextMonth || undefined).then((payload) => {
      setData(payload);
      setMonth(payload.month);
    }).catch((err) => setError(err.message));
    api.myAdvances().then((payload) => setAdvances(payload.advances || [])).catch(() => setAdvances([]));
    api.myExpenses().then((payload) => setExpenses(payload.expenses || [])).catch(() => setExpenses([]));
    api.myAllowanceClaims(nextMonth || undefined)
      .then((payload) => setAllowanceMeta({
        enabled: payload.enabled || [],
        claims: payload.claims || [],
        period: payload.period,
      }))
      .catch(() => setAllowanceMeta({ enabled: [], claims: [] }));
    api.myLedger().then(setLedger).catch(() => setLedger(null));
  }

  useEffect(() => { load(); }, []);

  if (error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (!data) return <PageSkeleton />;

  const slip = data.payslip;

  return (
    <ListShell
      eyebrow={t('Pay')}
      title={t('Pay & ledger')}
      lede={t('Same ledger view HR uses for you: earnings credit (+), payments and advances debit (−). Request advances, expenses, and allowances under Requests.')}
      stats={[
        { key: 'balance', label: t('Ledger balance'), value: ledger?.summary?.balance || '—', tone: 'green', icon: 'B' },
        {
          key: 'adv',
          label: t('Advances open'),
          value: ledger?.summary?.pending || '0.00',
          hint: 'Still outstanding',
          tone: 'gold',
          icon: 'A',
        },
        { key: 'net', label: t('This month net'), value: slip ? `${slip.net}` : '—', hint: slip ? slip.currency : 'No slip yet', tone: 'gold', icon: 'AED' },
        {
          key: 'leave',
          label: t('Paid leave left'),
          value: Math.max(0, Number(data.leave.paidAllowed || 0) - Number(data.leave.paidTaken || 0)),
          tone: 'warn',
          icon: 'L',
        },
      ]}
      tabs={[
        { value: 'overview', label: t('Ledger') },
        { value: 'payslip', label: t('Payslip') },
        { value: 'requests', label: t('Requests') },
      ]}
      tab={tab}
      onTab={setTab}
      toolbar={(
        <label>Month
          <input
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              load(e.target.value);
            }}
          />
        </label>
      )}
    >
      <Notice error={error} />

      {tab === 'overview' ? (
        <div className="finance-layout me-finance-layout">
          <SectionCard
            title={t('Pay profile')}
            lede={t('Basic accrues on your ledger. Allowance caps are claimable — they appear on the ledger only after you claim and HR approves.')}
          >
            <div className="pay-profile-summary">
              <div className="pay-profile-summary-row">
                <span>{t('Pay basis')}</span>
                <strong>{data.pay?.payBasis || t('monthly')}</strong>
              </div>
              <div className="pay-profile-summary-row">
                <span>{t('Basic')}</span>
                <strong>{Number(data.pay?.basic || 0) > 0 ? `${t('AED')} ${data.pay.basic}` : t('Not set')}</strong>
              </div>
              <div className="pay-profile-summary-block">
                <span className="pay-profile-summary-label">{t('Claimable allowances')}</span>
                <ul className="pay-profile-allow-list">
                  {(allowanceMeta.enabled || []).length ? allowanceMeta.enabled.map((item) => (
                    <li key={item.kind}>
                      <span>{t(item.label)}</span>
                      <strong>{item.cap && Number(item.cap) > 0 ? `${t('Cap')} ${t('AED')} ${item.cap}` : t('No cap')}</strong>
                    </li>
                  )) : (
                    <li className="hint">{t('None enabled by HR yet.')}</li>
                  )}
                </ul>
              </div>
            </div>
            <p className="hint" style={{ marginTop: '0.75rem' }}>
              {t('Claim under Requests · Leave on')} <Link to="/me/attendance">{t('Attendance')}</Link>.
            </p>
          </SectionCard>

          <div className="stack">
            {ledger ? (
              <SectionCard
                title={t('Your ledger')}
                lede={t('Credits (+ ) are amounts owed to you. Debits (−) are payments or advances. Advances open is cash still to recover.')}
              >
                <LedgerSummary
                  summary={ledger.summary}
                  extra={[{
                    key: 'adv',
                    label: t('Advances open'),
                    value: ledger.summary.pending || '0.00',
                    hint: t('Outstanding advances/loans still to recover'),
                  }]}
                />
                <LedgerTable
                  entries={ledger.entries}
                  summary={ledger.summary}
                  empty={t('No ledger lines yet.')}
                />
              </SectionCard>
            ) : (
              <SectionCard title={t('Your ledger')}>
                <div className="empty-card">{t('Ledger is not available yet.')}</div>
              </SectionCard>
            )}
          </div>
        </div>
      ) : null}

      {tab === 'payslip' ? (
        <SectionCard title={slip ? `${t('Pay receipt')} · ${slip.period}` : t('Payslip')} actions={slip ? (
          <>
            <button className="button button-quiet" type="button" onClick={() => setPdfPreview({
              title: `${t('Payslip')} · ${slip.period}`,
              src: api.payslipPdfUrl(slip.id),
              downloadHref: api.payslipPdfUrl(slip.id, { download: true }),
            })}>{t('Preview PDF')}</button>
            <a className="button" href={api.payslipPdfUrl(slip.id, { download: true })}>{t('Download')}</a>
          </>
        ) : null}>
          {!slip ? <div className="empty-card">{t('Receipt not issued yet for this month.')}</div> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>{t('Line')}</th><th>{t('Amount')}</th></tr></thead>
                <tbody>
                  {(slip.lines || []).map((line) => (
                    <tr key={line.label}><td>{line.label}</td><td>{line.amount}</td></tr>
                  ))}
                  <tr><td><strong>{t('Net')}</strong></td><td><strong>{slip.net} {slip.currency}</strong></td></tr>
                </tbody>
              </table>
            </div>
          )}
          {(data.payslips || []).length > 1 ? (
            <div style={{ marginTop: '1rem' }}>
              <h3>{t('Earlier receipts')}</h3>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>{t('Period')}</th><th>{t('Net')}</th><th /></tr></thead>
                  <tbody>
                    {data.payslips.filter((row) => row.id !== slip?.id).map((row) => (
                      <tr key={row.id}>
                        <td>{row.period}</td>
                        <td>{row.net} {row.currency}</td>
                        <td className="row-actions">
                          <button className="button button-quiet" type="button" onClick={() => setPdfPreview({
                            title: `${t('Payslip')} · ${row.period}`,
                            src: api.payslipPdfUrl(row.id),
                            downloadHref: api.payslipPdfUrl(row.id, { download: true }),
                          })}>{t('Preview')}</button>
                          <a className="button button-quiet" href={api.payslipPdfUrl(row.id, { download: true })}>{t('Download')}</a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </SectionCard>
      ) : null}

      {tab === 'requests' ? (
        <>
          <SectionCard title={t('Request advance / loan')} lede={t('Advances are capped at 50% of your wage / approved earnings.')}>
            <form onSubmit={async (event) => {
              event.preventDefault();
              try {
                if (editingAdvanceId) {
                  await api.updateMyAdvance(editingAdvanceId, advance);
                  toast.success(t('Request updated.'));
                  setEditingAdvanceId(null);
                } else {
                  await api.requestAdvance(advance);
                  toast.success(`${advance.kind === 'loan' ? t('Loan') : t('Advance')} ${t('requested.')}`);
                }
                setAdvance({ kind: 'advance', amount: '', note: '' });
                load();
                window.dispatchEvent(new Event('egbe-queues'));
              } catch (err) {
                setError(err.message);
                toast.error(err.message);
              }
            }}>
              <div className="grid">
                <label>Type
                  <select value={advance.kind} onChange={(e) => setAdvance({ ...advance, kind: e.target.value })}>
                    <option value="advance">{t('Advance')}</option>
                    <option value="loan">{t('Loan')}</option>
                  </select>
                </label>
                <label>{t('Amount')}<input required value={advance.amount} onChange={(e) => setAdvance({ ...advance, amount: e.target.value })} /></label>
                <label>{t('Note')}<input value={advance.note} onChange={(e) => setAdvance({ ...advance, note: e.target.value })} /></label>
              </div>
              <div className="form-actions">
                <button className="button" type="submit">{editingAdvanceId ? t('Save changes') : t('Send request')}</button>
                {editingAdvanceId ? (
                  <button
                    className="button button-quiet"
                    type="button"
                    onClick={() => {
                      setEditingAdvanceId(null);
                      setAdvance({ kind: 'advance', amount: '', note: '' });
                    }}
                  >
                    {t('Cancel')}
                  </button>
                ) : null}
              </div>
            </form>
            {advances.length ? (
              <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                <table>
                  <thead><tr><th>{t('Type')}</th><th>{t('Amount')}</th><th>{t('Status')}</th><th /></tr></thead>
                  <tbody>
                    {advances.slice(0, 8).map((row) => (
                      <tr key={row.id}>
                        <td>{row.kind || 'advance'}</td>
                        <td>{row.amount}</td>
                        <td><span className="pill">{statusLabel(t, row.status)}</span></td>
                        <td className="row-actions">
                          {row.status === 'requested' ? (
                            <>
                              <button
                                className="button button-quiet"
                                type="button"
                                onClick={() => {
                                  setEditingAdvanceId(row.id);
                                  setAdvance({ kind: row.kind || 'advance', amount: String(row.amount || ''), note: row.note || '' });
                                }}
                              >
                                {t('Edit')}
                              </button>
                              <button className="button button-quiet button-danger-quiet" type="button" onClick={() => cancelAdvance(row)}>
                                {t('Cancel request')}
                              </button>
                            </>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </SectionCard>

          <SectionCard title={t('Claim expense')} lede={t('Optional receipt helps HR pay faster.')}>
            <form onSubmit={async (event) => {
              event.preventDefault();
              try {
                await api.requestExpense(expense);
                toast.success(t('Expense claimed.'));
                setExpense({ amount: '', note: '', fileName: '', fileData: '' });
                load();
                window.dispatchEvent(new Event('egbe-queues'));
              } catch (err) {
                setError(err.message);
                toast.error(err.message);
              }
            }}>
              <div className="grid">
                <label>{t('Amount')}<input required value={expense.amount} onChange={(e) => setExpense({ ...expense, amount: e.target.value })} /></label>
                <label>{t('Note')}<input value={expense.note} onChange={(e) => setExpense({ ...expense, note: e.target.value })} /></label>
                <label>{t('Receipt / proof')}
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      if (!file) {
                        setExpense((current) => ({ ...current, fileName: '', fileData: '' }));
                        return;
                      }
                      try {
                        const fileData = await readFileAsDataUrl(file);
                        setExpense((current) => ({ ...current, fileName: file.name, fileData }));
                      } catch (err) {
                        toast.error(err.message);
                      }
                    }}
                  />
                </label>
                {expense.fileName ? <p className="hint">{t('Attached:')} {expense.fileName}</p> : null}
              </div>
              <div className="form-actions"><button className="button" type="submit">{t('Send claim')}</button></div>
            </form>
            {expenses.length ? (
              <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                <table>
                  <thead><tr><th>{t('Amount')}</th><th>{t('Status')}</th><th>{t('Proof')}</th></tr></thead>
                  <tbody>
                    {expenses.slice(0, 8).map((row) => (
                      <tr key={row.id}>
                        <td>{row.amount}</td>
                        <td><span className="pill">{statusLabel(t, row.status)}</span></td>
                        <td>{row.hasReceipt || row.receiptName ? 'Yes' : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </SectionCard>

          <SectionCard
            title={t('Claim allowance')}
            lede={t('Claim against HR-enabled caps. Approved claims credit your ledger; refused ones do not.')}
          >
            {!allowanceMeta.enabled?.length ? (
              <p className="hint">{t('No claimable allowances are enabled for you yet. Ask HR to turn them on in your pay profile.')}</p>
            ) : (
              <form onSubmit={async (event) => {
                event.preventDefault();
                if (!allowance.kind) {
                  toast.error(t('Choose an allowance type.'));
                  return;
                }
                if (!allowance.fileData) {
                  toast.error(t('Upload proof for this allowance claim.'));
                  return;
                }
                try {
                  await api.requestAllowanceClaim({
                    ...allowance,
                    period: month || allowanceMeta.period,
                  });
                  toast.success(t('Allowance claim sent with proof.'));
                  setAllowance({ kind: '', amount: '', note: '', fileName: '', fileData: '' });
                  load(month);
                  window.dispatchEvent(new Event('egbe-queues'));
                } catch (err) {
                  setError(err.message);
                  toast.error(err.message);
                }
              }}>
                <div className="grid">
                  <label>{t('Allowance')}
                    <select required value={allowance.kind} onChange={(e) => {
                      const kind = e.target.value;
                      const meta = allowanceMeta.enabled.find((item) => item.kind === kind);
                      setAllowance({
                        ...allowance,
                        kind,
                        amount: meta?.cap && Number(meta.cap) > 0 ? String(meta.cap) : allowance.amount,
                      });
                    }}
                    >
                      <option value="">{t('Choose…')}</option>
                      {allowanceMeta.enabled.map((item) => (
                        <option key={item.kind} value={item.kind}>
                          {t(item.label)}{item.cap && Number(item.cap) > 0 ? ` (${t('cap')} ${item.cap})` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>{t('Amount')}<input required value={allowance.amount} onChange={(e) => setAllowance({ ...allowance, amount: e.target.value })} /></label>
                  <label>{t('Note')}<input value={allowance.note} onChange={(e) => setAllowance({ ...allowance, note: e.target.value })} /></label>
                  <label>{t('Proof (required)')}
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      required
                      onChange={async (event) => {
                        const file = event.target.files?.[0];
                        if (!file) {
                          setAllowance((current) => ({ ...current, fileName: '', fileData: '' }));
                          return;
                        }
                        try {
                          const fileData = await readFileAsDataUrl(file);
                          setAllowance((current) => ({ ...current, fileName: file.name, fileData }));
                        } catch (err) {
                          toast.error(err.message);
                        }
                      }}
                    />
                  </label>
                  {allowance.fileName ? <p className="hint">{t('Attached:')} {allowance.fileName}</p> : null}
                </div>
                <div className="form-actions"><button className="button" type="submit">{t('Send allowance claim')}</button></div>
              </form>
            )}
            {allowanceMeta.claims?.length ? (
              <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
                <table>
                  <thead><tr><th>{t('Type')}</th><th>{t('Amount')}</th><th>{t('Period')}</th><th>{t('Status')}</th><th>{t('Proof')}</th></tr></thead>
                  <tbody>
                    {allowanceMeta.claims.map((row) => (
                      <tr key={row.id}>
                        <td>{row.kind}</td>
                        <td>{row.amount}</td>
                        <td>{row.period}</td>
                        <td><span className="pill">{statusLabel(t, row.status)}</span></td>
                        <td>{row.hasProof ? 'Yes' : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </SectionCard>
        </>
      ) : null}

      <PdfPreviewModal
        title={pdfPreview?.title}
        src={pdfPreview?.src}
        downloadHref={pdfPreview?.downloadHref}
        onClose={() => setPdfPreview(null)}
      />
    </ListShell>
  );
}
