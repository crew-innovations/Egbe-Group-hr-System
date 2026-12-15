import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { DetailShell, SectionCard } from '../components/DetailShell';
import { PageSkeleton } from './Skeleton';

function soft(status) {
  return String(status || '').replace(/_/g, ' ');
}

export function ClientContracts() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api.clientContracts()
      .then((data) => setRows(data.contracts || []))
      .catch((err) => setError(err.message));
  }, []);

  const active = useMemo(() => rows.filter((row) => row.status === 'active').length, [rows]);

  return (
    <ListShell
      eyebrow={t('Operations')}
      title={t('Contracts')}
      lede={t('Commercial agreements EGBE holds with your company.')}
      secondary={<Link className="button button-quiet" to="/client/profile">{t('Company profile')}</Link>}
      stats={[
        { key: 'all', label: 'Contracts', value: rows.length, tone: 'green' },
        { key: 'active', label: 'Active', value: active, tone: 'amber' },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {!rows.length ? (
        <p className="empty-card">{t('No contracts yet.')}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Reference')}</th>
                <th>{t('Type')}</th>
                <th>{t('Site')}</th>
                <th>{t('Headcount')}</th>
                <th>{t('Dates')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.reference || `CTR-${row.id}`}</strong></td>
                  <td>{soft(row.type)}</td>
                  <td>{row.primarySiteName || '—'}</td>
                  <td>{row.headcount || '—'}</td>
                  <td>{row.startDate || '—'} → {row.endDate || '—'}</td>
                  <td><span className="pill">{soft(row.status)}</span></td>
                  <td>
                    <Link className="button button-quiet" to={`/client/contracts/${row.id}`}>{t('Open')}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}

export function ClientContractDetail() {
  const { id } = useParams();
  const { t } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.clientContract(id).then(setData).catch((err) => setError(err.message));
  }, [id]);

  if (error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (!data) return <PageSkeleton />;

  return (
    <DetailShell
      crumbs={[
        { to: '/client', label: t('Home') },
        { to: '/client/contracts', label: t('Contracts') },
        { label: data.reference || `CTR-${data.id}` },
      ]}
      title={data.reference || t('Contract')}
      subtitle={`${soft(data.type)} · ${data.primarySiteName || t('No primary site')}`}
      pills={[{ label: soft(data.status) }]}
    >
      <div className="detail-grid">
        <SectionCard title={t('Terms')}>
          <div className="facts">
            <article className="fact"><span>{t('Headcount')}</span><strong>{data.headcount || '—'}</strong></article>
            <article className="fact"><span>{t('Start')}</span><strong>{data.startDate || '—'}</strong></article>
            <article className="fact"><span>{t('End')}</span><strong>{data.endDate || '—'}</strong></article>
            <article className="fact"><span>{t('Monthly value')}</span><strong>{data.monthlyValue ? `${data.monthlyValue} ${data.currency || 'AED'}` : '—'}</strong></article>
            <article className="fact"><span>{t('Timesheet approval')}</span><strong>{data.timesheetApproval ? t('Required') : t('Not required')}</strong></article>
          </div>
          {data.workLocationNote ? <p className="hint">{data.workLocationNote}</p> : null}
        </SectionCard>

        <SectionCard title={t('Bill rates')} lede={t('Client bill rates only. Pay rates stay with EGBE.')}>
          {!data.rates?.length ? (
            <p className="hint">{t('No rate cards yet.')}</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Trade')}</th>
                    <th>{t('From')}</th>
                    <th>{t('To')}</th>
                    <th>{t('Normal')}</th>
                    <th>{t('OT')}</th>
                    <th>{t('Night')}</th>
                    <th>{t('Holiday')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rates.map((rate) => (
                    <tr key={rate.id}>
                      <td>{rate.trade}</td>
                      <td>{rate.effectiveFrom || '—'}</td>
                      <td>{rate.effectiveTo || '—'}</td>
                      <td>{rate.billNormal || '—'}</td>
                      <td>{rate.billOt || '—'}</td>
                      <td>{rate.billNight || '—'}</td>
                      <td>{rate.billHoliday || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionCard title={t('Linked job orders')}>
          {!data.jobOrders?.length ? (
            <p className="hint">{t('No job orders on this contract yet.')}</p>
          ) : (
            <ul className="plain">
              {data.jobOrders.map((order) => (
                <li key={order.id}>
                  <Link to={`/client/job-orders/${order.id}`}>{order.ref}</Link>
                  {' · '}
                  {order.trade || t('Trade')} · {order.headcount} · {soft(order.status)}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </DetailShell>
  );
}

export function ClientJobOrders() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api.clientJobOrders()
      .then((data) => setRows(data.orders || []))
      .catch((err) => setError(err.message));
  }, []);

  const open = useMemo(() => rows.filter((row) => row.status === 'open').length, [rows]);

  return (
    <ListShell
      eyebrow={t('Operations')}
      title={t('Job orders')}
      lede={t('Manpower orders EGBE is fulfilling for your sites.')}
      secondary={<Link className="button button-quiet" to="/client/people">{t('People on site')}</Link>}
      stats={[
        { key: 'all', label: 'Job orders', value: rows.length, tone: 'green' },
        { key: 'open', label: 'Open', value: open, tone: 'amber' },
      ]}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {!rows.length ? (
        <p className="empty-card">{t('No job orders yet.')}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Reference')}</th>
                <th>{t('Trade')}</th>
                <th>{t('Site')}</th>
                <th>{t('Headcount')}</th>
                <th>{t('Supplied')}</th>
                <th>{t('Dates')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.ref}</strong></td>
                  <td>{row.trade || '—'}</td>
                  <td>{row.siteName || '—'}</td>
                  <td>{row.headcount}</td>
                  <td>{row.workersSupplied}</td>
                  <td>{row.startDate || '—'} → {row.endDate || '—'}</td>
                  <td><span className="pill">{soft(row.status)}</span></td>
                  <td>
                    <Link className="button button-quiet" to={`/client/job-orders/${row.id}`}>{t('Open')}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}

export function ClientJobOrderDetail() {
  const { id } = useParams();
  const { t } = useT();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.clientJobOrder(id).then(setData).catch((err) => setError(err.message));
  }, [id]);

  if (error && !data) return <p className="page banner banner-bad">{error}</p>;
  if (!data) return <PageSkeleton />;
  const order = data.order;

  return (
    <DetailShell
      crumbs={[
        { to: '/client', label: t('Home') },
        { to: '/client/job-orders', label: t('Job orders') },
        { label: order.ref },
      ]}
      title={order.ref}
      subtitle={`${order.trade || t('Job order')} · ${order.siteName || t('No site')}`}
      pills={[
        { label: soft(order.status) },
        { label: soft(order.billingStatus) },
      ]}
    >
      <div className="detail-grid">
        <SectionCard title={t('Order')}>
          <div className="facts">
            <article className="fact"><span>{t('Headcount')}</span><strong>{order.headcount}</strong></article>
            <article className="fact"><span>{t('Supplied')}</span><strong>{order.workersSupplied}</strong></article>
            <article className="fact"><span>{t('Start')}</span><strong>{order.startDate || '—'}</strong></article>
            <article className="fact"><span>{t('End')}</span><strong>{order.endDate || '—'}</strong></article>
            <article className="fact"><span>{t('Contract')}</span><strong>{order.contractReference || '—'}</strong></article>
            <article className="fact"><span>{t('Bill amount')}</span><strong>{order.clientBillAmount || '—'}</strong></article>
          </div>
          {order.notes ? <p className="hint">{order.notes}</p> : null}
        </SectionCard>

        <SectionCard title={t('People on this order')}>
          {!data.crew?.length ? (
            <p className="hint">{t('No workers assigned yet.')}</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Name')}</th>
                    <th>{t('Trade')}</th>
                    <th>{t('Status')}</th>
                    <th>{t('From')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.crew.map((person) => (
                    <tr key={person.placementId || person.id}>
                      <td><strong>{person.name}</strong></td>
                      <td>{person.trade || '—'}</td>
                      <td><span className="pill">{soft(person.status)}</span></td>
                      <td>{person.startDate || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionCard title={t('Roster shifts')}>
          {!data.shifts?.length ? (
            <p className="hint">{t('No roster lines yet.')}</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Date')}</th>
                    <th>{t('Worker')}</th>
                    <th>{t('Time')}</th>
                    <th>{t('Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.shifts.map((shift, index) => (
                    <tr key={`${shift.workDate}-${shift.workerName}-${index}`}>
                      <td>{shift.workDate}</td>
                      <td>{shift.workerName || '—'}</td>
                      <td>{shift.startTime || '—'} – {shift.endTime || '—'}</td>
                      <td>{soft(shift.assignmentStatus)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>
    </DetailShell>
  );
}

export function ClientPeople() {
  const { t } = useT();
  const [rows, setRows] = useState([]);
  const [current, setCurrent] = useState(0);
  const [planned, setPlanned] = useState(0);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    api.clientPeople()
      .then((data) => {
        setRows(data.people || []);
        setCurrent(data.current || 0);
        setPlanned(data.planned || 0);
      })
      .catch((err) => setError(err.message));
  }, []);

  const visible = useMemo(() => {
    if (filter === 'all') return rows;
    return rows.filter((row) => row.status === filter);
  }, [rows, filter]);

  return (
    <ListShell
      eyebrow={t('Operations')}
      title={t('People on site')}
      lede={t('Workers EGBE has placed with your company. Contact and pay details stay with EGBE where not needed on site.')}
      secondary={<Link className="button button-quiet" to="/client/job-orders">{t('Job orders')}</Link>}
      stats={[
        { key: 'all', label: 'Assignments', value: rows.length, tone: 'green' },
        { key: 'current', label: 'Current', value: current, tone: 'amber' },
        { key: 'planned', label: 'Planned', value: planned, tone: 'blue' },
      ]}
      tabs={[
        { value: 'all', label: t('All') },
        { value: 'current', label: t('Current') },
        { value: 'planned', label: t('Planned') },
        { value: 'finished', label: t('Finished') },
      ]}
      tab={filter}
      onTab={setFilter}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {!visible.length ? (
        <p className="empty-card">{t('No people assigned yet.')}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Name')}</th>
                <th>{t('Trade')}</th>
                <th>{t('Site')}</th>
                <th>{t('Phone')}</th>
                <th>{t('Status')}</th>
                <th>{t('From')}</th>
                <th>{t('To')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.placementId || `${row.id}-${row.startDate}`}>
                  <td><strong>{row.name}</strong></td>
                  <td>{row.trade || '—'}</td>
                  <td>{row.siteName || '—'}</td>
                  <td>{row.phone || '—'}</td>
                  <td><span className="pill">{soft(row.status)}</span></td>
                  <td>{row.startDate || '—'}</td>
                  <td>{row.endDate || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}
