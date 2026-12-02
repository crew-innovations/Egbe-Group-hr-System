import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { PageSkeleton } from './Skeleton';

export function Timesheet() {
  const { id } = useParams();
  const { user } = useAuth();
  const [row, setRow] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.timesheet(id).then(setRow).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [id]);

  if (error && !row) return <p className="page banner banner-bad">{error}</p>;
  if (!row) return <PageSkeleton />;

  async function approve() {
    setError('');
    setMessage('');
    try {
      setRow(await api.approveTimesheet(row.id));
      setMessage('Approved.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function lock() {
    setError('');
    setMessage('');
    try {
      setRow(await api.lockTimesheet(row.id));
      setMessage('Locked for payroll.');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page">
      <p className="eyebrow"><Link to="/hr/timesheets">Timesheets</Link></p>
      <h1>{row.workerName} · {row.workDate}</h1>
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {message ? <p className="banner">{message}</p> : null}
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
      <div className="actions">
        {user.caps.timesheetApprove && row.status === 'draft' ? (
          <button className="button" type="button" onClick={approve}>Approve</button>
        ) : null}
        {user.caps.timesheetLock && row.status === 'approved' ? (
          <button className="button" type="button" onClick={lock}>Lock</button>
        ) : null}
      </div>
    </section>
  );
}
