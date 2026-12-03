import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';
import { useToast } from '../toast';

const STATUS_TABS = [
  { value: 'draft', label: 'Draft' },
  { value: 'approved', label: 'Approved' },
  { value: 'locked', label: 'Locked' },
  { value: 'all', label: 'All' },
];

export function Timesheets() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const raw = params.get('status');
  const tab = !raw || raw === 'all' ? 'all' : raw;
  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState({ draft: 0, approved: 0, locked: 0, all: 0 });
  const [error, setError] = useState('');

  const canOpen = user.caps.attendance || user.caps.timesheetApprove || user.caps.timesheetLock;
  const canApprove = user.caps.timesheetApprove || user.role === 'administrator';
  const canLock = user.caps.timesheetLock || user.role === 'administrator';

  function load() {
    const statusFilter = tab === 'all' ? undefined : tab;
    api.timesheets(statusFilter ? { status: statusFilter } : {})
      .then((data) => setRows(data.timesheets || []))
      .catch((err) => setError(err.message));
    // Lightweight counts for tabs
    Promise.all([
      api.timesheets({ status: 'draft' }),
      api.timesheets({ status: 'approved' }),
      api.timesheets({ status: 'locked' }),
      api.timesheets({}),
    ]).then(([draft, approved, locked, all]) => {
      setCounts({
        draft: (draft.timesheets || []).length,
        approved: (approved.timesheets || []).length,
        locked: (locked.timesheets || []).length,
        all: (all.timesheets || []).length,
      });
    }).catch(() => {});
  }

  useEffect(() => {
    if (!canOpen) return;
    load();
  }, [user, tab]);

  const tabs = useMemo(() => STATUS_TABS.map((item) => ({
    ...item,
    count: counts[item.value],
  })), [counts]);

  if (!canOpen) {
    return <p className="page">You do not have access to this screen.</p>;
  }

  async function approve(row) {
    setError('');
    try {
      await api.approveTimesheet(row.id);
      toast.success(`Approved · ${row.workerName} · ${row.workDate}`);
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function lock(row) {
    setError('');
    try {
      await api.lockTimesheet(row.id);
      toast.success(`Locked · ${row.workerName} · ${row.workDate}`);
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  return (
    <ListShell
      eyebrow="Attendance"
      title="Timesheets"
      lede="Approve and lock hours that feed payroll and client invoices. Status tabs filter the list; use Approve / Lock to change a line."
      secondary={<Link className="button button-quiet" to="/hr/attendance">Attendance</Link>}
      tabs={tabs}
      tab={tab}
      onTab={(value) => {
        const next = new URLSearchParams(params);
        if (value === 'all') next.delete('status');
        else next.set('status', value);
        setParams(next, { replace: true });
      }}
    >
      {error ? <p className="banner banner-bad">{error}</p> : null}
      {!canApprove && !canLock ? (
        <p className="hint">Your role can view timesheets but cannot change status. Ask an admin for timesheet approve/lock rights.</p>
      ) : null}

      {rows.length === 0 ? (
        <div className="empty-card">
          {tab === 'draft'
            ? 'No draft timesheets. After workers clock in and out, lines appear here as draft.'
            : 'No timesheet lines match this status.'}
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Worker</th>
                <th>Site</th>
                <th>Hours</th>
                <th>OT</th>
                <th>Rates</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.workDate}</td>
                  <td><Link to={`/hr/workers/${row.workerId}`}>{row.workerName}</Link></td>
                  <td>{row.clientName} / {row.siteName}</td>
                  <td>{row.normalHours}</td>
                  <td>{row.otHours}</td>
                  <td>{row.payRate || '—'} / {row.billRate || '—'}</td>
                  <td>
                    <span className="pill">{row.status}</span>
                    {row.warnings?.length ? <div className="hint">{row.warnings.join(' · ')}</div> : null}
                    {!row.payRate || !row.billRate ? (
                      <div className="hint">Needs contract rate card before approve.</div>
                    ) : null}
                  </td>
                  <td className="row-actions">
                    {canApprove && row.status === 'draft' ? (
                      <button className="button" type="button" onClick={() => approve(row)}>Approve</button>
                    ) : null}
                    {canLock && row.status === 'approved' ? (
                      <button className="button" type="button" onClick={() => lock(row)}>Lock</button>
                    ) : null}
                    <IconButton to={`/hr/timesheets/${row.id}`} name="edit" label={`Open ${row.workerName}`} />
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
