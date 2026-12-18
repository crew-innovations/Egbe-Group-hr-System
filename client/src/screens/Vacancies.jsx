import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useT, statusLabel } from '../i18n';
import { ListShell } from '../components/ListShell';
import { IconButton } from '../icons';
import { Notice, useToast } from '../toast';

const empty = {
  title: '', trade: '', location: '', description: '', employmentType: '', salary: '', openings: '',
};
const employmentTypes = ['Full-time', 'Part-time', 'Temporary', 'Project-based', 'Contract'];

export function Vacancies() {
  const { user } = useAuth();
  const { t } = useT();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'open';
  const creating = params.get('new') === '1';
  const search = params.get('search') || '';
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState(empty);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  function load() {
    api.vacancies().then((data) => setRows(data.vacancies || [])).catch((err) => setError(err.message));
  }

  useEffect(() => {
    if (user.caps.candidateRead) load();
  }, [user.caps.candidateRead]);

  const counts = useMemo(() => ({
    all: rows.length,
    open: rows.filter((r) => r.status === 'open').length,
    closed: rows.filter((r) => r.status === 'closed').length,
  }), [rows]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (tab === 'open' && row.status !== 'open') return false;
      if (tab === 'closed' && row.status !== 'closed') return false;
      if (!q) return true;
      return [row.title, row.trade, row.location, row.employmentType, row.salary]
        .filter(Boolean)
        .some((part) => String(part).toLowerCase().includes(q));
    });
  }, [rows, search, tab]);

  if (!user.caps.candidateRead) return <p className="page">You do not have access to this screen.</p>;

  function setParam(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  function setField(key, value) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function edit(row) {
    setEditingId(row.id);
    setDraft({
      title: row.title,
      trade: row.trade,
      location: row.location,
      description: row.description,
      employmentType: row.employmentType,
      salary: row.salary,
      openings: row.openings,
    });
    setParam('new', '1');
    setError('');
    setMessage('');
  }

  async function publish(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      const saved = editingId ? await api.updateVacancy(editingId, draft) : await api.createVacancy(draft);
      setDraft(empty);
      setEditingId(null);
      setParam('new', '');
      const note = saved.websiteError
        ? `Saved in the office. The website did not update: ${saved.websiteError}`
        : 'Vacancy saved. Open jobs appear on the website vacancy page.';
      setMessage(note);
      if (saved.websiteError) toast.error(note);
      else toast.success(note);
      load();
    } catch (err) {
      setError(err.message);
      toast.error(err.message);
    }
  }

  async function setStatus(row, status) {
    setError('');
    try {
      const saved = await api.updateVacancy(row.id, { status });
      if (saved.websiteError) setError(saved.websiteError);
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(row) {
    if (!window.confirm(`Delete “${row.title}”? It will also leave the website.`)) return;
    setError('');
    try {
      await api.deleteVacancy(row.id);
      if (editingId === row.id) {
        setEditingId(null);
        setDraft(empty);
        setParam('new', '');
      }
      load();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <ListShell
      eyebrow={t('nav.group.people')}
      title={t('vacancies.title')}
      lede="Open roles published to the website — catalogue of what you are hiring for."
      secondary={<button className="button button-quiet" type="button" onClick={() => {
        const lines = [['Title', 'Trade', 'Location', 'Type', 'Salary', 'Openings', 'Status'], ...visible.map((r) => [r.title, r.trade || '', r.location || '', r.employmentType || '', r.salary || '', r.openings || '', r.status])];
        const csv = lines.map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'egbe-vacancies.csv'; a.click(); URL.revokeObjectURL(url);
      }}>{t('Export')}</button>}
      primary={user.caps.candidateWrite ? (
        <button className="button" type="button" onClick={() => {
          setEditingId(null);
          setDraft(empty);
          setParam('new', '1');
        }}>{t('Publish vacancy')}</button>
      ) : null}
      stats={[
        { key: 'all', label: t('All roles'), value: counts.all, tone: 'green', icon: 'V' },
        { key: 'open', label: t('Open on site'), value: counts.open, to: '/hr/vacancies?tab=open', tone: 'gold', icon: 'O' },
        { key: 'closed', label: t('Closed'), value: counts.closed, to: '/hr/vacancies?tab=closed', tone: 'green', icon: 'C' },
      ]}
      tabs={[
        { value: 'open', label: t('Open'), count: counts.open },
        { value: 'closed', label: t('Closed'), count: counts.closed },
        { value: 'all', label: t('All'), count: counts.all },
      ]}
      tab={tab}
      onTab={(value) => setParam('tab', value === 'open' ? '' : value)}
      toolbar={(
        <label>{t('Search')}
          <input value={search} placeholder={t('Title, trade, location')} onChange={(e) => setParam('search', e.target.value)} />
        </label>
      )}
    >
      <Notice error={error} onShown={() => setError('')} />
      <Notice success={message} onShown={() => setMessage('')} />

      {creating && user.caps.candidateWrite ? (
        <form className="section-card" style={{ marginTop: '1rem' }} onSubmit={publish}>
          <div className="section-card-head">
            <h3>{editingId ? 'Edit vacancy' : 'Publish a vacancy'}</h3>
            <button className="button button-quiet" type="button" onClick={() => {
              setEditingId(null);
              setDraft(empty);
              setParam('new', '');
            }}>{t('Cancel')}</button>
          </div>
          <div className="grid">
            <label>{t('Title')}<input value={draft.title} onChange={(e) => setField('title', e.target.value)} required /></label>
            <label>{t('Trade')}<input value={draft.trade} onChange={(e) => setField('trade', e.target.value)} /></label>
            <label>Employment type
              <select value={draft.employmentType} onChange={(e) => setField('employmentType', e.target.value)}>
                <option value="">—</option>
                {draft.employmentType && !employmentTypes.includes(draft.employmentType) ? <option>{draft.employmentType}</option> : null}
                {employmentTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            <label>{t('Location')}<input value={draft.location} onChange={(e) => setField('location', e.target.value)} /></label>
            <label>{t('Salary')}<input value={draft.salary} onChange={(e) => setField('salary', e.target.value)} /></label>
            <label>{t('Openings')}<input value={draft.openings} onChange={(e) => setField('openings', e.target.value)} /></label>
            <label style={{ gridColumn: '1 / -1' }}>{t('Description')}<textarea value={draft.description} onChange={(e) => setField('description', e.target.value)} /></label>
          </div>
          <div className="form-actions">
            <button className="button" type="submit">{editingId ? 'Save vacancy' : 'Publish vacancy'}</button>
          </div>
        </form>
      ) : null}

      {visible.length === 0 ? <div className="empty-card">No vacancies in this view.</div> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('Role')}</th>
                <th>{t('Trade')}</th>
                <th>{t('Type')}</th>
                <th>{t('Location')}</th>
                <th>{t('Openings')}</th>
                <th>{t('Status')}</th>
                {user.caps.candidateWrite ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td>
                    <strong>{row.title}</strong>
                    {row.salary ? <div className="hint">{row.salary}</div> : null}
                    {row.description ? <div className="hint">{String(row.description).slice(0, 80)}{row.description.length > 80 ? '…' : ''}</div> : null}
                  </td>
                  <td>{row.trade || '—'}</td>
                  <td>{row.employmentType || '—'}</td>
                  <td>{row.location || '—'}</td>
                  <td>{row.openings || '—'}</td>
                  <td>
                    <span className={row.status === 'open' ? 'pill' : 'pill pill-warn'}>{statusLabel(t, row.status)}</span>
                  </td>
                  {user.caps.candidateWrite ? (
                    <td>
                      <div className="row-actions">
                        <IconButton name="edit" label={`Edit ${row.title}`} onClick={() => edit(row)} />
                        <IconButton
                          name={row.status === 'open' ? 'close' : 'reopen'}
                          label={row.status === 'open' ? `Close ${row.title}` : `Reopen ${row.title}`}
                          onClick={() => setStatus(row, row.status === 'open' ? 'closed' : 'open')}
                        />
                        <IconButton name="trash" tone="danger" label={`Delete ${row.title}`} onClick={() => remove(row)} />
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ListShell>
  );
}
