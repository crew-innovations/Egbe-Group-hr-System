import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

export function Timesheet() {
  const { id } = useParams();
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [row, setRow] = useState(null);
  const [error, setError] = useState('');

  const canApprove = user.caps.timesheetApprove || user.role === 'administrator';
  const canLock = user.caps.timesheetLock || user.role === 'administrator';

  function load() {
    api.timesheet(id).then(setRow).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (error && !row) return <p className="page banner banner-bad">{error}</p>;
  if (!row) return <PageSkeleton />;

  async function approve() {
    setError('');
    try {
      setRow(await api.approveTimesheet(row.id));
      toast.success('Timesheet approved.');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function lock() {
    setError('');
    try {
      setRow(await api.lockTimesheet(row.id));
      toast.success('Timesheet locked for payroll & billing.');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/timesheets">{t('Timesheets')}</Link></p>
      <h1>{row.workerName} · {row.workDate}</h1>
      <p className="lede">
        Status flow: <strong>draft</strong> → approve → <strong>approved</strong> → lock → <strong>locked</strong> (used by payroll & invoices).
      </p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      <div className="facts">
        <article className="fact"><span>{t('Site')}</span><strong>{row.clientName} / {row.siteName}</strong></article>
        <article className="fact"><span>{t('In')}</span><strong>{row.timeIn ? new Date(row.timeIn).toLocaleString() : '—'}</strong></article>
        <article className="fact"><span>{t('Out')}</span><strong>{row.timeOut ? new Date(row.timeOut).toLocaleString() : '—'}</strong></article>
        <article className="fact"><span>{t('Normal hours')}</span><strong>{row.normalHours}</strong></article>
        <article className="fact"><span>{t('OT hours')}</span><strong>{row.otHours}</strong></article>
        <article className="fact"><span>{t('Pay / bill')}</span><strong>{row.payRate || '—'} / {row.billRate || '—'}</strong></article>
        <article className="fact"><span>{t('Status')}</span><strong className="pill">{statusLabel(t, row.status)}</strong></article>
      </div>
      {row.warnings?.length ? (
        <section className="panel">
          <h2>{t('Warnings')}</h2>
          <ul className="plain">{row.warnings.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>
      ) : null}
      {(!row.payRate || !row.billRate) && row.status === 'draft' ? (
        <p className="banner banner-bad">
          Add a contract rate card for this trade/site before you can approve. Open the client contract and add pay/bill rates.
        </p>
      ) : null}
      <div className="actions">
        {canApprove && row.status === 'draft' ? (
          <button className="button" type="button" onClick={approve}>{t('Set status → Approved')}</button>
        ) : null}
        {canLock && row.status === 'approved' ? (
          <button className="button" type="button" onClick={lock}>{t('Set status → Locked')}</button>
        ) : null}
        {row.status === 'locked' ? (
          <p className="hint">Locked — ready for payroll and client billing.</p>
        ) : null}
        {!canApprove && !canLock ? (
          <p className="hint">Your login cannot change timesheet status.</p>
        ) : null}
        {canApprove && row.status === 'draft' && (!row.payRate || !row.billRate) ? (
          <Link className="button button-quiet" to="/hr/contracts">{t('Open contracts / rates')}</Link>
        ) : null}
      </div>
    </section>
  );
}
