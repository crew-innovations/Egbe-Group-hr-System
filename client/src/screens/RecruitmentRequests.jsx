import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT } from '../i18n';
import { ListShell } from '../components/ListShell';
import { Notice } from '../toast';

const TABS = [
  { value: 'submitted', label: 'Submitted' },
  { value: 'under_review', label: 'Under review' },
  { value: 'changes_requested', label: 'Changes' },
  { value: 'approved', label: 'Approved' },
  { value: 'sourcing', label: 'Sourcing' },
  { value: 'interviews', label: 'Interviews' },
  { value: 'completed', label: 'Completed' },
  { value: 'all', label: 'All' },
];

export function RecruitmentRequests() {
  const { user } = useAuth();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const tab = params.get('status') || 'all';
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    clientId: '', title: '', jobTitle: '', numberOfOpenings: 1, location: '', priority: 'normal', submit: true,
  });

  function load() {
    api.recruitmentRequests(tab === 'all' ? {} : { status: tab })
      .then((data) => setRows(data.requests || []))
      .catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (!user.caps.recruitmentRead && !user.caps.candidateRead) return;
    load();
    if (user.caps.clientRead) {
      api.clients().then((data) => setClients(data.clients || [])).catch(() => {});
    }
  }, [user, tab]);

  const counts = useMemo(() => {
    const base = { all: rows.length };
    for (const item of TABS) {
      if (item.value === 'all') continue;
      base[item.value] = rows.filter((row) => row.status === item.value).length;
    }
    return base;
  }, [rows]);

  if (!user.caps.recruitmentRead && !user.caps.candidateRead) {
    return <p className="page">{t('You do not have access to this screen.')}</p>;
  }

  return (
    <ListShell
      eyebrow={t('Recruitment')}
      title={t('Recruitment requests')}
      lede={t('Client employee requests from draft through placement.')}
      primary={user.caps.recruitmentWrite ? (
        <button className="button" type="button" onClick={() => setCreating((v) => !v)}>
          {creating ? t('Cancel') : t('New request')}
        </button>
      ) : null}
      tabs={TABS.map((item) => ({
        value: item.value,
        label: t(item.label),
        count: item.value === 'all' ? undefined : counts[item.value],
      }))}
      tab={tab}
      onTab={(value) => {
        const next = new URLSearchParams(params);
        if (value === 'all') next.delete('status');
        else next.set('status', value);
        setParams(next, { replace: true });
      }}
    >
      <Notice error={error} onShown={() => setError('')} />
      {creating ? (
        <form
          className="section-card form-grid"
          onSubmit={async (event) => {
            event.preventDefault();
            setError('');
            try {
              const created = await api.createRecruitmentRequest({
                ...form,
                clientId: Number(form.clientId),
                numberOfOpenings: Number(form.numberOfOpenings) || 1,
              });
              setCreating(false);
              window.location.href = `/hr/recruitment/requests/${created.request.id}`;
            } catch (err) {
              setError(err.message);
            }
          }}
        >
          <label>{t('Client')}
            <select required value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })}>
              <option value="">{t('Select…')}</option>
              {(Array.isArray(clients) ? clients : []).map((c) => (
                <option key={c.id} value={c.id}>{c.legalName || c.legal_name || c.name}</option>
              ))}
            </select>
          </label>
          <label>{t('Title')}<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label>{t('Job title')}<input value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} /></label>
          <label>{t('Openings')}<input type="number" min="1" value={form.numberOfOpenings} onChange={(e) => setForm({ ...form, numberOfOpenings: e.target.value })} /></label>
          <label>{t('Location')}<input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></label>
          <label>{t('Priority')}
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
            </select>
          </label>
          <div className="form-actions">
            <button className="button" type="submit">{t('Create & submit')}</button>
          </div>
        </form>
      ) : null}
      {!rows.length ? <p className="empty-card">{t('No recruitment requests in this view.')}</p> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Reference')}</th>
                <th>{t('Client')}</th>
                <th>{t('Role')}</th>
                <th>{t('Openings')}</th>
                <th>{t('Priority')}</th>
                <th>{t('Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td><strong>{row.requestReference}</strong></td>
                  <td>{row.clientName}</td>
                  <td>{row.jobTitle || row.title}<div className="hint">{row.location}</div></td>
                  <td>{row.numberOfOpenings}</td>
                  <td>{row.priority}</td>
                  <td>{String(row.status || '').replace(/_/g, ' ')}</td>
                  <td><Link to={`/hr/recruitment/requests/${row.id}`}>{t('Open')}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}
