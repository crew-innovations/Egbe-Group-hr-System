import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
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
  const { t } = useT();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const raw = params.get('status');
  const tab = !raw || raw === 'all' ? 'all' : raw;
  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState({ draft: 0, approved: 0, locked: 0, all: 0 });
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const canOpen = user.caps.attendance || user.caps.timesheetApprove || user.caps.timesheetLock;
  const canApprove = user.caps.timesheetApprove || user.role === 'administrator';
  const canLock = user.caps.timesheetLock || user.role === 'administrator';

  function load() {
    const statusFilter = tab === 'all' ? undefined : tab;
    api.timesheets(statusFilter ? { status: statusFilter } : {})
      .then((data) => {
        const list = data.timesheets || [];
        setRows(list);
        if (tab === 'all') {
          setCounts({
            draft: list.filter((row) => row.status === 'draft').length,
            approved: list.filter((row) => row.status === 'approved').length,
            locked: list.filter((row) => row.status === 'locked').length,
            all: list.length,
          });
        } else {
          setCounts((current) => ({ ...current, [tab]: list.length }));
        }
      })
      .catch((err) => setError(err.message));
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

  function applyStatusLocal(row, nextStatus) {
    setRows((current) => {
      if (tab !== 'all' && tab !== nextStatus) {
        return current.filter((item) => item.id !== row.id);
      }
      return current.map((item) => (item.id === row.id ? { ...item, status: nextStatus } : item));
    });
    setCounts((current) => {
      const next = { ...current };
      if (current[row.status] > 0) next[row.status] = current[row.status] - 1;
      next[nextStatus] = (current[nextStatus] || 0) + 1;
      return next;
    });
  }

  async function approve(row) {
    setError('');
    setBusyId(row.id);
    try {
      await api.approveTimesheet(row.id);
      toast.success(`Approved · ${row.workerName} · ${row.workDate}`);
      applyStatusLocal(row, 'approved');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function lock(row) {
    setError('');
    setBusyId(row.id);
    try {
      await api.lockTimesheet(row.id);
      toast.success(`Locked · ${row.workerName} · ${row.workDate}`);
      applyStatusLocal(row, 'locked');
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ListShell
      eyebrow={t('nav.attendance')}
      title={t('timesheets.title')}
      lede="Approve and lock hours that feed payroll and client invoices. Status tabs filter the list; use Approve / Lock to change a line."
      secondary={<Link className="button button-quiet" to="/hr/attendance">{t('Attendance')}</Link>}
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
                <th>{t('Date')}</th>
                <th>{t('Worker')}</th>
                <th>{t('Site')}</th>
                <th>{t('Hours')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.workDate}</td>
                  <td>{row.workerName}</td>
                  <td>{row.siteName || '—'}</td>
                  <td>{row.hours ?? row.totalHours ?? '—'}</td>
                  <td><span className="pill">{statusLabel(t, row.status)}</span></td>
                  <td className="row-actions">
                    <IconButton name="letters" label="Open" to={`/hr/timesheets/${row.id}`} />
                    {row.status === 'draft' && canApprove ? (
                      <button className="button button-quiet" type="button" disabled={busyId === row.id} onClick={() => approve(row)}>
                        {busyId === row.id ? '…' : 'Approve'}
                      </button>
                    ) : null}
                    {row.status === 'approved' && canLock ? (
                      <button className="button button-quiet" type="button" disabled={busyId === row.id} onClick={() => lock(row)}>
                        {busyId === row.id ? '…' : 'Lock'}
                      </button>
                    ) : null}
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
