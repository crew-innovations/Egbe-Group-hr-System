import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { PageSkeleton } from './Skeleton';

export function ClientHome() {
  const [home, setHome] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.clientHome().then(setHome).catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="page banner banner-bad">{error}</p>;
  if (!home) return <PageSkeleton />;

  return (
    <section className="page">
      <h1>Your company</h1>
      <div className="facts">
        <article className="fact"><span>Open balance</span><strong>{home.openBalance} AED</strong></article>
        <article className="fact"><span>Invoices</span><strong>{home.invoiceCount}</strong><p className="hint"><Link to="/client/invoices">Open</Link></p></article>
        <article className="fact"><span>Locked timesheets</span><strong>{home.lockedTimesheets}</strong><p className="hint"><Link to="/client/timesheets">Review</Link></p></article>
      </div>
    </section>
  );
}
