import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useToast } from '../toast';
import { PageSkeleton } from './Skeleton';

export function Timesheet() {
  const { id } = useParams();
  const { user } = useAuth();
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
      <p className="eyebrow"><Link to="/hr/timesheets">Timesheets</Link></p>
      <h1>{row.workerName} · {row.workDate}</h1>
      <p className="lede">
        Status flow: <strong>draft</strong> → approve → <strong>approved</strong> → lock → <strong>locked</strong> (used by payroll & invoices).
      </p>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      <div className="facts">
        <article className="fact"><span>Site</span><strong>{row.clientName} / {row.siteName}</strong></article>
        <article className="fact"><span>In</span><strong>{row.timeIn ? new Date(row.timeIn).toLocaleString() : '—'}</strong></article>
        <article className="fact"><span>Out</span><strong>{row.timeOut ? new Date(row.timeOut).toLocaleString() : '—'}</strong></article>
        <article className="fact"><span>Normal hours</span><strong>{row.normalHours}</strong></article>
        <article className="fact"><span>OT hours</span><strong>{row.otHours}</strong></article>
        <article className="fact"><span>Pay / bill</span><strong>{row.payRate || '—'} / {row.billRate || '—'}</strong></article>
        <article className="fact"><span>Status</span><strong className="pill">{row.status}</strong></article>
      </div>
      {row.warnings?.length ? (
        <section className="panel">
          <h2>Warnings</h2>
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
          <button className="button" type="button" onClick={approve}>Set status → Approved</button>
        ) : null}
        {canLock && row.status === 'approved' ? (
          <button className="button" type="button" onClick={lock}>Set status → Locked</button>
        ) : null}
        {row.status === 'locked' ? (
          <p className="hint">Locked — ready for payroll and client billing.</p>
        ) : null}
        {!canApprove && !canLock ? (
          <p className="hint">Your login cannot change timesheet status.</p>
        ) : null}
        {canApprove && row.status === 'draft' && (!row.payRate || !row.billRate) ? (
          <Link className="button button-quiet" to="/hr/contracts">Open contracts / rates</Link>
        ) : null}
      </div>
    </section>
  );
}
